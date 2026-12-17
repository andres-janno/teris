// src/services/grainLoadParser.ts — Kevili koormate tabeli read → koormad (puhas funktsioon; faili loeb grainLoadWorkbook.ts).
// Veerud leitakse päise nime järgi. Kaalud on tonnides.
import type { GrainLoadRow } from '../types/grainLoad.ts';

export const GRAIN_LOAD_SHEET = 'Lõpetatud koormad';
const REQUIRED = ['Kpv', 'Ladu', 'Saatelehe nr', 'Kaup', 'Märja kaal', 'Puhas kaal'];

const num = (v: string | undefined): number | null => {
  const s = (v ?? '').trim().replace(/\s/g, '').replace(',', '.');
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
};

/** Kuupäev: Exceli arv (Kevilil ajavööndi nihkega, nt 45874,083 — ümardatakse lähima päevani) või pp.kk.aaaa. */
export function grainLoadDate(v: string): string | null {
  const t = /^(\d{1,2})\.(\d{1,2})\.(\d{4})/.exec(v.trim());
  if (t) {
    const iso = `${t[3]}-${t[2].padStart(2, '0')}-${t[1].padStart(2, '0')}`;
    const d = new Date(`${iso}T00:00:00Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === iso ? iso : null;
  }
  const serial = num(v);
  if (serial === null || serial < 36526 || serial > 73050) return null; // 2000–2099
  return new Date(Date.UTC(1899, 11, 30) + Math.round(serial) * 86400000).toISOString().slice(0, 10);
}

/** Kas kaup („00NISU“, „06SÖÖDAODER“) sobib kultuuriga („Talinisu“, „Suvioder“); kasutusotstarve nimes ei loe. */
export function matchesGoods(goods: string, cropName: string): boolean {
  const g = goods.toLowerCase().replace(/^\d+\s*/, '').replace(/^(sööda|toidu|õlle|linnase|mahe)\s*/, '').trim();
  const c = cropName.toLowerCase().trim();
  return g.length > 1 && c.length > 1 && (c.includes(g) || g.includes(c));
}

export function parseGrainLoadRows(rows: string[][]): GrainLoadRow[] {
  const header = (rows[0] ?? []).map((h) => h.trim());
  const missing = REQUIRED.filter((h) => !header.includes(h));
  if (missing.length) throw new Error(`Lehel „${GRAIN_LOAD_SHEET}“ puudub veerg: ${missing.join(', ')}`);
  const col = (name: string) => header.indexOf(name);
  // Kvaliteedinäitajad on suurtähtedega veerud ühikuga sulgudes, nt "PROTEIIN (%)"
  const quality = header.map((h, i) => ({ h, i })).filter(({ h }) => /^[^a-zõäöüšž(]+ \(.+\)$/.test(h) && h !== 'NIISKUS (%)');
  const out: GrainLoadRow[] = [];
  rows.slice(1).forEach((r, i) => {
    if (r.every((v) => !v.trim())) return;
    const text = (name: string) => (col(name) >= 0 ? (r[col(name)] ?? '').trim() : '') || null;
    const bad = (what: string) => new Error(`Rida ${i + 2}: ${what}`);
    const waybillNo = text('Saatelehe nr');
    if (!waybillNo) throw bad('saatelehe number puudub');
    const date = grainLoadDate(text('Kpv') ?? '');
    if (!date) throw bad('kuupäev puudub või on vigane');
    const wetTonnes = num(text('Märja kaal') ?? '');
    const netTonnes = num(text('Puhas kaal') ?? '');
    if (!(wetTonnes && wetTonnes > 0) || !(netTonnes && netTonnes > 0)) throw bad('märg või puhas kaal puudub');
    const goods = text('Kaup');
    if (!goods) throw bad('kaup puudub');
    const q: Record<string, number> = {};
    for (const { h, i: c } of quality) {
      const n = num(r[c]);
      if (n !== null) q[h] = n;
    }
    out.push({
      date, waybillNo, terminal: text('Ladu') ?? '', vehicleNo: text('Sõiduki nr'), goods, goodsDetail: text('Täpsustatud kaup'),
      grossTonnes: num(text('Brutokaal') ?? ''), tareTonnes: num(text('Taara kaal') ?? ''), wetTonnes, netTonnes,
      moisturePct: num(text('NIISKUS (%)') ?? ''), fromStore: text('Kodulaost')?.toLowerCase() === 'jah', quality: q
    });
  });
  return out;
}
