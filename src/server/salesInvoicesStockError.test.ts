// Müügiarve laokannete eemaldamise vead (StockValidationError) muutuvad SalesInvoiceError-iks (live-andmebaas, oma testettevõte).
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { prisma, authDb, runAsTenant, tenantTransaction } from './db';
import { StockValidationError } from './stock';
import { saveSalesInvoice, deleteSalesInvoice, SalesInvoiceError } from './salesInvoices';
import type { SalesInvoiceInput } from '../types/salesInvoice';

const hold = vi.hoisted(() => ({ fail: false }));
vi.mock('./stock', async (orig) => {
  const actual = await orig<typeof import('./stock')>();
  return {
    ...actual,
    deleteStockDocument: async (...a: Parameters<typeof actual.deleteStockDocument>) => {
      if (hold.fail) throw new actual.StockValidationError('Laos on ülekandeks saadaval 1 t.');
      return actual.deleteStockDocument(...a);
    }
  };
});

const T = `test-tenant-salesinv-err-${process.pid}`;
const run = <R>(fn: () => Promise<R>): Promise<R> => runAsTenant(T, async () => await fn());
const tx = <R>(fn: Parameters<typeof tenantTransaction<R>>[0]) => run(() => tenantTransaction(fn));
const s = { wh: '', grain: '', buyer: '' };
const inv = (): SalesInvoiceInput => ({
  invoiceNo: 'E-1', date: '2026-03-10', dueDate: null, buyerId: s.buyer, contractNo: null, factoringContractNo: null, vatRate: 24,
  warehouseId: s.wh, creditOfId: null, notes: null,
  lines: [{ articleId: s.grain, description: null, buyerCode: null, quantity: 1, unitPrice: 100, amount: 100, grainLoadId: null, warehouseId: null }]
});

beforeAll(async () => {
  await authDb().tenant.create({ data: { id: T, name: 'Test müügiarve vead' } });
  await run(async () => {
    s.wh = (await prisma.warehouse.create({ data: { name: 'Ladu' } })).id;
    const goods = await prisma.articleCategory.create({ data: { name: 'Tera', group: 'PRODUCE' } });
    s.grain = (await prisma.article.create({ data: { name: 'Nisu', categoryId: goods.id, unit: 't' } })).id;
    s.buyer = (await prisma.relatedParty.create({ data: { name: 'Kevili', roles: ['CUSTOMER'] } })).id;
  });
});

afterAll(async () => {
  hold.fail = false;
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

describe('müügiarve laokannete eemaldamise vead', () => {
  it('muutmisel ja kustutamisel tuleb laovea tekst SalesInvoiceError-ina', async () => {
    const id = await tx((t) => saveSalesInvoice(t, null, inv()));
    hold.fail = true;
    const edit = tx((t) => saveSalesInvoice(t, id, inv()));
    await expect(edit).rejects.toBeInstanceOf(SalesInvoiceError);
    await expect(edit).rejects.toThrow('Laos on ülekandeks saadaval 1 t.');
    const del = tx((t) => deleteSalesInvoice(t, id));
    await expect(del).rejects.toBeInstanceOf(SalesInvoiceError);
    await expect(del).rejects.not.toBeInstanceOf(StockValidationError);
    hold.fail = false;
    expect(await run(() => prisma.salesInvoice.count())).toBe(1);
    await tx((t) => deleteSalesInvoice(t, id));
  });
});
