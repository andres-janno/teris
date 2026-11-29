// src/services/attachmentMeta.ts — manuste metaandmete puhtad abid (aeg, mõõdud, suurus).
// Sõltuvusteta: kasutavad nii brauser kui server (server impordib .ts laiendiga); importida võib ainult `.ts` laiendiga tüüpe.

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
