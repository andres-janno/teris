import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { Readable } from 'stream';
import type { IncomingMessage, ServerResponse } from 'http';
import { createTestTenant, type TestTenant } from './mcp/testTenant';
import { setSessionUserForTest } from './authGate';
import { runAsTenant, authDb } from './db';
import { sendMail } from './mail';
import { handleMorning } from './morningApi';
import { DEFAULT_SPRAY_RULES } from '../types/morning';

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
