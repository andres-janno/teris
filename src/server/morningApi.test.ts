import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { Readable } from 'stream';
import type { IncomingMessage, ServerResponse } from 'http';
import { createTestTenant, type TestTenant } from './mcp/testTenant';
import { setSessionUserForTest } from './authGate';
import { runAsTenant, authDb } from './db';
import { sendMail } from './mail';
import { handleMorning } from './morningApi';
import { DEFAULT_SPRAY_RULES } from '../types/morning';
import { tallinnToday } from './license';

// Päris kirju ei saadeta kunagi: sendMail on asendatud (vaikimisi ei tee midagi) ja MAIL_DISABLED=1 on ka seatud.
vi.mock('./mail', async (orig) => ({ ...(await orig<typeof import('./mail')>()), sendMail: vi.fn(async () => {}) }));

// Testettevõttel pole põldude kuju, seega ilmaplokk ei tee Met Norway päringuid.
async function call(t: TestTenant, method: string, path: string, body?: unknown, role: 'admin' | 'user' = 'admin', who?: Record<string, unknown>) {
  const raw = body === undefined ? '' : JSON.stringify(body);
  const req = Object.assign(Readable.from(raw ? [Buffer.from(raw)] : []), { method, url: path, headers: { host: 'localhost', 'content-type': 'application/json' }, socket: {} }) as unknown as IncomingMessage;
  setSessionUserForTest(req, { id: `u-${role}`, username: `u-${role}`, tenantId: t.tenantId, isAdmin: role === 'admin', isActive: true, ...who } as never);
  const out = { status: 200, body: '' };
  const res = { statusCode: 200, setHeader() {}, writeHead(c: number) { out.status = c; }, end(b?: string) { out.body += b ?? ''; out.status = (res as { statusCode: number }).statusCode; } } as unknown as ServerResponse;
  const url = new URL(path, 'http://localhost');
  const handled = await runAsTenant(t.tenantId, () => handleMorning(req, res, url.pathname, method, url), 'morning-test');
  return { handled, status: out.status, json: out.body ? JSON.parse(out.body) : null };
}

