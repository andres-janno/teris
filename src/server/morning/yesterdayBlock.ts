// src/server/morning/yesterdayBlock.ts — „Eile tehtud“: kanded + sõidud sõiduki kaupa + kontrollid (ainult TELEMETRY mooduliga). Ettevõtte kontekstis.
import { prisma } from '../db.ts';
import { loadAssignmentResolver } from '../tripAssignments.ts';
import type { YesterdayBlock, YesterdayCheck, YesterdayEntryRow, YesterdayTripRow } from '../../types/morning.ts';
import { dayStartMs, dayEndMs, fmtDate } from './days.ts';

export const MAX_CHECKS = 10;
const round1 = (n: number) => Math.round(n * 10) / 10;
const round2 = (n: number) => Math.round(n * 100) / 100;

export interface EntryFact { workId: string; fieldId: number; fieldSeasonId: number; workTypeName: string; fieldName: string; year: number; date: string; areaHa: number | null; materials: string[] }

// Üks rida põllu hooaja ja tegevuse kohta kogu vahemikus: pind summeeritud, materjalid ilma kordusteta, workId viimasest kandest
export function groupEntryRows(facts: EntryFact[]): YesterdayEntryRow[] {
  const groups = new Map<string, EntryFact[]>();
  for (const f of facts) {
    const k = `${f.fieldSeasonId}|${f.workTypeName}`;
    groups.set(k, [...(groups.get(k) ?? []), f]);
  }
  return [...groups.values()].map((g) => {
    const latest = [...g].sort((a, b) => a.date.localeCompare(b.date)).at(-1)!;
    const withArea = g.filter((x) => x.areaHa !== null);
    return {
      workId: latest.workId, year: latest.year, fieldId: latest.fieldId, fieldName: latest.fieldName, workName: latest.workTypeName,
      areaHa: withArea.length ? round2(withArea.reduce((s, x) => s + x.areaHa!, 0)) : null,
      materials: [...new Set(g.flatMap((x) => x.materials))]
    };
  });
}

// Järjekord: GAP, ENTRY_NO_TRIP, TRIP_NO_ENTRY; piir lõikab lõpust, nii et ükski liik ei kao tervikuna
export function orderAndCapChecks(checks: YesterdayCheck[]): { checks: YesterdayCheck[]; hiddenChecks: number } {
  const rank = { GAP: 0, ENTRY_NO_TRIP: 1, TRIP_NO_ENTRY: 2 } as const;
  const sorted = [...checks].sort((a, b) => rank[a.kind] - rank[b.kind]);
  return { checks: sorted.slice(0, MAX_CHECKS), hiddenChecks: Math.max(0, sorted.length - MAX_CHECKS) };
}

