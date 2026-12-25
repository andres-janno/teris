// Põllu ja isiku kustutamise kaitse: lukus hooaja andmeid ja kasutuses isikuid ei kustutata.
import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import { Readable } from 'stream';
import type { IncomingMessage, ServerResponse } from 'http';
import { authDb } from './db';
import { handleApiRequest } from './apiHandler';
import { hashToken } from './auth';

const T = `test-dg-${process.pid}`;
const ORIGIN = 'http://localhost:test';
const TOKEN = `dg-token-${process.pid}`;
const db = authDb;

async function call(method: string, url: string) {
  const headers = { host: 'localhost', origin: ORIGIN, 'content-type': 'application/json', 'content-length': '0', cookie: `teris_session=${TOKEN}` };
  const req = Object.assign(Readable.from([]), { method, url, headers, socket: {} }) as unknown as IncomingMessage;
  let out = '';
  const res: ServerResponse = { statusCode: 200, setHeader() {}, appendHeader() {}, writeHead(c: number) { (res as ServerResponse).statusCode = c; }, end(c?: string) { out += c ?? ''; } } as unknown as ServerResponse;
  await handleApiRequest(req, res, { allowedOrigins: [ORIGIN], requireAuth: true, platformAllowedOrigins: [] });
  return { status: res.statusCode, json: out ? JSON.parse(out) : null };
}

const cleanup = async () => {
  await db().stockDocument.deleteMany({ where: { tenantId: T } });
  await db().warehouse.deleteMany({ where: { tenantId: T } });
  await db().field.deleteMany({ where: { tenantId: T } });
  await db().season.deleteMany({ where: { tenantId: T } });
  await db().workType.deleteMany({ where: { tenantId: T } });
  await db().relatedParty.deleteMany({ where: { tenantId: T } });
};
beforeAll(async () => {
  await db().tenant.create({ data: { id: T, name: 'Test DG' } });
  await db().tenantLicense.create({ data: { tenantId: T, validUntil: new Date('2099-12-31'), modules: [] } });
  const u = await db().user.create({ data: { tenantId: T, username: `dg-admin-${process.pid}`, passwordHash: 'x', isAdmin: true } });
  await db().session.create({ data: { userId: u.id, tokenHash: hashToken(TOKEN), expiresAt: new Date(Date.now() + 3600_000) } });
});
beforeEach(cleanup);
afterAll(async () => {
  await cleanup();
  await db().session.deleteMany({ where: { user: { tenantId: T } } });
  await db().user.deleteMany({ where: { tenantId: T } });
  await db().tenantLicense.deleteMany({ where: { tenantId: T } });
  await db().tenant.deleteMany({ where: { id: T } });
});

const geometry = { type: 'Polygon', coordinates: [[[26, 58], [26.01, 58], [26.01, 58.01], [26, 58]]] };
async function makeField(years: { year: number; locked?: boolean; operatorId?: string }[]) {
  const f = await db().field.create({ data: { tenantId: T, num: '1', fieldCode: 'M1', name: 'Põld' } });
  const ids: number[] = [];
  for (const y of years) {
    const s = await db().season.create({ data: { tenantId: T, year: y.year, name: `Hooaeg ${y.year}`, isLocked: !!y.locked } });
    ids.push((await db().fieldSeason.create({ data: { tenantId: T, fieldId: f.id, seasonId: s.id, year: y.year, areaHa: 5, crop: 'Nisu', geometry, operatorId: y.operatorId } })).id);
  }
  return { id: f.id, seasonIds: ids };
}
const party = async () => (await db().relatedParty.create({ data: { tenantId: T, name: 'Mari Maasikas', roles: ['DRIVER'] } })).id;

describe('põllu kustutamine', () => {
  it('lukus hooaja kirjega põld -> 409, andmed jäävad', async () => {
    const f = await makeField([{ year: 2024, locked: true }, { year: 2025, locked: true }, { year: 2026 }]);
    expect((await call('GET', `/api/master-fields/${f.id}/delete-check`)).json.lockedYears).toEqual([2024, 2025]);
    const r = await call('DELETE', `/api/master-fields/${f.id}`);
    expect(r.status).toBe(409);
    expect(r.json.error).toContain('2024, 2025');
    expect(await db().fieldSeason.count({ where: { fieldId: f.id } })).toBe(3);
  });
  it('lukustamata hooaegadega põld kustub', async () => {
    const f = await makeField([{ year: 2026 }]);
    expect((await call('DELETE', `/api/master-fields/${f.id}`)).status).toBe(200);
    expect(await db().field.count({ where: { id: f.id } })).toBe(0);
  });
});

describe('isiku kustutamine', () => {
  const blocked = async (id: string, field: string, text: string) => {
    const listed = (await call('GET', '/api/parties')).json.find((p: { id: string }) => p.id === id);
    expect(listed[field]).toBe(1);
    expect(listed.usageCount).toBeGreaterThan(0);
    const r = await call('DELETE', `/api/parties/${id}`);
    expect(r.status).toBe(409);
    expect(r.json.error).toContain(text);
    expect(await db().relatedParty.count({ where: { id } })).toBe(1);
  };
  it('kasutuseta isik kustub', async () => {
    const id = await party();
    expect((await call('DELETE', `/api/parties/${id}`)).status).toBe(200);
    expect(await db().relatedParty.count({ where: { id } })).toBe(0);
  });
  it('hooaja operaator -> 409', async () => {
    const id = await party();
    await makeField([{ year: 2026, operatorId: id }]);
    await blocked(id, 'operatorSeasonsCount', 'hooaja');
  });
  it('kande teostaja -> 409; planeeritud teostaja -> 409', async () => {
    const [worker, planned] = [await party(), await party()];
    const f = await makeField([{ year: 2026 }]);
    const wt = await db().workType.create({ data: { tenantId: T, name: 'Kündmine', phase: 'PREPARATION' } });
    const w = await db().fieldWork.create({ data: { tenantId: T, fieldSeasonId: f.seasonIds[0], workTypeId: wt.id, phase: 'PREPARATION', plannedWorkerId: planned } });
    await db().workEntry.create({ data: { tenantId: T, fieldWorkId: w.id, date: new Date('2026-05-01'), workerId: worker } });
    await blocked(worker, 'workEntriesCount', 'kande');
    await blocked(planned, 'plannedWorksCount', 'planeeritud');
  });
  it('laokande tarnija -> 409', async () => {
    const id = await party();
    const wh = await db().warehouse.create({ data: { tenantId: T, name: 'Ladu' } });
    await db().stockDocument.create({ data: { tenantId: T, kind: 'RECEIPT', date: new Date('2026-05-01'), warehouseId: wh.id, supplierId: id } });
    await blocked(id, 'stockDocumentsCount', 'laokande');
  });
});
