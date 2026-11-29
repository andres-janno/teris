// src/server/articleUsage.ts — kulumaterjalide hooaja kogused: planeeritud (plaaniread) ja kasutatud (kanderead)
export interface PlanLineInput {
  articleId: string | null;
  ratePerHa: number | null;
  areaHa: number; // töö planeeritud pindala, puudumisel põllu hooaja pindala
}
export interface EntryLineInput {
  articleId: string | null;
  quantity: number;
}
export interface ArticleTotals {
  plannedQty: number;
  usedQty: number;
  entryCount: number; // hooaja kanderidade arv selle materjaliga
}

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

export function articleSeasonTotals(planLines: PlanLineInput[], entryLines: EntryLineInput[]): Map<string, ArticleTotals> {
  const raw = new Map<string, ArticleTotals>();
  const slot = (id: string) => {
    let t = raw.get(id);
    if (!t) raw.set(id, (t = { plannedQty: 0, usedQty: 0, entryCount: 0 }));
    return t;
  };
  for (const l of planLines) {
    if (!l.articleId || l.ratePerHa == null) continue;
    slot(l.articleId).plannedQty += l.ratePerHa * l.areaHa;
  }
  for (const l of entryLines) {
    if (!l.articleId) continue;
    const t = slot(l.articleId);
    t.usedQty += l.quantity;
    t.entryCount++;
  }
  const out = new Map<string, ArticleTotals>();
  for (const [id, t] of raw) out.set(id, { plannedQty: round2(t.plannedQty), usedQty: round2(t.usedQty), entryCount: t.entryCount });
  return out;
}

/** Plaanirida laokaardi plaanitud kulu jaoks (lõpetamata töö materjalirida). */
export interface PlannedUseInput {
  status: 'PLANNED' | 'IN_PROGRESS' | 'DONE';
  ratePerHa: number | null;
  unit: string; // plaanirea ühik
  areaHa: number; // töö planeeritud pindala, puudumisel põllu hooaja pindala
  usedOnWork: { quantity: number; unit: string }[]; // selle töö kanderead selle artikliga
}
export interface PlannedUse {
  planQty: number | null; // allesjäänud kogus plaani ühikus; null = norm määramata
  quantity: number | null; // sama lao ühikus; null = norm puudub või ühikut ei saa teisendada
}

/**
 * Lõpetamata töö allesjäänud plaanitud kulu: norm × pindala, millest pooleli töö puhul on lahutatud selle töö juba kasutatud kogus.
 * Lõpetatud töö ja täis plaaniga pooleli töö → null (rida ei näidata).
 */
export function plannedRemaining(p: PlannedUseInput, stockUnit: string, convert: (qty: number, from: string, to: string) => number | null): PlannedUse | null {
  if (p.status === 'DONE') return null;
  if (p.ratePerHa == null) return { planQty: null, quantity: null };
  let used = 0;
  for (const u of p.usedOnWork) used += convert(u.quantity, u.unit, p.unit) ?? 0;
  const remaining = round2(p.ratePerHa * p.areaHa - used);
  if (remaining <= 0) return null;
  const inStock = convert(remaining, p.unit, stockUnit);
  return { planQty: remaining, quantity: inStock === null ? null : round2(inStock) };
}
