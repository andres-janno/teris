// src/services/salesInvoiceRules.ts — müügiarve puhtad reeglid (kasutavad server ja klient; ainult tüübiimport)
import type { SalesInvoiceInput, SalesInvoiceLineInput, UnitQty } from '../types/salesInvoice.js';

/** Lubatud ümardusviga koorma müügi ja netokaalu vahel (tonnides). */
export const LOAD_TOLERANCE_T = 0.005;

const roundTo = (n: number, d: number) => Math.round(n * 10 ** d) / 10 ** d;
const round2 = (n: number) => roundTo(n, 2);
const round3 = (n: number) => roundTo(n, 3);

const text = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v.trim() : null);
const num = (v: unknown): number | null => {
  if (v === null || v === undefined || v === '') return null;
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v.trim().replace(',', '.')) : NaN;
  return Number.isFinite(n) ? n : NaN;
};
const validDate = (s: string): boolean => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
};

export function parseSalesInvoiceInput(body: unknown): { ok: true; input: SalesInvoiceInput } | { ok: false; error: string } {
  const b = (body ?? {}) as Record<string, unknown>;
  const fail = (error: string) => ({ ok: false as const, error });
  const invoiceNo = text(b.invoiceNo);
  if (!invoiceNo) return fail('Arve nr on kohustuslik');
  const date = text(b.date);
  if (!date || !validDate(date)) return fail('Kuupäev on vigane');
  const dueDate = text(b.dueDate);
  if (dueDate && !validDate(dueDate)) return fail('Tähtaeg on vigane');
  const buyerId = text(b.buyerId);
  if (!buyerId) return fail('Vali ostja');
  const warehouseId = text(b.warehouseId);
  if (!warehouseId) return fail('Vali ladu');
  const vatRaw = num(b.vatRate);
  const vatRate = vatRaw === null ? 24 : vatRaw;
  if (Number.isNaN(vatRate) || vatRate < 0 || vatRate > 100) return fail('Käibemaksu määr on vigane');
  const creditOfId = text(b.creditOfId);
  if (!Array.isArray(b.lines) || b.lines.length === 0) return fail('Arvel peab olema vähemalt üks rida');

  const lines: SalesInvoiceLineInput[] = [];
  for (let i = 0; i < b.lines.length; i++) {
    const l = (b.lines[i] ?? {}) as Record<string, unknown>;
    const p = `Rida ${i + 1}: `;
    const articleId = text(l.articleId);
    if (!articleId) return fail(`${p}vali artikkel`);
    const amount = num(l.amount);
    if (amount === null || Number.isNaN(amount)) return fail(`${p}summa on vigane`);
    const qty = num(l.quantity);
    if (qty !== null && Number.isNaN(qty)) return fail(`${p}kogus on vigane`);
    if (qty === 0) return fail(`${p}kogus ei saa olla 0 (jäta tühjaks, kui rida on ainult raha)`);
    const price = num(l.unitPrice);
    if (price !== null && Number.isNaN(price)) return fail(`${p}ühikuhind on vigane`);
    if (!creditOfId && ((qty !== null && qty < 0) || amount < 0)) return fail(`${p}negatiivne kogus või summa on lubatud ainult kreeditarvel`);
    lines.push({
      articleId, description: text(l.description), buyerCode: text(l.buyerCode),
      quantity: qty === null ? null : roundTo(qty, 3), unitPrice: price === null ? null : roundTo(price, 4), amount: round2(amount),
      grainLoadId: text(l.grainLoadId), warehouseId: text(l.warehouseId)
    });
  }
  return {
    ok: true,
    input: {
      invoiceNo, date, dueDate, buyerId, contractNo: text(b.contractNo), factoringContractNo: text(b.factoringContractNo),
      vatRate, warehouseId, creditOfId, notes: text(b.notes), lines
    }
  };
}

export function invoiceTotals(lines: { amount: number }[], vatRate: number): { net: number; vat: number; gross: number } {
  const net = round2(lines.reduce((s, l) => s + l.amount, 0));
  const vat = round2((net * vatRate) / 100);
  return { net, vat, gross: round2(net + vat) };
}

export type StockPlanDoc = { kind: 'WRITE_OFF' | 'RECEIPT'; warehouseId: string; lines: { articleId: string; quantity: number }[] };

/** Laokannete plaan: kogusega laokauba read lao ja suuna kaupa; raha- ja teenusread jäetakse välja. */
export function stockPlan(lines: SalesInvoiceLineInput[], invoiceWarehouseId: string, isStockArticle: (articleId: string) => boolean): StockPlanDoc[] {
  const docs = new Map<string, StockPlanDoc>();
  for (const l of lines) {
    if (l.quantity === null || l.quantity === 0 || !isStockArticle(l.articleId)) continue;
    const warehouseId = l.warehouseId ?? invoiceWarehouseId;
    const kind = l.quantity > 0 ? 'WRITE_OFF' : 'RECEIPT';
    const key = `${kind}:${warehouseId}`;
    let doc = docs.get(key);
    if (!doc) docs.set(key, (doc = { kind, warehouseId, lines: [] }));
    const qty = Math.abs(l.quantity);
    const existing = doc.lines.find((x) => x.articleId === l.articleId);
    if (existing) existing.quantity = round3(existing.quantity + qty);
    else doc.lines.push({ articleId: l.articleId, quantity: round3(qty) });
  }
  return [...docs.values()];
}

/** Kas koorma neto on üle müüdud (arvestades LOAD_TOLERANCE_T ümardust). */
export function loadOversold(loadNet: number, soldOnOtherInvoices: number, soldHere: number): boolean {
  return round3(soldOnOtherInvoices + soldHere - loadNet) > LOAD_TOLERANCE_T;
}

export function quantitiesByUnit(rows: { unit: string; qty: number | null }[]): UnitQty[] {
  const m = new Map<string, number>();
  for (const r of rows) if (r.qty !== null && r.qty !== 0) m.set(r.unit, (m.get(r.unit) ?? 0) + r.qty);
  return [...m.entries()].map(([unit, qty]) => ({ unit, qty: round2(qty) })).filter((x) => x.qty !== 0).sort((a, b) => b.qty - a.qty);
}
