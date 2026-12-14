// src/server/pria/activityMatch.ts — PRIA-s juba olevad tegevused ↔ Terise kanded (nagu import: sama põld, sama tegevus,
// kuupäev ±2 päeva, sama toode). Seotud kanne ei lähe POST-ina (ei teki duplikaati).
import type { PriaPayload } from './buildActivity.ts';
import type { PriaActivityDto } from './types.ts';
import { daysApart, nameKey } from '../../services/pria.ts';
import { dayOfMs } from './time.ts';

const MAX_DAYS = 2;
/** Tegevused, mis kannavad toodet (materjal/sort): sidumine nõuab mõlemal poolel samu tooteid. */
export const PRODUCT_ACTIVITIES = new Set(['KULVAMINE', 'VAETAMINE', 'LUPJAMINE', 'TAIMEKAITSEVAHENDI_KASUTAMINE']);

/** Toote võtmed: registrinumber (#-eesliitega) ja nimi; tooteta tegevusel tühi. */
function products(a: Pick<PriaActivityDto, 'lisaomadused'>): string[] {
  const out: string[] = [];
  // PRIA annab iga tüübi all ühe objekti; massiivi talutakse igaks juhuks (OpenAPI on siin mitmetähenduslik)
  for (const v of Object.values(a.lisaomadused ?? {})) for (const it of (Array.isArray(v) ? v : v ? [v] : []) as Record<string, unknown>[]) {
    // Nii registrinumber kui nimi: Terise artiklil võib registrinumber puududa, kui PRIA-s on see olemas (ja vastupidi)
    const keys = (id: unknown, name: unknown) => { if (id != null && id !== '') out.push(`#${String(id)}`); if (name) out.push(nameKey(String(name))); };
    for (const m of (it.materjalid as Record<string, unknown>[] | undefined) ?? []) keys(m.klfId, m.tooteNimi);
    for (const s of (it.sordid as Record<string, unknown>[] | undefined) ?? []) keys(s.klfSortId, s.sordiNimi);
  }
  return out.sort();
}
// Tootega tüübil peavad tooted olema mõlemal poolel ja kattuma; tooteta tüübil (künd, seire, koristus jms) toodet ei võrrelda
const sameProducts = (tegevus: string, a: string[], b: string[]) => !PRODUCT_ACTIVITIES.has(tegevus) || (a.length > 0 && b.length > 0 && a.some((x) => b.includes(x)));

export function matchActivities(candidates: { entryId: string; partNo: number; part: PriaPayload; date: string }[], pria: PriaActivityDto[]) {
  const pairs = candidates.flatMap((c) => pria.map((p) => ({ c, p, gap: daysApart({ from: c.date, to: null }, { from: dayOfMs(p.algus), to: dayOfMs(p.lopp) }) })))
    .filter(({ c, p, gap }) => p.poldAndmevahetuseId === c.part.poldAndmevahetuseId && p.tegevus === c.part.tegevus && gap <= MAX_DAYS && sameProducts(p.tegevus, products(c.part), products(p)))
    .sort((a, b) => a.gap - b.gap);
  const usedC = new Set<string>(), usedP = new Set<string>();
  const matches: { entryId: string; partNo: number; activity: PriaActivityDto }[] = [];
  for (const { c, p } of pairs) {
    const ck = `${c.entryId}:${c.partNo}`;
    if (usedC.has(ck) || usedP.has(p.andmevahetuseId)) continue;
    usedC.add(ck); usedP.add(p.andmevahetuseId);
    matches.push({ entryId: c.entryId, partNo: c.partNo, activity: p });
  }
  return { matches, unmatched: pria.filter((p) => !usedP.has(p.andmevahetuseId)) };
}
