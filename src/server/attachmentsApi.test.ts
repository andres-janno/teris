// Manuste API: üleslaadimine, allalaadimine, õigused, ettevõtete eraldatus, kaardi päring (live-andmebaas, ajutised ettevõtted ja ajutine kaust).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Readable, Writable } from 'node:stream';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { mkdtemp, readdir, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { authDb, prisma, runAsTenant } from './db';
import { setSessionUserForTest } from './authGate';
import { handleAttachments } from './attachmentsApi';
import { multipartBody } from './testMultipart';
import { buildPdf } from './testPdf';

const A = `test-att-api-a-${process.pid}`;
const B = `test-att-api-b-${process.pid}`;
const mkUser = (tenantId: string, name: string, isAdmin: boolean) => ({
  id: `att-u-${name}-${process.pid}`, username: `att-${name}-${process.pid}`, displayName: name, passwordHash: '', isActive: true,
  isAdmin, isFinanceManager: false, mustChangePassword: false, tenantId
});
const ADMIN_A = mkUser(A, 'admin', true);
const USER_A = mkUser(A, 'tava', false);
const OTHER_A = mkUser(A, 'teine', false);
const ADMIN_B = mkUser(B, 'badmin', true);
let dir = '';
let vehicleA = '';
let sampleA = 0;
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(2000, 1)]);
const THUMB = JPEG.subarray(0, 500);

class FakeRes extends Writable {
  statusCode = 200;
  headers: Record<string, unknown> = {};
  chunks: Buffer[] = [];
  setHeader(k: string, v: unknown) { this.headers[k.toLowerCase()] = v; }
  getHeader(k: string) { return this.headers[k.toLowerCase()]; }
  _write(chunk: Buffer, _enc: string, cb: () => void) { this.chunks.push(Buffer.from(chunk)); cb(); }
  get text() { return Buffer.concat(this.chunks).toString('utf8'); }
  get bytes() { return Buffer.concat(this.chunks); }
}

async function call(user: ReturnType<typeof mkUser>, method: string, path: string, body?: { json?: unknown; multipart?: ReturnType<typeof multipartBody> }) {
  const raw = body?.multipart ? body.multipart.body : body?.json !== undefined ? Buffer.from(JSON.stringify(body.json)) : Buffer.alloc(0);
  const contentType = body?.multipart ? body.multipart.contentType : 'application/json';
  const req = Object.assign(Readable.from(raw.length ? [raw] : []), {
    method, url: path, headers: { host: 'localhost', 'content-type': contentType, 'content-length': String(raw.length) }, socket: {}
  }) as unknown as IncomingMessage;
  setSessionUserForTest(req, user);
  const res = new FakeRes();
  const url = new URL(path, 'http://localhost');
  const handled = await runAsTenant(user.tenantId, () => handleAttachments(req, res as unknown as ServerResponse, url.pathname, method, url), user.username);
  if (handled) await new Promise((r) => (res.writableFinished ? r(null) : res.once('finish', () => r(null))));
  return { handled, status: res.statusCode, json: res.text.startsWith('{') || res.text.startsWith('[') ? JSON.parse(res.text) : null, res };
}

const upload = (user: ReturnType<typeof mkUser>, fields: Record<string, string>, files: Parameters<typeof multipartBody>[1]) =>
  call(user, 'POST', '/api/attachments', { multipart: multipartBody(fields, files) });
