// src/server/morning/days.ts — Tallinna päevaaritmeetika ja vormindus hommikuse kokkuvõtte jaoks (kuupäevad 'YYYY-MM-DD').
import { tallinnMs } from '../pria/time.ts';

const DAY_MS = 86_400_000;

export const addDays = (iso: string, n: number): string => new Date(Date.parse(`${iso}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
/** 0 = pühapäev … 6 = laupäev. */
export const weekdayOf = (iso: string): number => new Date(`${iso}T00:00:00Z`).getUTCDay();
export const daysBetween = (from: string, to: string): number => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);

/** Esmaspäeval „ainult tööpäevadel“ korral kaetakse reede, laupäev ja pühapäev (kirja ei saadeta laupäeval ega pühapäeval), seega 3 päeva tagasi. */
export const MONDAY_LOOKBACK_DAYS = 3;

/** „Eile“: vaates alati eilne, e-kirjas kasutaja seade järgi. */
export function yesterdayRange(today: string, weekdaysOnly: boolean): { from: string; to: string } {
  const to = addDays(today, -1);
  const from = weekdaysOnly && weekdayOf(today) === 1 ? addDays(today, -MONDAY_LOOKBACK_DAYS) : to;
  return { from, to };
}

/** Tallinna päeva algus (ms UTC); päeva lõpp = järgmise päeva algus. */
export const dayStartMs = (iso: string): number => tallinnMs(iso, 0, 0);
export const dayEndMs = (iso: string): number => tallinnMs(addDays(iso, 1), 0, 0);

export const fmtDate = (iso: string): string => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`;

/** Arv komaga (eesti stiil), miinus „−“; digits = täpne komakohtade arv, muidu kuni 1 komakoht. */
export function fmtNum(n: number, digits?: number): string {
  const r = digits === undefined ? Math.round(n * 10) / 10 : Number(n.toFixed(digits));
  const s = digits === undefined ? String(r) : r.toFixed(digits);
  return s.replace('.', ',').replace('-', '−');
}
