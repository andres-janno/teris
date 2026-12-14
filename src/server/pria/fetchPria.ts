// src/server/pria/fetchPria.ts — „Too PRIA andmed“: põllud (EPSG:3301 → WGS84), automaatne sidumine, klassifikaatorid,
// olemasolevate PRIA tegevuste sidumine kannetega. Vasteta tegevused → PriaYearState.priaOnly (Teris neid ei kustuta).
import { prisma, requireTenantId, tenantTransaction } from '../db.ts';
import type { PriaTransport } from './transport.ts';
import type { PriaActivityDto, PriaUser } from './types.ts';
import { MockPriaTransport } from './mockTransport.ts';
import { lestToWgs, priaGeometry } from './geometry.ts';
import { refreshClassifiersFromPria, loadClassifierIndex, CLASSIFIERS_EMPTY_ERROR } from './classifiers.ts';
import { loadEntryContexts } from './context.ts';
import { buildActivity, type BuildLine, type PriaPayload } from './buildActivity.ts';
import { matchFields } from './fieldMatch.ts';
import { matchActivities, PRODUCT_ACTIVITIES } from './activityMatch.ts';
import { activityHash } from './hash.ts';
import { tallinnMs, dayOfMs } from './time.ts';

export type PriaOnlyActivity = { exchangeId: string; fieldExchangeId: string; fieldNo: string | null; tegevus: string; tegevusName: string | null; date: string; pindala: number };
export type FetchSummary = { fields: number; autoLinked: number; unlinkedRemoved: number; needsLink: number; activitiesLinked: number; priaOnly: number; phosphorusFilled: number };

export type FetchDeps = {
  refreshClassifiers: (t: PriaTransport, u: PriaUser, now: Date) => Promise<number>;
  recordClassifierError: (message: string, now: Date) => Promise<void>;
};
const defaultDeps: FetchDeps = {
  refreshClassifiers: refreshClassifiersFromPria,
  recordClassifierError: async (lastError, now) => { await prisma.priaRegistrySync.upsert({ where: { source: 'CLASSIFIERS' }, update: { lastAttemptAt: now, lastError }, create: { source: 'CLASSIFIERS', lastAttemptAt: now, lastError } }); }
};

