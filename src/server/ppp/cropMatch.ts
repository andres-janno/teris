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
  CEREAL: { all: ['Teravili', 'Teraviljad'], winter: ['Taliteraviljad'], summer: ['Suviteraviljad'] },
  FORAGE_GRASS: { all: ['Rohumaad', 'Kõrrelised heintaimed'] },
  LEGUME: { all: ['Kaunviljad'] },
  FALLOW: { all: ['Kesad'] }
};

/** Nime järgi lisanduvad registri kultuurid (nt tritikale kõigi vormide jaoks). */
export const PPP_NAME_ALIASES: { test: RegExp; labels: string[] }[] = [
  { test: /tritikale/i, labels: ['Tritikale'] }
];

export function matchCropLabels(crop: PppCropRef, registryLabels: readonly string[]): { labels: string[]; manual: boolean } {
  if (crop.pppCropLabels.length) return { labels: [...crop.pppCropLabels], manual: true };
  const byKey = new Map<string, string>();
  for (const l of registryLabels) if (!byKey.has(nameKey(l))) byKey.set(nameKey(l), l);
  const out: string[] = [];
  const add = (k: string) => { const l = byKey.get(nameKey(k)); if (l && !out.includes(l)) out.push(l); };
  for (const s of [crop.name, crop.priaName]) {
    if (!s?.trim()) continue;
    add(s);
    add(s.trim().split(/\s+/)[0]);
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
