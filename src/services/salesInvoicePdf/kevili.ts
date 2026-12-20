import type { PdfInvoiceLine, PdfInvoiceProposal } from '../../types/salesInvoice.js';

// Eesti kujuga arv: koma on kümnendmärk, tühik (ka nbsp) tuhandete eraldaja.
function num(s: string): number {
  return Number(s.replace(/[\s\u00a0]/g, '').replace(',', '.'));
}

// pp.kk.aa -> 20aa-kk-pp
function isoDate(s: string): string {
  const m = /^(\d{2})\.(\d{2})\.(\d{2})$/.exec(s);
  return m ? `20${m[3]}-${m[2]}-${m[1]}` : s;
}

// Arvud: Kogus, Baashind, [Hinnalisa], Hind, Summa — hinnalisa veerg on tühi (nisu) või täidetud (raps).
// Reas tuhandete eraldajat pole (14730,94), seega iga arv on üks tühikuta sõna.
const ROW = /^(\d{2}[A-ZÕÄÖÜ][A-ZÕÄÖÜ0-9]*(?: [IVX]+)?) (.+?) (tonn|kg|t|tk|l) ((?:\d+,\d+ ){3,4}\d+,\d+)$/;

/** Loeb Kevili ostuarve (OA-…) PDF-ist välja võetud teksti. null = pole Kevili vorm. */
export function parseKeviliInvoice(text: string): PdfInvoiceProposal | null {
  const all = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const invoiceNo = /Arve nr\.\s*(OA-\d+)/.exec(text)?.[1];
  if (!invoiceNo) return null;
  if (!/Põllumeeste ühistu KEVILI/.test(text) && !/EE100961926/.test(text)) return null;

  const find = (re: RegExp) => re.exec(text)?.[1] ?? null;
  const dateRaw = find(/Kuupäev\s+(\d{2}\.\d{2}\.\d{2})/);
  const dueRaw = find(/Maksetähtaeg\s+(\d{2}\.\d{2}\.\d{2})/);
  const net = find(/Kokku EUR \(KM-ta\)\s+(\d[\d ]*,\d+)/);
  const vatM = /(\d+)% KM\s+(\d[\d ]*,\d+)/.exec(text);
  const gross = find(/Kokku EUR \(KM-ga\)\s+(\d[\d ]*,\d+)/);
  if (!dateRaw || !net || !vatM || !gross) return null;

  // Müüja/ostja plokk: ostja registrikood tuleb OSTJA-järgsest osast.
  const ostjaIdx = all.findIndex((l) => l === 'OSTJA');
  const buyerBlock = ostjaIdx >= 0 ? all.slice(ostjaIdx) : [];
  const buyerRegCode = buyerBlock.map((l) => /^Reg\. Nr\.\s*(\d+)/.exec(l)?.[1]).find(Boolean) ?? null;
  const buyerName = ostjaIdx >= 0 ? all[ostjaIdx + 1] ?? null : null;

  // Lehepiiri korral jookseb müüja/ostja plokk ja korduv päis keset rida: lõika välja.
  const muujaIdx = all.findIndex((l) => /^MÜÜJA$/i.test(l));
  let body = all;
  if (muujaIdx >= 0 && ostjaIdx > muujaIdx) {
    let end = ostjaIdx;
    for (let i = ostjaIdx; i < all.length; i++) {
      if (/^Maksetähtaeg\b/.test(all[i])) { end = i + 1; break; }
    }
    body = [...all.slice(0, muujaIdx), ...all.slice(end)];
  }

  const lines: PdfInvoiceLine[] = [];
  let cur: { m: RegExpExecArray; extra: string[]; tarne: string | null; waybill: string | null } | null = null;
  let tarne: string | null = null;
  const flush = () => {
    if (!cur) return;
    const [, code, desc, unit, numbers] = cur.m;
    const nums = numbers.split(' ');
    const qty = nums[0], price = nums[nums.length - 2], amount = nums[nums.length - 1];
    const description = [desc, cur.tarne, ...cur.extra].filter(Boolean).join(' ').trim();
    lines.push({
      buyerCode: code, description, unit: unit === 'tonn' ? 't' : unit,
      quantity: num(qty), unitPrice: num(price), amount: num(amount), waybillNo: cur.waybill
    });
    cur = null;
  };
  for (const l of body) {
    if (/^Kokku EUR/.test(l)) { flush(); break; }
    const tm = /^Tarne nr\.\s*(.+?):?$/.exec(l);
    if (tm) { flush(); tarne = `Tarne nr. ${tm[1]}`; continue; }
    const m = ROW.exec(l);
    if (m) {
      flush();
      cur = { m, extra: [], tarne, waybill: null };
      tarne = null;
      continue;
    }
    if (!cur) continue;
    const wb = /^(LOI\d+)$/.exec(l);
    if (wb) { cur.waybill ??= wb[1]; continue; }
    if (/^(DAP Hind\b|Hinnalisa\b)/.test(l)) { cur.extra.push(l); continue; }
    // Kitsas veerg murrab „Netokaal 28,28“ kahele reale: liida arv eelmise külge.
    if (/^\d+(,\d+)?$/.test(l) && /Netokaal$/.test(cur.extra.at(-1) ?? '')) cur.extra[cur.extra.length - 1] += ` ${l}`;
  }
  flush();
  if (lines.length === 0) return null;

  return {
    format: 'KEVILI', invoiceNo, date: isoDate(dateRaw), dueDate: dueRaw ? isoDate(dueRaw) : null,
    buyerRegCode, buyerName,
    contractNo: find(/Lepingu nr\.\s*(\S+)/), factoringContractNo: find(/Fakt\. lepingu nr\.\s*(\S+)/),
    vatRate: Number(vatM[1]), totalNet: num(net), vat: num(vatM[2]), totalGross: num(gross), lines
  };
}
