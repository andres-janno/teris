// src/server/pria/context.ts — kanded + seotud andmed → ehitaja sisendid (BuildInput). Ainult PRIA tegevusega töötüübid.
import { prisma, authDb, requireTenantId } from '../db.ts';
import type { BuildInput, BuildLine } from './buildActivity.ts';

export type EntryContext = { entryId: string; fieldWorkId: string; seasonId: number; fieldName: string; workName: string; date: string; priaExcluded: boolean; input: BuildInput };

const PRIA_LINE_KINDS = ['MATERIAL', 'HARVEST', 'OBSERVATION'] as const;

export async function loadEntryContexts(year: number, entryIds?: string[]): Promise<EntryContext[]> {
  const tenant = await authDb().tenant.findUniqueOrThrow({ where: { id: requireTenantId() }, select: { name: true } });
  const entries = await prisma.workEntry.findMany({
    where: { ...(entryIds ? { id: { in: entryIds } } : {}), fieldWork: { fieldSeason: { year }, workType: { priaCode: { not: null } } } },
    orderBy: [{ date: 'asc' }, { id: 'asc' }],
    include: {
      worker: { select: { name: true } },
      fieldWork: { include: { workType: { select: { name: true, shortName: true, priaCode: true } }, fieldSeason: { include: { field: { select: { name: true } }, priaField: { select: { exchangeId: true, areaHa: true } } } } } },
      lines: {
        where: { kind: { in: [...PRIA_LINE_KINDS] } }, orderBy: { sortOrder: 'asc' },
        include: { article: { include: { priaPlantProtection: { select: { regNo: true } }, priaFertilizer: { select: { regNo: true } },
          cropVariety: { include: { priaVariety: { select: { srid: true } } } } } } }
      }
    }
  });
  return entries.map((e) => {
    const fs = e.fieldWork.fieldSeason;
    const lines: BuildLine[] = e.lines.map((l) => ({
      kind: l.kind as BuildLine['kind'], articleId: l.articleId, label: l.label, quantity: l.quantity, unit: l.unit, ratePerHa: l.ratePerHa,
      priaRegister: l.priaRegister, priaKind: l.priaKind, priaSpec: l.priaSpec, nKgHa: l.nKgHa, pKgHa: l.pKgHa, kKgHa: l.kKgHa,
      priaSeedCertificate: l.priaSeedCertificate, priaTreated: l.priaTreated, priaResown: l.priaResown, priaCatchCrop: l.priaCatchCrop, priaUndersown: l.priaUndersown,
      article: l.article ? {
        name: l.article.name, offRegister: l.article.priaOffRegister,
        plantProtectionRegNo: l.article.priaPlantProtection?.regNo ?? null, fertilizerRegNo: l.article.priaFertilizer?.regNo ?? null,
        priaRegister: l.article.priaRegister, priaSpec: l.article.priaSpec,
        variety: l.article.cropVariety ? { name: l.article.cropVariety.name, srid: l.article.cropVariety.priaVariety?.srid ?? null } : null,
        nPct: l.article.nPct, pPct: l.article.pPct, kPct: l.article.kPct
      } : null
    }));
    return {
      entryId: e.id, fieldWorkId: e.fieldWorkId, seasonId: fs.id, fieldName: fs.field.name, workName: e.fieldWork.workType.shortName || e.fieldWork.workType.name,
      date: e.date.toISOString().slice(0, 10), priaExcluded: e.priaExcluded,
      input: {
        entry: { id: e.id, date: e.date, dateTo: e.dateTo, areaHa: e.areaHa, notes: e.notes, method: e.method, priaGrowthStage: e.priaGrowthStage,
          priaHighPhosphorus: e.priaHighPhosphorus, priaPhosphorusContent: e.priaPhosphorusContent, priaSoilSampleYear: e.priaSoilSampleYear, workerName: e.worker?.name ?? null },
        activityName: e.fieldWork.workType.priaCode!,
        season: { year: fs.year, areaHa: fs.areaHa },
        priaField: fs.priaField ? { exchangeId: fs.priaField.exchangeId, areaHa: fs.priaField.areaHa } : null,
        tenantName: tenant.name,
        lines
      }
    };
  });
}
