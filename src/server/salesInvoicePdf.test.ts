// Müügiarve PDF-i ettepanek: ostja registrikoodi järgi, koorem → artikkel ja ladu, ostja koodi ajalugu (live-andmebaas).
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { prisma, authDb, runAsTenant, tenantTransaction } from './db';
import { saveSalesInvoice } from './salesInvoices';
import { enrichProposal, proposalFromPdfText } from './salesInvoicePdf';
import { parseInvoicePdfText } from '../services/salesInvoicePdf';
import type { PdfInvoiceProposal } from '../types/salesInvoice';

const T = `test-tenant-salespdf-${process.pid}`;
const run = <R>(fn: () => Promise<R>): Promise<R> => runAsTenant(T, async () => await fn());
const tx = <R>(fn: Parameters<typeof tenantTransaction<R>>[0]) => run(() => tenantTransaction(fn));
const s = { rongu: '', other: '', nisu: '', earlier: '', buyer: '', noRole: '', load: '', transferLoad: '', transferArticle: '' };
const text = readFileSync(new URL('../services/salesInvoicePdf/__fixtures__/kevili-OA-057291.txt', import.meta.url), 'utf8');

const proposal = (over: Partial<PdfInvoiceProposal> = {}, lines: Partial<PdfInvoiceProposal['lines'][number]>[] = [{}]): PdfInvoiceProposal => ({
  format: 'KEVILI', invoiceNo: 'X-1', date: '2026-07-23', dueDate: null, buyerRegCode: '11107675', buyerName: 'Kevili', contractNo: null, factoringContractNo: null,
  vatRate: 24, totalNet: 100, vat: 24, totalGross: 124, ...over,
  lines: lines.map((l) => ({ buyerCode: '01TOIDUNISU I', description: 'Nisu', unit: 't', quantity: 1, unitPrice: 100, amount: 100, waybillNo: null, ...l }))
});

beforeAll(async () => {
  await authDb().tenant.create({ data: { id: T, name: 'Test PDF ettepanek' } });
  await run(async () => {
    s.rongu = (await prisma.warehouse.create({ data: { name: 'Rõngu' } })).id;
    s.other = (await prisma.warehouse.create({ data: { name: 'Salv' } })).id;
    const cat = await prisma.articleCategory.create({ data: { name: 'Tera', group: 'PRODUCE' } });
    s.nisu = (await prisma.article.create({ data: { name: 'Nisu terad', categoryId: cat.id, unit: 't' } })).id;
    s.earlier = (await prisma.article.create({ data: { name: 'Toidunisu I', categoryId: cat.id, unit: 't' } })).id;
    s.transferArticle = (await prisma.article.create({ data: { name: 'Oder', categoryId: cat.id, unit: 't' } })).id;
    s.buyer = (await prisma.relatedParty.create({ data: { name: 'Kevili', code: '11107675', roles: ['CUSTOMER'] } })).id;
    s.noRole = (await prisma.relatedParty.create({ data: { name: 'Tarnija', code: '99999999', roles: ['SUPPLIER'] } })).id;

    const season = await prisma.season.create({ data: { year: 2026, name: '2026' } });
    const crop = await prisma.crop.create({ data: { id: `nisu-${T}`, name: 'Nisu' } });
    const lot = await prisma.harvestLot.create({ data: { name: 'Nisu 2026', seasonId: season.id, cropId: crop.id, articleId: s.nisu, warehouseId: s.other } });
    const weighing = await prisma.harvestLotWeighing.create({ data: { lotId: lot.id, date: new Date('2026-07-01T00:00:00Z'), tonnes: 17, warehouseId: s.rongu } });
    s.load = (await prisma.grainLoad.create({ data: { waybillNo: 'LOI2524948', date: new Date('2026-07-01T00:00:00Z'), terminal: 'Rõngu', goods: '00NISU', wetTonnes: 18, netTonnes: 17, weighingId: weighing.id } })).id;

    const doc = await prisma.stockDocument.create({ data: { kind: 'TRANSFER', date: new Date('2026-07-02T00:00:00Z'), warehouseId: s.other, toWarehouseId: s.rongu, lines: { create: [{ articleId: s.transferArticle, quantity: 5, amount: 0 }] } } });
    s.transferLoad = (await prisma.grainLoad.create({ data: { waybillNo: 'LOI-TRANSFER', date: new Date('2026-07-02T00:00:00Z'), terminal: 'Rõngu', goods: '00ODER', wetTonnes: 5, netTonnes: 5, stockDocumentId: doc.id } })).id;

    await tenantTransaction((t) => saveSalesInvoice(t, null, {
      invoiceNo: 'VARASEM-1', date: '2026-03-10', dueDate: null, buyerId: s.buyer, contractNo: null, factoringContractNo: null, vatRate: 24,
      warehouseId: s.rongu, creditOfId: null, notes: null,
      lines: [{ articleId: s.earlier, description: null, buyerCode: '01TOIDUNISU I', quantity: null, unitPrice: null, amount: 100, grainLoadId: null, warehouseId: null }]
    }));
  });
});