export async function fetchPriaData(o: { year: number; user: PriaUser; userName: string; clientId: number; transport: PriaTransport; deps?: Partial<FetchDeps> }): Promise<FetchSummary> {
  const { year, transport } = o;
  const deps = { ...defaultDeps, ...o.deps };
  const now = new Date();
  const tenantId = requireTenantId();

  // 1. Kõik PRIA päringud enne andmebaasi kirjutamist: ebaõnnestunud toomine ei jäta poolikut seisu
  const dtos = await transport.fields(o.user, o.clientId, year);
  const pria = await transport.activities(o.user, o.clientId, year);
  const wgs = !(transport instanceof MockPriaTransport && transport.geomIsWgs84);
  const geoms = new Map(dtos.map((d) => [d.andmevahetuseId, (wgs ? lestToWgs(priaGeometry(d.geom)) : priaGeometry(d.geom)) as object]));

  // 2. Klassifikaatorid (≤ 1× ööpäevas); viga ei tohi põldude ja tegevuste toomist ebaõnnestada
  try { await deps.refreshClassifiers(transport, o.user, now); } catch (e) {
    if (!(e instanceof Error && e.message === CLASSIFIERS_EMPTY_ERROR)) await deps.recordClassifierError(e instanceof Error ? e.message : String(e), now); // tühja vastuse vea salvestab refresh ise
  }
  const cls = await loadClassifierIndex();
  const contexts = (await loadEntryContexts(year)).filter((c) => !c.priaExcluded);

  // 3. Kõik kirjutamised ühes tehingus
  return tenantTransaction(async (tx) => {
    const keep = new Set(dtos.map((d) => d.andmevahetuseId));
    for (const d of dtos) {
      const data = { fieldNo: d.poldNr, blockId: d.massiivXyId, areaHa: d.poldPindala, cropCode: d.pollukultuur, geometry: geoms.get(d.andmevahetuseId)!, raw: d as unknown as object, fetchedAt: now };
      await tx.priaField.upsert({ where: { tenantId_year_exchangeId: { tenantId, year, exchangeId: d.andmevahetuseId } }, update: data, create: { year, exchangeId: d.andmevahetuseId, ...data } });
    }
    const gone = await tx.priaField.findMany({ where: { year, exchangeId: { notIn: [...keep] } }, select: { id: true } });
    const goneIds = gone.map((g) => g.id);
    const unlinked = await tx.fieldSeason.updateMany({ where: { priaFieldId: { in: goneIds } }, data: { priaFieldId: null, priaLinkMode: null } });
    await tx.priaField.deleteMany({ where: { id: { in: goneIds } } });

    // Automaatne sidumine
    const priaFields = await tx.priaField.findMany({ where: { year } });
    const seasons = await tx.fieldSeason.findMany({ where: { year }, include: { field: { select: { fieldCode: true } } } });
    const { auto } = matchFields(
      seasons.map((s) => ({ seasonId: s.id, fieldCode: s.field.fieldCode, num: s.num, geometry: s.geometry, priaFieldId: s.priaFieldId, priaLinkMode: s.priaLinkMode })),
      priaFields.map((p) => ({ id: p.id, blockId: p.blockId, fieldNo: p.fieldNo, geometry: p.geometry }))
    );
    for (const a of auto) await tx.fieldSeason.update({ where: { id: a.seasonId }, data: { priaFieldId: a.priaFieldId, priaLinkMode: 'AUTO' } });
    // Automaatne seos, mis uue sobitamise järel enam ei kehti, eemaldatakse (kinnitatud ja käsitsi seoseid ei puututa)
    const autoSeasons = new Set(auto.map((a) => a.seasonId));
    const stale = seasons.filter((s) => s.priaLinkMode === 'AUTO' && !autoSeasons.has(s.id)).map((s) => s.id);
    if (stale.length) await tx.fieldSeason.updateMany({ where: { id: { in: stale }, priaLinkMode: 'AUTO' }, data: { priaFieldId: null, priaLinkMode: null } });
    const needsLink = await tx.fieldSeason.count({ where: { year, priaFieldId: null } });

    // Olemasolevad PRIA tegevused. Kontekstid on laetud enne tehingut: PRIA põld tuleb lõplikest seostest.
    const finalLink = new Map(seasons.map((s) => [s.id, s.priaFieldId] as const));
    for (const id of stale) finalLink.set(id, null);
    for (const a of auto) finalLink.set(a.seasonId, a.priaFieldId);
    for (const id of seasons.filter((s) => s.priaFieldId && goneIds.includes(s.priaFieldId)).map((s) => s.id)) if (!autoSeasons.has(id)) finalLink.set(id, null);
    const byId = new Map(priaFields.map((p) => [p.id, p]));
    const known = new Set((await tx.priaActivitySync.findMany({ where: { year }, select: { exchangeId: true } })).map((s) => s.exchangeId));
    const fresh = pria.filter((p) => !known.has(p.andmevahetuseId));
    const linkedParts = new Set((await tx.priaActivitySync.findMany({ where: { year, workEntryId: { not: null } }, select: { workEntryId: true, partNo: true } })).map((s) => `${s.workEntryId}:${s.partNo}`));
    const candidates = contexts.flatMap((c) => {
      const pf = byId.get(finalLink.get(c.seasonId) ?? '');
      const input = { ...c.input, priaField: pf ? { exchangeId: pf.exchangeId, areaHa: pf.areaHa } : null };
      const built = buildActivity(input, cls);
      const parts: PriaPayload[] = 'parts' in built ? built.parts : fallbackPart(input.priaField?.exchangeId, cls.code('TEGEVUS', input.activityName), c.date, input.lines);
      return parts.map((part, partNo) => ({ entryId: c.entryId, partNo, part, date: c.date })).filter((x) => !linkedParts.has(`${x.entryId}:${x.partNo}`));
    });
    const { matches, unmatched } = matchActivities(candidates, fresh);
    for (const m of matches) {
      await tx.priaActivitySync.create({ data: {
        workEntryId: m.entryId, partNo: m.partNo, exchangeId: m.activity.andmevahetuseId, year, priaFieldExchangeId: m.activity.poldAndmevahetuseId,
        status: 'SENT', sentPayload: m.activity as unknown as object, sentHash: activityHash(m.activity), sentAt: now, lastResponse: m.activity as unknown as object
      } });
    }
    // Väetamise „suur fosfori kogus“ PRIA-st, kui Terises märkimata (PRIA väljavõtte import seda ei loe)
    const priaById = new Map(pria.map((p) => [p.andmevahetuseId, p]));
    const links = (await tx.priaActivitySync.findMany({ where: { year, workEntryId: { not: null } }, select: { workEntryId: true, exchangeId: true } }))
      .flatMap((l) => { const activity = priaById.get(l.exchangeId); return activity && l.workEntryId ? [{ workEntryId: l.workEntryId, activity }] : []; });
    let phosphorusFilled = 0;
    for (const [id, p] of priaPhosphorus(links)) {
      const r = await tx.workEntry.updateMany({ where: { id, priaHighPhosphorus: null }, data: {
        priaHighPhosphorus: p.high, ...(p.high ? { priaPhosphorusContent: p.content, priaSoilSampleYear: p.year } : {}) } });
      phosphorusFilled += r.count;
    }
    const fieldNo = new Map(priaFields.map((p) => [p.exchangeId, p.fieldNo]));
    const priaOnly = unmatched.map((p: PriaActivityDto) => ({
      exchangeId: p.andmevahetuseId, fieldExchangeId: p.poldAndmevahetuseId, fieldNo: fieldNo.get(p.poldAndmevahetuseId) ?? null,
      tegevus: p.tegevus, tegevusName: cls.name('TEGEVUS', p.tegevus), date: dayOfMs(p.algus), pindala: p.pindala
    }));
    await tx.priaYearState.upsert({
      where: { tenantId_year: { tenantId, year } },
      update: { fetchedAt: now, fetchedBy: o.userName, priaOnly },
      create: { year, fetchedAt: now, fetchedBy: o.userName, priaOnly }
    });
    return { fields: dtos.length, autoLinked: auto.length, unlinkedRemoved: unlinked.count + stale.length, needsLink, activitiesLinked: matches.length, priaOnly: priaOnly.length, phosphorusFilled };
  }, { timeout: 60_000 });
}

