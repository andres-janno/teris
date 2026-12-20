// src/server/salesInvoices.ts — müügiarved: salvestamine, laokannete uuesti ehitamine, DTO FIFO omahinna ja marginaaliga.
// Müügiarve kannab kogusega laokauba laost maha (SOLD), tagastus kreeditarvega võtab lattu tagasi.
import type { Prisma } from '@prisma/client';
import type { TxClient } from './db.ts';
import { deleteStockDocument, saveStockDocument, StockValidationError } from './stock.ts';
import { isGoods } from '../services/articleRules.ts';
import { invoiceTotals, loadOversold, quantitiesByUnit, stockPlan } from '../services/salesInvoiceRules.ts';
import type { SalesInvoiceDto, SalesInvoiceFilter, SalesInvoiceInput, SalesInvoiceLineDto } from '../types/salesInvoice.ts';

/** Müügiarvest loodud laokannet muudetakse ainult arve kaudu: tagastab keelu teate või null. */
export async function salesInvoiceLockMessage(db: Pick<TxClient, 'stockDocument'>, documentId: string): Promise<string | null> {
  const linked = await db.stockDocument.findUnique({ where: { id: documentId }, select: { salesInvoice: { select: { invoiceNo: true } } } });
  return linked?.salesInvoice ? `Kanne on loodud müügiarvest ${linked.salesInvoice.invoiceNo} — muuda või kustuta müügiarve` : null;
}

