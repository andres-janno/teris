// /api/pria/* aseainega: isikukood → õigus → toomine → koondvaade → saatmine; vaatamisõigusega saata ei saa.
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { Readable } from 'stream';
import type { IncomingMessage, ServerResponse } from 'http';
import { prisma, authDb, runAsTenant, tenantTransaction } from '../db';
import { systemCategoryId } from '../articleCategories';
import { setSessionUserForTest } from '../authGate';
import { handlePriaApi, setTransportForTest } from './priaApi';
import { handleFieldWorks } from '../fieldWorks';
import { MockPriaTransport } from './mockTransport';
import { clearPriaAccess } from './access';
import { lestToWgs } from './geometry';

const T = `test-tenant-priaapi-${process.pid}`;
const run = <R>(fn: () => Promise<R>): Promise<R> => runAsTenant(T, async () => await fn());
const lestSq: GeoJSON.Polygon = { type: 'Polygon', coordinates: [[[600000, 6500000], [600500, 6500000], [600500, 6500500], [600000, 6500500], [600000, 6500000]]] };
let user: any;
let entryId = '';
let seedArticleId = '';
let testFertId = '';
let seasonId = 0;
const mock = new MockPriaTransport();

async function call(method: string, path: string, body?: unknown, handler: any = handlePriaApi, anonymous = false) {
  const raw = body === undefined ? '' : JSON.stringify(body);
  const req = Object.assign(Readable.from(raw ? [Buffer.from(raw)] : []), { method, url: path, headers: { host: 'localhost', 'content-type': 'application/json' }, socket: {} }) as unknown as IncomingMessage;
  if (!anonymous) setSessionUserForTest(req, await authDb().user.findUniqueOrThrow({ where: { id: user.id } }));
  const out = { status: 200, body: '' };
  const res = { statusCode: 200, setHeader() {}, writeHead(code: number) { out.status = code; }, end(chunk?: string) { out.body += chunk ?? ''; out.status = (res as any).statusCode; } } as unknown as ServerResponse;
  const url = new URL(path, 'http://localhost');
  await run(() => handler(req, res, url.pathname, method, url));
  return { status: out.status, json: out.body ? JSON.parse(out.body) : null, raw: out.body };
}

beforeAll(async () => {
  setTransportForTest(mock);
  await authDb().tenant.create({ data: { id: T, name: 'API Talu OÜ', registryCode: '12345678' } });
  user = await authDb().user.create({ data: { username: `priaapi-${process.pid}`, passwordHash: '', isAdmin: true, tenantId: T } });
  mock.representedList = [{ id: 5, nimi: 'API Talu OÜ', registrikood: '12345678', isikukood: null, onVaatamiseOigus: true, onSisestamiseOigus: true, onEsitamineOigus: false, onTaielikVolitus: false }];
  mock.fieldsByYear.set(2026, [{ aasta: 2026, andmevahetuseId: '11111111-1111-4111-8111-111111111111', geom: lestSq, massiivXyId: '64812345678', poldNr: '1', poldPindala: 25, pollukultuur: null }]);
  await run(async () => {
    const field = await prisma.field.create({ data: { num: '1', name: 'Kodu', fieldCode: '64812345678' } });
    const fs = await prisma.fieldSeason.create({ data: { fieldId: field.id, year: 2026, num: '1', areaHa: 25, crop: 'Nisu', geometry: lestToWgs(lestSq) as any } });
    seasonId = fs.id;
    // Karjatamine on klassifikaatori algandmetes (ei vaja live-platvormi ridade lisamist)
    const wt = await prisma.workType.create({ data: { name: 'Karjatus', phase: 'PREPARATION', priaCode: 'Karjatamine' } });
    const fw = await prisma.fieldWork.create({ data: { fieldSeasonId: fs.id, workTypeId: wt.id, phase: 'PREPARATION' } });
    entryId = (await prisma.workEntry.create({ data: { fieldWorkId: fw.id, date: new Date('2026-04-02T00:00:00Z') } })).id;
    const seedCat = await tenantTransaction((tx) => systemCategoryId(tx, 'SEED'));
    seedArticleId = (await prisma.article.create({ data: { name: 'Talinisu', categoryId: seedCat, unit: 'kg' } })).id;
  });
  testFertId = (await prisma.priaFertilizer.create({ data: { regNo: `test-fert-${process.pid}`, name: `Testväetis ${process.pid}` } })).id;
});

