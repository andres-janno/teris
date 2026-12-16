import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { prisma, runAsTenant } from '../db';
import { createTestTenant, type TestTenant } from '../mcp/testTenant';
import { buildYesterdayBlock, groupEntryRows, orderAndCapChecks, MAX_CHECKS } from './yesterdayBlock';
import type { YesterdayCheck } from '../../types/morning';

const RANGE = { from: '2026-05-10', to: '2026-05-10' };

describe('buildYesterdayBlock (live-andmebaas)', () => {
  let t: TestTenant; let deviceId: string;
  const as = <T>(fn: () => Promise<T>) => runAsTenant(t.tenantId, async () => await fn(), 'morning-test');
  beforeAll(async () => {
    t = await createTestTenant('yest', { modules: ['TELEMETRY'] });
    const d = await as(() => prisma.telemetryDevice.create({ data: { model: 'Test-GPS', imei: `yest-${Date.now()}` } }));
    deviceId = d.id;
    await as(() => prisma.deviceAssignment.create({ data: { deviceId, vehicleId: t.ids.vehicleId, startedAt: new Date('2026-01-01T00:00:00Z') } }));
  });
  afterAll(async () => {
    await runAsTenant(t.tenantId, async () => {
      await prisma.vehicleTripGap.deleteMany({});
      await prisma.vehicleTripField.deleteMany({});
      await prisma.vehicleTrip.deleteMany({});
      await prisma.deviceAssignment.deleteMany({});
      await prisma.telemetryDevice.deleteMany({});
    }, 'morning-test').catch(() => {});
    await t?.cleanup();
  });

  it('ilma telemeetriamoodulita: tööd on, sõidud ja kontrollid puuduvad (trips = null)', async () => {
    const b = await as(() => buildYesterdayBlock(RANGE, { telemetry: false }));
    expect(b.trips).toBeNull();
    expect(b.checks).toEqual([]);
    expect(b.entries).toHaveLength(1);
    expect(b.entries[0]).toMatchObject({ fieldName: 'Toosi', areaHa: 12.4 });
    expect(b.entries[0].fieldId).toEqual(expect.any(Number));
  });

  it('kanne sõidukiga, aga ilma sõiduta (sõiduk seotud seadmega) → kontrollirida „kanne ilma sõiduta“', async () => {
    const b = await as(() => buildYesterdayBlock(RANGE, { telemetry: true }));
    expect(b.checks.map((c) => c.kind)).toContain('ENTRY_NO_TRIP');
  });

  it('sõit põllul ilma kandeta ja ülevaatamata vahe → kontrollread; sõidud sõiduki kaupa tundide ja kilomeetritega', async () => {
    const trip = await as(() => prisma.vehicleTrip.create({ data: { deviceId, startedAt: new Date('2026-05-10T04:00:00Z'), endedAt: new Date('2026-05-10T08:00:00Z'), status: 'CLOSED', startLat: 58, startLng: 25, endLat: 58, endLng: 25, minLat: 58, minLng: 25, maxLat: 58, maxLng: 25, pointCount: 10, pauseCount: 0, pauseMinutes: 0, computedAt: new Date(), distanceKm: 31.5, movingMinutes: 200, idleMinutes: 40, fuelLiters: 48, areaHa: 6 } }));
    await as(() => prisma.vehicleTripField.create({ data: { tripId: trip.id, fieldSeasonId: t.ids.fieldSeasonId, arriveAt: new Date('2026-05-10T04:10:00Z'), leaveAt: new Date('2026-05-10T07:50:00Z'), areaHa: 6, activeMinutes: 180, computedAt: new Date() } }));
    await as(() => prisma.vehicleTripGap.create({ data: { deviceId, nextTripId: trip.id, startedAt: new Date('2026-05-10T03:00:00Z'), endedAt: new Date('2026-05-10T03:50:00Z'), computedAt: new Date() } }));
    const b = await as(() => buildYesterdayBlock(RANGE, { telemetry: true }));
    expect(b.trips).toEqual([{ vehicle: 'Valtra T1', trips: 1, km: 31.5, hours: 4, fieldHa: 6, fuelL: 48 }]);
    const kinds = b.checks.map((c) => c.kind);
    expect(kinds).toContain('TRIP_NO_ENTRY');
    expect(kinds).toContain('GAP');
    expect(kinds).not.toContain('ENTRY_NO_TRIP'); // sõidul on nüüd sama sõiduki sõit samal päeval
  });

  it('mitmepäevane vahemik: sama põld ja tegevus kokku üheks reaks (pind summeeritud), muu tegevus eraldi', async () => {
    const fw = await as(() => prisma.fieldWork.findFirstOrThrow({ select: { id: true, workTypeId: true, fieldSeasonId: true } }));
    const wt2 = await as(() => prisma.workType.create({ data: { name: 'Kündmine', shortName: 'Kündmine', phase: 'CARE', usesMaterials: false } }));
    const fw2 = await as(() => prisma.fieldWork.create({ data: { fieldSeasonId: fw.fieldSeasonId, workTypeId: wt2.id, phase: 'CARE', status: 'DONE' } }));
    await as(() => prisma.workEntry.create({ data: { fieldWorkId: fw.id, date: new Date('2026-05-11T00:00:00Z'), areaHa: 0.1 } }));
    await as(() => prisma.workEntry.create({ data: { fieldWorkId: fw.id, date: new Date('2026-05-12T00:00:00Z'), areaHa: 0.2 } }));
    await as(() => prisma.workEntry.create({ data: { fieldWorkId: fw2.id, date: new Date('2026-05-11T00:00:00Z'), areaHa: 3 } }));
    const b = await as(() => buildYesterdayBlock({ from: '2026-05-10', to: '2026-05-12' }, { telemetry: false }));
    expect(b.entries).toHaveLength(2);
    const main = b.entries.find((e) => e.workName === 'Mineraalväetise kasutamine')!;
    expect(main.areaHa).toBe(12.7); // 12,4 + 0,1 + 0,2 ilma ujukomamürata
    expect(main.materials).toEqual(['Ammooniumnitraat']);
    expect(b.entries.find((e) => e.workName === 'Kündmine')!.areaHa).toBe(3);
    await as(() => prisma.workEntry.deleteMany({ where: { fieldWorkId: { in: [fw.id, fw2.id] }, date: { gt: new Date('2026-05-10T00:00:00Z') } } }));
    await as(() => prisma.fieldWork.delete({ where: { id: fw2.id } }));
    await as(() => prisma.workType.delete({ where: { id: wt2.id } }));
  });
});

