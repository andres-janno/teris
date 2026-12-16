import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Readable } from 'stream';
import type { IncomingMessage, ServerResponse } from 'http';
import { createTestTenant, type TestTenant } from './mcp/testTenant';
import { setSessionUserForTest } from './authGate';
import { runAsTenant } from './db';
import { handleMorning } from './morningApi';
import { DEFAULT_SPRAY_RULES } from '../types/morning';

// Testettevõttel pole põldude kuju, seega ilmaplokk ei tee Met Norway päringuid.
async function call(t: TestTenant, method: string, path: string, body?: unknown, role: 'admin' | 'user' = 'admin') {
  const raw = body === undefined ? '' : JSON.stringify(body);
  const req = Object.assign(Readable.from(raw ? [Buffer.from(raw)] : []), { method, url: path, headers: { host: 'localhost', 'content-type': 'application/json' }, socket: {} }) as unknown as IncomingMessage;
  setSessionUserForTest(req, { id: `u-${role}`, username: `u-${role}`, tenantId: t.tenantId, isAdmin: role === 'admin', isActive: true } as never);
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
});
