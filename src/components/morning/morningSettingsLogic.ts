// src/components/morning/morningSettingsLogic.ts — hommikuse kirja seadete puhas loogika (Tallinna aeg).
// Peegeldab serveri ajastit (src/server/morning/schedule.ts): sisselülitamisel märgitakse täna saadetuks, kui tänane
// kellaaeg on juba käes (`>=`); „ainult tööpäevadel“ jätab laupäeva ja pühapäeva vahele.
import type { SummaryTime } from '../../types/morning';

export type FirstMailDay = 'today' | 'tomorrow' | 'monday';

const DAY_MS = 86_400_000;
const FMT = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Tallinn', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
});

/** Tallinna kuupäev ja kellaaeg (minutid päeva algusest). */
function tallinnParts(now: Date): { dayNumber: number; minutes: number } {
  const p = Object.fromEntries(FMT.formatToParts(now).map((x) => [x.type, x.value]));
  const dayNumber = Math.round(Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day)) / DAY_MS);
  return { dayNumber, minutes: Number(p.hour) * 60 + Number(p.minute) };
}

/** Nädalapäev päevanumbri järgi: 0 = pühapäev … 6 = laupäev (1970-01-01 oli neljapäev). */
const weekdayOfDayNumber = (n: number): number => (((n + 4) % 7) + 7) % 7;

/**
 * Millal tuleb esimene kiri, kui kirja just sisse lülitada. Täna, kui valitud kellaaeg pole veel käes;
 * muidu järgmine päev. Ainult tööpäevade korral jäävad laupäev ja pühapäev vahele: „homme“ on tõene
 * ainult siis, kui homme pole nädalavahetus, muidu on vastus „monday“.
 */
export function firstMailDay(now: Date, time: SummaryTime | string, weekdaysOnly: boolean): FirstMailDay {
  const [h, m] = time.split(':').map(Number);
  const { dayNumber, minutes } = tallinnParts(now);
  let day = minutes >= h * 60 + m ? dayNumber + 1 : dayNumber;
  if (weekdaysOnly) {
    while (weekdayOfDayNumber(day) === 0 || weekdayOfDayNumber(day) === 6) day++;
  }
  if (day === dayNumber) return 'today';
  return day === dayNumber + 1 ? 'tomorrow' : 'monday';
}

/**
 * Lause esimese kirja kohta. Klient ei tea, kas täna juba saadeti (välja-sisse lülitamine samal päeval ei saada uuesti),
 * seega „täna“ on alati tingimusega; „homme“ ja „esmaspäeval“ on tõesed igal juhul.
 */
export function firstMailText(day: FirstMailDay, time: string): string {
  if (day === 'today') return `Esimene kiri tuleb täna kell ${time}, kui täna kirja veel saadetud pole; muidu järgmisel saatmispäeval.`;
  return `Esimene kiri tuleb ${day === 'tomorrow' ? 'homme' : 'esmaspäeval'} kell ${time}.`;
}
