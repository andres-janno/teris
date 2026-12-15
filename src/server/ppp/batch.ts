// src/server/ppp/batch.ts — taimekaitse kontroll nimekirjadele ja MCP-le (arvutatakse iga kord, ei salvestata)
import { prisma } from '../db.ts';
import { PRIA_ACTIVITY } from '../../services/pria.ts';
import { evaluateDraft, loadPppEnv, loadSeasonPppData, PRODUCT_SELECT, toPppProduct } from './context.ts';
import type { PppBatchChecks, PppMessage } from '../../types/ppp.ts';

const notStale = (ms: PppMessage[], keepStale?: boolean) => (keepStale ? ms : ms.filter((m) => m.code !== 'REGISTRY_STALE'));

/** Konstantne arv päringuid: hooajad, tööd, tooted laetakse korraga; iga kirje hinnatakse mälus. */
export async function checkPppForSeasons(seasonIds: number[], opts: { keepStale?: boolean } = {}): Promise<PppBatchChecks> {
  const out: PppBatchChecks = { entries: {}, works: {} };
  const env = await loadPppEnv();
  const data = await loadSeasonPppData(seasonIds, env);
  const ids = new Set<string>();
  for (const d of data.values()) for (const i of d.items) for (const l of i.lines) ids.add(l.productId);
  if (!ids.size) return out;
  const rows = await prisma.priaPlantProtectionProduct.findMany({ where: { id: { in: [...ids] } }, select: PRODUCT_SELECT });
  const products = new Map(rows.map((r) => [r.id, toPppProduct(r)]));
  for (const d of data.values()) {
    for (const item of d.items) {
      if (!item.lines.length) continue;
      const r = await evaluateDraft(d, {
        mode: item.kind === 'plan' ? 'plan' : 'entry', key: item.key, workId: item.workId, excludePlanKey: item.kind === 'entry' ? `w:${item.workId}` : null,
        date: item.date, dateTo: item.dateTo, startTime: item.startTime, endTime: item.endTime, lines: item.lines
      }, env, products);
      (item.kind === 'plan' ? out.works : out.entries)[String(item.id)] = notStale(r.messages, opts.keepStale);
    }
  }
  return out;
}

export async function checkPppForYear(year: number): Promise<PppBatchChecks> {
  const seasons = await prisma.fieldSeason.findMany({
    where: { year, fieldWorks: { some: { workType: { priaCode: PRIA_ACTIVITY.PLANT_PROTECTION } } } }, select: { id: true } });
  return checkPppForSeasons(seasons.map((s) => s.id));
}

export async function pppMessagesForEntry(entryId: string): Promise<PppMessage[] | undefined> {
  const e = await prisma.workEntry.findUnique({ where: { id: entryId }, select: { fieldWork: { select: { fieldSeasonId: true, workType: { select: { priaCode: true } } } } } });
  if (!e || e.fieldWork.workType?.priaCode !== PRIA_ACTIVITY.PLANT_PROTECTION) return undefined;
  return (await checkPppForSeasons([e.fieldWork.fieldSeasonId])).entries[String(entryId)];
}

export async function pppMessagesForWork(workId: string): Promise<PppMessage[] | undefined> {
  const w = await prisma.fieldWork.findUnique({ where: { id: workId }, select: { fieldSeasonId: true, workType: { select: { priaCode: true } }, _count: { select: { entries: true } } } });
  if (!w || w.workType?.priaCode !== PRIA_ACTIVITY.PLANT_PROTECTION || w._count.entries > 0) return undefined;
  return (await checkPppForSeasons([w.fieldSeasonId])).works[String(workId)];
}
