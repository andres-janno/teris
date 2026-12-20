// Müügiarved: salvestamine, laokanded, omahind ja marginaal, koormate kontroll (live-andmebaas, oma testettevõte).
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { prisma, authDb, runAsTenant, tenantTransaction } from './db';
import { saveStockDocument } from './stock';
import { saveSalesInvoice, deleteSalesInvoice, salesInvoiceDto, listSalesInvoices, SalesInvoiceError } from './salesInvoices';
import type { SalesInvoiceInput } from '../types/salesInvoice';

const T = `test-tenant-salesinv-${process.pid}`;
const run = <R>(fn: () => Promise<R>): Promise<R> => runAsTenant(T, async () => await fn());
const tx = <R>(fn: Parameters<typeof tenantTransaction<R>>[0]) => run(() => tenantTransaction(fn));
const s = { rongu: '', salv: '', grain: '', service: '', buyer: '', other: '', load: '' };

const inv = (no: string, lines: Partial<SalesInvoiceInput['lines'][number]>[], extra: Partial<SalesInvoiceInput> = {}): SalesInvoiceInput => ({
  invoiceNo: no, date: '2026-03-10', dueDate: null, buyerId: s.buyer, contractNo: null, factoringContractNo: null, vatRate: 24,
  warehouseId: s.rongu, creditOfId: null, notes: null, ...extra,
  lines: lines.map((l) => ({ articleId: s.grain, description: null, buyerCode: null, quantity: 10, unitPrice: 205, amount: 2050, grainLoadId: null, warehouseId: null, ...l }))
});
const qty = (warehouseId: string) => run(async () => (await prisma.articleStock.findFirst({ where: { articleId: s.grain, warehouseId } }))?.qty ?? 0);
const save = (id: string | null, i: SalesInvoiceInput) => tx((t) => saveSalesInvoice(t, id, i));
let first = '';

beforeAll(async () => {
  await authDb().tenant.create({ data: { id: T, name: 'Test müügiarved' } });
  await run(async () => {
    s.rongu = (await prisma.warehouse.create({ data: { name: 'Rõngu' } })).id;
    s.salv = (await prisma.warehouse.create({ data: { name: 'Salv' } })).id;
    const goods = await prisma.articleCategory.create({ data: { name: 'Tera', group: 'PRODUCE' } });
    const svc = await prisma.articleCategory.create({ data: { name: 'Teenus', group: 'SERVICE' } });
    s.grain = (await prisma.article.create({ data: { name: 'Nisu', categoryId: goods.id, unit: 't' } })).id;
    s.service = (await prisma.article.create({ data: { name: 'Vedu', categoryId: svc.id, unit: 'tk' } })).id;
    s.buyer = (await prisma.relatedParty.create({ data: { name: 'Kevili', roles: ['CUSTOMER'] } })).id;
    s.other = (await prisma.relatedParty.create({ data: { name: 'Tarnija', roles: ['SUPPLIER'] } })).id;
    s.load = (await prisma.grainLoad.create({ data: { waybillNo: 'LOI1', date: new Date('2026-03-01T00:00:00Z'), terminal: 'Rõngu', goods: '00NISU', wetTonnes: 18, netTonnes: 17.1 } })).id;
    await tenantTransaction((t) => saveStockDocument(t, null, {
      kind: 'RECEIPT', date: new Date('2026-01-01T00:00:00Z'), warehouseId: s.rongu, toWarehouseId: null, supplierId: null, documentNo: null, writeOffReason: null, notes: null,
      lines: [{ articleId: s.grain, quantity: 100, amount: 15000 }]
    }));
  });
});

afterAll(async () => {
  await run(async () => {
    await prisma.salesInvoice.deleteMany({});
    await prisma.stockDocument.deleteMany({});
    await prisma.grainLoad.deleteMany({});
    await prisma.articleStock.deleteMany({});
    await prisma.article.deleteMany({});
    await prisma.articleCategory.deleteMany({});
    await prisma.warehouse.deleteMany({});
    await prisma.relatedParty.deleteMany({});
  }).catch((e) => console.error('Testi puhastus ebaõnnestus', e));
  await authDb().tenant.deleteMany({ where: { id: T } });
});

