import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import { authDb, prisma, runAsTenant } from '../db';
import { createTestTenant, type TestTenant } from '../mcp/testTenant';
import { shouldRunNightly, refreshAllForecasts } from './forecastLoader';
import { resetForecastState, type ForecastDeps } from './forecast';
import { placeTestField, cleanupTestCell, TEST_CELL } from './morningTestData';

describe('shouldRunNightly (Tallinna aeg, 04:30–08:00, üks kord päevas)', () => {
  it('talv (UTC+2) ja suvi (UTC+3)', () => {
    expect(shouldRunNightly(new Date('2026-12-15T02:29:00Z'), null)).toBe(false); // 04:29
    expect(shouldRunNightly(new Date('2026-12-15T02:30:00Z'), null)).toBe(true);  // 04:30
    expect(shouldRunNightly(new Date('2026-12-15T05:59:00Z'), null)).toBe(true);  // 07:59
    expect(shouldRunNightly(new Date('2026-12-15T06:00:00Z'), null)).toBe(false); // 08:00
    expect(shouldRunNightly(new Date('2026-06-10T01:30:00Z'), null)).toBe(true);  // 04:30 EEST
    expect(shouldRunNightly(new Date('2026-06-10T01:29:00Z'), null)).toBe(false);
  });
  it('sama päeva teist korda ei käivitata', () => {
    expect(shouldRunNightly(new Date('2026-12-15T03:00:00Z'), '2026-12-15')).toBe(false);
    expect(shouldRunNightly(new Date('2026-12-15T03:00:00Z'), '2026-12-14')).toBe(true);
  });
});

describe('refreshAllForecasts', () => {
  let t: TestTenant;
  let calls = 0;
  const deps: ForecastDeps = {
    now: () => new Date('2026-05-11T02:00:00Z'),
    fetch: async () => { calls++; return new Response(JSON.stringify({ properties: { timeseries: [{ time: '2026-05-11T02:00:00Z', data: { instant: { details: { air_temperature: 9, relative_humidity: 80, wind_speed: 2 } }, next_1_hours: { details: { precipitation_amount: 0 } } } }] } }), { status: 200, headers: { Expires: 'Mon, 11 May 2026 02:30:00 GMT' } }); }
  };
  beforeAll(async () => { t = await createTestTenant('fcload'); await placeTestField(t); });
  afterAll(async () => { await cleanupTestCell(); await t?.cleanup(); });
  beforeEach(async () => { calls = 0; resetForecastState(); await cleanupTestCell(); });

  it('laeb ainult piiratud ettevõtte ruudud; teine käik enne Expires-it ei päri', async () => {
    const r = await refreshAllForecasts(deps, { tenantId: t.tenantId, pauseMs: 0 });
    expect(r).toEqual({ cells: 1, failed: 0 });
    expect(calls).toBe(1);
    expect((await prisma.weatherForecastCell.findUnique({ where: { lat_lon: TEST_CELL } }))!.hours).toHaveLength(1);
    await refreshAllForecasts(deps, { tenantId: t.tenantId, pauseMs: 0 });
    expect(calls).toBe(1);
  });
  it('aegunud litsentsiga ettevõtte ruute ei laeta', async () => {
    await authDb().tenantLicense.update({ where: { tenantId: t.tenantId }, data: { validUntil: new Date('2020-01-01') } });
    expect(await refreshAllForecasts(deps, { tenantId: t.tenantId, pauseMs: 0 })).toEqual({ cells: 0, failed: 0 });
    expect(calls).toBe(0);
    await authDb().tenantLicense.update({ where: { tenantId: t.tenantId }, data: { validUntil: new Date('2099-12-31') } });
  });
  it('ühe ruudu ootamatu viga ei katkesta teisi ruute', async () => {
    const other = { lat: 11.05, lon: 21.05 };
    const poly = { type: 'Polygon', coordinates: [[[21.069, 11.069], [21.071, 11.069], [21.071, 11.071], [21.069, 11.071], [21.069, 11.069]]] }; // ruut 11,05 / 21,05
    await runAsTenant(t.tenantId, async () => {
      const season = await prisma.season.findFirstOrThrow({ where: { year: 2026 } });
      const field = await prisma.field.findFirstOrThrow({ where: { name: 'Toosi alumine' } });
      await prisma.fieldSeason.create({ data: { fieldId: field.id, seasonId: season.id, year: 2026, areaHa: 5, crop: 'Talinisu', geometry: poly } });
    });
    try {
      await prisma.weatherForecastCell.deleteMany({ where: other });
      const spy = vi.spyOn(prisma.weatherForecastCell, 'findUnique').mockRejectedValueOnce(new Error('DB maas'));
      const err = vi.spyOn(console, 'error').mockImplementation(() => {});
      try {
        const r = await refreshAllForecasts(deps, { tenantId: t.tenantId, pauseMs: 0 });
        expect(r).toEqual({ cells: 2, failed: 1 }); // esimese ruudu viga loendati, käik ei visanud
        expect(calls).toBe(1);                      // teine ruut laeti ikkagi
      } finally { spy.mockRestore(); err.mockRestore(); }
    } finally {
      await prisma.weatherForecastCell.deleteMany({ where: other });
      await runAsTenant(t.tenantId, async () => { await prisma.fieldSeason.deleteMany({ where: { geometry: { equals: poly } } }); });
    }
  });
});
