import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import { prisma, runAsTenant } from '../db';
import { createTestTenant, type TestTenant } from '../mcp/testTenant';
import { seedPpp, cleanupPpp, type PppSeed } from '../ppp/pppTestData';
import { DEFAULT_SPRAY_RULES } from '../../types/morning';
import type { ForecastDeps } from './forecast';
import { buildWeatherBlock, NO_GEOMETRY, NO_SEASONS } from './weatherBlock';
import { saveSprayRules, resetSprayRules } from './sprayRules';
import { placeTestField, fakeHours, seedTestCell, cleanupTestCell } from './morningTestData';

const NOW = new Date('2026-05-11T04:00:00Z'); // 07:00 EEST
const noNet: ForecastDeps = { now: () => NOW, fetch: async () => { throw new Error('võrk maas'); } };
const MAY = '2026-05-10T21:00:00Z'; // 11.05 00:00 Tallinna aja järgi

describe('ilmaplokk', () => {
  let t: TestTenant; let bare: TestTenant;
  beforeAll(async () => { t = await createTestTenant('wxb'); bare = await createTestTenant('wxn'); await placeTestField(t); });
  afterAll(async () => { await cleanupTestCell(); await t?.cleanup(); await bare?.cleanup(); });
  afterEach(async () => { await cleanupTestCell(); await runAsTenant(t.tenantId, resetSprayRules); });
  const run = (tenant = t, today = '2026-05-11', now = NOW) => runAsTenant(tenant.tenantId, () => buildWeatherBlock({ today, now, deps: noNet }), 'morning-test');

  it('rahulik päev: aken praegusest tunnist 22:00-ni, homme 05:00–22:00; tolmeldajate aknaid ei küsita', async () => {
    await seedTestCell(fakeHours(MAY, 72));
    const b = await run();
    expect(b.available).toBe(true);
    if (!b.available) return;
    expect(b.selections).toHaveLength(1); // üks ruut: „Kõik põllud“ valikut pole
    expect(b.selections[0]).toMatchObject({ key: '11.00,21.00', label: 'Toosi', fieldNames: ['Toosi'] });
    const [today, tomorrow] = b.selections[0].days;
    expect(today.date).toBe('2026-05-11');
    expect(today.windows).toEqual([{ from: '07:00', to: '22:00' }]);
    expect(today.nightWindows).toBeNull();
    expect(tomorrow.windows).toEqual([{ from: '05:00', to: '22:00' }]);
    expect(b.stale).toBe(false);
  });

  it('akna puudumisel põhjus', async () => {
    await seedTestCell(fakeHours(MAY, 72, { windMs: 6 }));
    const b = await run();
    if (!b.available) throw new Error('prognoos puudub');
    expect(b.selections[0].days[0].windows).toEqual([]);
    expect(b.selections[0].days[0].noWindowReason).toBe('tuul üle 4 m/s kogu päeva');
  });

  it('ettevõtte reeglid mõjutavad akent', async () => {
    await seedTestCell(fakeHours(MAY, 72));
    await runAsTenant(t.tenantId, () => saveSprayRules({ ...DEFAULT_SPRAY_RULES, maxWindMs: 1 }));
    const b = await run();
    if (!b.available) throw new Error('prognoos puudub');
    expect(b.selections[0].days[0].noWindowReason).toBe('tuul üle 1 m/s kogu päeva');
  });

  it('prognoos puudub ja võrk maas → teade; ≤ 12 h vana prognoos + viga → stale', async () => {
    expect(await run()).toEqual({ available: false, message: 'Ilmaprognoosi ei õnnestunud laadida' });
    await cleanupTestCell();
    await seedTestCell(fakeHours(MAY, 72), { fetchedAt: new Date(NOW.getTime() - 2 * 3_600_000), expiresAt: new Date(NOW.getTime() - 3_600_000) });
    const b = await run();
    expect(b).toMatchObject({ available: true, stale: true });
    if (b.available) expect(b.asOf).toBe('2026-05-11T02:00:00.000Z');
  });

  it('üks ruut töötab, teine ebaõnnestub: kujuta põldude arv jääb samaks, ebaõnnestumine eraldi', async () => {
    await seedTestCell(fakeHours(MAY, 72));
    await runAsTenant(t.tenantId, async () => {
      const base = await prisma.fieldSeason.findFirstOrThrow({ where: { id: t.ids.fieldSeasonId } });
      const far = { type: 'Polygon', coordinates: [[[22.019, 12.019], [22.021, 12.019], [22.021, 12.021], [22.019, 12.021], [22.019, 12.019]]] };
      const f2 = await prisma.field.create({ data: { num: '91', name: 'Kaugpõld', fieldCode: 'T-91' } });
      await prisma.fieldSeason.create({ data: { fieldId: f2.id, seasonId: base.seasonId, year: 2026, areaHa: 1, crop: 'Talinisu', geometry: far } });
      const f3 = await prisma.field.create({ data: { num: '92', name: 'Kujutu', fieldCode: 'T-92' } });
      await prisma.fieldSeason.create({ data: { fieldId: f3.id, seasonId: base.seasonId, year: 2026, areaHa: 1, crop: 'Talinisu', geometry: {} } });
    });
    const b = await run();
    if (!b.available) throw new Error('prognoos puudub');
    expect(b.skippedFields).toBe(1);
    expect(b.failedFields).toBe(1);
    expect(b.selections).toHaveLength(1);
    expect(b.selections[0].fieldNames).toEqual(['Toosi']);
  });

  it('uus aasta (1. jaanuar 2027) ilma uute hooaegadeta: kasutatakse viimase aasta hooaegu, kuju ei puudu', async () => {
    await seedTestCell(fakeHours('2026-12-31T22:00:00Z', 72));
    const now = new Date('2027-01-01T06:00:00Z'); // 08:00 Tallinnas
    const b = await run(t, '2027-01-01', now);
    expect(b.available).toBe(true);
    if (b.available) expect(b.selections[0].fieldNames).toEqual(['Toosi']);
  });
  it('ettevõttel pole ühtegi hooaega → eraldi teade, mitte „kuju puudub“', async () => {
    const b = await run(t, '2025-01-01', new Date('2025-01-01T06:00:00Z'));
    expect(b).toEqual({ available: false, message: NO_SEASONS });
    expect(NO_SEASONS).not.toBe(NO_GEOMETRY);
  });

  it('põld ilma kujuta → ilmast väljas, teade', async () => {
    expect(await run(bare)).toEqual({ available: false, message: NO_GEOMETRY });
  });
});