export class SalesInvoiceError extends Error {
  readonly status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

const day = (s: string) => new Date(`${s}T00:00:00Z`);
const iso = (d: Date) => d.toISOString().slice(0, 10);
const round2 = (n: number) => Math.round(n * 100) / 100;
const fmtTonnes = (n: number) => n.toLocaleString('et-EE', { maximumFractionDigits: 3 });

async function assertInput(tx: TxClient, id: string | null, input: SalesInvoiceInput): Promise<Map<string, boolean>> {
  const buyer = await tx.relatedParty.findUnique({ where: { id: input.buyerId }, select: { roles: true } });
  if (!buyer) throw new SalesInvoiceError('Ostjat ei leitud');
  if (!buyer.roles.includes('CUSTOMER')) throw new SalesInvoiceError('Osapool pole ostja');

  const whIds = [...new Set([input.warehouseId, ...input.lines.map((l) => l.warehouseId).filter((x): x is string => !!x)])];
  if ((await tx.warehouse.count({ where: { id: { in: whIds } } })) !== whIds.length) throw new SalesInvoiceError('Ladu ei leitud');

  const artIds = [...new Set(input.lines.map((l) => l.articleId))];
  const arts = await tx.article.findMany({ where: { id: { in: artIds } }, select: { id: true, category: { select: { group: true } } } });
  if (arts.length !== artIds.length) throw new SalesInvoiceError('Artiklit ei leitud');
  const goods = new Map(arts.map((a) => [a.id, isGoods(a.category.group)]));

  if (input.creditOfId) {
    if (id && input.creditOfId === id) throw new SalesInvoiceError('Arve ei saa olla iseenda kreeditarve');
    const original = await tx.salesInvoice.findUnique({ where: { id: input.creditOfId }, select: { buyerId: true } });
    if (!original) throw new SalesInvoiceError('Algset arvet ei leitud');
    if (original.buyerId !== input.buyerId) throw new SalesInvoiceError('Kreeditarve ostja peab olema sama, mis algsel arvel');
  }
  const dup = await tx.salesInvoice.findFirst({ where: { buyerId: input.buyerId, invoiceNo: input.invoiceNo, ...(id ? { id: { not: id } } : {}) }, select: { id: true } });
  if (dup) throw new SalesInvoiceError(`Arve ${input.invoiceNo} on selle ostja kohta juba sisestatud`);

  // Koorem ei tohi olla müüdud rohkem, kui kaalu neto
  const loadIds = [...new Set(input.lines.map((l) => l.grainLoadId).filter((x): x is string => !!x))];
  for (const loadId of loadIds) {
    const load = await tx.grainLoad.findUnique({ where: { id: loadId }, select: { waybillNo: true, netTonnes: true } });
    if (!load) throw new SalesInvoiceError('Koormat ei leitud');
    const others = await tx.salesInvoiceLine.findMany({
      where: { grainLoadId: loadId, ...(id ? { invoiceId: { not: id } } : {}) },
      select: { quantity: true, invoice: { select: { invoiceNo: true } } }
    });
    const soldOthers = others.reduce((s, l) => s + (l.quantity ?? 0), 0);
    const soldHere = input.lines.filter((l) => l.grainLoadId === loadId).reduce((s, l) => s + (l.quantity ?? 0), 0);
    if (loadOversold(load.netTonnes, soldOthers, soldHere)) {
      const nos = [...new Set(others.map((l) => l.invoice.invoiceNo))].sort((a, b) => a.localeCompare(b, 'et'));
      throw new SalesInvoiceError(`Koorem ${load.waybillNo} (${fmtTonnes(load.netTonnes)} t) on juba müüdud arvetel ${nos.join(', ')}`);
    }
  }
  return goods;
}

// Kreeditarve sissetuleku kustutamine võib ebaõnnestuda (kaup on juba edasi antud): viga tuleb arusaadava tekstiga
async function removeStockDocuments(tx: TxClient, docIds: string[]): Promise<void> {
  try {
    for (const docId of docIds) await deleteStockDocument(tx, docId);
  } catch (e) {
    if (e instanceof StockValidationError) throw new SalesInvoiceError(e.message);
    throw e;
  }
}

export async function saveSalesInvoice(tx: TxClient, id: string | null, input: SalesInvoiceInput): Promise<string> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('sales-invoice:' || current_setting('app.tenant_id')))`;
  if (id && !(await tx.salesInvoice.findUnique({ where: { id }, select: { id: true } }))) throw new SalesInvoiceError('Arvet ei leitud', 404);
  const goods = await assertInput(tx, id, input);

  const header = {
    invoiceNo: input.invoiceNo, date: day(input.date), dueDate: input.dueDate ? day(input.dueDate) : null, buyerId: input.buyerId,
    contractNo: input.contractNo, factoringContractNo: input.factoringContractNo, vatRate: input.vatRate,
    warehouseId: input.warehouseId, creditOfId: input.creditOfId, notes: input.notes
  };
  const lines = input.lines.map((l, i) => ({
    articleId: l.articleId, description: l.description, buyerCode: l.buyerCode, quantity: l.quantity, unitPrice: l.unitPrice,
    amount: l.amount, grainLoadId: l.grainLoadId, warehouseId: l.warehouseId, sortOrder: i
  }));
  let invoiceId = id;
  if (id) {
    await tx.salesInvoiceLine.deleteMany({ where: { invoiceId: id } });
    await tx.salesInvoice.update({ where: { id }, data: { ...header, lines: { create: lines } } });
    const old = await tx.stockDocument.findMany({ where: { salesInvoiceId: id }, select: { id: true } });
    await removeStockDocuments(tx, old.map((d) => d.id));
  } else {
    invoiceId = (await tx.salesInvoice.create({ data: { ...header, lines: { create: lines } } })).id;
  }

  try {
    for (const plan of stockPlan(input.lines, input.warehouseId, (a) => goods.get(a) === true)) {
      const docId = await saveStockDocument(tx, null, {
        kind: plan.kind, date: header.date, warehouseId: plan.warehouseId, toWarehouseId: null, supplierId: null,
        documentNo: input.invoiceNo, writeOffReason: plan.kind === 'WRITE_OFF' ? 'SOLD' : null, notes: `Müügiarve ${input.invoiceNo}`,
        lines: plan.lines.map((l) => ({ articleId: l.articleId, quantity: l.quantity, amount: null }))
      });
      await tx.stockDocument.update({ where: { id: docId }, data: { salesInvoiceId: invoiceId } });
    }
  } catch (e) {
    if (e instanceof StockValidationError) throw new SalesInvoiceError(e.message);
    throw e;
  }
  return invoiceId!;
}

export async function deleteSalesInvoice(tx: TxClient, id: string): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('sales-invoice:' || current_setting('app.tenant_id')))`;
  const docs = await tx.stockDocument.findMany({ where: { salesInvoiceId: id }, select: { id: true } });
  await removeStockDocuments(tx, docs.map((d) => d.id));
  await tx.salesInvoice.delete({ where: { id } });
}

const dtoInclude = {
  buyer: { select: { name: true } }, warehouse: { select: { name: true } }, creditOf: { select: { invoiceNo: true } },
  lines: { orderBy: { sortOrder: 'asc' }, include: { article: { select: { name: true, unit: true } }, warehouse: { select: { name: true } }, grainLoad: { select: { waybillNo: true } } } },
  stockDocuments: { select: { id: true, kind: true, warehouseId: true, lines: { select: { articleId: true, fifoCost: true } } } }
} satisfies Prisma.SalesInvoiceInclude;
type InvoiceRow = Prisma.SalesInvoiceGetPayload<{ include: typeof dtoInclude }>;

