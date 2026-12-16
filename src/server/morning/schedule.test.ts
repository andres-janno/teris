import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import { authDb } from '../db';
import { createTestTenant, type TestTenant } from '../mcp/testTenant';
import { isDue, sentOnAfterChange, runMorningMailPass, resetMailRetryState, RETRY_GAP_MS } from './schedule';
import type { SummaryDeps } from './summary';

describe('isDue (Tallinna aeg, suve- ja talveajaga)', () => {
  it('talv: 06:00 EET = 04:00Z', () => {
    expect(isDue(new Date('2026-12-15T03:59:00Z'), '06:00', null)).toBe(false);
    expect(isDue(new Date('2026-12-15T04:00:00Z'), '06:00', null)).toBe(true);
    expect(isDue(new Date('2026-12-15T04:00:00Z'), '06:00', '2026-12-15')).toBe(false);
    expect(isDue(new Date('2026-12-15T04:00:00Z'), '06:00', '2026-12-14')).toBe(true);
  });
  it('suvi: 06:00 EEST = 03:00Z', () => {
    expect(isDue(new Date('2026-06-10T02:59:00Z'), '06:00', null)).toBe(false);
    expect(isDue(new Date('2026-06-10T03:00:00Z'), '06:00', null)).toBe(true);
  });
  it('kellakeeramise päevad: 2026-03-29 (06:00 EEST = 03:00Z) ja 2026-10-25 (06:00 EET = 04:00Z)', () => {
    expect(isDue(new Date('2026-03-29T02:59:00Z'), '06:00', null)).toBe(false);
    expect(isDue(new Date('2026-03-29T03:00:00Z'), '06:00', null)).toBe(true);
    expect(isDue(new Date('2026-10-25T03:59:00Z'), '06:00', null)).toBe(false);
    expect(isDue(new Date('2026-10-25T04:00:00Z'), '06:00', null)).toBe(true);
  });
});

describe('sentOnAfterChange', () => {
  const after = new Date('2026-12-15T05:00:00Z'); // 07:00 > 06:00
  const before = new Date('2026-12-15T02:00:00Z'); // 04:00 < 06:00
  it('pärast tänast ajapunkti märgitakse täna saadetuks; enne seda mitte; välja lülitades null', () => {
    expect(sentOnAfterChange(after, true, '06:00')).toBe('2026-12-15');
    expect(sentOnAfterChange(before, true, '06:00')).toBeNull();
    expect(sentOnAfterChange(after, false, '06:00')).toBeNull();
  });
  it('täna juba saadetud jääb täna: hilisem kellaaeg, väljalülitamine ja uuesti sisselülitamine', () => {
    expect(sentOnAfterChange(before, true, '09:00', '2026-12-15')).toBe('2026-12-15'); // hilisem aeg, praegu veel enne seda
    expect(sentOnAfterChange(before, false, '06:00', '2026-12-15')).toBe('2026-12-15'); // välja
    expect(sentOnAfterChange(before, true, '06:00', '2026-12-15')).toBe('2026-12-15'); // uuesti sisse
  });
  it('varasem päev ei kehti: väljalülitamine tühjendab, sisselülitamine arvutab uuesti', () => {
    expect(sentOnAfterChange(after, false, '06:00', '2026-12-14')).toBeNull();
    expect(sentOnAfterChange(before, true, '06:00', '2026-12-14')).toBeNull();
    expect(sentOnAfterChange(after, true, '06:00', '2026-12-14')).toBe('2026-12-15');
  });
});

