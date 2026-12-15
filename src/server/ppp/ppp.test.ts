import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { prisma, runAsTenant } from '../db';
import { createTestTenant, type TestTenant } from '../mcp/testTenant';
import { seedPpp, cleanupPpp, type PppSeed } from './pppTestData';
import { runPppCheck } from './check';
import { checkPppForSeasons, pppMessagesForEntry, pppMessagesForWork } from './batch';

const codes = (r: { messages: { severity: string; code: string }[] }) => r.messages.filter((m) => m.code !== 'REGISTRY_STALE').map((m) => `${m.severity}:${m.code}`);

describe('taimekaitse kontroll (andmebaasiga)', () => {
  let t: TestTenant; let s: PppSeed; let other: TestTenant;
  beforeAll(async () => { t = await createTestTenant('ppp'); s = await seedPpp(t); other = await createTestTenant('pppx'); });
  afterAll(async () => { if (s) await cleanupPpp(s.regNo); await t?.cleanup(); await other?.cleanup(); });

  const run = (tenant: TestTenant, body: unknown) => runAsTenant(tenant.tenantId, () => runPppCheck(body), 'ppp-test');

  it('salvestatud kanne E1: ainult puhvri hoiatus (kellaaeg 23:00 on lubatud)', async () => {
    const r = await run(t, { mode: 'entry', fieldSeasonId: s.seasonId, fieldWorkId: s.w1, entryId: s.e1, date: '2026-06-10', startTime: '23:00', endTime: '23:30', areaHa: 10, lines: [{ articleId: s.articleId, quantity: 3 }] });
    expect(codes(r)).toEqual(['warning:WATER_BUFFER']);
  });

  it('salvestatud kanne E2: norm, kordade arv, vahe, ooteaeg, tolmeldajad', async () => {
    const r = await run(t, { mode: 'entry', fieldSeasonId: s.seasonId, fieldWorkId: s.w2, entryId: s.e2, date: '2026-06-20', startTime: '10:00', endTime: '11:00', areaHa: 10, lines: [{ articleId: s.articleId, quantity: 5 }] });
    expect(codes(r)).toEqual(['error:DOSE_ABOVE_MAX', 'error:APPLICATIONS_EXCEEDED', 'error:INTERVAL_TOO_SHORT', 'error:PHI_VIOLATED', 'error:POLLINATOR_TIME', 'warning:WATER_BUFFER']);
  });

  it('plaan: kordade arv ületatud', async () => {
    const r = await run(t, { mode: 'plan', fieldSeasonId: s.seasonId, fieldWorkId: s.plan, date: '2026-08-01', lines: [{ articleId: s.articleId, ratePerHa: 0.3 }] });
    expect(codes(r)).toEqual(['error:APPLICATIONS_EXCEEDED']);
  });

  it('uus kanne (mustand) 25.06 kell 10:00', async () => {
    const r = await run(t, { mode: 'entry', fieldSeasonId: s.seasonId, fieldWorkId: s.w2, date: '2026-06-25', startTime: '10:00', endTime: '11:00', areaHa: 10, lines: [{ articleId: s.articleId, ratePerHa: 0.5 }] });
    expect(codes(r)).toEqual(expect.arrayContaining(['error:DOSE_ABOVE_MAX', 'error:APPLICATIONS_EXCEEDED', 'error:INTERVAL_TOO_SHORT', 'error:PHI_VIOLATED', 'error:POLLINATOR_TIME', 'warning:WATER_BUFFER']));
  });

  it('teise ettevõtte hooaeg: „Hooaega ei leitud“', async () => {
    await expect(run(other, { mode: 'entry', fieldSeasonId: s.seasonId, date: '2026-06-25', lines: [] })).rejects.toThrow('Hooaega ei leitud');
  });

  it('vigane päring: puuduv hooaeg ja vale kuupäev', async () => {
    await expect(run(t, { mode: 'entry', date: '2026-06-25', lines: [] })).rejects.toThrow('Hooaeg puudub');
    await expect(run(t, { mode: 'entry', fieldSeasonId: s.seasonId, date: '25.06.2026', lines: [] })).rejects.toThrow('Vigane kuupäev');
  });

  it('platvormi tabelid pole ettevõttemudelid (kontroll näeb registrit teise ettevõtte alt)', async () => {
    const n = await runAsTenant(other.tenantId, () => prisma.priaPlantProtectionUse.count({ where: { productId: s.productId } }), 'ppp-test');
    expect(n).toBe(1);
  });
});

