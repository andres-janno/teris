import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { createTestTenant, type TestTenant } from '../mcp/testTenant';
import { authDb } from '../db';
import { buildMorningSummary, settle, anyBlockOk, redWarningCount, BLOCK_ERROR, type SummaryDeps } from './summary';
import type { MorningSummary } from '../../types/morning';

describe('settle', () => {
  it('õnnestumine ja viga muutuvad BlockResult-iks; vea tekst ei leki', async () => {
    expect(await settle(async () => 5)).toEqual({ ok: true, data: 5 });
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await settle(async () => { throw new Error('SQL kukkus: salajane'); })).toEqual({ ok: false, message: BLOCK_ERROR });
    spy.mockRestore();
  });
});

const ok = <T,>(data: T) => ({ ok: true as const, data });
const sum = (o: Partial<MorningSummary>): MorningSummary => ({ asOf: '', today: '2026-05-11', range: { from: '2026-05-10', to: '2026-05-10' }, tenantName: 'X',
  warnings: ok({ rows: [], hidden: 0, redCount: 0 }), weather: ok({ available: false, message: 'x' }), works: ok({ today: [], late: [], olderLate: 0, inProgress: [] }),
  yesterday: ok({ from: '', to: '', entries: [], trips: null, checks: [], hiddenChecks: 0 }), ...o });

describe('anyBlockOk / redWarningCount', () => {
  it('kõik plokid ebaõnnestunud → false', () => {
    const bad = { ok: false as const, message: BLOCK_ERROR };
    expect(anyBlockOk(sum({ warnings: bad, weather: bad, works: bad, yesterday: bad }))).toBe(false);
    expect(anyBlockOk(sum({ warnings: bad, weather: bad, works: bad }))).toBe(true);
  });
  it('redCount hoiatuste ploki põhjal, ebaõnnestunud plokk = 0', () => {
    expect(redWarningCount(sum({ warnings: ok({ rows: [], hidden: 0, redCount: 4 }) }))).toBe(4);
    expect(redWarningCount(sum({ warnings: { ok: false, message: BLOCK_ERROR } }))).toBe(0);
  });
});

describe('buildMorningSummary (live-andmebaas, plokid asendatud)', () => {
  let t: TestTenant;
  let tenantName = '';
  beforeAll(async () => {
    t = await createTestTenant('sumry');
    tenantName = (await authDb().tenant.findUniqueOrThrow({ where: { id: t.tenantId }, select: { name: true } })).name;
  });
  afterAll(async () => { await t?.cleanup(); });
  const empty = (r: { from: string; to: string }) => ({ from: r.from, to: r.to, entries: [], trips: null, checks: [], hiddenChecks: 0 });
  const deps = (o: Partial<SummaryDeps> = {}): Partial<SummaryDeps> => ({
    weather: async () => ({ available: false, message: 'ilm puudub' }),
    warnings: async () => ({ rows: [], hidden: 0, redCount: 0 }),
    works: async () => ({ today: [], late: [], olderLate: 0, inProgress: [] }),
    yesterday: async (range) => empty(range), ...o
  });
  it('ühe ploki viga ei kaota teisi; kuupäevad Tallinna ajas', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    const s = await buildMorningSummary({ tenantId: t.tenantId, now: new Date('2026-05-11T03:00:00Z'), deps: deps({ works: async () => { throw new Error('x'); } }) });
    err.mockRestore();
    expect(s.today).toBe('2026-05-11');
    expect(s.range).toEqual({ from: '2026-05-10', to: '2026-05-10' });
    expect(s.works).toEqual({ ok: false, message: BLOCK_ERROR });
    expect(s.warnings.ok).toBe(true);
    expect(s.tenantName).toBe(tenantName);
  });
  it('esmaspäev + ainult tööpäevadel: vahemik reedest pühapäevani (2026-05-11 on esmaspäev)', async () => {
    const s = await buildMorningSummary({ tenantId: t.tenantId, now: new Date('2026-05-11T03:00:00Z'), weekdaysOnly: true, deps: deps() });
    expect(s.range).toEqual({ from: '2026-05-08', to: '2026-05-10' });
  });
  it('telemeetriamoodul puudub → eilne plokk saab telemetry=false', async () => {
    let seen: boolean | null = null;
    await buildMorningSummary({ tenantId: t.tenantId, now: new Date('2026-05-11T03:00:00Z'), deps: deps({ yesterday: async (r, o) => { seen = o.telemetry; return empty(r); } }) });
    expect(seen).toBe(false);
  });
});
