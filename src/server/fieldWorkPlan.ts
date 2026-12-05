// src/server/fieldWorkPlan.ts — põllutöö plaani ühised reeglid (rakenduse API ja MCP):
// plaanitud materjalirida artiklist (PRIA väljad, NPK kg/ha) ning töö lõpetamine ja uuesti avamine.
import type { Prisma } from '@prisma/client';
import type { TxClient } from './db.ts';
import { convertQty } from '../services/units.ts';

/** Artikli väljad, mida plaani materjalirida vajab. */
export const PLAN_ARTICLE_SELECT = {
  id: true, name: true, unit: true, priaRegister: true, priaKind: true, priaSpec: true,
  activeIngredient: true, nPct: true, pPct: true, kPct: true,
  category: { select: { group: true, systemKind: true } }
} satisfies Prisma.ArticleSelect;
export type PlanArticle = Prisma.ArticleGetPayload<{ select: typeof PLAN_ARTICLE_SELECT }>;

const round2 = (n: number) => Math.round(n * 100) / 100;

/** NPK kg/ha normi ja artikli sisalduse järgi; teisendamatu ühiku või puuduva normi korral null. */
export function npkKgHa(art: Pick<PlanArticle, 'nPct' | 'pPct' | 'kPct'>, ratePerHa: number | null, unit: string) {
  const rateKg = ratePerHa !== null ? convertQty(ratePerHa, unit, 'kg') : null;
  const of = (pct: number | null) => (rateKg !== null && pct !== null ? round2((rateKg * pct) / 100) : null);
  return { nKgHa: of(art.nPct), pKgHa: of(art.pPct), kKgHa: of(art.kPct) };
}

/** Plaani materjalirea väljad artiklist (ilma fieldWorkId ja sortOrder-ita); PRIA tekstid tulevad artiklilt, mitte reale. */
export function materialPlanLine(art: PlanArticle, ratePerHa: number | null, unit: string) {
  return {
    kind: 'MATERIAL' as const,
    articleId: art.id,
    label: art.name,
    unit,
    ratePerHa,
    priaRegister: null,
    priaKind: null,
    priaSpec: null,
    activeIngredient: null,
    ...npkKgHa(art, ratePerHa, unit)
  };
}

/** Töö käsitsi lõpetamine: lõpetamise aeg = viimase kande kuupäev (kandeta: praegu). */
export async function finishFieldWork(db: TxClient, fieldWorkId: string, userId: string | null): Promise<void> {
  const latestEntry = await db.workEntry.findFirst({ where: { fieldWorkId }, orderBy: { date: 'desc' }, select: { date: true } });
  await db.fieldWork.update({ where: { id: fieldWorkId }, data: { status: 'DONE', finishedAt: latestEntry?.date ?? new Date(), finishedById: userId } });
}

/** Lõpetatud töö avamine: olek kannete järgi (kanded olemas → pooleli, muidu plaanis). */
export async function reopenFieldWork(db: TxClient, fieldWorkId: string): Promise<void> {
  const n = await db.workEntry.count({ where: { fieldWorkId } });
  await db.fieldWork.update({ where: { id: fieldWorkId }, data: { status: n > 0 ? 'IN_PROGRESS' : 'PLANNED', finishedAt: null, finishedById: null } });
}