export async function buildYesterdayBlock(range: { from: string; to: string }, o: { telemetry: boolean }): Promise<YesterdayBlock> {
  const entries = await prisma.workEntry.findMany({
    where: { date: { gte: new Date(`${range.from}T00:00:00Z`), lte: new Date(`${range.to}T00:00:00Z`) } },
    select: {
      id: true, date: true, areaHa: true, vehicleId: true, tripId: true,
      fieldWork: { select: { id: true, workType: { select: { name: true } }, fieldSeason: { select: { id: true, year: true, field: { select: { id: true, name: true } } } } } },
      lines: { where: { kind: 'MATERIAL' }, select: { label: true, article: { select: { name: true } } } }
    },
    orderBy: [{ date: 'asc' }]
  });
  const entryRows = groupEntryRows(entries.map((e) => ({
    workId: e.fieldWork.id, fieldId: e.fieldWork.fieldSeason.field.id, fieldSeasonId: e.fieldWork.fieldSeason.id, workTypeName: e.fieldWork.workType.name,
    year: e.fieldWork.fieldSeason.year, fieldName: e.fieldWork.fieldSeason.field.name, date: e.date.toISOString().slice(0, 10),
    areaHa: e.areaHa === null ? null : Number(e.areaHa), materials: e.lines.map((m) => m.article?.name ?? m.label).filter((n): n is string => !!n)
  })));
  const base: YesterdayBlock = { from: range.from, to: range.to, entries: entryRows, trips: null, checks: [], hiddenChecks: 0 };
  if (!o.telemetry) return base;

  const trips = await prisma.vehicleTrip.findMany({
    where: { deletedAt: null, startedAt: { gte: new Date(dayStartMs(range.from)), lt: new Date(dayEndMs(range.to)) } },
    select: { id: true, deviceId: true, startedAt: true, distanceKm: true, movingMinutes: true, idleMinutes: true, fuelLiters: true, areaHa: true, fields: { select: { fieldSeasonId: true, fieldSeason: { select: { field: { select: { id: true, name: true } } } } } }, gapBefore: { select: { reviewedAt: true } } }
  });
  const resolve = await loadAssignmentResolver([...new Set(trips.map((t) => t.deviceId))]);
  const byVehicle = new Map<string, YesterdayTripRow & { _ha: number; _fuel: number; _hasHa: boolean; _hasFuel: boolean }>();
  for (const t of trips) {
    const name = resolve(t.deviceId, t.startedAt).vehicleName ?? 'Seade ilma sõidukita';
    const r = byVehicle.get(name) ?? { vehicle: name, trips: 0, km: 0, hours: 0, fieldHa: null, fuelL: null, _ha: 0, _fuel: 0, _hasHa: false, _hasFuel: false };
    r.trips++; r.km += Number(t.distanceKm ?? 0); r.hours += (Number(t.movingMinutes ?? 0) + Number(t.idleMinutes ?? 0)) / 60;
    if (t.areaHa !== null) { r._ha += Number(t.areaHa); r._hasHa = true; }
    if (t.fuelLiters !== null) { r._fuel += Number(t.fuelLiters); r._hasFuel = true; }
    byVehicle.set(name, r);
  }
  base.trips = [...byVehicle.values()].map((r) => ({ vehicle: r.vehicle, trips: r.trips, km: round1(r.km), hours: round1(r.hours), fieldHa: r._hasHa ? round1(r._ha) : null, fuelL: r._hasFuel ? round1(r._fuel) : null })).sort((a, b) => b.hours - a.hours);

  const checks: YesterdayCheck[] = [];
  // sõit põllul ilma kandeta: sõiduväljal pole sama hooaja kannet, mis oleks sõiduga seotud (tripsApi reegel)
  const linked = new Set(entries.filter((e) => e.tripId).map((e) => `${e.tripId}|${e.fieldWork.fieldSeason.id}`));
  const noEntry = new Map<number, { name: string; tripIds: Set<string> }>();
  for (const t of trips) for (const f of t.fields) {
    if (linked.has(`${t.id}|${f.fieldSeasonId}`)) continue;
    const g = noEntry.get(f.fieldSeason.field.id) ?? { name: f.fieldSeason.field.name, tripIds: new Set<string>() };
    g.tripIds.add(t.id);
    noEntry.set(f.fieldSeason.field.id, g);
  }
  for (const g of noEntry.values()) {
    const n = g.tripIds.size;
    checks.push({ kind: 'TRIP_NO_ENTRY', text: n === 1 ? `Sõit põllul ${g.name} ilma tööta` : `Põllul ${g.name} ${n} sõitu ilma tööta`, link: { kind: 'fleet' } });
  }
  // kanne ilma sõiduta: kandel on sõiduk, sõitu pole seotud ja sõiduki seadmel puudub sõit sel päeval
  const vehicleIds = [...new Set(entries.filter((e) => e.vehicleId && !e.tripId).map((e) => e.vehicleId!))];
  if (vehicleIds.length) {
    const assigns = await prisma.deviceAssignment.findMany({ where: { vehicleId: { in: vehicleIds } }, select: { vehicleId: true, deviceId: true, startedAt: true, endedAt: true } });
    for (const e of entries.filter((x) => x.vehicleId && !x.tripId)) {
      const day = e.date.toISOString().slice(0, 10);
      const s = dayStartMs(day), end = dayEndMs(day);
      const devs = assigns.filter((a) => a.vehicleId === e.vehicleId && a.startedAt.getTime() < end && (!a.endedAt || a.endedAt.getTime() >= s)).map((a) => a.deviceId);
      if (!devs.length) continue;
      const hasTrip = trips.some((tr) => devs.includes(tr.deviceId) && tr.startedAt.getTime() >= s && tr.startedAt.getTime() < end);
      if (!hasTrip) checks.push({ kind: 'ENTRY_NO_TRIP', text: `${e.fieldWork.fieldSeason.field.name}, ${e.fieldWork.workType.name} (${fmtDate(day)}): kandel on sõiduk, aga sõitu ei leitud`, link: { kind: 'work', workId: e.fieldWork.id, year: e.fieldWork.fieldSeason.year } });
    }
  }
  const gaps = trips.filter((t) => t.gapBefore && !t.gapBefore.reviewedAt).length;
  if (gaps) checks.push({ kind: 'GAP', text: gaps === 1 ? '1 jälgimata töö ülevaatamata' : `${gaps} jälgimata tööd ülevaatamata`, link: { kind: 'fleet' } });
  const capped = orderAndCapChecks(checks);
  base.checks = capped.checks;
  base.hiddenChecks = capped.hiddenChecks;
  return base;
}