const jpegPart = [{ name: 'file', filename: 'Pilt ä.jpg', data: JPEG, type: 'image/jpeg' }, { name: 'thumb', filename: 'thumb.jpg', data: THUMB, type: 'image/jpeg' }];
const incomingCount = async () => (await readdir(join(dir, '.incoming')).catch(() => [])).length;

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'teris-attapi-'));
  process.env.ATTACHMENTS_DIR = dir;
  await authDb().tenant.createMany({ data: [{ id: A, name: 'Test manused API A' }, { id: B, name: 'Test manused API B' }] });
  await authDb().user.createMany({ data: [ADMIN_A, USER_A, OTHER_A, ADMIN_B] });
  await runAsTenant(A, async () => {
    vehicleA = (await prisma.vehicle.create({ data: { name: 'Traktor', type: 'TRACTOR', model: 'X' } })).id;
    sampleA = (await prisma.soilSample.create({ data: { sampleNumber: 'S1', fieldCode: 'F1', year: 2026 } })).id;
  });
});
afterAll(async () => {
  for (const t of [A, B]) {
    await runAsTenant(t, async () => {
      await prisma.attachment.deleteMany({});
      await prisma.vehicle.deleteMany({});
      await prisma.soilSample.deleteMany({});
    }).catch((e) => console.error('Testi puhastus ebaõnnestus', e));
  }
  await authDb().user.deleteMany({ where: { tenantId: { in: [A, B] } } });
  await authDb().tenant.deleteMany({ where: { id: { in: [A, B] } } });
  await rm(dir, { recursive: true, force: true });
});

describe('üleslaadimine', () => {
  it('JPEG koos eelvaatega: kirje, failid kettal, nimekiri, allalaadimine', async () => {
    const r = await upload(USER_A, { ownerType: 'vehicle', ownerId: vehicleA, takenAt: '2026-06-12T11:05:33.000Z', location: '{"type":"Point","coordinates":[25.9,58.1]}', width: '2560', height: '1920' }, jpegPart);
    expect(r.status).toBe(200);
    expect(r.json).toMatchObject({ ownerType: 'vehicle', ownerId: vehicleA, kind: 'IMAGE', fileName: 'Pilt ä.jpg', mimeType: 'image/jpeg', sizeBytes: JPEG.length, hasThumbnail: true, width: 2560, canDelete: true, createdByName: 'tava' });
    const id = r.json.id as string;
    const row = await runAsTenant(A, async () => prisma.attachment.findUniqueOrThrow({ where: { id } }));
    expect(row.storageKey).toMatch(new RegExp(`^${A}/\\d{4}/${id}\\.jpg$`));
    expect((await stat(join(dir, row.storageKey))).size).toBe(JPEG.length);
    expect((await stat(join(dir, row.storageKey.replace('.jpg', '.thumb.jpg')))).size).toBe(THUMB.length);
    expect(await incomingCount()).toBe(0);

    const list = await call(USER_A, 'GET', `/api/attachments?ownerType=vehicle&ownerId=${vehicleA}`);
    expect(list.json.map((x: { id: string }) => x.id)).toContain(id);

    const file = await call(USER_A, 'GET', `/api/attachments/${id}/file`);
    expect(file.status).toBe(200);
    expect(file.res.headers['content-type']).toBe('image/jpeg');
    expect(String(file.res.headers['content-disposition'])).toContain("filename*=UTF-8''Pilt%20%C3%A4.jpg");
    expect(file.res.bytes.equals(JPEG)).toBe(true);
    const thumb = await call(USER_A, 'GET', `/api/attachments/${id}/thumb`);
    expect(thumb.res.bytes.equals(THUMB)).toBe(true);
    const dl = await call(USER_A, 'GET', `/api/attachments/${id}/file?download=1`);
    expect(String(dl.res.headers['content-disposition'])).toMatch(/^attachment;/);
  });

  it('PDF: tekst loetakse, mullaproovi omanik', async () => {
    const r = await upload(ADMIN_A, { ownerType: 'soilSample', ownerId: String(sampleA) }, [{ name: 'file', filename: 'analuus.pdf', data: buildPdf('Mulla pH 6.2 Kevili analyys'), type: 'application/pdf' }]);
    expect(r.status).toBe(200);
    expect(r.json).toMatchObject({ kind: 'PDF', mimeType: 'application/pdf', hasThumbnail: false, hasText: true, ownerType: 'soilSample', ownerId: sampleA });
    const row = await runAsTenant(A, async () => prisma.attachment.findUniqueOrThrow({ where: { id: r.json.id } }));
    expect(row.pdfText).toContain('Kevili');
  });

  it('skannitud PDF: hasText false', async () => {
    const r = await upload(ADMIN_A, { ownerType: 'soilSample', ownerId: String(sampleA) }, [{ name: 'file', filename: 'scan.pdf', data: buildPdf(null), type: 'application/pdf' }]);
    expect(r.status).toBe(200);
    expect(r.json.hasText).toBe(false);
  });

  it('vale sisu (tekst .jpg nime all) → 415, ajutisi faile ja kirjeid ei jää', async () => {
    const before = await runAsTenant(A, async () => prisma.attachment.count());
    const r = await upload(ADMIN_A, { ownerType: 'vehicle', ownerId: vehicleA }, [{ name: 'file', filename: 'x.jpg', data: Buffer.from('see on tavaline tekst, mitte pilt'), type: 'image/jpeg' }]);
    expect(r.status).toBe(415);
    expect(r.json.error).toBe('Faili tüüp ei sobi: lubatud on JPEG, PNG, WebP ja PDF');
    expect(await runAsTenant(A, async () => prisma.attachment.count())).toBe(before);
    expect(await incomingCount()).toBe(0);
  });

  it('liiga suur pilt (> 8 MB) → 413', async () => {
    const big = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(8 * 1024 * 1024, 2)]);
    const r = await upload(ADMIN_A, { ownerType: 'vehicle', ownerId: vehicleA }, [{ name: 'file', filename: 'big.jpg', data: big, type: 'image/jpeg' }]);
    expect(r.status).toBe(413);
    expect(await incomingCount()).toBe(0);
  });

  it('tundmatu omanik → 404; vigane omanik → 400', async () => {
    expect((await upload(ADMIN_A, { ownerType: 'vehicle', ownerId: 'olematu' }, jpegPart)).status).toBe(404);
    expect((await upload(ADMIN_A, { ownerType: 'foo', ownerId: '1' }, jpegPart)).status).toBe(400);
    expect(await incomingCount()).toBe(0);
  });

  it('teise ettevõtte omanikule lisamine → 404', async () => {
    expect((await upload(ADMIN_B, { ownerType: 'vehicle', ownerId: vehicleA }, jpegPart)).status).toBe(404);
  });

  it('ei ole multipart → 400', async () => {
    const r = await call(ADMIN_A, 'POST', '/api/attachments', { json: { ownerType: 'vehicle' } });
    expect(r.status).toBe(400);
  });
});

