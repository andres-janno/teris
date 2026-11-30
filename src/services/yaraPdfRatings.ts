// src/services/yaraPdfRatings.ts — Yara Megalab mullaanalüüsi PDF-i tekstist labori hinnangud ja proovivõtu kuupäev.
// Üks PDF võib sisaldada mitut proovi (iga proov eraldi lehtedel, tellimuse numbriga). CSV-s neid andmeid pole.
// Sama kuju mis SoilLabRating (src/types/soilSample.ts); siin eraldi, et server ei impordiks kliendi tüübifaili
export interface YaraLabRating { reference: number | null; rating: string }

export interface YaraPdfSample {
  orderNo: string;
  sampledAt: string | null; // 'YYYY-MM-DD'
  ratings: Record<string, YaraLabRating>;
}

// PDF-i rea algus (tühikud normaliseeritud) → Terise näitaja võti
const LABELS: [string, string][] = [
  ['pH-KCl', 'ph'],
  ['Fosfor (ppm)', 'phosphorus'],
  ['Kaalium (ppm)', 'potassium'],
  ['Kaltsium (ppm)', 'calcium'],
  ['Magneesium (ppm)', 'magnesium'],
  ['Väävel (ppm)', 'sulphur'],
  ['Boor (ppm)', 'boron'],
  ['Vask (ppm)', 'copper'],
  ['Raud (ppm)', 'iron'],
  ['Mangaan (ppm)', 'manganese'],
  ['Molübdeen (ppm)', 'molybdenum'],
  ['Naatrium (ppm)', 'sodium'],
  ['Tsink (ppm)', 'zinc'],
  ['C.E.C. katioonide neelamisvõime (meq/100g)', 'cec'],
  ['Orgaaniline aine (LOI)(%)', 'organicMatter'],
  ['Orgaaniline süsinik (LOI)(%)', 'organicCarbon']
];

// Pikemad enne, et „Väga madal“ ei loetaks „Madal“-iks
const RATINGS = ['Väga madal', 'Veidi madal', 'Väga kõrge', 'Veidi kõrge', 'Madal', 'Kõrge', 'Normis'];

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const NUM = '(\\d+(?:[.,]\\d+)?)';
const RATING_RE = `(${RATINGS.map(esc).join('|')})`;
const num = (s: string) => Number(s.replace(',', '.'));

export function parseYaraPdfRatings(text: string): YaraPdfSample[] {
  const byOrder = new Map<string, YaraPdfSample>();
  // Iga leht algab pealkirjaga; tulemuste tabel on lehel, kus on veerg „Hinnang Kommentaarid“.
  for (const page of text.split('Analüüsi tulemused (Muld)')) {
    const order = /Tellimuse\s+number\s+(\S+)/.exec(page)?.[1];
    if (!order) continue;
    const entry = byOrder.get(order) ?? { orderNo: order, sampledAt: null, ratings: {} };
    byOrder.set(order, entry);

    const d = /Proovi võtmise kuupäev:\s*(\d{2})\/(\d{2})\/(\d{4})/.exec(page);
    if (d && !entry.sampledAt) entry.sampledAt = `${d[3]}-${d[2]}-${d[1]}`;

    const start = page.indexOf('Hinnang Kommentaarid');
    if (start < 0) continue;
    const end = page.indexOf('Lehekülg', start);
    const table = page.slice(start, end < 0 ? undefined : end).replace(/\s+/g, ' ');
    for (const [label, key] of LABELS) {
      const m = new RegExp(`${esc(label)} ${NUM} ${NUM} ${RATING_RE}`).exec(table);
      if (m) entry.ratings[key] = { reference: num(m[2]), rating: m[3] };
    }
  }
  return [...byOrder.values()].filter((s) => Object.keys(s.ratings).length > 0);
}
