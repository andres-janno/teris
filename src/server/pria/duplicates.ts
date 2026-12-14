// src/server/pria/duplicates.ts — topeltkannete tuvastus enne PRIA-sse saatmist (nt kaks korda imporditud põlluraamat).
// Topelt = sama hooaeg (põld), PRIA tegevus, kuupäevad, kellaajad, pindala ning samad read ja kogused.
// Paarist läheb PRIA-sse üks: juba saadetu, muidu varem lisatu; ülejäänud saadamata kanded saavad takistuse.

export type DuplicateCandidate = {
  id: string; seasonId: number; priaCode: string; date: string; dateTo: string | null; startTime: string | null; endTime: string | null;
  areaHa: number | null; createdAt: Date; inPria: boolean;
  lines: { kind: string; articleId: string | null; label: string; quantity: number; unit: string }[];
};
export type DuplicateOf = { entryId: string; createdAt: Date };

const r3 = (n: number) => Math.round(n * 1000) / 1000;

export function duplicateKey(e: DuplicateCandidate): string {
  const lines = e.lines.map((l) => `${l.kind}:${l.articleId ?? l.label.trim().toLowerCase()}:${r3(l.quantity)}${l.unit}`).sort().join(';');
  return [e.seasonId, e.priaCode, e.date, e.dateTo ?? '', e.startTime ?? '', e.endTime ?? '', e.areaHa == null ? '' : r3(e.areaHa), lines].join('|');
}

/** Saadamata topeltkanne → kanne, mis jääb (juba PRIA-s või varem lisatud). */
export function findDuplicates(entries: DuplicateCandidate[]): Map<string, DuplicateOf> {
  const groups = new Map<string, DuplicateCandidate[]>();
  for (const e of entries) { const k = duplicateKey(e); groups.set(k, [...(groups.get(k) ?? []), e]); }
  const out = new Map<string, DuplicateOf>();
  for (const g of groups.values()) {
    if (g.length < 2) continue;
    const [keep, ...rest] = [...g].sort((a, b) => Number(b.inPria) - Number(a.inPria) || +a.createdAt - +b.createdAt || a.id.localeCompare(b.id));
    for (const e of rest) if (!e.inPria) out.set(e.id, { entryId: keep.id, createdAt: keep.createdAt });
  }
  return out;
}