describe('ettevõtete eraldatus ja õigused', () => {
  let id = '';
  beforeAll(async () => {
    id = (await upload(USER_A, { ownerType: 'vehicle', ownerId: vehicleA }, jpegPart)).json.id;
  });
  it('teise ettevõtte kasutaja ei saa faili, eelvaadet, nimekirja ega muuta/kustutada', async () => {
    expect((await call(ADMIN_B, 'GET', `/api/attachments/${id}/file`)).status).toBe(404);
    expect((await call(ADMIN_B, 'GET', `/api/attachments/${id}/thumb`)).status).toBe(404);
    expect((await call(ADMIN_B, 'GET', `/api/attachments?ownerType=vehicle&ownerId=${vehicleA}`)).json).toEqual([]);
    expect((await call(ADMIN_B, 'PATCH', `/api/attachments/${id}`, { json: { description: 'x' } })).status).toBe(404);
    expect((await call(ADMIN_B, 'DELETE', `/api/attachments/${id}`)).status).toBe(404);
    expect(await runAsTenant(A, async () => prisma.attachment.count({ where: { id } }))).toBe(1);
  });
  it('kirjeldust saab muuta, muu väli ei muutu', async () => {
    const r = await call(OTHER_A, 'PATCH', `/api/attachments/${id}`, { json: { description: '  Lehetäid  ' } });
    expect(r.status).toBe(200);
    expect(r.json.description).toBe('Lehetäid');
    expect((await call(OTHER_A, 'PATCH', `/api/attachments/${id}`, { json: { fileName: 'x' } })).status).toBe(400);
  });
  it('kustutada saab lisaja või admin; teine tavakasutaja saab 403', async () => {
    expect((await call(OTHER_A, 'DELETE', `/api/attachments/${id}`)).status).toBe(403);
    expect((await call(USER_A, 'DELETE', `/api/attachments/${id}`)).status).toBe(200);
    expect(await runAsTenant(A, async () => prisma.attachment.count({ where: { id } }))).toBe(0);
  });
  it('admin saab kustutada teise lisatud manuse; fail jääb korrastusele', async () => {
    const r = await upload(USER_A, { ownerType: 'vehicle', ownerId: vehicleA }, jpegPart);
    const row = await runAsTenant(A, async () => prisma.attachment.findUniqueOrThrow({ where: { id: r.json.id } }));
    expect((await call(ADMIN_A, 'DELETE', `/api/attachments/${r.json.id}`)).status).toBe(200);
    expect((await stat(join(dir, row.storageKey))).size).toBe(JPEG.length);
  });
});

