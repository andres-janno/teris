// Plaani ja kande read ilma PRIA tekstiväljadeta; koristuskande vaikeväärtused (live-andmebaas,
// ajutine ettevõte); kustutatakse testi lõpus.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Readable } from 'stream';
import type { IncomingMessage, ServerResponse } from 'http';
import { prisma, authDb, runAsTenant } from './db';
import { setSessionUserForTest } from './authGate';
import { handleFieldWorks } from './fieldWorks';

const T = `test-tenant-fwlinespria-${process.pid}`;
const run = <R>(fn: () => Promise<R>): Promise<R> => runAsTenant(T, async () => await fn());
const ADMIN = { id: `fwlp-a-${process.pid}`, username: `fwlp-a-${process.pid}`, displayName: null, passwordHash: '', isActive: true, isAdmin: true, isFinanceManager: true, mustChangePassword: false, tenantId: T };

async function call(method: string, path: string, body?: unknown) {
  const raw = body === undefined ? '' : JSON.stringify(body);
  const req = Object.assign(Readable.from(raw ? [Buffer.from(raw)] : []), {
    method, url: path, headers: { host: 'localhost', 'content-type': 'application/json' }, socket: {}
  }) as unknown as IncomingMessage;
  setSessionUserForTest(req, ADMIN);
  const out = { status: 200, body: '' };
  const res = {
    statusCode: 200,
    setHeader() {}, writeHead(code: number) { out.status = code; },
    end(chunk?: string) { out.body += chunk ?? ''; out.status = (res as any).statusCode; }
  } as unknown as ServerResponse;
  const url = new URL(path, 'http://localhost');
  await run(async () => { await handleFieldWorks(req, res, url.pathname, method, url); });
  return { status: out.status, json: out.body ? JSON.parse(out.body) : null };
}

const s = { article: '', seasonId: 0, workTypeId: '', harvestTypeId: '' };

beforeAll(async () => {
  await authDb().tenant.create({ data: { id: T, name: 'Test plaani read' } });
  await authDb().user.create({ data: { id: ADMIN.id, username: ADMIN.username, passwordHash: '', isAdmin: true, isFinanceManager: true, tenantId: T } });
  await run(async () => {
    const cat = await prisma.articleCategory.create({ data: { name: 'Testväetis', group: 'CONSUMABLE' } });
    s.article = (await prisma.article.create({ data: { name: 'Väetis 30', categoryId: cat.id, unit: 'kg', nPct: 30 } })).id;
    const f = await prisma.field.create({ data: { num: '1', name: 'Põld', fieldCode: 'FL-1' } });
    s.seasonId = (await prisma.fieldSeason.create({ data: { fieldId: f.id, year: 2026, areaHa: 5, crop: 'Oder', geometry: {} } })).id;
    s.workTypeId = (await prisma.workType.create({ data: { name: 'Väetamine', phase: 'CARE' } })).id;
    s.harvestTypeId = (await prisma.workType.create({ data: { name: 'Koristus', phase: 'HARVEST' } })).id;
  });
});

afterAll(async () => {
  await run(async () => {
    await prisma.workEntry.deleteMany({});
    await prisma.fieldWork.deleteMany({});
    await prisma.workType.deleteMany({});
    await prisma.fieldSeason.deleteMany({});
    await prisma.field.deleteMany({});
    await prisma.article.deleteMany({});
    await prisma.articleCategory.deleteMany({});
  }).catch((e) => console.error('Testi puhastus ebaõnnestus', e));
  await authDb().user.deleteMany({ where: { id: ADMIN.id } }).catch(() => {});
  await authDb().tenant.deleteMany({ where: { id: T } });
});

describe('plaani read', () => {
  it('salvestab ainult materjaliread, PRIA tekstiväljad tühjad, NPK artiklilt', async () => {
    const r = await call('POST', '/api/field-works', {
      fieldSeasonId: s.seasonId, workTypeId: s.workTypeId,
      lines: [
        { kind: 'HARVEST', label: 'Saak', unit: 't', priaKind: 'Terad' },
        { kind: 'MATERIAL', articleId: s.article, label: 'Väetis 30', unit: 'kg', ratePerHa: 100, priaKind: 'Herbitsiid', priaRegister: 'X', activeIngredient: 'Y' }
      ]
    });
    expect(r.status).toBe(200);
    const lines = await run(() => prisma.fieldWorkLine.findMany({ where: { fieldWorkId: r.json.id } }));
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ kind: 'MATERIAL', articleId: s.article, ratePerHa: 100, priaKind: null, priaRegister: null, priaSpec: null, activeIngredient: null, nKgHa: 30 });
  });
});

describe('kande read', () => {
  it('materjalirea: PRIA tekstid tühjad, nKgHa artikli sisaldusest', async () => {
    const fw = await call('POST', '/api/field-works', { fieldSeasonId: s.seasonId, workTypeId: s.workTypeId });
    const r = await call('POST', '/api/work-entries', {
      fieldWorkId: fw.json.id, date: '2026-05-01', areaHa: 5,
      articles: [{ articleId: s.article, quantity: 500, ratePerHa: 100, pria: { priaRegister: 'X', priaKind: 'Herbitsiid', activeIngredient: 'Y' } }]
    });
    expect(r.status).toBe(200);
    const line = await run(() => prisma.workEntryLine.findFirst({ where: { entryId: r.json.id, kind: 'MATERIAL' } }));
    expect(line).toMatchObject({ nKgHa: 30, priaRegister: null, priaKind: null, priaSpec: null, activeIngredient: null });
  });
  it('koristusrida: tühi saagi tüüp täidetakse vaikeväärtusega, olemasolev jääb', async () => {
    const fw = await call('POST', '/api/field-works', { fieldSeasonId: s.seasonId, workTypeId: s.harvestTypeId });
    const a = await call('POST', '/api/work-entries', { fieldWorkId: fw.json.id, date: '2026-08-01', areaHa: 5, harvest: { tonnes: 10 } });
    expect(a.status).toBe(200);
    expect(a.json.harvest).toMatchObject({ priaKind: 'TERAD', priaSpec: 'POHIKULTUUR' });
    const fw2 = await call('POST', '/api/field-works', { fieldSeasonId: s.seasonId, workTypeId: s.harvestTypeId });
    const b = await call('POST', '/api/work-entries', { fieldWorkId: fw2.json.id, date: '2026-08-02', areaHa: 5, harvest: { tonnes: 5, priaKind: 'Pallisilo', priaSpec: 'Vahekultuur' } });
    expect(b.status, JSON.stringify(b.json)).toBe(200);
    // PRIA nimi salvestatakse PRIA koodina
    expect(b.json.harvest).toMatchObject({ priaKind: 'PALLISILO', priaSpec: 'VAHEKULTUUR' });
  });
  it('GET harvest-defaults', async () => {
    const r = await call('GET', `/api/field-seasons/${s.seasonId}/harvest-defaults`);
    expect(r.status).toBe(200);
    expect(r.json).toEqual({ priaSpec: 'POHIKULTUUR', priaKind: 'PALLISILO' });
  });
});
