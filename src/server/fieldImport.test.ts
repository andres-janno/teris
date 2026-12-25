// PRIA põldude import: lukus hooaega ei muudeta, kõik või mitte midagi, "Asenda" samas tehingus.
import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import { Readable } from 'stream';
import type { IncomingMessage, ServerResponse } from 'http';
import { authDb } from './db';
import { handleApiRequest } from './apiHandler';
import { hashToken } from './auth';

const T = `test-fi-${process.pid}`;
const ORIGIN = 'http://localhost:test';
const URL = '/api/master-fields/import';
const cookies = { admin: '', user: '' };

async function call(cookie: string, method: string, url: string, body?: unknown) {
  const raw = body === undefined ? '' : JSON.stringify(body);
  const headers = { host: 'localhost', origin: ORIGIN, 'content-type': 'application/json', 'content-length': String(Buffer.byteLength(raw)), cookie };
  const req = Object.assign(Readable.from(raw ? [Buffer.from(raw)] : []), { method, url, headers, socket: {} }) as unknown as IncomingMessage;
  let out = '';
  const res: ServerResponse = { statusCode: 200, setHeader() {}, appendHeader() {}, writeHead(c: number) { (res as ServerResponse).statusCode = c; }, end(c?: string) { out += c ?? ''; } } as unknown as ServerResponse;
  await handleApiRequest(req, res, { allowedOrigins: [ORIGIN], requireAuth: true, platformAllowedOrigins: [] });
  return { status: res.statusCode, json: out ? JSON.parse(out) : null };
}

const geometry = { type: 'Polygon', coordinates: [[[26, 58], [26.01, 58], [26.01, 58.01], [26, 58]]] };
const field = (num: string, areaHa = 5, year = 2026, status = 'not_started') => ({
  id: 900_000_000 + Number(num), num, name: `Põld ${num}`, fieldCode: `M${num}`, geometry,
  history: [{ year, num, areaHa, crop: 'Määramata', status }]
});
const seasons = (year = 2026) => authDb().fieldSeason.findMany({ where: { tenantId: T, year }, orderBy: { num: 'asc' }, select: { num: true, areaHa: true } });

beforeAll(async () => {
  await authDb().tenant.create({ data: { id: T, name: 'Test FI' } });
  await authDb().tenantLicense.create({ data: { tenantId: T, validUntil: new Date('2099-12-31'), modules: [] } });
  for (const k of ['admin', 'user'] as const) {
    const u = await authDb().user.create({ data: { tenantId: T, username: `fi-${k}-${process.pid}`, passwordHash: 'x', isAdmin: k === 'admin' } });
    const token = `fi-token-${k}-${process.pid}`;
    await authDb().session.create({ data: { userId: u.id, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + 3600_000) } });
    cookies[k] = `teris_session=${token}`;
  }
});
beforeEach(async () => {
  await authDb().field.deleteMany({ where: { tenantId: T } });
  await authDb().season.deleteMany({ where: { tenantId: T } });
});
afterAll(async () => {
  await authDb().field.deleteMany({ where: { tenantId: T } });
  await authDb().season.deleteMany({ where: { tenantId: T } });
  await authDb().session.deleteMany({ where: { user: { tenantId: T } } });
  await authDb().user.deleteMany({ where: { tenantId: T } });
  await authDb().tenantLicense.deleteMany({ where: { tenantId: T } });
  await authDb().tenant.deleteMany({ where: { id: T } });
});

describe('PRIA põldude import', () => {
  it('salvestab põllud ja tagastab ID-d samas järjekorras', async () => {
    const r = await call(cookies.admin, 'POST', URL, { year: 2026, fields: [field('2'), field('1')] });
    expect(r.status).toBe(200);
    const rows = await authDb().field.findMany({ where: { tenantId: T }, select: { id: true, num: true } });
    expect(r.json.ids).toEqual(['2', '1'].map((n) => rows.find((x) => x.num === n)!.id));
    expect(r.json.replaced).toBeNull();
  });

  it('lukus hooaeg -> 403, midagi ei muutu', async () => {
    await call(cookies.admin, 'POST', URL, { year: 2026, fields: [field('1', 5)] });
    await authDb().season.updateMany({ where: { tenantId: T, year: 2026 }, data: { isLocked: true } });
    for (const replace of [false, true]) {
      const r = await call(cookies.admin, 'POST', URL, { year: 2026, replace, fields: [field('1', 99), field('2')] });
      expect(r.status).toBe(403);
      expect(r.json.error).toContain('2026 on lukus');
    }
    expect(await seasons()).toEqual([{ num: '1', areaHa: 5 }]);
    expect(await authDb().field.count({ where: { tenantId: T } })).toBe(1);
  });

  it('viga keskel -> ükski põld ei salvestu', async () => {
    const r = await call(cookies.admin, 'POST', URL, { year: 2026, fields: [field('1'), field('2', 5, 2026, 'vigane_staatus')] });
    expect(r.status).toBe(500);
    expect(await authDb().field.count({ where: { tenantId: T } })).toBe(0);
    expect(await authDb().season.count({ where: { tenantId: T } })).toBe(0);
  });

  it('asendamine eemaldab failist puuduva põllu aasta kirje, põld jääb', async () => {
    await call(cookies.admin, 'POST', URL, { year: 2026, fields: [field('1'), field('2')] });
    const r = await call(cookies.admin, 'POST', URL, { year: 2026, replace: true, operatorId: null, fields: [field('1', 7)] });
    expect(r.status).toBe(200);
    expect(r.json.replaced.removed.map((x: { num: string }) => x.num)).toEqual(['2']);
    expect(await seasons()).toEqual([{ num: '1', areaHa: 7 }]);
    expect(await authDb().field.count({ where: { tenantId: T } })).toBe(2);
  });

  it('teise aasta kirje, tühi loend või vigane aasta -> 400', async () => {
    expect((await call(cookies.admin, 'POST', URL, { year: 2026, fields: [field('1', 5, 2025)] })).status).toBe(400);
    expect((await call(cookies.admin, 'POST', URL, { year: 2026, fields: [] })).status).toBe(400);
    expect((await call(cookies.admin, 'POST', URL, { year: 'x', fields: [field('1')] })).status).toBe(400);
    expect(await authDb().field.count({ where: { tenantId: T } })).toBe(0);
  });

  it('ainult admin; vana massiivipäring keelatud', async () => {
    expect((await call(cookies.user, 'POST', URL, { year: 2026, fields: [field('1')] })).status).toBe(403);
    expect((await call(cookies.admin, 'POST', '/api/master-fields', [field('1')])).status).toBe(400);
    expect(await authDb().field.count({ where: { tenantId: T } })).toBe(0);
  });

  it('300 põldu mahub ühte tehingusse', async () => {
    const t = Date.now();
    const r = await call(cookies.admin, 'POST', URL, { year: 2026, fields: Array.from({ length: 300 }, (_, i) => field(String(i + 1))) });
    console.log('300 põldu, ms:', Date.now() - t);
    expect(r.status).toBe(200);
    expect(await authDb().field.count({ where: { tenantId: T } })).toBe(300);
  }, 120_000);
});
