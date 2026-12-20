// Müügiarvete HTTP API: õigused, salvestamise ring, PDF sisendi kontroll, manused (live-andmebaas, ajutine ettevõte).
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Readable } from 'stream';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { IncomingMessage, ServerResponse } from 'http';
import { prisma, authDb, runAsTenant, tenantTransaction } from './db';
import { setSessionUserForTest } from './authGate';
import { saveStockDocument } from './stock';
import { handleSalesInvoices } from './salesInvoiceApi';
import { handleAttachments } from './attachmentsApi';
import { multipartBody } from './testMultipart';
import { buildPdf } from './testPdf';
import { MAX_PDF_BYTES } from '../services/attachmentTypes';

const T = `test-tenant-salesinvapi-${process.pid}`;
const run = <R>(fn: () => Promise<R>): Promise<R> => runAsTenant(T, async () => await fn());
const mk = (name: string, finance: boolean) => ({
  id: `sia-${name}-${process.pid}`, username: `sia-${name}-${process.pid}`, displayName: null, passwordHash: '', isActive: true,
  isAdmin: false, isFinanceManager: finance, mustChangePassword: false, tenantId: T
});
const FIN = mk('fin', true);
const WORKER = mk('worker', false);
const s = { wh: '', grain: '', buyer: '' };
let dir = '';

type Who = ReturnType<typeof mk>;
async function call(who: Who, method: string, path: string, body?: unknown, raw?: { data: Buffer; type: string }) {
  const payload = raw ? raw.data : body === undefined ? Buffer.alloc(0) : Buffer.from(JSON.stringify(body));
  const req = Object.assign(Readable.from(payload.length ? [payload] : []), {
    method, url: path, headers: { host: 'localhost', 'content-type': raw?.type ?? 'application/json', 'content-length': String(payload.length) }, socket: {}
  }) as unknown as IncomingMessage;
  setSessionUserForTest(req, who);
  const out = { status: 200, body: '' };
  const res = {
    statusCode: 200,
    setHeader() {}, writeHead(code: number) { out.status = code; },
    end(chunk?: string) { out.body += chunk ?? ''; out.status = (res as any).statusCode; }
  } as unknown as ServerResponse;
  const url = new URL(path, 'http://localhost');
  await run(() => handleSalesInvoices(req, res, url.pathname, method, url));
  return { status: out.status, json: out.body ? JSON.parse(out.body) : null };
}

async function attach(who: Who, invoiceId: string) {
  const mp = multipartBody({ ownerType: 'salesInvoice', ownerId: invoiceId }, [{ name: 'file', filename: 'arve.pdf', data: buildPdf('Arve OA-1'), type: 'application/pdf' }]);
  const req = Object.assign(Readable.from([mp.body]), {
    method: 'POST', url: '/api/attachments', headers: { host: 'localhost', 'content-type': mp.contentType, 'content-length': String(mp.body.length) }, socket: {}
  }) as unknown as IncomingMessage;
  setSessionUserForTest(req, who);
  const out = { status: 200, body: '' };
  const res = {
    statusCode: 200, headersSent: false,
    setHeader() {}, getHeader() { return undefined; }, writeHead(code: number) { out.status = code; },
    end(chunk?: string) { out.body += chunk ?? ''; out.status = (res as any).statusCode; }
  } as unknown as ServerResponse;
  const url = new URL('/api/attachments', 'http://localhost');
  await runAsTenant(T, () => handleAttachments(req, res, url.pathname, 'POST', url), who.username);
  return { status: out.status, json: out.body ? JSON.parse(out.body) : null };
}

const body = (over: object = {}) => ({
  invoiceNo: 'OA-1', date: '2026-03-10', dueDate: null, buyerId: s.buyer, contractNo: null, factoringContractNo: null, vatRate: 24,
  warehouseId: s.wh, creditOfId: null, notes: null,
  lines: [{ articleId: s.grain, description: null, buyerCode: null, quantity: 10, unitPrice: 205, amount: 2050, grainLoadId: null, warehouseId: null }],
  ...over
});

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'teris-siapi-'));
  process.env.ATTACHMENTS_DIR = dir;
  await authDb().tenant.create({ data: { id: T, name: 'Test müügiarve API' } });
  await authDb().user.createMany({ data: [FIN, WORKER] });
  await run(async () => {
    s.wh = (await prisma.warehouse.create({ data: { name: 'Rõngu' } })).id;
    const goods = await prisma.articleCategory.create({ data: { name: 'Tera', group: 'PRODUCE' } });
    s.grain = (await prisma.article.create({ data: { name: 'Nisu', categoryId: goods.id, unit: 't' } })).id;
    s.buyer = (await prisma.relatedParty.create({ data: { name: 'Kevili', roles: ['CUSTOMER'] } })).id;
    await tenantTransaction((t) => saveStockDocument(t, null, {
      kind: 'RECEIPT', date: new Date('2026-01-01T00:00:00Z'), warehouseId: s.wh, toWarehouseId: null, supplierId: null, documentNo: null, writeOffReason: null, notes: null,
      lines: [{ articleId: s.grain, quantity: 100, amount: 15000 }]
    }));
  });
});

