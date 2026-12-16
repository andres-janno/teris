import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { prisma, runAsTenant } from '../db';
import { createTestTenant, type TestTenant } from '../mcp/testTenant';
import { buildYesterdayBlock } from './yesterdayBlock';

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
});