function toDto(r: InvoiceRow): SalesInvoiceDto {
  const num = (d: Prisma.Decimal | null) => (d === null ? null : Number(d));
  // Kanderea omahind (articleId + ladu) jagatakse arve ridade vahel koguse järgi
  const stockLines = new Map<string, number | null>();
  for (const d of r.stockDocuments) {
    if (d.kind !== 'WRITE_OFF') continue;
    for (const l of d.lines) stockLines.set(`${l.articleId}:${d.warehouseId}`, num(l.fifoCost));
  }
  const keyOf = (l: InvoiceRow['lines'][number]) => `${l.articleId}:${l.warehouseId ?? r.warehouseId}`;
  const groupQty = new Map<string, number>();
  for (const l of r.lines) if ((l.quantity ?? 0) > 0 && stockLines.has(keyOf(l))) groupQty.set(keyOf(l), (groupQty.get(keyOf(l)) ?? 0) + l.quantity!);

  let costTotal: number | null = 0;
  const lines: SalesInvoiceLineDto[] = r.lines.map((l) => {
    const amount = Number(l.amount);
    let fifoCost: number | null = null;
    let margin: number | null = null;
    if ((l.quantity ?? 0) > 0 && stockLines.has(keyOf(l))) {
      const cost = stockLines.get(keyOf(l));
      if (cost === null || cost === undefined) costTotal = null;
      else {
        fifoCost = round2((cost * l.quantity!) / groupQty.get(keyOf(l))!);
        margin = round2(amount - fifoCost);
        if (costTotal !== null) costTotal += fifoCost;
      }
    }
    return {
      id: l.id, articleId: l.articleId, description: l.description, buyerCode: l.buyerCode, quantity: l.quantity, unitPrice: num(l.unitPrice),
      amount, grainLoadId: l.grainLoadId, warehouseId: l.warehouseId, articleName: l.article.name, unit: l.article.unit,
      waybillNo: l.grainLoad?.waybillNo ?? null, warehouseName: l.warehouse?.name ?? null, fifoCost, margin
    };
  });
  const t = invoiceTotals(lines, r.vatRate);
  const cost = costTotal === null ? null : round2(costTotal);
  return {
    id: r.id, invoiceNo: r.invoiceNo, date: iso(r.date), dueDate: r.dueDate ? iso(r.dueDate) : null, buyerId: r.buyerId, buyerName: r.buyer.name,
    contractNo: r.contractNo, factoringContractNo: r.factoringContractNo, vatRate: r.vatRate, warehouseId: r.warehouseId, warehouseName: r.warehouse.name,
    creditOfId: r.creditOfId, creditOfNo: r.creditOf?.invoiceNo ?? null, notes: r.notes, lines,
    totalNet: t.net, vat: t.vat, totalGross: t.gross, costTotal: cost, marginTotal: cost === null ? null : round2(t.net - cost),
    quantities: quantitiesByUnit(lines.map((l) => ({ unit: l.unit, qty: l.quantity }))),
    articleNames: [...new Set(lines.map((l) => l.articleName))], stockDocumentIds: r.stockDocuments.map((d) => d.id)
  };
}

export async function salesInvoiceDto(tx: TxClient, id: string): Promise<SalesInvoiceDto> {
  const r = await tx.salesInvoice.findUnique({ where: { id }, include: dtoInclude });
  if (!r) throw new SalesInvoiceError('Arvet ei leitud', 404);
  return toDto(r);
}

export async function listSalesInvoices(tx: TxClient, f: SalesInvoiceFilter): Promise<SalesInvoiceDto[]> {
  const where: Prisma.SalesInvoiceWhereInput = {
    ...(f.buyerId ? { buyerId: f.buyerId } : {}),
    ...(f.articleId ? { lines: { some: { articleId: f.articleId } } } : {}),
    ...(f.from || f.to ? { date: { ...(f.from ? { gte: day(f.from) } : {}), ...(f.to ? { lte: day(f.to) } : {}) } } : {}),
    ...(f.q ? { OR: [{ invoiceNo: { contains: f.q, mode: 'insensitive' } }, { notes: { contains: f.q, mode: 'insensitive' } }] } : {})
  };
  const rows = await tx.salesInvoice.findMany({ where, include: dtoInclude, orderBy: [{ date: 'desc' }, { createdAt: 'desc' }] });
  return rows.map(toDto);
}
