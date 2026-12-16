// src/components/morning/morningFormat.ts — kokkuvõtte vaate vormindus (eesti komakoht, Tallinna aeg) ja lingikaardistus.
import { formatDate, formatDateTimeTallinn } from '../../services/dateFormat';
import type { Range, SprayWindow, SummaryLink } from '../../types/morning';

const num = (n: number, digits: number): string => {
  const r = Math.round(n * 10 ** digits) / 10 ** digits;
  return (digits > 0 ? r.toFixed(digits) : String(r)).replace('-', '−').replace('.', ',');
};

/** Vahemik: `2…5`, üks väärtus kui min = max. */
export function fmtRange(r: Range, digits = 0): string {
  const a = num(r.min, digits), b = num(r.max, digits);
  return a === b ? a : `${a}…${b}`;
}

export const fmtWindows = (w: SprayWindow[]): string => (w.length ? w.map((x) => `${x.from}–${x.to}`).join(', ') : 'aken puudub');

export const weatherAsOfLabel = (asOf: string, stale: boolean): string =>
  `Prognoos ${formatDateTimeTallinn(asOf)}${stale ? ' (vananenud, uut ei õnnestunud laadida)' : ''}`;

const addDay = (date: string): string => {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
};

/** Päeva silt ilmatabelis: täna, homme, muidu pp.kk.aaaa. */
export function dayLabel(date: string, today: string): string {
  if (date === today) return 'Täna';
  return date === addDay(today) ? 'Homme' : formatDate(date);
}

// Tühjade plokkide tekstid on samad mis e-kirjas (src/server/morning/morningMail.ts)
export const WARNINGS_EMPTY_TEXT = 'Hoiatusi pole';
export const WORKS_EMPTY_TEXT = 'Täna plaanitud ega hilinenud töid pole';

const rangeText = (r: { from: string; to: string }): string => (r.from === r.to ? formatDate(r.from) : `${formatDate(r.from)}–${formatDate(r.to)}`);
export const yesterdayTitle = (r: { from: string; to: string }): string => (r.from === r.to ? 'Eile tehtud' : `Tehtud ${rangeText(r)}`);
export const yesterdayEmptyText = (r: { from: string; to: string }): string => `${r.from === r.to ? 'Eile' : rangeText(r)} kandeid ega sõite polnud`;

/** Rea lingi tegevus, mida App täidab (puhas kaardistus). */
export type LinkTarget =
  | { kind: 'work'; workId: string; year: number }
  | { kind: 'field'; fieldId: number }
  | { kind: 'view'; view: 'fleet' }
  | { kind: 'warehouse'; warehouseId: string };

export function linkTarget(l: SummaryLink): LinkTarget {
  switch (l.kind) {
    case 'work': return { kind: 'work', workId: l.workId, year: l.year };
    case 'field': return { kind: 'field', fieldId: l.fieldId };
    case 'fleet': return { kind: 'view', view: 'fleet' };
    case 'stock': return { kind: 'warehouse', warehouseId: l.warehouseId };
  }
}
