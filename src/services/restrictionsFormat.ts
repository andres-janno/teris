// src/services/restrictionsFormat.ts — põllupiirangute tekstid (põllu kaart, muutmise aken, tabel, CSV).
import { formatQty, formatDecimal } from './units';
import { RESTRICTION_KINDS, RESTRICTION_LABEL, RESTRICTION_SHORT, type RestrictionSourceInfo, type SeasonRestrictions } from '../types/restrictions';

const qty = (n: number) => `${formatQty(n)} ha`;

export function restrictionSummaryLine(r: SeasonRestrictions | undefined): string {
  if (!r) return '';
  return r.items.map((i) => `${RESTRICTION_SHORT[i.kind]} ${i.kind === 'DITCH' ? `${Math.round(i.lengthM ?? 0)} m` : qty(i.areaHa)}`).join(' · ');
}

export function sourceText(s: RestrictionSourceInfo): string {
  const head = [s.name, s.code ? `(${s.code})` : null].filter(Boolean).join(' ');
  return [head, s.note, s.widthM ? `${formatDecimal(s.widthM, 2, 0)} m` : null].filter(Boolean).join(', ');
}

export function showUsable(areaHa: number, r: SeasonRestrictions | undefined): boolean {
  return r?.usableAreaHa != null && Math.abs(r.usableAreaHa - areaHa) >= 0.005;
}

export const RESTRICTION_CSV_HEADERS = ['Kasutatav (ha)', ...RESTRICTION_KINDS.map((k) => (k === 'DITCH' ? `${RESTRICTION_LABEL[k]} (m)` : `${RESTRICTION_LABEL[k]} (ha)`))];

export function restrictionCsvColumns(r: SeasonRestrictions | undefined): (number | string)[] {
  const byKind = new Map(r?.items.map((i) => [i.kind, i]) ?? []);
  return [r?.usableAreaHa ?? '', ...RESTRICTION_KINDS.map((k) => {
    const i = byKind.get(k);
    return i ? (k === 'DITCH' ? Math.round(i.lengthM ?? 0) : i.areaHa) : '';
  })];
}