describe('runMorningMailPass (live-andmebaas, võlts saatja, ainult testettevõte)', () => {
  let t: TestTenant; let userId: string;
  const NOW = new Date('2026-12-15T04:05:00Z'); // teisipäev 06:05
  const EMAIL = `kasutaja-${process.pid}@example.test`;
  const quiet: Partial<SummaryDeps> = {
    weather: async () => ({ available: false, message: 'x' }), warnings: async () => ({ rows: [], hidden: 0, redCount: 0 }),
    works: async () => ({ today: [], late: [], olderLate: 0, inProgress: [] }),
    yesterday: async (r) => ({ from: r.from, to: r.to, entries: [], trips: null, checks: [], hiddenChecks: 0 })
  };
  const build = ((o: Parameters<typeof import('./summary').buildMorningSummary>[0]) => import('./summary').then((m) => m.buildMorningSummary({ ...o, deps: quiet }))) as typeof import('./summary').buildMorningSummary;
  const user = () => authDb().user.findUniqueOrThrow({ where: { id: userId } });
  const setUser = (data: Record<string, unknown>) => authDb().user.update({ where: { id: userId }, data });
  const opts = () => ({ tenantId: t.tenantId });

  beforeAll(async () => {
    t = await createTestTenant('mmail');
    userId = t.plainUserId;
  });
  afterAll(async () => { await t?.cleanup(); });
  beforeEach(async () => {
    resetMailRetryState();
    await setUser({ email: EMAIL, morningSummaryEmail: true, morningSummaryTime: '06:00', morningSummaryWeekdaysOnly: true, morningSummarySentOn: null, isActive: true });
  });

  it('saadab ühe kirja kasutaja e-postile ja märgib päeva saadetuks; teine käik samal päeval ei saada', async () => {
    const sent: string[] = [];
    const deps = { now: () => NOW, send: async (_raw: string, to: string) => { sent.push(to); }, build };
    expect(await runMorningMailPass(deps, opts())).toMatchObject({ sent: 1, failed: 0 });
    expect((await user()).morningSummarySentOn?.toISOString().slice(0, 10)).toBe('2026-12-15');
    expect(await runMorningMailPass(deps, opts())).toMatchObject({ sent: 0 });
    expect(sent).toEqual([EMAIL]);
  });
  it('vahele: lüliti väljas, e-post puudub, laupäev ja pühapäev (ainult tööpäevadel), mitteaktiivne, aeg pole käes', async () => {
    const send = async () => { throw new Error('ei tohi saata'); };
    await setUser({ morningSummaryEmail: false });
    expect(await runMorningMailPass({ now: () => NOW, send, build }, opts())).toMatchObject({ sent: 0, failed: 0 });
    await setUser({ morningSummaryEmail: true, email: null });
    expect(await runMorningMailPass({ now: () => NOW, send, build }, opts())).toMatchObject({ sent: 0, failed: 0 });
    await setUser({ email: EMAIL });
    expect(await runMorningMailPass({ now: () => new Date('2026-12-19T04:05:00Z'), send, build }, opts())).toMatchObject({ sent: 0, failed: 0 }); // laupäev
    expect(await runMorningMailPass({ now: () => new Date('2026-12-20T04:05:00Z'), send, build }, opts())).toMatchObject({ sent: 0, failed: 0 }); // pühapäev
    await setUser({ isActive: false });
    expect(await runMorningMailPass({ now: () => NOW, send, build }, opts())).toMatchObject({ sent: 0, failed: 0 });
    await setUser({ isActive: true });
    expect(await runMorningMailPass({ now: () => new Date('2026-12-15T03:00:00Z'), send, build }, opts())).toMatchObject({ sent: 0, failed: 0 });
  });
  it('laupäeval ja pühapäeval saadetakse, kui „ainult tööpäevadel“ on väljas', async () => {
    await setUser({ morningSummaryWeekdaysOnly: false });
    for (const day of ['2026-12-19', '2026-12-20']) {
      await setUser({ morningSummarySentOn: null });
      const sent: string[] = [];
      await runMorningMailPass({ now: () => new Date(`${day}T04:05:00Z`), send: async (_r, to) => { sent.push(to); }, build }, opts());
      expect(sent).toHaveLength(1);
    }
  });
  it('aegunud litsents → vahele', async () => {
    await authDb().tenantLicense.update({ where: { tenantId: t.tenantId }, data: { validUntil: new Date('2020-01-01') } });
    try {
      expect(await runMorningMailPass({ now: () => NOW, send: async () => { throw new Error('ei tohi'); }, build }, opts())).toMatchObject({ sent: 0, failed: 0 });
    } finally {
      await authDb().tenantLicense.update({ where: { tenantId: t.tenantId }, data: { validUntil: new Date('2099-12-31') } });
    }
  });
  it('peatatud ettevõte → vahele', async () => {
    await authDb().tenant.update({ where: { id: t.tenantId }, data: { status: 'SUSPENDED' } });
    try {
      expect(await runMorningMailPass({ now: () => NOW, send: async () => { throw new Error('ei tohi'); }, build }, opts())).toMatchObject({ sent: 0, failed: 0 });
    } finally {
      await authDb().tenant.update({ where: { id: t.tenantId }, data: { status: 'ACTIVE' } });
    }
  });
  it('saatmisviga: 3 katset 15 min vahega, siis loobutakse; sentOn jääb tühjaks', async () => {
    let calls = 0;
    const mk = (now: Date) => ({ now: () => now, send: async () => { calls++; throw new Error('SMTP maas'); }, build });
    expect(await runMorningMailPass(mk(NOW), opts())).toMatchObject({ failed: 1 });
    expect(await runMorningMailPass(mk(new Date(NOW.getTime() + 60_000)), opts())).toMatchObject({ failed: 0, sent: 0 }); // ootab
    expect(calls).toBe(1);
    await runMorningMailPass(mk(new Date(NOW.getTime() + RETRY_GAP_MS)), opts());
    await runMorningMailPass(mk(new Date(NOW.getTime() + 2 * RETRY_GAP_MS)), opts());
    await runMorningMailPass(mk(new Date(NOW.getTime() + 3 * RETRY_GAP_MS)), opts());
    expect(calls).toBe(3);
    expect((await user()).morningSummarySentOn).toBeNull();
  });
  it('saadetud, aga sentOn-i kirjutamine ebaõnnestub: sama protsess ei saada samal päeval uuesti', async () => {
    const sent: string[] = [];
    const deps = { now: () => NOW, send: async (_r: string, to: string) => { sent.push(to); }, build, markSent: async () => { throw new Error('andmebaas maas'); } };
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    await runMorningMailPass(deps, opts());
    expect(sent).toHaveLength(1);
    expect(errSpy.mock.calls.flat().join(' ')).toContain('morningSummarySentOn');
    errSpy.mockRestore();
    expect((await user()).morningSummarySentOn).toBeNull();
    await runMorningMailPass({ ...deps, now: () => new Date(NOW.getTime() + RETRY_GAP_MS) }, opts());
    expect(sent).toHaveLength(1); // topeltkirja ei tule
  });
  it('ühe kasutaja ebaõnnestumine ei peata teisi (litsentsi laadimine on samas kaitstud plokis)', async () => {
    const other = `${t.tenantId}-other`;
    await authDb().user.create({ data: { id: other, username: other, passwordHash: 'x', tenantId: t.tenantId, email: `o-${process.pid}@example.test`, morningSummaryEmail: true } });
    try {
      const sent: string[] = [];
      const deps = {
        now: () => NOW, build,
        send: async (_r: string, to: string) => { if (to === EMAIL) throw new Error('SMTP maas'); sent.push(to); }
      };
      const res = await runMorningMailPass(deps, opts());
      expect(res).toMatchObject({ sent: 1, failed: 1 });
      expect(sent).toEqual([`o-${process.pid}@example.test`]);
    } finally { await authDb().user.delete({ where: { id: other } }); }
  });
});
