// src/types/salesInvoice.ts — müügiarvete tüübid (kasutavad server ja klient)
export interface SalesInvoiceLineInput {
  articleId: string; description: string | null; buyerCode: string | null;
  quantity: number | null; unitPrice: number | null; amount: number;
  grainLoadId: string | null; warehouseId: string | null;
}
export interface SalesInvoiceInput {
  invoiceNo: string; date: string /* YYYY-MM-DD */; dueDate: string | null; buyerId: string;
  contractNo: string | null; factoringContractNo: string | null; vatRate: number;
  warehouseId: string; creditOfId: string | null; notes: string | null; lines: SalesInvoiceLineInput[];
}
export interface UnitQty { unit: string; qty: number }
export interface SalesInvoiceLineDto extends SalesInvoiceLineInput {
  id: string; articleName: string; unit: string; waybillNo: string | null; warehouseName: string | null;
  fifoCost: number | null; margin: number | null; // ainult kogusega laokauba real; null = hindamata
}
export interface SalesInvoiceDto extends Omit<SalesInvoiceInput, 'lines'> {
  id: string; buyerName: string; warehouseName: string; creditOfNo: string | null;
  lines: SalesInvoiceLineDto[];
  totalNet: number; vat: number; totalGross: number;
  costTotal: number | null; marginTotal: number | null; // null, kui mõni laorida on hindamata
  quantities: UnitQty[]; articleNames: string[]; stockDocumentIds: string[];
}
export interface SalesInvoiceFilter { buyerId?: string; articleId?: string; from?: string; to?: string; q?: string }
export interface PdfInvoiceLine {
  buyerCode: string; description: string; unit: string; quantity: number; unitPrice: number; amount: number; waybillNo: string | null;
}
export interface PdfInvoiceProposal {
  format: 'KEVILI'; invoiceNo: string; date: string; dueDate: string | null;
  buyerRegCode: string | null; buyerName: string | null; contractNo: string | null; factoringContractNo: string | null;
  vatRate: number; totalNet: number; vat: number; totalGross: number; lines: PdfInvoiceLine[];
}
export interface EnrichedProposal extends Omit<PdfInvoiceProposal, 'lines'> {
  buyerId: string | null; warehouseId: string | null;
  lines: (PdfInvoiceLine & { articleId: string | null; grainLoadId: string | null; warehouseId: string | null })[];
}
export type PdfParseResult = { ok: true; proposal: EnrichedProposal } | { ok: false; reason: 'NO_TEXT' | 'UNKNOWN_FORMAT' };
