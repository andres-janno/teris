// src/server/morning/worksBlock.ts — „Tänased tööd“, „Hilinenud tööd“ ja pooleli tööd. Ettevõtte kontekstis.
// Hilinenu eelistatud pooleli tööle. Hooaja aasta ≥ jooksev aasta (sügistööd kuuluvad järgmise aasta hooaega); eelmise aasta
// hooajast ka tänased, pooleli ja kuni 30 päeva hilinenud tööd (detsembri tööd ei kao 1. jaanuaril), vanemaid ei loeta.
// Kui ettevõttel pole jooksva aasta hooaegu, kehtib eelmine aasta täies mahus (ka „N vanemat tööd ootab“).
import { prisma } from '../db.ts';
import type { WorkRow, WorksBlock } from '../../types/morning.ts';
import { daysBetween } from './days.ts';
import { resolveSeasonYear } from './fieldCells.ts';

export const LATE_LIST_DAYS = 30;
const AREA_TOLERANCE_HA = 0.01;

export interface WorkFacts { status: string; planFrom: string | null; planTo: string | null; plannedHa: number | null; doneHa: number; entryCount: number; seasonYear: number }

/** currentYear = aasta, mille hooaeg on „käesolev“ (jooksev aasta või uue aasta hooaegadeta eelmine). */
export function classifyWork(w: WorkFacts, today: string, currentYear = Number(today.slice(0, 4))): 'today' | 'late' | 'inProgress' | null {
  if (w.status === 'DONE' || !w.planFrom) return null;
  if (w.seasonYear < Number(today.slice(0, 4)) - 1) return null;
  const end = w.planTo ?? w.planFrom;
  if (w.seasonYear < currentYear && daysBetween(end, today) > LATE_LIST_DAYS) return null;
  if (end < today) {
    // hilinenud: kandeid pole või tehtud pind on plaanist väiksem; täielikult tehtud (või plaanipind teadmata) töö ei ole
    const noEntries = w.entryCount === 0;
    const notCovered = w.plannedHa !== null && w.doneHa + AREA_TOLERANCE_HA < w.plannedHa;
    return noEntries || notCovered ? 'late' : null;
  }
  const covers = w.planFrom <= today && today <= end;
  const partial = w.entryCount > 0 && w.plannedHa !== null && w.doneHa + AREA_TOLERANCE_HA < w.plannedHa;
  if (partial) return 'inProgress';
  if (covers && w.entryCount === 0) return 'today';
  return null;
}

const iso = (d: Date | null): string | null => (d ? d.toISOString().slice(0, 10) : null);

export async function buildWorksBlock(today: string): Promise<WorksBlock> {
  const year = Number(today.slice(0, 4));
  const currentYear = (await resolveSeasonYear(year)) ?? year;
  const works = await prisma.fieldWork.findMany({
    where: { status: { not: 'DONE' }, plannedDateFrom: { not: null }, fieldSeason: { year: { gte: year - 1 } } },
    select: {
      id: true, status: true, plannedDateFrom: true, plannedDateTo: true, plannedAreaHa: true,
      workType: { select: { name: true } },
      fieldSeason: { select: { year: true, areaHa: true, field: { select: { id: true, name: true } } } },
      entries: { select: { areaHa: true } },
      lines: { where: { kind: 'MATERIAL' }, select: { label: true, article: { select: { name: true } } } }
    }
  });
  const out: WorksBlock = { today: [], late: [], olderLate: 0, inProgress: [] };
  for (const w of works) {
    const doneHa = w.entries.reduce((s, e) => s + Number(e.areaHa ?? 0), 0);
    const plannedHa = w.plannedAreaHa !== null ? Number(w.plannedAreaHa) : w.fieldSeason.areaHa !== null ? Number(w.fieldSeason.areaHa) : null;
    const planFrom = iso(w.plannedDateFrom), planTo = iso(w.plannedDateTo);
    const kind = classifyWork({ status: w.status, planFrom, planTo, plannedHa, doneHa, entryCount: w.entries.length, seasonYear: w.fieldSeason.year }, today, currentYear);
    if (!kind) continue;
    const late = kind === 'late' ? daysBetween(planTo ?? planFrom!, today) : null;
    const row: WorkRow = {
      workId: w.id, year: w.fieldSeason.year, fieldId: w.fieldSeason.field.id, fieldName: w.fieldSeason.field.name, workName: w.workType.name,
      areaHa: plannedHa, doneHa, products: [...new Set(w.lines.map((l) => l.article?.name ?? l.label).filter((n): n is string => !!n))],
      planFrom, planTo, daysLate: late
    };
    if (kind === 'late') {
      if (late! > LATE_LIST_DAYS) out.olderLate++;
      else out.late.push(row);
    } else out[kind].push(row);
  }
  out.late.sort((a, b) => b.daysLate! - a.daysLate!);
  out.today.sort((a, b) => a.fieldName.localeCompare(b.fieldName, 'et'));
  out.inProgress.sort((a, b) => a.fieldName.localeCompare(b.fieldName, 'et'));
  return out;
}
