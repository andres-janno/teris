// src/server/pria/time.ts — Tallinna päeva piirid millisekundites ja PRIA hooaja kuupäevaaken.
const FMT = new Intl.DateTimeFormat('en-US', { timeZone: 'Europe/Tallinn', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });

function offsetMinutes(at: number): number {
  const p = Object.fromEntries(FMT.formatToParts(new Date(at)).map((x) => [x.type, x.value]));
  return Math.round((Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute) - at) / 60_000);
}

/** Tallinna kohalik aeg (päev 'YYYY-MM-DD', tund, minut) → ms UTC. */
export function tallinnMs(day: string, hour: number, minute: number): number {
  const guess = Date.UTC(+day.slice(0, 4), +day.slice(5, 7) - 1, +day.slice(8, 10), hour, minute);
  return guess - offsetMinutes(guess) * 60_000; // Tallinna kellakeeramine on kell 03/04, päeva algus ja lõpp pole kunagi selle sees
}

const TALLINN_DAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Tallinn', year: 'numeric', month: '2-digit', day: '2-digit' });
/** ms UTC → Tallinna kalendripäev 'YYYY-MM-DD' (PRIA ajatemplid on UTC, päev tuleb Tallinna ajas). */
export const dayOfMs = (ms: number): string => TALLINN_DAY.format(new Date(ms));

export const dayOf = (d: Date): string => d.toISOString().slice(0, 10); // kande kuupäev on salvestatud UTC keskööna

/** PRIA: algus/lõpp vahemikus hooajale eelneva aasta 1. juuli 00:00 … järgneva aasta 9. veebruar 23:59 (Tallinn). */
export function activityWindow(year: number) {
  return { fromDay: `${year - 1}-07-01`, toDay: `${year + 1}-02-09`, fromMs: tallinnMs(`${year - 1}-07-01`, 0, 0), toMs: tallinnMs(`${year + 1}-02-09`, 23, 59) };
}
