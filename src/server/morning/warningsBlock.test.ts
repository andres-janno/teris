import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { prisma, runAsTenant } from '../db';
import { createTestTenant, type TestTenant } from '../mcp/testTenant';
import { seedPpp, cleanupPpp, type PppSeed } from '../ppp/pppTestData';
import type { WarningRow } from '../../types/morning';
import { capWarnings, buildWarningsBlock, type WarningDeps } from './warningsBlock';

const row = (severity: 'error' | 'warning', i: number): WarningRow => ({ severity, code: severity === 'error' ? 'PPP_ERROR' : 'PRIA_UNSENT', text: `rida ${i}`, link: null });

describe('capWarnings', () => {
  it('kuni 10 rida: punased enne, ülejäänud peidetud', () => {
    const rows = [...Array.from({ length: 8 }, (_, i) => row('warning', i)), ...Array.from({ length: 5 }, (_, i) => row('error', i))];
    const b = capWarnings(rows);
    expect(b.rows).toHaveLength(10);
    expect(b.rows.slice(0, 5).every((r) => r.severity === 'error')).toBe(true);
    expect(b.hidden).toBe(3);
    expect(b.redCount).toBe(5);
  });
  it('tühi ja piirist väiksem', () => {
    expect(capWarnings([])).toEqual({ rows: [], hidden: 0, redCount: 0 });
    expect(capWarnings([row('warning', 1)]).hidden).toBe(0);
  });
  it('redCount loeb ka peidetud punased', () => {
    expect(capWarnings(Array.from({ length: 12 }, (_, i) => row('error', i))).redCount).toBe(12);
  });
});

const off: WarningDeps = { priaEnabled: async () => false, priaRows: async () => [], registryAsOf: async () => null };

