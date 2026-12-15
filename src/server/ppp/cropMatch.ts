// src/server/ppp/cropMatch.ts — kultuuri vaste taimekaitseregistri kultuuridega (kasutusala cropLabel).
// Käsitsi valik (Crop.pppCropLabels) võidab; muidu nime / PRIA nime / esimese sõna järgi ja kultuurirühma tabeli järgi.
import { nameKey } from '../../services/pria.ts';

export interface PppCropRef {
  name: string;
  priaName: string | null;
  group: string | null;        // Prisma CropGroup
  isWinterCrop: boolean;
  pppCropLabels: string[];
}

/** Kultuurirühm → registri üldkultuurid (kõik / talikultuur / suvikultuur). Täienda, kui päris andmetes jääb vaste puudu. */
export const PPP_GROUP_LABELS: Record<string, { all: string[]; winter?: string[]; summer?: string[] }> = {
  CEREAL: { all: ['Teravili', 'Teraviljad', 'Põllukultuurid'], winter: ['Taliteraviljad'], summer: ['Suviteraviljad'] },
  OILSEED: { all: ['Õlikultuurid', 'Õlitaimed', 'Põllukultuurid'] },
  FORAGE_GRASS: { all: ['Rohumaad', 'Kõrrelised heintaimed'] },
  LEGUME: { all: ['Kaunviljad', 'Liblikõielised kultuurid', 'Põllukultuurid'] },
  FALLOW: { all: ['Kesad'] }
};

/** Nime järgi lisanduvad registri kultuurid (nt tritikale kõigi vormide jaoks). */
export const PPP_NAME_ALIASES: { test: RegExp; labels: string[] }[] = [
  { test: /tritikale/i, labels: ['Tritikale'] }
];

/** Põhikultuurid, mille registris on eraldi Tali-/Suvi- vormid ja ka üldine nimi (väärtus = sünonüümid). */
const SEASONAL_BASES: Record<string, string[]> = {
  nisu: ['nisu'], oder: ['oder'], kaer: ['kaer'], rukis: ['rukis'], tritikale: ['tritikale'], raps: ['raps', 'rüps'], 'rüps': ['rüps', 'raps']
};

/** Sõna kirjavahemärkideta (nt „Rukis,“ → „Rukis“). */
const cleanWord = (w: string): string => w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');

export function matchCropLabels(crop: PppCropRef, registryLabels: readonly string[]): { labels: string[]; manual: boolean } {
  if (crop.pppCropLabels.length) {
    // käsitsi valik, mida registris enam pole (nimi muutunud): kultuur loetakse seostamata, mitte „ei ole lubatud“
    const known = new Set(registryLabels.map(nameKey));
    return { labels: crop.pppCropLabels.some((l) => known.has(nameKey(l))) ? [...crop.pppCropLabels] : [], manual: true };
  }
  const byKey = new Map<string, string>();
  for (const l of registryLabels) if (!byKey.has(nameKey(l))) byKey.set(nameKey(l), l);
  const out: string[] = [];
  const add = (k: string) => { const l = byKey.get(nameKey(k)); if (l && !out.includes(l)) out.push(l); };
  for (const s of [crop.name, crop.priaName]) {
    if (!s?.trim()) continue;
    add(s);
    const first = cleanWord(s.trim().split(/\s+/)[0]);
    add(first);
    const lower = first.toLowerCase();
    const prefixed = /^(suvi|tali)(.+)$/.exec(lower);
    if (prefixed && SEASONAL_BASES[prefixed[2]]) {
      // Talinisu → ka üldine „Nisu“ (register märgib osa tooteid ilma hooajata)
      for (const b of SEASONAL_BASES[prefixed[2]]) { add(b); add(prefixed[1] + b); }
    } else if (SEASONAL_BASES[lower]) {
      // Rukis → ka Talirukis (talikultuur) või Suvirukis, lisaks üldnimi sünonüümidega
      for (const b of SEASONAL_BASES[lower]) { add(b); add((crop.isWinterCrop ? 'Tali' : 'Suvi') + b); }
    }
  }
  for (const a of PPP_NAME_ALIASES) if (a.test.test(crop.name)) a.labels.forEach(add);
  const g = PPP_GROUP_LABELS[crop.group ?? ''];
  if (g) {
    g.all.forEach(add);
    (crop.isWinterCrop ? g.winter : g.summer)?.forEach(add);
  }
  return { labels: out, manual: false };
}

/** Kultuuri vormi sisend → puhas loend (kordused ja tühjad välja, kuni 50). */
export function normalizePppLabels(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  return [...new Set(v.filter((x): x is string => typeof x === 'string').map((x) => x.trim()).filter((x) => x && x.length <= 120))].slice(0, 50);
}
