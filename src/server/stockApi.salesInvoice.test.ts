// Müügiarvest loodud laokanded: API näitab viidet arvele ning muutmine/kustutamine on keelatud.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Readable } from 'stream';
import type { IncomingMessage, ServerResponse } from 'http';
import { prisma, authDb, runAsTenant, tenantTransaction } from './db';
import { setSessionUserForTest } from './authGate';
import { saveStockDocument } from './stock';
import { saveSalesInvoice } from './salesInvoices';
import { handleStock } from './stockApi';
import { stockTools } from './mcp/tools/stock';

const T = `test-tenant-stocksalesinv-${process.pid}`;
const run = <R>(fn: () => Promise<R>): Promise<R> => runAsTenant(T, async () => await fn());
const ADMIN = {
  id: `stocksalesinv-u-${process.pid}`, username: `stocksalesinv-${process.pid}`, displayName: null, passwordHash: '', isActive: true,
  isAdmin: true, isFinanceManager: true, mustChangePassword: false, tenantId: T
};
const s = { wh: '', grain: '', buyer: '' };
let linkedDocId = '';
let invoiceId = '';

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
  await run(() => handleStock(req, res, url.pathname, method, url));
  return { status: out.status, json: out.body ? JSON.parse(out.body) : null };
}

beforeAll(async () => {
  await authDb().tenant.create({ data: { id: T, name: 'Test laokanded ja müügiarve' } });
  await run(async () => {
    s.wh = (await prisma.warehouse.create({ data: { name: 'Rõngu' } })).id;
    const goods = await prisma.articleCategory.create({ data: { name: 'Tera', group: 'PRODUCE' } });
    s.grain = (await prisma.article.create({ data: { name: 'Nisu', categoryId: goods.id, unit: 't' } })).id;
    s.buyer = (await prisma.relatedParty.create({ data: { name: 'Kevili', roles: ['CUSTOMER'] } })).id;
    await tenantTransaction((t) => saveStockDocument(t, null, {
      kind: 'RECEIPT', date: new Date('2026-01-01T00:00:00Z'), warehouseId: s.wh, toWarehouseId: null, supplierId: null, documentNo: null, writeOffReason: null, notes: null,
      lines: [{ articleId: s.grain, quantity: 100, amount: 15000 }]
    }));
    invoiceId = await tenantTransaction((t) => saveSalesInvoice(t, null, {
      invoiceNo: 'OA-1', date: '2026-03-10', dueDate: null, buyerId: s.buyer, contractNo: null, factoringContractNo: null, vatRate: 24,
      warehouseId: s.wh, creditOfId: null, notes: null,
      lines: [{ articleId: s.grain, description: null, buyerCode: null, quantity: 10, unitPrice: 205, amount: 2050, grainLoadId: null, warehouseId: null }]
    }));
    linkedDocId = (await prisma.stockDocument.findFirstOrThrow({ where: { salesInvoiceId: invoiceId } })).id;
  });
});

afterAll(async () => {
  await run(async () => {
    await prisma.salesInvoice.deleteMany({});
    await prisma.stockDocument.deleteMany({});
    await prisma.articleStock.deleteMany({});
    await prisma.article.deleteMany({});
    await prisma.articleCategory.deleteMany({});
    await prisma.warehouse.deleteMany({});
    await prisma.relatedParty.deleteMany({});
  }).catch((e) => console.error('Testi puhastus ebaõnnestus', e));
  await authDb().tenant.deleteMany({ where: { id: T } });
});

const MSG = 'Kanne on loodud müügiarvest OA-1 — muuda või kustuta müügiarve';
describe('arve laokanded', () => {
  it('GET annab viite arvele', async () => {
    const r = await call('GET', `/api/stock/documents/${linkedDocId}`);
    expect(r.status).toBe(200);
    expect(r.json).toMatchObject({ salesInvoiceId: invoiceId, salesInvoiceNo: 'OA-1' });
  });
  it('PUT annab 409', async () => {
    const r = await call('PUT', `/api/stock/documents/${linkedDocId}`, {
      kind: 'WRITE_OFF', date: '2026-03-10', warehouseId: s.wh, writeOffReason: 'SOLD', lines: [{ articleId: s.grain, quantity: 1 }]
    });
    expect(r.status).toBe(409);
    expect(r.json).toEqual({ error: MSG });
  });
  it('DELETE annab 409 ja kanne jääb alles', async () => {
    const r = await call('DELETE', `/api/stock/documents/${linkedDocId}`);
    expect(r.status).toBe(409);
    expect(r.json).toEqual({ error: MSG });
    expect(await run(() => prisma.stockDocument.count({ where: { id: linkedDocId } }))).toBe(1);
  });
  it('tavalise kande viited on null', async () => {
    const plain = await run(() => prisma.stockDocument.findFirstOrThrow({ where: { salesInvoiceId: null } }));
    const r = await call('GET', `/api/stock/documents/${plain.id}`);
    expect(r.json).toMatchObject({ salesInvoiceId: null, salesInvoiceNo: null });
  });
  it('AI ühendus keeldub arve kande muutmisest ja kustutamisest', async () => {
    const ctx = { user: ADMIN, license: { readOnly: false, modules: [] } } as never;
    const tool = (name: string) => stockTools.find((x) => x.name === name) as unknown as { run: (a: object, c: never) => Promise<any> };
    await expect(run(() => tool('update_stock_document').run({ documentId: linkedDocId, notes: 'x' }, ctx))).rejects.toThrow(MSG);
    await expect(run(() => tool('delete_stock_document').run({ documentId: linkedDocId }, ctx))).rejects.toThrow(MSG);
    expect(await run(() => prisma.stockDocument.count({ where: { id: linkedDocId } }))).toBe(1);
  });
});
