// src/server/pria/overview.ts — PRIA koondvaate read: iga PRIA tegevusega kanne + kustutatud kannete PRIA-sse jäänud osad.
import { prisma } from '../db.ts';
import { loadEntryContexts } from './context.ts';
import { loadClassifierIndex } from './classifiers.ts';
import { buildActivity, type Blocker } from './buildActivity.ts';
import { entryStatus, maybeInPria, type EntryStatus, type SyncRow } from './plan.ts';
import { activityHash } from './hash.ts';
import { dayOf, dayOfMs } from './time.ts';
import type { PriaActivityDto } from './types.ts';
import type { PriaOnlyActivity } from './fetchPria.ts';

export type OverviewRow = { key: string; entryId: string | null; fieldWorkId: string | null; syncIds: string[]; seasonId: number | null; fieldName: string; workName: string; date: string; areaHa: number | null; parts: number; status: EntryStatus; blockers: Blocker[]; errors: string[]; sentAt: string | null; adjusted: boolean };
const errorsOf = (rows: SyncRow[]) => rows.filter((s) => s.status === 'ERROR').flatMap((s) => ((s.lastErrors as { kirjeldus?: string }[] | null) ?? []).map((e) => e.kirjeldus ?? ''));
/** PRIA salvestas saadetust erineva sisu (juhend: võrdle sisendit ja väljundit) — info, mitte viga. */
const adjustedBy = (rows: { status: string; sentHash: string | null; lastResponse: unknown }[]) =>
  rows.some((s) => s.status === 'SENT' && s.lastResponse != null && s.sentHash !== null && activityHash(s.lastResponse as PriaActivityDto) !== s.sentHash);
const lastSent = (rows: { sentAt: Date | null }[]) => rows.map((r) => r.sentAt).filter((d): d is Date => !!d).sort((a, b) => a.getTime() - b.getTime()).at(-1)?.toISOString() ?? null;

