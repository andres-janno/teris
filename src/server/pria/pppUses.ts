// src/server/pria/pppUses.ts — taimekaitsevahendite registri kasutusalade parser (Kasutusalad/Kasutusala read).
// Sama XML, mida registries.ts laeb tooteteks. Lugemata väli (tundmatu silt või vigane väärtus) ei peata laadimist, vaid läheb loendurisse.
import { XMLParser } from 'fast-xml-parser';

const parser = new XMLParser({ ignoreAttributes: true, removeNSPrefix: true, parseTagValue: false, trimValues: true, htmlEntities: true,
  isArray: (name) => ['Taimekaitsevahend', 'Kasutusala'].includes(name) });

export interface PppUseRow {
  cropLabel: string; eppoCode: string | null; pests: string;
  doseMin: number | null; doseMax: number | null; unit: string; place: string;
  maxApplications: number | null; minIntervalDays: number | null; phiDays: number | null;
  restrictions: string; waterBufferM: number | null; pollinatorNightOnly: boolean;
}
export interface PppProductUses { regNo: string; authorizationEndsAt: Date | null; uses: PppUseRow[] }

const KNOWN = new Set(['Kasutusala', 'Kahjustaja', 'Kulunorm1', 'Kulunorm2', 'Uhik', 'KasutamiseKoht', 'Piirangud', 'Ooteaeg', 'TootlemiskordiKasvuperioodil', 'TootlemisteIntervall',
  'Toooode']); // Toooode: registri tundmatu, kasutuseta väli (403 rida) — teadlikult ignoreeritud, et lugemata väljade loendur oleks normaalselt 0
const first = (v: unknown): unknown => (Array.isArray(v) ? v[0] : v);
const text = (v: unknown): string => { const f = first(v); return typeof f === 'string' ? f.trim() : ''; };

/** 'Talinisu(TRZAW)' → kultuur + EPPO kood; koodita ('Söödavad kultuurid') → kood null. */
export function splitCropLabel(s: string): { cropLabel: string; eppoCode: string | null } {
  const m = /^(.*?)\s*\(([A-Z0-9]{4,6})\)\s*$/.exec(s.trim());
  return m ? { cropLabel: m[1].trim(), eppoCode: m[2] } : { cropLabel: s.trim(), eppoCode: null };
}

const SENTENCE_SPLIT = /;|\.(?=\s+[A-ZÄÖÜÕŠŽ])/;

/** Suurim meetrite arv lausetest, mis räägivad pinnaveekogust / veekogust / veepiirist (põllumajanduses mittekasutatav maa ei lähe arvesse). */
export function waterBufferM(restrictions: string): number | null {
  let best: number | null = null;
  for (const s of restrictions.split(SENTENCE_SPLIT)) {
    if (!/veekogu|veepiir/i.test(s) || /mittekasutatav/i.test(s)) continue;
    for (const m of s.matchAll(/(\d+(?:[.,]\d+)?)\s*(?:m|meetr\p{L}*)(?![\p{L}\d])/gu)) {
      const n = Number(m[1].replace(',', '.'));
      if (best === null || n > best) best = n;
    }
  }
  return best;
}

/** Tekst lubab pritsida ainult 22:00–05:00 (tingimuslik „kui õitsvaid taimi pole“ lause ei loe). */
export function pollinatorNightOnly(restrictions: string): boolean {
  return restrictions.split(SENTENCE_SPLIT).some((s) => /22[:.]00\s*[-–]\s*0?5[:.]00/.test(s) && !/kui\s+ei\s+esine/i.test(s));
}

type Range = { min: number | null; max: number | null; bad: boolean };
/** '7' → 7..7, '5-15' → 5..15, tühi → null..null; muu → bad. */
function range(v: string): Range {
  if (!v) return { min: null, max: null, bad: false };
  const m = /^(\d+)(?:\s*-\s*(\d+))?$/.exec(v);
  return m ? { min: Number(m[1]), max: Number(m[2] ?? m[1]), bad: false } : { min: null, max: null, bad: true };
}
function decimal(v: string): { n: number | null; bad: boolean } {
  if (!v) return { n: null, bad: false };
  const n = Number(v.replace(',', '.'));
  return Number.isFinite(n) ? { n, bad: false } : { n: null, bad: true };
}

export function parsePppUses(xml: string): { products: PppProductUses[]; unreadFields: number } {
  const doc = parser.parse(xml);
  const list: any[] = doc.Taimekaitsevahendid?.Taimekaitsevahend ?? [];
  let unreadFields = 0;
  const products: PppProductUses[] = [];
  for (const t of list) {
    const regNo = text(t.RegistreerimiseNumber);
    if (!regNo) continue;
    const endsRaw = text(t.TurulelaskmiseLoaLopptahtaeg);
    const ends = /^\d{4}-\d{2}-\d{2}$/.test(endsRaw) ? new Date(`${endsRaw}T00:00:00Z`) : null;
    if (endsRaw && !ends) unreadFields++;
    const uses: PppUseRow[] = [];
    for (const u of (t.Kasutusalad?.Kasutusala ?? []) as any[]) {
      for (const k of Object.keys(u)) if (!KNOWN.has(k) && text(u[k])) unreadFields++;
      const label = splitCropLabel(text(u.Kasutusala));
      if (!label.cropLabel) { unreadFields++; continue; }
      // Üksik Kulunorm1 (ilma Kulunorm2-ta) loetakse ainsaks normiks ehk ülempiiriks
      const k1 = decimal(text(u.Kulunorm1)), k2 = decimal(text(u.Kulunorm2));
      const apps = range(text(u.TootlemiskordiKasvuperioodil)), gap = range(text(u.TootlemisteIntervall));
      const phi = decimal(text(u.Ooteaeg));
      unreadFields += [k1.bad, k2.bad, apps.bad, gap.bad, phi.bad].filter(Boolean).length;
      const restrictions = text(u.Piirangud);
      uses.push({
        ...label,
        pests: text(u.Kahjustaja),
        doseMin: k2.n !== null ? k1.n : null,
        doseMax: k2.n ?? k1.n,
        unit: text(u.Uhik),
        place: text(u.KasutamiseKoht),
        maxApplications: apps.max,
        minIntervalDays: gap.min,
        phiDays: phi.n === null ? null : Math.round(phi.n),
        restrictions,
        waterBufferM: waterBufferM(restrictions),
        pollinatorNightOnly: pollinatorNightOnly(restrictions)
      });
    }
    products.push({ regNo, authorizationEndsAt: ends, uses });
  }
  return { products, unreadFields };
}
