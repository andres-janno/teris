import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { Readable } from 'stream';
import type { IncomingMessage, ServerResponse } from 'http';
import { authDb } from '../db';
import { createTestTenant, type TestTenant } from '../mcp/testTenant';
import { signUnsubscribeToken, verifyUnsubscribeToken, unsubscribeUrl, handleMorningUnsubscribe } from './unsubscribeToken';

const KEY = 'ab'.repeat(32);

describe('lahtiütlemismärk', () => {
  const now = new Date('2026-12-15T06:00:00Z');
  beforeAll(() => { vi.stubEnv('SECRETS_KEY', KEY); });
  afterAll(() => { vi.unstubAllEnvs(); });

  it('kehtiv märk annab kasutaja id', () => { expect(verifyUnsubscribeToken(signUnsubscribeToken('u1', now), now)).toEqual({ userId: 'u1' }); });
  it('aegub 60 päeva pärast', () => {
    const t = signUnsubscribeToken('u1', now);
    expect(verifyUnsubscribeToken(t, new Date(now.getTime() + 59 * 86_400_000))).not.toBeNull();
    expect(verifyUnsubscribeToken(t, new Date(now.getTime() + 61 * 86_400_000))).toBeNull();
  });
  it('muudetud sisu või allkiri, prügi ja tühi → null', () => {
    const t = signUnsubscribeToken('u1', now);
    const [body, sig] = t.split('.');
    const forged = Buffer.from(JSON.stringify({ u: 'u2', e: now.getTime() + 1e9 })).toString('base64url');
    expect(verifyUnsubscribeToken(`${forged}.${sig}`, now)).toBeNull();
    expect(verifyUnsubscribeToken(`${body}.x${sig}`, now)).toBeNull();
    expect(verifyUnsubscribeToken('prügi', now)).toBeNull();
    expect(verifyUnsubscribeToken('', now)).toBeNull();
  });
  it('teise võtmega allkirjastatud märk ei kehti', () => {
    const t = signUnsubscribeToken('u1', now);
    vi.stubEnv('SECRETS_KEY', 'cd'.repeat(32));
    expect(verifyUnsubscribeToken(t, now)).toBeNull();
    vi.stubEnv('SECRETS_KEY', KEY);
  });
  it('ilma SECRETS_KEY-ta märki ei anta ega kehtestata', () => {
    const t = signUnsubscribeToken('u1', now);
    vi.stubEnv('SECRETS_KEY', '');
    expect(() => signUnsubscribeToken('u1', now)).toThrow();
    expect(verifyUnsubscribeToken(t, now)).toBeNull();
    vi.stubEnv('SECRETS_KEY', KEY);
  });
});

function call(method: string, url: string) {
  const req = Object.assign(Readable.from([]), { method, url, headers: { host: 'localhost' }, socket: {} }) as unknown as IncomingMessage;
  const out = { status: 0, body: '' };
  const res = { statusCode: 200, setHeader() {}, writeHead(c: number) { out.status = c; }, end(b?: string) { out.body += b ?? ''; if (!out.status) out.status = (res as { statusCode: number }).statusCode; } } as unknown as ServerResponse;
  const u = new URL(url, 'http://localhost');
  return handleMorningUnsubscribe(req, res, u).then((handled) => ({ handled, ...out }));
}

describe('handleMorningUnsubscribe', () => {
  let t: TestTenant;
  const path = (u: string) => u.replace(/^https?:\/\/[^/]+/, '');
  beforeAll(async () => {
    vi.stubEnv('SECRETS_KEY', KEY);
    t = await createTestTenant('unsub');
    await authDb().user.update({ where: { id: t.plainUserId }, data: { morningSummaryEmail: true } });
  });
  afterAll(async () => { await t?.cleanup(); vi.unstubAllEnvs(); });
  const flag = async () => (await authDb().user.findUnique({ where: { id: t.plainUserId }, select: { morningSummaryEmail: true } }))!.morningSummaryEmail;

  it('võõras aadress → false', async () => { expect((await call('GET', '/api/other')).handled).toBe(false); });
  it('GET näitab kinnituslehte ja ei muuda midagi', async () => {
    const r = await call('GET', path(unsubscribeUrl(t.plainUserId)));
    expect(r).toMatchObject({ handled: true, status: 200 });
    expect(r.body).toContain('<form method="post"');
    expect(await flag()).toBe(true);
  });
  it('vigane märk → 400 ja midagi ei muutu', async () => {
    expect((await call('POST', '/api/morning-summary/unsubscribe?t=prügi')).status).toBe(400);
    expect(await flag()).toBe(true);
  });
  it('POST lülitab välja (lüliti = false)', async () => {
    const r = await call('POST', path(unsubscribeUrl(t.plainUserId)));
    expect(r.status).toBe(200);
    expect(await flag()).toBe(false);
  });
  it('muu meetod → false', async () => { expect((await call('PUT', path(unsubscribeUrl(t.plainUserId)))).handled).toBe(false); });
});
