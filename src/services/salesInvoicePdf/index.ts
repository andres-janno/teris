import type { PdfInvoiceProposal } from '../../types/salesInvoice.js';
import { parseKeviliInvoice } from './kevili.js';

const PARSERS: ((text: string) => PdfInvoiceProposal | null)[] = [parseKeviliInvoice];

/** Proovib PDF-i teksti lugejaid järjest; null = ükski vorm ei sobi. */
export function parseInvoicePdfText(text: string): PdfInvoiceProposal | null {
  for (const p of PARSERS) {
    const r = p(text);
    if (r) return r;
  }
  return null;
}
