// src/services/attachmentMeta.ts — manuste metaandmete puhtad abid (aeg, mõõdud, suurus).
// Sõltuvusteta: kasutavad nii brauser kui server (server impordib .ts laiendiga); importida võib ainult `.ts` laiendiga tüüpe.

import type { GeoPoint } from './attachmentTypes.ts';

const TALLINN = 'Europe/Tallinn';
const wallFormat = new Intl.DateTimeFormat('en-GB', {
  timeZone: TALLINN, year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
});

/** Tallinna kellaaja nihe UTC-st millisekundites antud hetkel (suvel +3 h, talvel +2 h). */
function tallinnOffsetMs(instantMs: number): number {
  const parts = wallFormat.formatToParts(new Date(instantMs));
  const g = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const wall = Date.UTC(g('year'), g('month') - 1, g('day'), g('hour'), g('minute'), g('second'));
  return wall - Math.floor(instantMs / 1000) * 1000;
}

/** Tallinna seinakella aeg (nt pildi EXIF-i aeg ilma ajavööndita) → UTC ISO. */
export function tallinnWallToIso(y: number, mo: number, d: number, h: number, mi: number, s: number): string {
  const wall = Date.UTC(y, mo - 1, d, h, mi, s);
  const first = wall - tallinnOffsetMs(wall);
  return new Date(wall - tallinnOffsetMs(first)).toISOString();
}

/** 'YYYY-MM-DD' (+ päevi) → selle Tallinna kalendripäeva algus UTC ISO-na. */
export function tallinnDayStartIso(isoDate: string, plusDays = 0): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const day = new Date(Date.UTC(y, m - 1, d + plusDays));
  return tallinnWallToIso(day.getUTCFullYear(), day.getUTCMonth() + 1, day.getUTCDate(), 0, 0, 0);
}

/** Pildi mõõtmed, mille pikem külg on kuni `maxLongSide` px; väiksemat ei suurendata. */
export function fitWithin(width: number, height: number, maxLongSide: number): { width: number; height: number } {
  const long = Math.max(width, height);
  if (long <= maxLongSide) return { width, height };
  const k = maxLongSide / long;
  return { width: Math.max(1, Math.round(width * k)), height: Math.max(1, Math.round(height * k)) };
}

/** Töödeldud pilt salvestatakse JPEG-ina: laiend muutub, nimi jääb. */
export function jpegFileName(name: string): string {
  const base = name.replace(/\.[^./\\]+$/, '');
  return `${base || 'pilt'}.jpg`;
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} kB`;
  return `${(bytes / (1024 * 1024)).toFixed(1).replace('.', ',')} MB`;
}

const EXIF_DATE = /^(\d{4}):(\d{2}):(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/;
const EXIF_OFFSET = /^([+-])(\d{2}):(\d{2})$/;

/** EXIF-i aeg ('2026:06:12 14:05:33') → UTC ISO. Ajavööndi nihke puudumisel loetakse aeg Tallinna ajaks. */
export function exifDateToIso(raw: unknown, offset?: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const m = EXIF_DATE.exec(raw.trim());
  if (!m) return null;
  const [y, mo, d, h, mi, s] = m.slice(1).map(Number);
  if (y < 1990 || mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59 || s > 59) return null;
  const off = typeof offset === 'string' ? EXIF_OFFSET.exec(offset.trim()) : null;
  if (off) {
    const offMs = (off[1] === '-' ? -1 : 1) * (Number(off[2]) * 60 + Number(off[3])) * 60_000;
    return new Date(Date.UTC(y, mo - 1, d, h, mi, s) - offMs).toISOString();
  }
  return tallinnWallToIso(y, mo, d, h, mi, s);
}

export interface ExifLike { DateTimeOriginal?: unknown; OffsetTimeOriginal?: unknown; CreateDate?: unknown; OffsetTimeDigitized?: unknown }

export function metaFromExif(
  exif: ExifLike | null | undefined,
  gps: { latitude?: unknown; longitude?: unknown } | null | undefined
): { takenAt: string | null; location: GeoPoint | null } {
  const takenAt = exifDateToIso(exif?.DateTimeOriginal, exif?.OffsetTimeOriginal) ?? exifDateToIso(exif?.CreateDate, exif?.OffsetTimeDigitized);
  const lat = gps?.latitude;
  const lng = gps?.longitude;
  const valid = typeof lat === 'number' && typeof lng === 'number' && Number.isFinite(lat) && Number.isFinite(lng)
    && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && !(lat === 0 && lng === 0);
  return { takenAt, location: valid ? { type: 'Point', coordinates: [lng, lat] } : null };
}