describe('müügiarved', () => {
  it('salvestamine loob ühe mahakandmise, omahind ja marginaal tulevad FIFO-st', async () => {
    first = await save(null, inv('OA-1', [{ quantity: 10, amount: 2050 }, { quantity: 5, amount: 1025 }]));
    const docs = await run(() => prisma.stockDocument.findMany({ where: { salesInvoiceId: first } }));
    expect(docs).toHaveLength(1);
    expect(docs[0]).toMatchObject({ kind: 'WRITE_OFF', writeOffReason: 'SOLD', documentNo: 'OA-1', salesInvoiceId: first });
    expect(docs[0].date.toISOString().slice(0, 10)).toBe('2026-03-10');
    expect(await qty(s.rongu)).toBe(85);
    const dto = await tx((t) => salesInvoiceDto(t, first));
    expect(dto).toMatchObject({ costTotal: 2250, marginTotal: 825, totalNet: 3075, buyerName: 'Kevili' });
    expect(dto.lines.map((l) => l.fifoCost)).toEqual([1500, 750]);
    expect(dto.stockDocumentIds).toHaveLength(1);
  });

  it('muutmine ehitab laokanded uuesti; miinus on lubatud', async () => {
    await save(first, inv('OA-1', [{ quantity: 12, amount: 2460 }, { quantity: 5, amount: 1025, warehouseId: s.salv }]));
    expect(await qty(s.rongu)).toBe(88);
    expect(await qty(s.salv)).toBe(-5);
    expect((await tx((t) => salesInvoiceDto(t, first))).stockDocumentIds).toHaveLength(2);
  });

  it('tagastus kreeditarvega loob arvele võtmise', async () => {
    const credit = await save(null, inv('KA-1', [{ quantity: -2, amount: -410 }], { creditOfId: first }));
    const docs = await run(() => prisma.stockDocument.findMany({ where: { salesInvoiceId: credit } }));
    expect(docs.map((d) => [d.kind, d.warehouseId])).toEqual([['RECEIPT', s.rongu]]);
    expect(await qty(s.rongu)).toBe(90);
    const dto = await tx((t) => salesInvoiceDto(t, credit));
    expect(dto.lines[0].fifoCost).toBeNull();
    expect(dto.creditOfNo).toBe('OA-1');
    await tx((t) => deleteSalesInvoice(t, credit));
    expect(await qty(s.rongu)).toBe(88);
  });

  it('kreeditarve algne arve peab olema olemas, sama ostjaga ja mitte arve ise', async () => {
    const other = (await run(() => prisma.relatedParty.create({ data: { name: 'Teine ostja', roles: ['CUSTOMER'] } }))).id;
    await expect(save(null, inv('KA-3', [{ quantity: -1, amount: -205 }], { creditOfId: first, buyerId: other }))).rejects.toThrow('Kreeditarve ostja peab olema sama');
    await expect(save(first, inv('OA-1', [{}], { creditOfId: first }))).rejects.toThrow('Arve ei saa olla iseenda kreeditarve');
    await run(() => prisma.relatedParty.delete({ where: { id: other } }));
  });

  it('raha- ja teenuserida laokannet ei loo', async () => {
    const id = await save(null, inv('OA-2', [{ quantity: null, unitPrice: null, amount: 50 }, { articleId: s.service, quantity: 1, amount: 80 }]));
    expect(await run(() => prisma.stockDocument.count({ where: { salesInvoiceId: id } }))).toBe(0);
    await tx((t) => deleteSalesInvoice(t, id));
  });

  it('topeltarve ja ostja roll', async () => {
    await expect(save(null, inv('OA-1', [{}]))).rejects.toThrow(new SalesInvoiceError('Arve OA-1 on selle ostja kohta juba sisestatud'));
    await expect(save(null, inv('OA-3', [{}], { buyerId: s.other }))).rejects.toThrow('Osapool pole ostja');
  });

  it('koorem ei lähe üle neto kaalu', async () => {
    await save(null, inv('OA-A', [{ quantity: 9.08, amount: 100, grainLoadId: s.load }]));
    await save(null, inv('OA-B', [{ quantity: 8.02, amount: 100, grainLoadId: s.load }]));
    await expect(save(null, inv('OA-C', [{ quantity: 0.1, amount: 10, grainLoadId: s.load }]))).rejects.toThrow('Koorem LOI1 (17,1 t) on juba müüdud arvetel OA-A, OA-B');
    expect(await run(() => prisma.salesInvoice.count({ where: { invoiceNo: 'OA-C' } }))).toBe(0);
  });

  it('nimekiri filtreerib ja kustutamine taastab laoseisu', async () => {
    expect((await tx((t) => listSalesInvoices(t, { q: 'oa-a' }))).map((d) => d.invoiceNo)).toEqual(['OA-A']);
    expect((await tx((t) => listSalesInvoices(t, { from: '2026-03-11' }))).length).toBe(0);
    expect((await tx((t) => listSalesInvoices(t, { buyerId: s.buyer, articleId: s.grain }))).length).toBeGreaterThan(0);
    for (const d of await tx((t) => listSalesInvoices(t, {}))) await tx((t) => deleteSalesInvoice(t, d.id));
    expect(await qty(s.rongu)).toBe(100);
    expect(await run(() => prisma.salesInvoiceLine.count())).toBe(0);
    expect(await run(() => prisma.stockDocument.count())).toBe(1);
  });
});