export async function buildOverview(year: number) {
  const [ctxs, cls, syncs, state, needsLink] = await Promise.all([
    loadEntryContexts(year), loadClassifierIndex(),
    prisma.priaActivitySync.findMany({ where: { OR: [{ year }, { workEntry: { fieldWork: { fieldSeason: { year } } } }] } }),
    prisma.priaYearState.findFirst({ where: { year } }),
    prisma.fieldSeason.count({ where: { year, priaFieldId: null } })
  ]);
  const rows: OverviewRow[] = ctxs.map((c) => {
    const own = syncs.filter((s) => s.workEntryId === c.entryId) as (SyncRow & { sentAt: Date | null; lastResponse: unknown })[];
    const built = buildActivity(c.input, cls);
    return {
      key: c.entryId, entryId: c.entryId, fieldWorkId: c.fieldWorkId, syncIds: own.map((s) => s.id), seasonId: c.seasonId, fieldName: c.fieldName, workName: c.workName, date: c.date,
      areaHa: c.input.entry.areaHa ?? c.input.season.areaHa, parts: 'parts' in built ? built.parts.length : 0,
      status: entryStatus(built, c.priaExcluded, own), blockers: 'blockers' in built ? built.blockers : [], errors: errorsOf(own), sentAt: lastSent(own), adjusted: adjustedBy(own)
    };
  });
  const fieldNames = new Map((await prisma.priaField.findMany({ where: { year }, select: { exchangeId: true, fieldNo: true } })).map((f) => [f.exchangeId, f.fieldNo]));
  // Orvud: kanne, mille töötüüp pole enam PRIA töötüüp (loadEntryContexts jätab välja), aga PRIA-s võib tegevus alles olla → kustutamisel
  const seen = new Set(ctxs.map((c) => c.entryId));
  const orphanSyncs = syncs.filter((x) => x.workEntryId && !seen.has(x.workEntryId) && x.year === year && maybeInPria(x as SyncRow));
  const orphanIds = [...new Set(orphanSyncs.map((x) => x.workEntryId!))];
  if (orphanIds.length) {
    const entries = await prisma.workEntry.findMany({ where: { id: { in: orphanIds } }, select: { id: true, date: true, areaHa: true, fieldWorkId: true,
      fieldWork: { select: { workType: { select: { name: true } }, fieldSeason: { select: { id: true, areaHa: true, field: { select: { name: true } } } } } } } });
    for (const e of entries) {
      const own = orphanSyncs.filter((x) => x.workEntryId === e.id);
      const p = own.find((x) => x.sentPayload)?.sentPayload as { pindala?: number } | null | undefined;
      rows.push({ key: e.id, entryId: e.id, fieldWorkId: e.fieldWorkId, syncIds: own.map((s) => s.id), seasonId: e.fieldWork.fieldSeason.id, fieldName: e.fieldWork.fieldSeason.field.name,
        workName: e.fieldWork.workType.name, date: dayOf(e.date), areaHa: e.areaHa ?? e.fieldWork.fieldSeason.areaHa ?? p?.pindala ?? null,
        parts: own.length, status: 'PENDING_DELETE', blockers: [], errors: errorsOf(own as SyncRow[]), sentAt: lastSent(own), adjusted: false });
    }
  }
  for (const s of syncs.filter((x) => x.workEntryId === null && x.status === 'PENDING_DELETE')) {
    const p = s.sentPayload as { tegevus?: string; algus?: number; pindala?: number } | null;
    rows.push({ key: s.id, entryId: null, fieldWorkId: null, syncIds: [s.id], seasonId: null, fieldName: fieldNames.get(s.priaFieldExchangeId ?? '') ?? '–',
      workName: cls.name('TEGEVUS', p?.tegevus ?? '') ?? p?.tegevus ?? '–', date: p?.algus ? dayOfMs(p.algus) : '', areaHa: p?.pindala ?? null,
      parts: 1, status: 'PENDING_DELETE', blockers: [], errors: errorsOf([s as SyncRow]), sentAt: s.sentAt?.toISOString() ?? null, adjusted: false });
  }
  return { rows, fetchedAt: state?.fetchedAt.toISOString() ?? null, fetchedBy: state?.fetchedBy ?? null, needsLink, priaOnly: (state?.priaOnly ?? []) as unknown as PriaOnlyActivity[] };
}

/** Mitme kande PRIA olek korraga (töö kandekaardid). PRIA tegevuseta töötüübi kanded jäävad välja. */
export async function entriesPriaStatus(entryIds: string[]): Promise<Record<string, EntryStatus>> {
  if (!entryIds.length) return {};
  const entries = await prisma.workEntry.findMany({ where: { id: { in: entryIds } }, select: { fieldWork: { select: { fieldSeason: { select: { year: true } } } } } });
  const years = [...new Set(entries.map((e) => e.fieldWork.fieldSeason.year))];
  if (!years.length) return {};
  const [cls, syncs] = await Promise.all([loadClassifierIndex(), prisma.priaActivitySync.findMany({ where: { workEntryId: { in: entryIds } } })]);
  const out: Record<string, EntryStatus> = {};
  for (const year of years) {
    for (const c of await loadEntryContexts(year, entryIds)) {
      out[c.entryId] = entryStatus(buildActivity(c.input, cls), c.priaExcluded, syncs.filter((s) => s.workEntryId === c.entryId) as SyncRow[]);
    }
  }
  return out;
}

export async function entryPriaState(entryId: string) {
  const e = await prisma.workEntry.findUnique({ where: { id: entryId }, select: { fieldWork: { select: { fieldSeason: { select: { year: true } } } } } });
  if (!e) return null;
  const [c] = await loadEntryContexts(e.fieldWork.fieldSeason.year, [entryId]);
  if (!c) return null; // töötüübil pole PRIA tegevust
  const own = (await prisma.priaActivitySync.findMany({ where: { workEntryId: entryId } })) as (SyncRow & { sentAt: Date | null })[];
  const built = buildActivity(c.input, await loadClassifierIndex());
  return { status: entryStatus(built, c.priaExcluded, own), blockers: 'blockers' in built ? built.blockers : [], errors: errorsOf(own), sentAt: lastSent(own) };
}
