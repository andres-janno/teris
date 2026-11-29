// src/server/attachmentLabels.ts — omaniku inimloetav silt kaardil ja AI vastustes („Seire · Tauli vastas · 12.06.2026“).
import type { Prisma } from '@prisma/client';
import { workTypeDisplayName } from '../services/workTypeName.ts';
import { fmtDate } from './mcp/format.ts';

export const OWNER_LABEL_INCLUDE = {
  soilSample: { select: { sampleName: true, sampleNumber: true, year: true, fieldCode: true } },
  workEntry: {
    select: {
      date: true, fieldWorkId: true,
      fieldWork: { select: { workType: { select: { name: true, shortName: true } }, fieldSeason: { select: { fieldId: true, num: true, field: { select: { num: true, name: true } } } } } }
    }
  },
  vehicle: { select: { name: true } },
  implement: { select: { name: true } }
} satisfies Prisma.AttachmentInclude;

export type LabelRow = Prisma.AttachmentGetPayload<{ include: typeof OWNER_LABEL_INCLUDE }>;

export function ownerLabelOf(row: Pick<LabelRow, 'soilSample' | 'workEntry' | 'vehicle' | 'implement'>): string {
  if (row.soilSample) return `Mullaproov · ${row.soilSample.sampleName ?? row.soilSample.sampleNumber} · ${row.soilSample.year}`;
  if (row.workEntry) {
    const w = row.workEntry.fieldWork;
    return [workTypeDisplayName(w.workType), w.fieldSeason.field.name, fmtDate(row.workEntry.date)].join(' · ');
  }
  if (row.vehicle) return `Masin · ${row.vehicle.name}`;
  if (row.implement) return `Haakeriist · ${row.implement.name}`;
  return 'Manus';
}