afterAll(async () => {
  setTransportForTest(undefined);
  clearPriaAccess();
  await run(async () => {
    await prisma.priaActivitySync.deleteMany({}); await prisma.priaYearState.deleteMany({});
    await prisma.workEntryLine.deleteMany({}); await prisma.workEntry.deleteMany({}); await prisma.fieldWork.deleteMany({}); await prisma.workType.deleteMany({});
    await prisma.fieldSeason.deleteMany({}); await prisma.field.deleteMany({}); await prisma.priaField.deleteMany({});
    await prisma.stockDocument.deleteMany({}); await prisma.articleStock.deleteMany({}); await prisma.article.deleteMany({});
    await prisma.articleCategory.deleteMany({}); await prisma.warehouse.deleteMany({});
  }).catch((e) => console.error('Testi puhastus ebaõnnestus', e));
  await prisma.priaFertilizer.deleteMany({ where: { id: testFertId } }).catch(() => {});
  await authDb().user.deleteMany({ where: { id: user.id } });
  await authDb().tenant.deleteMany({ where: { id: T } });
});

describe('/api/pria', () => {
  it('sisselogimata 401', async () => {
    expect((await call('GET', '/api/pria/access', undefined, handlePriaApi, true)).status).toBe(401);
  });

  it('isikukood: vale 400, õige salvestub maskituna', async () => {
    expect((await call('GET', '/api/pria/access')).json.state).toBe('NO_PERSONAL_CODE');
    expect((await call('PUT', '/api/pria/personal-code', { personalCode: '37605030298', country: 'EST' })).status).toBe(400);
    const ok = await call('PUT', '/api/pria/personal-code', { personalCode: '37605030299', country: 'EST' });
    expect(ok.json).toEqual({ personalCodeMasked: '3760******9' });
    const acc = await call('GET', '/api/pria/access');
    expect(acc.json).toMatchObject({ state: 'OK', clientId: 5 });
    expect(acc.raw).not.toContain('37605030299'); // täiskood ei lähe kliendile
  });

  it('isikukood: salvestamise viga ei vii isikukoodi veateatega välja', async () => {
    const spy = vi.spyOn(prisma.user, 'update').mockRejectedValueOnce(new Error('Invalid prisma.user.update() data: { personalCode: "37605030299" }'));
    try {
      const r = await call('PUT', '/api/pria/personal-code', { personalCode: '37605030299', country: 'EST' });
      expect(r.status).toBe(500);
      expect(r.raw).not.toContain('37605030299');
    } finally { spy.mockRestore(); }
  });

  it('isikukood: tühik ja mitte-ASCII märk 400 (X-Road päis)', async () => {
    const r = await call('PUT', '/api/pria/personal-code', { personalCode: '010101 123A', country: 'FIN' });
    expect(r.status).toBe(400);
    expect(r.json.error).toMatch(/Isikukood/);
    expect((await call('PUT', '/api/pria/personal-code', { personalCode: '010101-123Ä', country: 'FIN' })).status).toBe(400);
  });

  it('admin saab juba valitud PRIA kliendi teise esindatava vastu vahetada; esindamata klient 400', async () => {
    const rep = (id: number) => ({ id, nimi: `Klient ${id}`, registrikood: id === 5 ? '12345678' : '0000', isikukood: null, onVaatamiseOigus: true, onSisestamiseOigus: true, onEsitamineOigus: false, onTaielikVolitus: false });
    const before = mock.representedList;
    mock.representedList = [rep(5), rep(6)];
    clearPriaAccess();
    expect((await call('GET', '/api/pria/access')).json).toMatchObject({ state: 'OK', clientId: 5 });
    expect((await call('POST', '/api/pria/client', { clientId: 99 })).status).toBe(400);
    expect((await authDb().tenant.findUniqueOrThrow({ where: { id: T } })).priaClientId).toBe(5n);
    expect((await call('POST', '/api/pria/client', { clientId: 6 })).json).toEqual({ success: true });
    expect((await authDb().tenant.findUniqueOrThrow({ where: { id: T } })).priaClientId).toBe(6n);
    expect((await call('GET', '/api/pria/access')).json).toMatchObject({ state: 'OK', clientId: 6 });
    // tagasi
    expect((await call('POST', '/api/pria/client', { clientId: 5 })).json).toEqual({ success: true });
    mock.representedList = before; clearPriaAccess();
  });

  it('registry-matches POST: tundmatu id → 400 ja midagi ei rakendu; kehtiv → updated', async () => {
    const bad = await call('POST', '/api/pria/registry-matches', { items: [
      { kind: 'FERTILIZER', targetId: seedArticleId, registryId: testFertId },
      { kind: 'FERTILIZER', targetId: seedArticleId, registryId: 'olematu-id' }] });
    expect(bad.status).toBe(400);
    expect(bad.json.error).toMatch(/Registri/);
    expect((await run(() => prisma.article.findUniqueOrThrow({ where: { id: seedArticleId } }))).priaFertilizerId).toBeNull();
    expect((await call('POST', '/api/pria/registry-matches', { items: [null] })).status).toBe(400);
    expect((await call('POST', '/api/pria/registry-matches', { items: [{ kind: 'MUU', targetId: 'x', registryId: 'y' }] })).status).toBe(400);
    // Registriväline märge ei tohi jääda registri viitega kaasa
    await run(() => prisma.article.update({ where: { id: seedArticleId }, data: { priaOffRegister: true } }));
    expect((await call('POST', '/api/pria/registry-matches', { items: [{ kind: 'FERTILIZER', targetId: seedArticleId, registryId: testFertId }] })).json).toEqual({ updated: 1 });
    const linked = await run(() => prisma.article.findUniqueOrThrow({ where: { id: seedArticleId } }));
    expect(linked.priaFertilizerId).toBe(testFertId);
    expect(linked.priaOffRegister).toBe(false);
    await run(() => prisma.article.update({ where: { id: seedArticleId }, data: { priaFertilizerId: null } }));
  });

  it('põllu sidumine: uus sidumine eemaldab sama PRIA põllu eelmiselt hooajalt', async () => {
    const pf = await run(() => prisma.priaField.create({ data: { year: 2026, exchangeId: '22222222-2222-4222-8222-222222222222', fieldNo: '9', areaHa: 1, geometry: {}, raw: {}, fetchedAt: new Date() } }));
    const other = await run(async () => (await prisma.fieldSeason.create({ data: { fieldId: (await prisma.field.create({ data: { num: '2', name: 'Teine', fieldCode: '64800000002' } })).id, year: 2026, num: '1', areaHa: 1, crop: 'x', geometry: {}, priaFieldId: pf.id, priaLinkMode: 'MANUAL' } })).id);
    expect((await call('PUT', `/api/pria/field-links/${seasonId}`, { priaFieldId: pf.id, mode: 'MANUAL' })).json).toEqual({ success: true });
    const rows = await run(() => prisma.fieldSeason.findMany({ where: { id: { in: [seasonId, other] } }, select: { id: true, priaFieldId: true } }));
    expect(rows.find((r) => r.id === seasonId)!.priaFieldId).toBe(pf.id);
    expect(rows.find((r) => r.id === other)!.priaFieldId).toBeNull();
    await run(async () => { await prisma.fieldSeason.update({ where: { id: seasonId }, data: { priaFieldId: null, priaLinkMode: null } }); await prisma.fieldSeason.delete({ where: { id: other } }); await prisma.field.deleteMany({ where: { name: 'Teine' } }); await prisma.priaField.delete({ where: { id: pf.id } }); });
  });

  it('põllu sidumine: lukus hooajal ja tavakasutajal 403, seosed ei muutu', async () => {
    const pf = await run(() => prisma.priaField.create({ data: { year: 2026, exchangeId: '33333333-3333-4333-8333-333333333333', fieldNo: '8', areaHa: 1, geometry: {}, raw: {}, fetchedAt: new Date() } }));
    const linkOf = () => run(async () => (await prisma.fieldSeason.findUniqueOrThrow({ where: { id: seasonId } })).priaFieldId);
    try {
      await run(() => prisma.season.create({ data: { year: 2026, name: 'Hooaeg 2026', isLocked: true } }));
      const locked = await call('PUT', `/api/pria/field-links/${seasonId}`, { priaFieldId: pf.id, mode: 'MANUAL' });
      expect(locked.status).toBe(403);
      expect(locked.json.error).toContain('2026 on lukus');
      expect(await linkOf()).toBeNull();
      expect((await call('GET', '/api/pria/field-links?year=2026')).json.locked).toBe(true);
      await run(() => prisma.season.updateMany({ where: { year: 2026 }, data: { isLocked: false } }));
      await authDb().user.update({ where: { id: user.id }, data: { isAdmin: false } });
      const worker = await call('PUT', `/api/pria/field-links/${seasonId}`, { priaFieldId: pf.id, mode: 'MANUAL' });
      expect(worker.status).toBe(403);
      expect(worker.json.error).toContain('admin');
      expect(await linkOf()).toBeNull();
      expect((await call('GET', '/api/pria/field-links?year=2026')).json.locked).toBe(false);
    } finally {
      await authDb().user.update({ where: { id: user.id }, data: { isAdmin: true } });
      await run(async () => {
        await prisma.fieldSeason.update({ where: { id: seasonId }, data: { priaFieldId: null, priaLinkMode: null } });
        await prisma.season.deleteMany({ where: { year: 2026 } });
        await prisma.priaField.delete({ where: { id: pf.id } });
      });
    }
  });

  it('kande PRIA seis: tundmatu kanne 404', async () => {
    const r = await call('GET', '/api/pria/entry/olematu-kanne');
    expect(r.status).toBe(404);
    expect(r.json.error).toMatch(/Kannet/);
  });

  it('PRIA väljas → toomine ja saatmine keelduvad selge teatega', async () => {
    setTransportForTest(null); clearPriaAccess();
    const f = await call('POST', '/api/pria/fetch', { year: 2026 });
    expect(f.status).toBe(503);
    expect(f.json.error).toBe('PRIA ühendus pole seadistatud');
    expect((await call('POST', '/api/pria/send', { year: 2026, entryIds: [entryId] })).status).toBe(503);
    setTransportForTest(mock); clearPriaAccess();
  });

  it('PRIA kinni → 503 selge teatega, stack\'i pole', async () => {
    mock.closed = true; clearPriaAccess();
    const r = await call('POST', '/api/pria/fetch', { year: 2026 });
    mock.closed = false; clearPriaAccess();
    expect(r.status).toBe(503);
    expect(r.raw).not.toMatch(/at .*\.ts/);
  });

  it('enne toomist saata ei saa; toomine seob; koondvaade näitab valmis kannet; saatmine', async () => {
    expect((await call('POST', '/api/pria/send', { year: 2026, entryIds: [entryId] })).status).toBe(409);
    expect((await call('POST', '/api/pria/fetch', { year: 2026 })).json).toMatchObject({ fields: 1, autoLinked: 1 });
    const ov = await call('GET', '/api/pria/overview?year=2026');
    expect(ov.json.rows.map((r: any) => [r.entryId, r.status])).toEqual([[entryId, 'READY']]);
    expect((await call('POST', '/api/pria/send', { year: 2026, entryIds: [entryId] })).json).toMatchObject({ added: 1, aborted: null });
    expect((await call('GET', `/api/pria/entry/${entryId}`)).json.status).toBe('SENT');
    // Kandekaartide päring: mitu kannet korraga, tundmatu id jääb vastusest välja
    expect((await call('GET', `/api/pria/entry-states?ids=${entryId},olematu-kanne`)).json).toEqual({ [entryId]: 'SENT' });
    expect((await call('GET', '/api/pria/entry-states?ids=')).json).toEqual({});
  });

  it('kande salvestus ilma PRIA väljadeta ei kustuta välja jätmise märget ega külvirea välju', async () => {
    await run(() => prisma.workEntry.update({ where: { id: entryId }, data: { priaExcluded: true } }));
    const line = await run(() => prisma.workEntryLine.create({ data: { entryId, kind: 'MATERIAL', articleId: seedArticleId, label: 'Talinisu', quantity: 5, unit: 'kg', priaSeedCertificate: 'EL_SERT', priaTreated: true } }));
    const r = await call('PUT', `/api/work-entries/${entryId}`, { date: '2026-04-02', articles: [{ articleId: seedArticleId, quantity: 7 }] }, handleFieldWorks);
    expect(r.status).toBe(200);
    expect((await run(() => prisma.workEntry.findUniqueOrThrow({ where: { id: entryId } }))).priaExcluded).toBe(true);
    const lines = await run(() => prisma.workEntryLine.findMany({ where: { entryId, kind: 'MATERIAL' } }));
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ quantity: 7, priaSeedCertificate: 'EL_SERT', priaTreated: true });
    expect(lines[0].id).not.toBe(line.id);
    expect(r.json).toMatchObject({ priaExcluded: true });
    expect(r.json.articles[0]).toMatchObject({ priaSeedCertificate: 'EL_SERT', priaTreated: true });
    // Võtmega keha kirjutab üle
    const r2 = await call('PUT', `/api/work-entries/${entryId}`, { date: '2026-04-02', priaExcluded: false, priaSoilSampleYear: 2025.4, articles: [{ articleId: seedArticleId, quantity: 7, pria: { priaSeedCertificate: null, priaUndersown: true } }] }, handleFieldWorks);
    expect(r2.json).toMatchObject({ priaExcluded: false, priaSoilSampleYear: 2025 });
    expect(r2.json.articles[0]).toMatchObject({ priaSeedCertificate: null, priaTreated: null, priaUndersown: true });
  });

  it('vaatamisõigusega saata ei saa (403)', async () => {
    mock.representedList[0].onSisestamiseOigus = false;
    clearPriaAccess();
    expect((await call('POST', '/api/pria/send', { year: 2026, entryIds: [entryId] })).status).toBe(403);
  });
});
