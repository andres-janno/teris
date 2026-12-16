// src/server/morning/yesterdayBlock.ts — „Eile tehtud“: kanded + sõidud sõiduki kaupa + kontrollid (ainult TELEMETRY mooduliga). Ettevõtte kontekstis.
import { prisma } from '../db.ts';
import { loadAssignmentResolver } from '../tripAssignments.ts';
import type { YesterdayBlock, YesterdayCheck, YesterdayEntryRow, YesterdayTripRow } from '../../types/morning.ts';
import { dayStartMs, dayEndMs, fmtDate } from './days.ts';

export const MAX_CHECKS = 10;
const round1 = (n: number) => Math.round(n * 10) / 10;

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
  const entryRows: YesterdayEntryRow[] = entries.map((e) => ({
    workId: e.fieldWork.id, year: e.fieldWork.fieldSeason.year, fieldName: e.fieldWork.fieldSeason.field.name, workName: e.fieldWork.workType.name,
    areaHa: e.areaHa === null ? null : Number(e.areaHa), materials: [...new Set(e.lines.map((m) => m.article?.name ?? m.label).filter((n): n is string => !!n))]
  }));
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
  for (const t of trips) for (const f of t.fields) {
    if (!linked.has(`${t.id}|${f.fieldSeasonId}`)) checks.push({ kind: 'TRIP_NO_ENTRY', text: `Sõit põllul ${f.fieldSeason.field.name} ilma tööta`, link: { kind: 'fleet' } });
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
  base.checks = checks.slice(0, MAX_CHECKS);
  base.hiddenChecks = Math.max(0, checks.length - MAX_CHECKS);
  return base;
}
