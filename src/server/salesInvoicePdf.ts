// src/server/salesInvoicePdf.ts — PDF-ist loetud arveettepaneku täiendus: ostja registrikoodi järgi, koorem → artikkel ja ladu, artikkel ostja koodi ajaloost.
import type { TxClient } from './db.ts';
import { parseInvoicePdfText } from '../services/salesInvoicePdf/index.ts';
import type { EnrichedProposal, PdfInvoiceProposal, PdfParseResult } from '../types/salesInvoice.ts';

export async function enrichProposal(tx: TxClient, p: PdfInvoiceProposal): Promise<EnrichedProposal> {
  const party = p.buyerRegCode ? await tx.relatedParty.findFirst({ where: { code: p.buyerRegCode }, select: { id: true, roles: true } }) : null;
  const buyerId = party && party.roles.includes('CUSTOMER') ? party.id : null;

  const waybills = [...new Set(p.lines.map((l) => l.waybillNo).filter((x): x is string => !!x))];
  const loads = waybills.length === 0 ? [] : await tx.grainLoad.findMany({
    where: { waybillNo: { in: waybills } },
    select: {
      id: true, waybillNo: true,
      weighing: { select: { warehouseId: true, lot: { select: { articleId: true, warehouseId: true } } } },
      stockDocument: { select: { toWarehouseId: true, lines: { select: { articleId: true }, orderBy: { id: 'asc' }, take: 1 } } }
    }
  });
  const byWaybill = new Map(loads.map((l) => {
    const w = l.weighing;
    const d = l.stockDocument;
    const articleId = w ? w.lot.articleId : d?.lines[0]?.articleId ?? null;
    const warehouseId = w ? w.warehouseId ?? w.lot.warehouseId : d?.toWarehouseId ?? null;
    return [l.waybillNo, { id: l.id, articleId, warehouseId }] as const;
  }));

  // Koormata rea artikkel: ostja uusim varasem rida sama ostja koodiga
  const history = new Map<string, string | null>();
  const historyArticle = async (code: string): Promise<string | null> => {
    if (!buyerId || !code) return null;
    if (!history.has(code)) {
      const prev = await tx.salesInvoiceLine.findFirst({
        where: { buyerCode: code, invoice: { buyerId } },
        orderBy: [{ invoice: { date: 'desc' } }, { sortOrder: 'desc' }],
        select: { articleId: true }
      });
      history.set(code, prev?.articleId ?? null);
    }
    return history.get(code) ?? null;
  };

  const lines: EnrichedProposal['lines'] = [];
  for (const l of p.lines) {
    const load = l.waybillNo ? byWaybill.get(l.waybillNo) : undefined;
    lines.push(load
      ? { ...l, articleId: load.articleId, grainLoadId: load.id, warehouseId: load.warehouseId }
      : { ...l, articleId: await historyArticle(l.buyerCode), grainLoadId: null, warehouseId: null });
  }
  return { ...p, buyerId, warehouseId: lines.find((l) => l.grainLoadId)?.warehouseId ?? null, lines };
}

export async function proposalFromPdfText(tx: TxClient, text: string | null): Promise<PdfParseResult> {
  if (!text) return { ok: false, reason: 'NO_TEXT' };
  const parsed = parseInvoicePdfText(text);
  if (!parsed) return { ok: false, reason: 'UNKNOWN_FORMAT' };
  return { ok: true, proposal: await enrichProposal(tx, parsed) };
}
