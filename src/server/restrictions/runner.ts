// src/server/restrictions/runner.ts — hooaja põllu piirangute arvutus ja salvestus, aegunute leidmine ja ajasti.
// Aegunud = arvutamata või updatedAt > restrictions_computed_at. Põllu salvestus kirjutab hooaja alati üle, seetõttu
// võrreldakse kuju + pindala sõrmejälge: sama → ainult aja märge. Vea korral jääb eelmine tulemus; uus katse tunni pärast.
// Tulemuse veerud kirjutatakse toore SQL-iga, et updatedAt/updatedBy (kasutaja muudatus) ei muutuks.
import { createHash } from 'crypto';
import type { Feature, MultiPolygon, Polygon } from 'geojson';
import { prisma, authDb, runAsTenant, tenantTransaction } from '../db.ts';
import { licenseState, tallinnToday } from '../license.ts';
import { RESTRICTION_SOURCES } from './sources.ts';
import { fetchLayer as wfsFetchLayer } from './wfs.ts';
import { lestBbox, toWgs84, type Bbox3301 } from './projection.ts';
import { computeRestrictions, type SourceFeature } from './compute.ts';

export const DRAINAGE_MIN_HA = 0.1;
export const RETRY_AFTER_MS = 60 * 60_000;
export const REFRESH_AFTER_MS = 7 * 24 * 60 * 60_000;
const BBOX_MARGIN_M = 20;
const PARALLEL = 2;
const PAUSE_MS = 200;
const TICK_MS = 2 * 60_000;
const MAX_ERROR_LEN = 500;

export type RunnerDeps = { now: () => Date; fetchLayer: (typeName: string, bbox: Bbox3301) => Promise<Feature[]> };
export const defaultRunnerDeps: RunnerDeps = { now: () => new Date(), fetchLayer: (t, b) => wfsFetchLayer(t, b) };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export const seasonHash = (geometry: unknown, areaHa: number): string =>
  createHash('sha1').update(JSON.stringify(geometry)).update(`|${areaHa}`).digest('hex');

async function fetchAll(bbox: Bbox3301, deps: RunnerDeps): Promise<SourceFeature[]> {
  const out: SourceFeature[] = [];
  const queue = [...RESTRICTION_SOURCES];
  const worker = async () => {
    for (let src = queue.shift(); src; src = queue.shift()) {
      const features = await deps.fetchLayer(src.typeName, bbox);
      for (const f of features) out.push({ kind: src.kind, geometry: toWgs84(f.geometry), info: src.describe((f.properties ?? {}) as Record<string, unknown>) });
      await sleep(PAUSE_MS);
    }
  };
  await Promise.all(Array.from({ length: PARALLEL }, worker));
  return out;
}

export async function syncFieldDrainage(fieldId: number): Promise<void> {
  const latest = await prisma.fieldSeason.findFirst({ where: { fieldId }, orderBy: { year: 'desc' }, select: { id: true, restrictionsComputedAt: true } });
  if (!latest?.restrictionsComputedAt) return;
  const row = await prisma.fieldSeasonRestriction.findUnique({ where: { fieldSeasonId_kind: { fieldSeasonId: latest.id, kind: 'DRAINAGE_AREA' } }, select: { areaHa: true } });
  const has = (row?.areaHa ?? 0) >= DRAINAGE_MIN_HA;
  await tenantTransaction((tx) => tx.$executeRaw`UPDATE fields SET "drainageSystem" = ${has} WHERE id = ${fieldId} AND "drainageSystem" IS DISTINCT FROM ${has}`);
}

export async function computeSeasonRestrictions(fieldSeasonId: number, deps: RunnerDeps = defaultRunnerDeps): Promise<'ok' | 'error'> {
  const s = await prisma.fieldSeason.findUniqueOrThrow({ where: { id: fieldSeasonId }, select: { id: true, fieldId: true, areaHa: true, geometry: true } });
  const now = deps.now();
  const hash = seasonHash(s.geometry, s.areaHa);
  let result: ReturnType<typeof computeRestrictions>;
  try {
    const g = s.geometry as unknown as Polygon | MultiPolygon;
    if (!g || (g.type !== 'Polygon' && g.type !== 'MultiPolygon')) throw new Error('Põllul pole kuju');
    result = computeRestrictions(g, s.areaHa, await fetchAll(lestBbox(g, BBOX_MARGIN_M), deps));
  } catch (err) {
    const msg = String((err as Error).message ?? err).slice(0, MAX_ERROR_LEN);
    console.error(`restrictions: hooaeg ${fieldSeasonId}:`, msg);
    await tenantTransaction((tx) => tx.$executeRaw`UPDATE field_seasons SET restrictions_error = ${msg}, restrictions_error_at = ${now} WHERE id = ${fieldSeasonId}`);
    return 'error';
  }
  await tenantTransaction(async (tx) => {
    await tx.fieldSeasonRestriction.deleteMany({ where: { fieldSeasonId } });
    if (result.rows.length) {
      await tx.fieldSeasonRestriction.createMany({
        data: result.rows.map((r) => ({ fieldSeasonId, kind: r.kind, areaHa: r.areaHa, lengthM: r.lengthM, geometry: r.geometry as object, sources: r.sources as object[], computedAt: now }))
      });
    }
    await tx.$executeRaw`UPDATE field_seasons SET usable_area_ha = ${result.usableAreaHa}, restrictions_computed_at = ${now},
      restrictions_geom_hash = ${hash}, restrictions_error = NULL, restrictions_error_at = NULL WHERE id = ${fieldSeasonId}`;
  });
  await syncFieldDrainage(s.fieldId);
  return 'ok';
}