describe('ilmaplokk: tolmeldajatele ohtliku toote plaan', () => {
  let t: TestTenant; let s: PppSeed;
  beforeAll(async () => { t = await createTestTenant('wxp'); s = await seedPpp(t); await placeTestField(t); });
  afterAll(async () => { await cleanupTestCell(); if (s) await cleanupPpp(s.regNo); await t?.cleanup(); });

  it('plaan 01.08 on 28.07-st lähima 7 päeva sees → täna ja homme öised aknad 22:00–05:00', async () => {
    await seedTestCell(fakeHours('2026-07-27T21:00:00Z', 72));
    const now = new Date('2026-07-28T04:00:00Z');
    const b = await runAsTenant(t.tenantId, () => buildWeatherBlock({ today: '2026-07-28', now, deps: { now: () => now, fetch: async () => { throw new Error('võrk maas'); } } }), 'morning-test');
    if (!b.available) throw new Error('prognoos puudub');
    expect(b.nightOnlyProducts).toHaveLength(1);
    expect(b.nightOnlyProducts[0]).toBeTruthy();
    expect(b.selections[0].days[0].nightWindows).toEqual([{ from: '22:00', to: '05:00' }]);
    expect(b.selections[0].days[1].nightWindows).toEqual([{ from: '22:00', to: '05:00' }]);
  });
  it('plaan on 7 päeva taga (täna 20.07) → öiseid aknaid ei küsita', async () => {
    await seedTestCell(fakeHours('2026-07-19T21:00:00Z', 72));
    const now = new Date('2026-07-20T04:00:00Z');
    const b = await runAsTenant(t.tenantId, () => buildWeatherBlock({ today: '2026-07-20', now, deps: { now: () => now, fetch: async () => { throw new Error('võrk maas'); } } }), 'morning-test');
    if (!b.available) throw new Error('prognoos puudub');
    expect(b.nightOnlyProducts).toEqual([]);
    expect(b.selections[0].days[0].nightWindows).toBeNull();
  });
});