describe('groupEntryRows', () => {
  const e = (o: object) => ({ workId: 'w1', fieldId: 7, fieldSeasonId: 1, workTypeName: 'A', fieldName: 'P', year: 2026, date: '2026-05-10', areaHa: 1 as number | null, materials: [] as string[], ...o });
  it('pind on null ainult siis, kui kõik on null; materjalid ilma kordusteta; workId viimasest kandest', () => {
    const r = groupEntryRows([e({ areaHa: null, materials: ['x'] }), e({ workId: 'w2', date: '2026-05-11', areaHa: null, materials: ['x', 'y'] })]);
    expect(r).toEqual([{ workId: 'w2', year: 2026, fieldId: 7, fieldName: 'P', workName: 'A', areaHa: null, materials: ['x', 'y'] }]);
    expect(groupEntryRows([e({ areaHa: null }), e({ areaHa: 2 })])[0].areaHa).toBe(2);
  });
});

describe('orderAndCapChecks', () => {
  const c = (kind: YesterdayCheck['kind'], i: number): YesterdayCheck => ({ kind, text: `${kind}${i}`, link: null });
  it('GAP ees, siis ENTRY_NO_TRIP, siis TRIP_NO_ENTRY; piir ei peida tervet liiki', () => {
    const input = [...Array.from({ length: 12 }, (_, i) => c('TRIP_NO_ENTRY', i)), c('ENTRY_NO_TRIP', 0), c('GAP', 0)];
    const r = orderAndCapChecks(input);
    expect(r.checks).toHaveLength(MAX_CHECKS);
    expect(r.checks[0].kind).toBe('GAP');
    expect(r.checks[1].kind).toBe('ENTRY_NO_TRIP');
    expect(r.checks[2].kind).toBe('TRIP_NO_ENTRY');
    expect(r.hiddenChecks).toBe(4);
    expect(orderAndCapChecks([c('GAP', 0)])).toEqual({ checks: [c('GAP', 0)], hiddenChecks: 0 });
  });
});
