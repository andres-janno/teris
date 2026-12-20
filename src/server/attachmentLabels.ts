// src/server/attachmentLabels.ts — omaniku inimloetav silt kaardil ja AI vastustes („Seire · Tauli vastas · 12.06.2026“).
import type { Prisma } from '@prisma/client';
import { workTypeDisplayName } from '../services/workTypeName.ts';
import { fmtDate } from './mcp/format.ts';
import { STOCK_DOC_KIND_LABEL, type StockDocumentKind } from '../types/stock.ts';

export const OWNER_LABEL_INCLUDE = {
  soilSample: { select: { sampleName: true, sampleNumber: true, year: true, fieldCode: true } },
  workEntry: {
    select: {
      date: true, fieldWorkId: true,
      fieldWork: { select: { workType: { select: { name: true, shortName: true } }, fieldSeason: { select: { fieldId: true, num: true, field: { select: { num: true, name: true } } } } } }
    }
  },
  vehicle: { select: { name: true } },
  implement: { select: { name: true } },
  article: { select: { name: true } },
  stockDocument: { select: { kind: true, date: true, documentNo: true, supplier: { select: { name: true } } } },
  salesInvoice: { select: { invoiceNo: true } }
} satisfies Prisma.AttachmentInclude;

export type LabelRow = Prisma.AttachmentGetPayload<{ include: typeof OWNER_LABEL_INCLUDE }>;

/** Laokande silt: „Arvele võtmine · 12.05.2026 · Tarnija OÜ · nr 123“. */
export function stockDocumentLabel(d: { kind: string; date: Date; documentNo: string | null; supplier: { name: string } | null }): string {
  return [STOCK_DOC_KIND_LABEL[d.kind as StockDocumentKind] ?? 'Laokanne', fmtDate(d.date), d.supplier?.name, d.documentNo ? `nr ${d.documentNo}` : null]
    .filter(Boolean).join(' · ');
}

export function ownerLabelOf(row: Pick<LabelRow, 'soilSample' | 'workEntry' | 'vehicle' | 'implement' | 'article' | 'stockDocument'> & { salesInvoice?: { invoiceNo: string } | null }): string {
  if (row.soilSample) return `Mullaproov · ${row.soilSample.sampleName ?? row.soilSample.sampleNumber} · ${row.soilSample.year}`;
  if (row.workEntry) {
    const w = row.workEntry.fieldWork;
    return [workTypeDisplayName(w.workType), w.fieldSeason.field.name, fmtDate(row.workEntry.date)].join(' · ');
  }
  if (row.vehicle) return `Masin · ${row.vehicle.name}`;
  if (row.implement) return `Haakeriist · ${row.implement.name}`;
  if (row.article) return `Artikkel · ${row.article.name}`;
  if (row.stockDocument) return stockDocumentLabel(row.stockDocument);
  if (row.salesInvoice) return `Müügiarve ${row.salesInvoice.invoiceNo}`;
  return 'Manus';
}