afterAll(async () => {
  await run(async () => {
    await prisma.attachment.deleteMany({});
    await prisma.salesInvoice.deleteMany({});
    await prisma.stockDocument.deleteMany({});
    await prisma.articleStock.deleteMany({});
    await prisma.article.deleteMany({});
    await prisma.articleCategory.deleteMany({});
    await prisma.warehouse.deleteMany({});
    await prisma.relatedParty.deleteMany({});
  }).catch((e) => console.error('Testi puhastus ebaõnnestus', e));
  await authDb().user.deleteMany({ where: { tenantId: T } });
  await authDb().tenant.deleteMany({ where: { id: T } });
  await rm(dir, { recursive: true, force: true });
});

describe('õigused', () => {
  it('töötaja saab kõigil teedel 403', async () => {
    const FORBIDDEN = { error: 'Müügiarved on nähtavad ainult finantsjuhile ja adminile' };
    for (const [m, p] of [['GET', '/api/sales-invoices'], ['GET', '/api/sales-invoices/x'], ['POST', '/api/sales-invoices'], ['PUT', '/api/sales-invoices/x'], ['DELETE', '/api/sales-invoices/x'], ['POST', '/api/sales-invoices/parse-pdf']] as const) {
      const r = await call(WORKER, m, p, m === 'GET' || m === 'DELETE' ? undefined : {});
      expect([m, p, r.status, r.json]).toEqual([m, p, 403, FORBIDDEN]);
    }
  });
});

describe('arve ring', () => {
  let id = '';
  it('POST loob, GET loeb, loend filtreerib', async () => {
    const r = await call(FIN, 'POST', '/api/sales-invoices', body());
    expect(r.status).toBe(200);
    id = r.json.id;
    expect(r.json).toMatchObject({ invoiceNo: 'OA-1', buyerName: 'Kevili', totalNet: 2050 });
    expect((await call(FIN, 'GET', `/api/sales-invoices/${id}`)).json.id).toBe(id);
    expect((await call(FIN, 'GET', '/api/sales-invoices')).json).toHaveLength(1);
    expect((await call(FIN, 'GET', `/api/sales-invoices?buyerId=${s.buyer}&q=OA-1`)).json).toHaveLength(1);
    expect((await call(FIN, 'GET', '/api/sales-invoices?q=puudub')).json).toHaveLength(0);
  });
  it('PUT muudab', async () => {
    const r = await call(FIN, 'PUT', `/api/sales-invoices/${id}`, body({ notes: 'muudetud' }));
    expect(r.status).toBe(200);
    expect(r.json).toMatchObject({ id, notes: 'muudetud' });
  });
  it('vigane sisend annab 400, tundmatu id 404', async () => {
    expect((await call(FIN, 'POST', '/api/sales-invoices', body({ invoiceNo: '' }))).status).toBe(400);
    expect((await call(FIN, 'POST', '/api/sales-invoices', body({ buyerId: 'olematu' }))).status).toBe(400);
    expect((await call(FIN, 'GET', '/api/sales-invoices/olematu')).status).toBe(404);
  });
  it('manus: töötaja 403, finantsjuht 200', async () => {
    const denied = await attach(WORKER, id);
    expect(denied.status).toBe(403);
    expect(denied.json).toEqual({ error: 'Müügiarved on nähtavad ainult finantsjuhile ja adminile' });
    const ok = await attach(FIN, id);
    expect(ok.status).toBe(200);
    expect(ok.json).toMatchObject({ ownerType: 'salesInvoice', ownerId: id });
  });
  it('DELETE kustutab koos laokannetega ja manustega', async () => {
    const r = await call(FIN, 'DELETE', `/api/sales-invoices/${id}`);
    expect(r).toEqual({ status: 200, json: { success: true } });
    expect(await run(() => prisma.stockDocument.count({ where: { salesInvoiceId: id } }))).toBe(0);
    expect((await call(FIN, 'GET', `/api/sales-invoices/${id}`)).status).toBe(404);
  });
});

describe('parse-pdf', () => {
  it('mitte-PDF keha annab 400', async () => {
    const r = await call(FIN, 'POST', '/api/sales-invoices/parse-pdf', undefined, { data: Buffer.from('see pole pdf'), type: 'application/pdf' });
    expect(r).toEqual({ status: 400, json: { error: 'Fail pole PDF' } });
  });
  it('tühi keha annab 400', async () => {
    expect((await call(FIN, 'POST', '/api/sales-invoices/parse-pdf', undefined, { data: Buffer.alloc(0), type: 'application/pdf' })).status).toBe(400);
  });
  it('üle piiri keha annab 413', async () => {
    const big = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(MAX_PDF_BYTES + 1)]);
    expect((await call(FIN, 'POST', '/api/sales-invoices/parse-pdf', undefined, { data: big, type: 'application/pdf' })).status).toBe(413);
  });
  it('rikutud PDF (%PDF-garbage) annab NO_TEXT, mitte 500', async () => {
    const r = await call(FIN, 'POST', '/api/sales-invoices/parse-pdf', undefined, { data: Buffer.from('%PDF-garbage'), type: 'application/pdf' });
    expect(r).toEqual({ status: 200, json: { ok: false, reason: 'NO_TEXT' } });
  });
  it('tundmatu vormingu PDF annab ettepaneku asemel põhjuse ega salvesta midagi', async () => {
    const r = await call(FIN, 'POST', '/api/sales-invoices/parse-pdf', undefined, { data: buildPdf('Suvaline tekst'), type: 'application/pdf' });
    expect(r.status).toBe(200);
    expect(r.json).toEqual({ ok: false, reason: 'UNKNOWN_FORMAT' });
    expect(await run(() => prisma.salesInvoice.count())).toBe(0);
  });
});