afterAll(async () => {
  await run(async () => {
    await prisma.salesInvoice.deleteMany({});
    await prisma.grainLoad.deleteMany({});
    await prisma.stockDocument.deleteMany({});
    await prisma.harvestLot.deleteMany({});
    await prisma.crop.deleteMany({});
    await prisma.season.deleteMany({});
    await prisma.articleStock.deleteMany({});
    await prisma.article.deleteMany({});
    await prisma.articleCategory.deleteMany({});
    await prisma.warehouse.deleteMany({});
    await prisma.relatedParty.deleteMany({});
  }).catch((e) => console.error('Testi puhastus ebaõnnestus', e));
  await authDb().tenant.deleteMany({ where: { id: T } });
});

describe('enrichProposal', () => {
  it('leiab ostja registrikoodi järgi; rolli puudumisel on buyerId null', async () => {
    expect((await tx((t) => enrichProposal(t, proposal()))).buyerId).toBe(s.buyer);
    expect((await tx((t) => enrichProposal(t, proposal({ buyerRegCode: '99999999' })))).buyerId).toBeNull();
    expect((await tx((t) => enrichProposal(t, proposal({ buyerRegCode: '00000000' })))).buyerId).toBeNull();
    expect((await tx((t) => enrichProposal(t, proposal({ buyerRegCode: null })))).buyerId).toBeNull();
  });

  it('koormaga rida saab koorma, partii artikli ja kaalumise lao', async () => {
    const r = await tx((t) => enrichProposal(t, proposal({}, [{ waybillNo: 'LOI2524948' }])));
    expect(r.lines[0]).toMatchObject({ grainLoadId: s.load, articleId: s.nisu, warehouseId: s.rongu });
    expect(r.warehouseId).toBe(s.rongu);
  });

  it('ülekande koorem annab artikli ja sihtlao', async () => {
    const r = await tx((t) => enrichProposal(t, proposal({}, [{ waybillNo: 'LOI-TRANSFER' }])));
    expect(r.lines[0]).toMatchObject({ grainLoadId: s.transferLoad, articleId: s.transferArticle, warehouseId: s.rongu });
  });

  it('koormata real tuleb artikkel ostja varasemalt realt sama koodiga', async () => {
    const r = await tx((t) => enrichProposal(t, proposal({}, [{ waybillNo: null }, { waybillNo: 'TUNDMATU' }, { buyerCode: 'MUU' }])));
    expect(r.lines.map((l) => l.articleId)).toEqual([s.earlier, s.earlier, null]);
    expect(r.lines.every((l) => l.grainLoadId === null && l.warehouseId === null)).toBe(true);
    expect(r.warehouseId).toBeNull();
  });

  it('ostjata ei otsita koodi ajaloost', async () => {
    const r = await tx((t) => enrichProposal(t, proposal({ buyerRegCode: '00000000' })));
    expect(r.lines[0].articleId).toBeNull();
  });
});

describe('proposalFromPdfText', () => {
  it('null → NO_TEXT, tundmatu tekst → UNKNOWN_FORMAT, fixture → ok', async () => {
    expect(await tx((t) => proposalFromPdfText(t, null))).toEqual({ ok: false, reason: 'NO_TEXT' });
    expect(await tx((t) => proposalFromPdfText(t, 'suvaline tekst'))).toEqual({ ok: false, reason: 'UNKNOWN_FORMAT' });
    const r = await tx((t) => proposalFromPdfText(t, text));
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.proposal.buyerId).toBe(s.buyer);
      expect(r.proposal.invoiceNo).toBe(parseInvoicePdfText(text)!.invoiceNo);
      expect(r.proposal.lines.find((l) => l.waybillNo === 'LOI2524948')?.grainLoadId).toBe(s.load);
    }
  });
});