/** Tühjendab arvutuse aja ja vea (käsitsi „Arvuta uuesti“). */
export async function resetSeasonRestrictions(fieldSeasonId: number): Promise<void> {
  await tenantTransaction((tx) => tx.$executeRaw`UPDATE field_seasons SET restrictions_computed_at = NULL, restrictions_error_at = NULL WHERE id = ${fieldSeasonId}`);
}

const isWeeklyWindow = (now: Date): boolean => {
  const t = new Date(now.toLocaleString('en-US', { timeZone: 'Europe/Tallinn' }));
  return t.getDay() === 1 && t.getHours() >= 3 && t.getHours() <= 6;
};

export async function pendingSeasonIds(now: Date): Promise<number[]> {
  const retryBefore = new Date(now.getTime() - RETRY_AFTER_MS);
  const refreshBefore = new Date(now.getTime() - REFRESH_AFTER_MS);
  const weekly = isWeeklyWindow(now);
  const minYear = Number(tallinnToday(now).slice(0, 4)) - 1;
  const rows = await tenantTransaction((tx) => tx.$queryRaw<{ id: number; year: number; geometry: unknown; areaHa: number; computed: Date | null; hash: string | null }[]>`
    SELECT id, year, geometry, "areaHa", restrictions_computed_at AS computed, restrictions_geom_hash AS hash
    FROM field_seasons
    WHERE (restrictions_error_at IS NULL OR restrictions_error_at < ${retryBefore})
      AND (restrictions_computed_at IS NULL OR "updatedAt" > restrictions_computed_at
           OR (${weekly} AND year >= ${minYear} AND restrictions_computed_at < ${refreshBefore}))
    ORDER BY year DESC, id`);
  const out: number[] = [];
  const touch: number[] = [];
  for (const r of rows) {
    // Nädalane uuendus ainult aknas; muul ajal otsustab sõrmejälg (sama kuju → ainult aja märge)
    const stale = !r.computed || (weekly && r.year >= minYear && r.computed < refreshBefore);
    if (!stale && r.hash === seasonHash(r.geometry, r.areaHa)) touch.push(r.id);
    else out.push(r.id);
  }
  if (touch.length) await tenantTransaction((tx) => tx.$executeRaw`UPDATE field_seasons SET restrictions_computed_at = ${now} WHERE id = ANY(${touch})`);
  return out;
}

let running = false;

export async function runRestrictionsPass(deps: RunnerDeps = defaultRunnerDeps, opts: { tenantId?: string; all?: boolean } = {}): Promise<{ seasons: number; errors: number }> {
  if (running) return { seasons: 0, errors: 0 };
  running = true;
  let seasons = 0, errors = 0;
  try {
    const now = deps.now();
    const today = tallinnToday(now);
    const licenses = await authDb().tenantLicense.findMany({ where: opts.tenantId ? { tenantId: opts.tenantId } : {}, select: { tenantId: true, modules: true, validUntil: true } });
    for (const l of licenses.filter((x) => !licenseState(x, today).readOnly)) {
      try {
        await runAsTenant(l.tenantId, async () => {
          const ids = opts.all ? (await prisma.fieldSeason.findMany({ select: { id: true }, orderBy: [{ year: 'desc' }, { id: 'asc' }] })).map((r) => r.id) : await pendingSeasonIds(now);
          for (const id of ids) {
            seasons++;
            if ((await computeSeasonRestrictions(id, deps)) === 'error') errors++;
          }
        });
      } catch (err) { console.error(`restrictions: ettevõte ${l.tenantId} ebaõnnestus:`, err); }
    }
  } finally {
    running = false;
  }
  return { seasons, errors };
}

export function startRestrictionsScheduler(): void {
  const tick = () => { runRestrictionsPass().catch((err) => console.error('restrictions pass failed:', err)); };
  setTimeout(tick, 5 * 60_000).unref(); // mitte kohe käivitusel (kiired taaskäivitused)
  setInterval(tick, TICK_MS).unref();
}
