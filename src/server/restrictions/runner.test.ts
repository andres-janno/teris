// src/server/restrictions/runner.test.ts — live-andmebaas ajutise ettevõttega; riigi WFS asendatud võltsiga (EPSG:3301 objektid).
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { Feature, Polygon } from 'geojson';
import { prisma, authDb, runAsTenant, tenantTransaction } from '../db';
import { computeSeasonRestrictions, pendingSeasonIds, resetSeasonRestrictions, type RunnerDeps } from './runner';
import { toLest } from './projection';

const T = `test-tenant-restrictions-${process.pid}`;
const T2 = `test-tenant-restrictions2-${process.pid}`;
const run = <R>(fn: () => PromiseLike<R>, t = T): Promise<R> => runAsTenant(t, async () => await fn());
const LON = 0.1 / 58.2, LAT = 0.1 / 111.2;
const rect = (x0: number, y0: number, x1: number, y1: number): Polygon => ({
  type: 'Polygon', coordinates: [[[25 + x0 * LON, 58.5 + y0 * LAT], [25 + x1 * LON, 58.5 + y0 * LAT], [25 + x1 * LON, 58.5 + y1 * LAT], [25 + x0 * LON, 58.5 + y1 * LAT], [25 + x0 * LON, 58.5 + y0 * LAT]]]
});
const FIELD = rect(0, 0, 1, 1);
const lestFeature = (g: Polygon, props: Record<string, unknown>): Feature => ({ type: 'Feature', geometry: toLest(g), properties: props });

let layers: Record<string, Feature[]> = {};
let fail = false;
const deps: RunnerDeps = {
  now: () => new Date(),
  fetchLayer: async (typeName) => { if (fail) throw new Error(`${typeName}: HTTP 503`); return layers[typeName] ?? []; }
};

let fieldId = 0, oldSeason = 0, newSeason = 0, otherSeason = 0;

beforeAll(async () => {
  for (const t of [T, T2]) await authDb().tenant.create({ data: { id: t, name: 'Piirangute test' } });
  await run(async () => {
    const f = await prisma.field.create({ data: { num: '1', name: 'A', fieldCode: 'R1' } });
    fieldId = f.id;
    oldSeason = (await prisma.fieldSeason.create({ data: { fieldId, year: 2024, areaHa: 1, crop: 'Oder', geometry: FIELD } })).id;
    newSeason = (await prisma.fieldSeason.create({ data: { fieldId, year: 2025, areaHa: 1, crop: 'Oder', geometry: FIELD } })).id;
  });
  await run(async () => {
    const f = await prisma.field.create({ data: { num: '9', name: 'Z', fieldCode: 'R9' } });
    otherSeason = (await prisma.fieldSeason.create({ data: { fieldId: f.id, year: 2025, areaHa: 1, crop: 'Oder', geometry: FIELD } })).id;
  }, T2);
});

afterAll(async () => {
  for (const t of [T, T2]) {
    await run(async () => {
      await prisma.fieldSeasonRestriction.deleteMany({});
      await prisma.fieldSeason.deleteMany({});
      await prisma.field.deleteMany({});
    }, t).catch((e) => console.error('runner.test puhastus:', e));
    await authDb().tenant.delete({ where: { id: t } }).catch((e) => console.error('runner.test puhastus:', e));
  }
});

describe('computeSeasonRestrictions', () => {
  it('salvestab read, kasutatava pindala ja ei muuda updatedAt-i', async () => {
    layers = {
      'kitsendused:metsakas_kpois_RANNA_VOI_KALDA_VEEKAITSEVOOND': [lestFeature(rect(0, 0, 0.1, 1), { objekti_nimetus: 'Oja', ulatus_m: 10 })],
      'pta:msr_vork': [lestFeature(FIELD, { ehitise_nimi: 'Pakla II', ms_kood: '123', nahtuse_seletus_lyhi: 'reguleeriv võrk' })]
    };
    fail = false;
    const before = await run(() => prisma.fieldSeason.findUniqueOrThrow({ where: { id: newSeason } }));
    expect(await run(() => computeSeasonRestrictions(newSeason, deps))).toBe('ok');
    const s = await run(() => prisma.fieldSeason.findUniqueOrThrow({ where: { id: newSeason }, include: { restrictions: true } }));
    expect(s.updatedAt).toEqual(before.updatedAt);
    expect(s.restrictionsComputedAt).not.toBeNull();
    expect(s.usableAreaHa).toBeCloseTo(0.9, 1);
    expect(s.restrictions.map((r) => r.kind).sort()).toEqual(['DRAINAGE_AREA', 'WATER_PROTECTION']);
  });
  it('drenaažimärge tuleb viimase hooaja järgi', async () => {
    expect((await run(() => prisma.field.findUniqueOrThrow({ where: { id: fieldId } }))).drainageSystem).toBe(true);
    layers = {};
    await run(() => computeSeasonRestrictions(oldSeason, deps)); // vana hooaeg drenaažita — märge jääb
    expect((await run(() => prisma.field.findUniqueOrThrow({ where: { id: fieldId } }))).drainageSystem).toBe(true);
  });
  it('vea korral jääb eelmine tulemus ja salvestatakse viga', async () => {
    fail = true;
    expect(await run(() => computeSeasonRestrictions(newSeason, deps))).toBe('error');
    const s = await run(() => prisma.fieldSeason.findUniqueOrThrow({ where: { id: newSeason }, include: { restrictions: true } }));
    expect(s.restrictions).toHaveLength(2);
    expect(s.restrictionsError).toMatch(/503/);
    expect(s.restrictionsErrorAt).not.toBeNull();
    fail = false;
  });
});

describe('pendingSeasonIds', () => {
  it('viga ootab tunni; muudetud kuju on aegunud; sama kuju ainult märgitakse', async () => {
    await run(() => resetSeasonRestrictions(newSeason));
    expect(await run(() => pendingSeasonIds(new Date()))).toContain(newSeason);
    await run(() => computeSeasonRestrictions(newSeason, deps));
    expect(await run(() => pendingSeasonIds(new Date()))).not.toContain(newSeason);
    // salvestus sama kujuga (nagu põllu salvestus) → lühitee, mitte arvutus
    await run(() => prisma.fieldSeason.update({ where: { id: newSeason }, data: { notes: 'x' } }));
    expect(await run(() => pendingSeasonIds(new Date()))).not.toContain(newSeason);
    // kuju muutub → aegunud
    await run(() => prisma.fieldSeason.update({ where: { id: newSeason }, data: { geometry: rect(0, 0, 1, 0.5) } }));
    expect(await run(() => pendingSeasonIds(new Date()))).toContain(newSeason);
  });
  it('teise ettevõtte hooaegu ei näe', async () => {
    expect(await run(() => pendingSeasonIds(new Date()))).not.toContain(otherSeason);
  });
  it('vana arvutus jooksval/eelmisel aastal uueneb ainult esmaspäeva öösel', async () => {
    await run(() => computeSeasonRestrictions(newSeason, deps));
    await run(() => tenantTransaction((tx) => tx.$executeRaw`UPDATE field_seasons SET restrictions_computed_at = now() - interval '8 days', "updatedAt" = now() - interval '9 days', year = EXTRACT(YEAR FROM now())::int WHERE id = ${newSeason}`));
    const monday4 = new Date('2026-12-21T02:00:00Z'); // E 04:00 Tallinnas
    const tuesday4 = new Date('2026-12-22T02:00:00Z');
    expect(await run(() => pendingSeasonIds(monday4))).toContain(newSeason);
    expect(await run(() => pendingSeasonIds(tuesday4))).not.toContain(newSeason);
  });
});