describe('buildWarningsBlock (live-andmebaas)', () => {
  let t: TestTenant; let s: PppSeed;
  beforeAll(async () => { t = await createTestTenant('warn'); s = await seedPpp(t); });
  afterAll(async () => { if (s) await cleanupPpp(s.regNo); await t?.cleanup(); });
  const run = (today: string, deps: WarningDeps = off) => runAsTenant(t.tenantId, () => buildWarningsBlock(today, deps), 'morning-test');

  it('negatiivne laojääk (testettevõtte ammooniumnitraat −150) → punane rida, link lattu', async () => {
    const b = await run('2026-05-11');
    const r = b.rows.find((x) => x.code === 'STOCK_NEGATIVE');
    expect(r).toMatchObject({ severity: 'error', link: { kind: 'stock' } });
    expect(r!.text).toContain('Ammooniumnitraat');
    expect(r!.text).toContain('Põhiladu');
  });
  it('sama artikkel miinuses kahes laos → üks rida kogusummaga, link suurema miinusega lattu', async () => {
    const { articleId, big } = await runAsTenant(t.tenantId, async () => {
      const cur = await prisma.articleStock.findFirstOrThrow({ where: { qty: { lt: 0 } }, select: { articleId: true } });
      const wh = await prisma.warehouse.create({ data: { name: 'Teine ladu' } });
      await prisma.articleStock.create({ data: { articleId: cur.articleId, warehouseId: wh.id, qty: -350 } });
      return { articleId: cur.articleId, big: wh.id };
    }, 'morning-test');
    const rows = (await run('2026-05-11')).rows.filter((x) => x.code === 'STOCK_NEGATIVE' && x.text.includes('Ammooniumnitraat'));
    expect(rows).toHaveLength(1);
    expect(rows[0].text).toContain('−500');
    expect(rows[0].text).toContain('2 ladu: Teine ladu, Põhiladu');
    expect(rows[0].link).toEqual({ kind: 'stock', warehouseId: big });
    await runAsTenant(t.tenantId, async () => { await prisma.articleStock.deleteMany({ where: { articleId, warehouseId: big } }); await prisma.warehouse.delete({ where: { id: big } }); }, 'morning-test');
  });
  it('taimekaitse kontrolli viga (kanne e2 20.06: töötluste vahe liiga lühike) → punane rida töö lingiga', async () => {
    const b = await run('2026-06-22'); // e1 (10.06) annab ainult kollase puhvri hoiatuse; viga on e2-l
    const r = b.rows.find((x) => x.code === 'PPP_ERROR');
    expect(r).toBeDefined();
    expect(r!.severity).toBe('error');
    expect(r!.link).toMatchObject({ kind: 'work' });
  });
  it('PRIA väljas → PRIA ridu pole; sees → viga punane, 8 päeva vana valmis kanne kollane, värske mitte', async () => {
    const rows = [
      { status: 'ERROR', fieldWorkId: 'w1', seasonId: 's1', entryId: 'e1', fieldName: 'Toosi', workName: 'Pritsimine', date: '2026-06-10', errors: ['Vale kultuur'] },
      { status: 'READY', fieldWorkId: 'w2', seasonId: 's1', entryId: 'e2', fieldName: 'Toosi', workName: 'Külv', date: '2026-06-03', errors: [] },
      { status: 'READY', fieldWorkId: 'w3', seasonId: 's1', entryId: 'e3', fieldName: 'Toosi', workName: 'Äestamine', date: '2026-06-09', errors: [] },
      { status: 'SENT', fieldWorkId: 'w4', seasonId: 's1', entryId: 'e4', fieldName: 'Toosi', workName: 'Lõikus', date: '2026-05-01', errors: [] }
    ] as unknown as Awaited<ReturnType<WarningDeps['priaRows']>>;
    const on: WarningDeps = { ...off, priaEnabled: async () => true, priaRows: async () => rows };
    expect((await run('2026-06-11')).rows.some((x) => x.code.startsWith('PRIA'))).toBe(false);
    const b = await run('2026-06-11', on);
    expect(b.rows.filter((x) => x.code === 'PRIA_ERROR')).toHaveLength(1);
    const unsent = b.rows.filter((x) => x.code === 'PRIA_UNSENT');
    expect(unsent).toHaveLength(1);
    expect(unsent[0].text).toContain('Külv');
    expect(unsent[0].severity).toBe('warning');
  });
  it('PRIA: jaanuaris loetakse ka eelmise aasta saatmata kanded, sama kanne ainult üks kord', async () => {
    const asked: number[] = [];
    const dec = { status: 'READY', fieldWorkId: 'w9', seasonId: 's1', entryId: 'e9', fieldName: 'Toosi', workName: 'Kündmine', date: '2026-12-20', errors: [] };
    const deps: WarningDeps = { ...off, priaEnabled: async () => true, priaRows: async (y) => { asked.push(y); return [dec] as unknown as Awaited<ReturnType<WarningDeps['priaRows']>>; } };
    const rows = (await run('2027-01-04', deps)).rows.filter((x) => x.code === 'PRIA_UNSENT');
    expect(asked.sort()).toEqual([2026, 2027]);
    expect(rows).toHaveLength(1);
    expect(rows[0].text).toContain('20.12.2026');
  });
  it('register vananenud: ainult kui seotud artikleid on; vana sünkroon → kollane', async () => {
    const stale: WarningDeps = { ...off, registryAsOf: async () => new Date('2026-05-01T00:00:00Z') };
    const b = await run('2026-06-11', stale);
    expect(b.rows.some((x) => x.code === 'REGISTRY_STALE')).toBe(true);
    const fresh: WarningDeps = { ...off, registryAsOf: async () => new Date('2026-06-02T00:00:00Z') };
    expect((await run('2026-06-11', fresh)).rows.some((x) => x.code === 'REGISTRY_STALE')).toBe(false);
  });
  it('mitu viga ühel kandel → üks rida', async () => {
    const b = await run('2026-06-22');
    const rows = b.rows.filter((x) => x.code === 'PPP_ERROR' && x.link?.kind === 'work' && x.link.workId === s.w2);
    expect(rows).toHaveLength(1);
    expect(rows[0].text).toMatch(/\(\+\d+\)/);
  });
});