/** Takistusega kande sidumiskandidaat: põld, tegevus, kuupäev ja tootega tüübil toote võti (registrinumber või nimi), nii et
 *  activityMatch võrdleb tooteid samamoodi nagu täielikul kandel. Osad nagu buildActivity's: väetis ja lubi materjali kaupa. */
export function fallbackPart(fieldExchangeId: string | undefined, tegevus: string | null, date: string, lines: BuildLine[] = []): PriaPayload[] {
  if (!fieldExchangeId || !tegevus) return [];
  const common = { poldAndmevahetuseId: fieldExchangeId, tegevus, pindala: 0, algus: tallinnMs(date, 0, 0), lopp: tallinnMs(date, 23, 59) };
  if (!PRODUCT_ACTIVITIES.has(tegevus)) return [common];
  const mats = lines.filter((l) => l.kind === 'MATERIAL');
  const name = (l: BuildLine) => l.article?.name ?? l.label;
  const mat = (l: BuildLine, regNo: string | null | undefined) => (regNo ? { klfId: regNo } : { tooteNimi: name(l) });
  const extras = (type: string, item: Record<string, unknown>) => ({ ...common, lisaomadused: { [type]: item } as PriaPayload['lisaomadused'] });
  switch (tegevus) {
    case 'VAETAMINE': return mats.map((l) => extras('vaetamine', { materjalid: [mat(l, l.article?.fertilizerRegNo)] }));
    case 'LUPJAMINE': return mats.map((l) => extras('lupjamine', { materjalid: [mat(l, l.article?.fertilizerRegNo)] }));
    case 'TAIMEKAITSEVAHENDI_KASUTAMINE': return mats.length ? [extras('taimekaitsevahendiKasutamine', { materjalid: mats.map((l) => mat(l, l.article?.plantProtectionRegNo)) })] : [];
    case 'KULVAMINE': return mats.length ? [extras('kulvamine', { sordid: mats.map((l) => (l.article?.variety?.srid ? { klfSortId: l.article.variety.srid } : { sordiNimi: l.article?.variety?.name ?? name(l) })) })] : [];
    default: return [];
  }
}

type FertExtras = { suurFosforiKogus?: boolean | null; fosforiSisaldus?: number | null; mullaprooviAasta?: number | null };
/** PRIA väetamise fosforiandmed seotud tegevustest: kanne → { suur kogus, sisaldus, proovi aasta }. Mitmest osast võidab „jah“. */
export function priaPhosphorus(links: { workEntryId: string; activity: PriaActivityDto }[]) {
  const out = new Map<string, { high: boolean; content: number | null; year: number | null }>();
  for (const { workEntryId, activity } of links) {
    if (activity.tegevus !== 'VAETAMINE') continue;
    const v = activity.lisaomadused?.vaetamine as FertExtras | FertExtras[] | undefined;
    const x = Array.isArray(v) ? v[0] : v;
    if (typeof x?.suurFosforiKogus !== 'boolean') continue;
    const prev = out.get(workEntryId);
    if (prev?.high) continue;
    out.set(workEntryId, { high: x.suurFosforiKogus, content: x.fosforiSisaldus ?? null, year: x.mullaprooviAasta ?? null });
  }
  return out;
}