describe('nimekirja kontroll', () => {
  let t: TestTenant; let s: PppSeed; let other: TestTenant;
  beforeAll(async () => { t = await createTestTenant('pppb'); s = await seedPpp(t); other = await createTestTenant('pppbx'); });
  afterAll(async () => { if (s) await cleanupPpp(s.regNo); await t?.cleanup(); await other?.cleanup(); });
  const as = <T>(tenant: TestTenant, fn: () => Promise<T>) => runAsTenant(tenant.tenantId, fn, 'ppp-test');
  const key = (ms: { severity: string; code: string }[]) => ms.map((m) => `${m.severity}:${m.code}`);

  it('hooaja kõik kanded ja plaanid ühe päringuga', async () => {
    const b = await as(t, () => checkPppForSeasons([s.seasonId]));
    expect(key(b.entries[String(s.e1)])).toEqual(['warning:WATER_BUFFER']);
    expect(key(b.entries[String(s.e2)])).toContain('error:INTERVAL_TOO_SHORT');
    expect(key(b.works[String(s.plan)])).toEqual(['error:APPLICATIONS_EXCEEDED']);
  });
  it('ühe kande ja plaani abi', async () => {
    expect(key((await as(t, () => pppMessagesForEntry(s.e2)))!)).toContain('error:PHI_VIOLATED');
    expect(await as(t, () => pppMessagesForWork(s.w1))).toBeUndefined();
    expect(key((await as(t, () => pppMessagesForWork(s.plan)))!)).toEqual(['error:APPLICATIONS_EXCEEDED']);
  });
  it('samad teated: üksiku kontrolli (kirjutatud ühikuga) ja nimekirja kontrolli tulemus ühtib', async () => {
    // artikli ühik on l, kande rida on ml: 3000 ml / 10 ha = 0,3 l/ha ehk normi piires
    const e = await as(t, async () => prisma.workEntry.create({ data: { fieldWorkId: s.w2, date: new Date('2026-07-20'), startTime: '23:00', endTime: '23:30', areaHa: 10,
      lines: { create: [{ kind: 'MATERIAL', articleId: s.articleId, label: 'x', quantity: 3000, unit: 'ml' }] } } as any }));
    const single = await as(t, () => runPppCheck({ mode: 'entry', fieldSeasonId: s.seasonId, fieldWorkId: s.w2, entryId: e.id, date: '2026-07-20', startTime: '23:00', endTime: '23:30', areaHa: 10,
      lines: [{ articleId: s.articleId, quantity: 3000, unit: 'ml' }] }));
    const batch = await as(t, () => checkPppForSeasons([s.seasonId]));
    expect(single.messages.filter((m) => m.code !== 'REGISTRY_STALE')).toEqual(batch.entries[String(e.id)]);
    expect(key(batch.entries[String(e.id)])).not.toContain('error:DOSE_ABOVE_MAX');
    // ilma ühikuta kasutatakse artikli ühikut (l): 3000 l / 10 ha ületab normi
    const noUnit = await as(t, () => runPppCheck({ mode: 'entry', fieldSeasonId: s.seasonId, fieldWorkId: s.w2, entryId: e.id, date: '2026-07-20', areaHa: 10, lines: [{ articleId: s.articleId, quantity: 3000 }] }));
    expect(key(noUnit.messages)).toContain('error:DOSE_ABOVE_MAX');
  });
  it('teine ettevõte ei näe midagi', async () => {
    const b = await as(other, () => checkPppForSeasons([s.seasonId]));
    expect(b).toEqual({ entries: {}, works: {} });
  });
});