describe('kaardi päring', () => {
  it('asukohaga pildid ajavahemikus, silt ja aeg', async () => {
    const mk = (extra: Record<string, string>) =>
      upload(ADMIN_A, { ownerType: 'vehicle', ownerId: vehicleA, ...extra }, jpegPart);
    const inJune = (await mk({ takenAt: '2026-06-12T11:05:33.000Z', location: '{"type":"Point","coordinates":[25.9,58.1]}' })).json.id;
    const newYear = (await mk({ takenAt: '2025-12-31T22:30:00.000Z', location: '{"type":"Point","coordinates":[25.8,58.0]}' })).json.id; // Tallinnas 01.01.2026
    const oldYear = (await mk({ takenAt: '2025-06-12T11:05:33.000Z', location: '{"type":"Point","coordinates":[25.9,58.1]}' })).json.id;
    const noPlace = (await mk({ takenAt: '2026-06-13T11:05:33.000Z' })).json.id;
    const r = await call(ADMIN_A, 'GET', '/api/attachments/map?from=2026-01-01&to=2026-12-31');
    expect(r.status).toBe(200);
    const ids = r.json.map((x: { id: string }) => x.id);
    expect(ids).toContain(inJune);
    expect(ids).toContain(newYear);
    expect(ids).not.toContain(oldYear);
    expect(ids).not.toContain(noPlace);
    const june = r.json.find((x: { id: string }) => x.id === inJune);
    expect(june).toMatchObject({ ownerType: 'vehicle', ownerId: vehicleA, ownerLabel: 'Masin · Traktor', lat: 58.1, lng: 25.9, at: '2026-06-12T11:05:33.000Z', hasThumbnail: true, workId: null });
    expect((await call(ADMIN_A, 'GET', '/api/attachments/map?from=eile&to=2026-12-31')).status).toBe(400);
    expect((await call(ADMIN_A, 'GET', '/api/attachments/map?from=2026-13-45&to=2026-12-31')).status).toBe(400);
    expect((await call(ADMIN_A, 'GET', '/api/attachments/map?from=2026-01-01&to=2026-02-30')).status).toBe(400);
    expect((await call(ADMIN_B, 'GET', '/api/attachments/map?from=2026-01-01&to=2026-12-31')).json).toEqual([]);
  });
});

describe('marsruutimine', () => {
  it('tundmatu teekond tagastab false; tundmatu manus → 404', async () => {
    expect((await call(ADMIN_A, 'GET', '/api/muu')).handled).toBe(false);
    expect((await call(ADMIN_A, 'GET', '/api/attachments/ei-ole-fail/file')).status).toBe(404);
  });
});