describe('morningApi', () => {
  let t: TestTenant;
  beforeAll(async () => { t = await createTestTenant('mapi'); });
  afterAll(async () => { await t?.cleanup(); });

  it('võõras aadress → handled=false', async () => { expect((await call(t, 'GET', '/api/other')).handled).toBe(false); });
  it('GET /api/morning-summary → kokkuvõte nelja plokiga', async () => {
    const r = await call(t, 'GET', '/api/morning-summary');
    expect(r.status).toBe(200);
    expect(Object.keys(r.json).sort()).toEqual(expect.arrayContaining(['asOf', 'today', 'range', 'tenantName', 'warnings', 'weather', 'works', 'yesterday']));
  });
  it('reeglid: GET vaikeväärtused; PUT valideerib; DELETE taastab; tavakasutaja PUT/DELETE → 403', async () => {
    expect((await call(t, 'GET', '/api/morning-summary/spray-rules', undefined, 'user')).json).toEqual({ rules: DEFAULT_SPRAY_RULES, isDefault: true });
    expect((await call(t, 'PUT', '/api/morning-summary/spray-rules', { ...DEFAULT_SPRAY_RULES, maxWindMs: 99 })).status).toBe(400);
    expect((await call(t, 'PUT', '/api/morning-summary/spray-rules', { ...DEFAULT_SPRAY_RULES, maxWindMs: 6 }, 'user')).status).toBe(403);
    expect((await call(t, 'PUT', '/api/morning-summary/spray-rules', { ...DEFAULT_SPRAY_RULES, maxWindMs: 6 })).status).toBe(200);
    expect((await call(t, 'GET', '/api/morning-summary/spray-rules')).json.rules.maxWindMs).toBe(6);
    expect((await call(t, 'DELETE', '/api/morning-summary/spray-rules', undefined, 'user')).status).toBe(403);
    expect((await call(t, 'DELETE', '/api/morning-summary/spray-rules')).status).toBe(200);
    expect((await call(t, 'GET', '/api/morning-summary/spray-rules')).json.isDefault).toBe(true);
  });

  describe('seaded /api/morning-summary/settings', () => {
    const PATH = '/api/morning-summary/settings';
    const as = () => ({ id: t.plainUserId, username: t.plainUserId });
    const put = (b: unknown) => call(t, 'PUT', PATH, b, 'user', as());
    const get = () => call(t, 'GET', PATH, undefined, 'user', as());
    const row = () => authDb().user.findUniqueOrThrow({ where: { id: t.plainUserId } });
    const email = `seaded-${process.pid}@example.test`;
    beforeAll(async () => { await authDb().user.update({ where: { id: t.plainUserId }, data: { email: null, morningSummaryEmail: false, morningSummaryTime: '06:00', morningSummaryWeekdaysOnly: true, morningSummarySentOn: null } }); });

    it('GET: vaikeväärtused ilma aadressita', async () => {
      expect((await get()).json).toEqual({ email: null, enabled: false, time: '06:00', weekdaysOnly: true });
    });
    it('PUT enabled ilma aadressita → 400; tugikasutaja → 403', async () => {
      const r = await put({ enabled: true, time: '07:30', weekdaysOnly: false });
      expect(r.status).toBe(400);
      expect(r.json.error).toBe('Lisa kasutajale e-posti aadress');
      expect((await row()).morningSummaryEmail).toBe(false);
      expect((await call(t, 'GET', PATH, undefined, 'user', { id: `support:${t.plainUserId}`, supportView: true })).status).toBe(403);
      expect((await call(t, 'PUT', PATH, { enabled: false, time: '06:00', weekdaysOnly: true }, 'user', { id: 'support:1' })).status).toBe(403);
    });
    it('PUT vigased väljad → 400', async () => {
      const bad = async (b: unknown, msg: string) => { const r = await put(b); expect(r.status).toBe(400); expect(r.json.error).toBe(msg); };
      await bad({ enabled: false, time: '04:00', weekdaysOnly: true }, 'Vigane saatmise aeg');
      await bad({ enabled: false, time: '06:15', weekdaysOnly: true }, 'Vigane saatmise aeg');
      await bad({ enabled: false, time: 600, weekdaysOnly: true }, 'Vigane saatmise aeg');
      expect((await put({ enabled: 'yes', time: '06:00', weekdaysOnly: true })).status).toBe(400);
      expect((await put({ enabled: false, time: '06:00', weekdaysOnly: 1 })).status).toBe(400);
      expect((await put({ time: '06:00', weekdaysOnly: true })).status).toBe(400);
      expect((await put(null)).status).toBe(400);
    });
    it('PUT sisse: salvestab, aadressi ei muuda; GET annab samad väärtused', async () => {
      await authDb().user.update({ where: { id: t.plainUserId }, data: { email } });
      const r = await put({ enabled: true, time: '07:30', weekdaysOnly: false, email: 'teine@example.test' });
      expect(r.status).toBe(200);
      expect(r.json).toEqual({ email, enabled: true, time: '07:30', weekdaysOnly: false });
      expect((await get()).json).toEqual({ email, enabled: true, time: '07:30', weekdaysOnly: false });
      expect((await row()).email).toBe(email);
    });
    it('väljalülitamine jätab kellaaja ja „ainult tööpäevadel“ alles', async () => {
      const r = await put({ enabled: false, time: '07:30', weekdaysOnly: false });
      expect(r.json).toEqual({ email, enabled: false, time: '07:30', weekdaysOnly: false });
      const u = await row();
      expect(u.morningSummaryEmail).toBe(false);
      expect(u.morningSummaryTime).toBe('07:30');
      expect(u.morningSummaryWeekdaysOnly).toBe(false);
    });
    it('täna juba saadetud: hilisem kellaaeg ja välja-sisse lülitamine jätavad sentOn-i tänaseks', async () => {
      const today = tallinnToday(new Date());
      await authDb().user.update({ where: { id: t.plainUserId }, data: { morningSummarySentOn: new Date(`${today}T00:00:00Z`) } });
      const same = async () => (await row()).morningSummarySentOn?.toISOString().slice(0, 10);
      await put({ enabled: true, time: '09:00', weekdaysOnly: true });
      expect(await same()).toBe(today);
      await put({ enabled: false, time: '09:00', weekdaysOnly: true });
      expect(await same()).toBe(today);
      await put({ enabled: true, time: '09:00', weekdaysOnly: true });
      expect(await same()).toBe(today);
    });
    it('varasem sentOn väljalülitamisel tühjendatakse', async () => {
      await authDb().user.update({ where: { id: t.plainUserId }, data: { morningSummarySentOn: new Date('2020-01-01T00:00:00Z') } });
      await put({ enabled: false, time: '09:00', weekdaysOnly: true });
      expect((await row()).morningSummarySentOn).toBeNull();
    });
    it('aadress hiljem eemaldatud, kiri sees: GET näitab sees olekut ja väljalülitamine (PUT enabled=false) on lubatud; sisselülitamine mitte', async () => {
      await authDb().user.update({ where: { id: t.plainUserId }, data: { email: null, morningSummaryEmail: true } });
      expect((await get()).json).toMatchObject({ email: null, enabled: true });
      const off = await put({ enabled: false, time: '06:00', weekdaysOnly: true });
      expect(off.status).toBe(200);
      expect(off.json).toMatchObject({ email: null, enabled: false });
      expect((await row()).morningSummaryEmail).toBe(false);
      expect((await put({ enabled: true, time: '06:00', weekdaysOnly: true })).status).toBe(400);
    });
  });

  describe('POST test-mail', () => {
    const PATH = '/api/morning-summary/test-mail';
    const mailMock = vi.mocked(sendMail);
    beforeAll(() => { vi.stubEnv('MAIL_DISABLED', '1'); vi.stubEnv('SECRETS_KEY', 'ab'.repeat(32)); });
    afterAll(() => { vi.unstubAllEnvs(); });
    const as = (id: string) => ({ id, username: id });

    it('tugikasutaja → 403, kirja ei saadeta', async () => {
      mailMock.mockClear();
      expect((await call(t, 'POST', PATH, undefined, 'admin', { ...as(`support:${t.plainUserId}`), supportView: true })).status).toBe(403);
      expect((await call(t, 'POST', PATH, undefined, 'admin', as(`support:x`))).status).toBe(403);
      expect(mailMock).not.toHaveBeenCalled();
    });
    it('GET → handled=false (ainult POST)', async () => { expect((await call(t, 'GET', PATH, undefined, 'user', as(t.plainUserId))).handled).toBe(false); });
    it('kasutaja ilma aadressita → 400', async () => {
      mailMock.mockClear();
      expect((await call(t, 'POST', PATH, undefined, 'user', as(t.financeUserId))).status).toBe(400);
      expect(mailMock).not.toHaveBeenCalled();
    });
    it('saadab kasutaja e-postile (lüliti võib olla väljas), ei muuda morningSummarySentOn-i; teine kutse → 429', async () => {
      const email = `morning-${process.pid}@example.test`;
      await authDb().user.update({ where: { id: t.plainUserId }, data: { email, morningSummaryEmail: false } });
      mailMock.mockClear();
      const r = await call(t, 'POST', PATH, undefined, 'user', as(t.plainUserId));
      expect(r.status).toBe(200);
      expect(r.json).toEqual({ ok: true, to: email });
      expect(mailMock).toHaveBeenCalledTimes(1);
      expect(mailMock.mock.calls[0][1]).toBe(email);
      expect(mailMock.mock.calls[0][0]).toContain(`To: ${email}`);
      const u = await authDb().user.findUnique({ where: { id: t.plainUserId }, select: { morningSummarySentOn: true } });
      expect(u?.morningSummarySentOn).toBeNull();
      const again = await call(t, 'POST', PATH, undefined, 'user', as(t.plainUserId));
      expect(again.status).toBe(429);
      expect(mailMock).toHaveBeenCalledTimes(1);
    });
    it('saatmise tõrge ei lukusta kasutajat minutiks', async () => {
      const email = `morning-${process.pid}@example.test`;
      await authDb().user.update({ where: { id: t.financeUserId }, data: { email: `fin-${email}` } });
      mailMock.mockClear();
      mailMock.mockRejectedValueOnce(new Error('sendmail ei vastanud'));
      expect((await call(t, 'POST', PATH, undefined, 'user', as(t.financeUserId))).status).toBe(500);
      expect((await call(t, 'POST', PATH, undefined, 'user', as(t.financeUserId))).status).toBe(200);
      expect(mailMock).toHaveBeenCalledTimes(2);
    });
  });
});
