// src/server/pria/fieldMatch.ts — Terise hooajapõllud ↔ PRIA põllud. Automaatne seos ainult siis, kui massiiv, number
// ja kuju (≥ 90%) klapivad; osaline vaste on pakkumine, mille inimene kinnitab. Kinnitatud/käsitsi seoseid ei muudeta.
import { overlapRatio, normalizeFieldNum } from '../../services/fieldIdentity.ts';

export const AUTO_LINK_OVERLAP = 0.9;
export const SUGGEST_OVERLAP = 0.5;

export type SeasonForMatch = { seasonId: number; fieldCode: string; num: string | null; geometry: unknown; priaFieldId: string | null; priaLinkMode: 'AUTO' | 'CONFIRMED' | 'MANUAL' | null };
export type PriaFieldForMatch = { id: string; blockId: string | null; fieldNo: string; geometry: unknown };

export function matchFields(seasons: SeasonForMatch[], priaFields: PriaFieldForMatch[]) {
  const fixed = new Set(seasons.filter((s) => s.priaFieldId && s.priaLinkMode !== 'AUTO').map((s) => s.priaFieldId!));
  const open = seasons.filter((s) => !s.priaFieldId || s.priaLinkMode === 'AUTO');
  const free = priaFields.filter((p) => !fixed.has(p.id));

  const pairs = open.flatMap((s) => free.map((p) => ({
    seasonId: s.seasonId, priaFieldId: p.id, overlap: overlapRatio(s.geometry, p.geometry),
    sameNumber: normalizeFieldNum(s.num) !== '' && normalizeFieldNum(s.num) === normalizeFieldNum(p.fieldNo),
    sameBlock: !!p.blockId && p.blockId === s.fieldCode
  }))).filter((x) => x.overlap >= SUGGEST_OVERLAP || x.sameNumber && x.sameBlock).sort((a, b) => b.overlap - a.overlap);

  const usedSeason = new Set<number>(), usedPria = new Set<string>();
  const auto: { seasonId: number; priaFieldId: string }[] = [];
  for (const x of pairs) {
    if (!(x.sameBlock && x.sameNumber && x.overlap >= AUTO_LINK_OVERLAP)) continue;
    if (usedSeason.has(x.seasonId) || usedPria.has(x.priaFieldId)) continue;
    usedSeason.add(x.seasonId); usedPria.add(x.priaFieldId);
    auto.push({ seasonId: x.seasonId, priaFieldId: x.priaFieldId });
  }
  const suggestions = pairs.filter((x) => !usedSeason.has(x.seasonId) && !usedPria.has(x.priaFieldId))
    .map(({ seasonId, priaFieldId, overlap, sameNumber }) => ({ seasonId, priaFieldId, overlap, sameNumber }));
  return { auto, suggestions };
}
