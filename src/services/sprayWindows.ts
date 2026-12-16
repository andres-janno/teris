// src/services/sprayWindows.ts — pritsimisaknad ilmaprognoosist (puhas loogika; server ja klient).
// Reeglid: docs/superpowers/specs/2026-12-15-hommikune-kokkuvote-design.md — piiril lubatud, sajuta sel ja järgmistel tundidel,
// aken ≥ minWindowHours järjestikust tundi; tavaaknad 05:00–22:00, tolmeldajate aknad 22:00–05:00.
import type { ForecastHour, Range, SprayRules, SprayWindow, WeatherDay, WeatherHourRow } from '../types/morning.ts';

export const HOUR_MS = 3_600_000;
export const DAY_START_HOUR = 5;
export const DAY_END_HOUR = 22;

/** Näidatakse vaates ja kirjas, kui lähima 7 päeva plaanis on vahend, mida tohib mõnel kultuuril kasutada ainult öösel. */
export function pollinatorNightNote(products: string[]): string | null {
  if (!products.length) return null;
  const one = products.length === 1;
  return `Plaanis on tolmeldajatele ${one ? 'ohtlik vahend' : 'ohtlikud vahendid'}: ${products.join(', ')}. ${one ? 'Selle' : 'Nende'} jaoks päevased aknad ei sobi, kasuta öiseid aknaid (22:00–05:00).`;
}

export type HourReason = 'WIND' | 'GUST' | 'TEMP_LOW' | 'TEMP_HIGH' | 'HUMIDITY' | 'RAIN';
/** Tunni algus (ms UTC) → mittesobivuse põhjused; tühi loend = tund sobib. */
export type Evaluation = Map<number, HourReason[]>;

const FMT = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Tallinn', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const pad = (n: number) => String(n).padStart(2, '0');

export function localParts(ms: number): { date: string; hour: number; minute: number } {
  const p = Object.fromEntries(FMT.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour), minute: Number(p.minute) };
}
export const hhmm = (ms: number): string => { const p = localParts(ms); return `${pad(p.hour)}:${pad(p.minute)}`; };
export const addDaysIso = (iso: string, n: number): string => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const hourMs = (h: ForecastHour): number => Date.parse(h.time);
const r1 = (x: number) => Math.round(x * 10) / 10;

export function evaluate(hours: ForecastHour[], rules: SprayRules): Evaluation {
  const byMs = new Map(hours.map((h) => [hourMs(h), h]));
  const out: Evaluation = new Map();
  for (const h of hours) {
    const ms = hourMs(h);
    const reasons: HourReason[] = [];
    if (h.windMs > rules.maxWindMs) reasons.push('WIND');
    if (h.gustMs !== null && h.gustMs > rules.maxGustMs) reasons.push('GUST');
    if (h.tempC < rules.minTempC) reasons.push('TEMP_LOW');
    if (h.tempC > rules.maxTempC) reasons.push('TEMP_HIGH');
    if (h.humidityPct < rules.minHumidityPct) reasons.push('HUMIDITY');
    for (let k = 0; k <= rules.dryHoursAfter; k++) {
      const n = byMs.get(ms + k * HOUR_MS);
      if (!n || n.precipMm > 0) { reasons.push('RAIN'); break; } // puuduv tund = kinnitamata
    }
    out.set(ms, reasons);
  }
  return out;
}

/** Ainult tunnid, mis on olemas kõigis ruutudes; põhjused ühendatakse. */
export function mergeEvaluations(list: Evaluation[]): Evaluation {
  const out: Evaluation = new Map();
  if (!list.length) return out;
  for (const [ms] of list[0]) {
    if (!list.every((e) => e.has(ms))) continue;
    out.set(ms, [...new Set(list.flatMap((e) => e.get(ms)!))]);
  }
  return out;
}

export function windowRanges(ev: Evaluation, rules: SprayRules, inRange: (ms: number) => boolean): { startMs: number; endMs: number }[] {
  const ok = [...ev].filter(([t, r]) => r.length === 0 && inRange(t)).map(([t]) => t).sort((a, b) => a - b);
  const out: { startMs: number; endMs: number }[] = [];
  let start = -1;
  let prev = -1;
  const flush = () => { if (start >= 0 && (prev - start) / HOUR_MS + 1 >= rules.minWindowHours) out.push({ startMs: start, endMs: prev + HOUR_MS }); };
  for (const t of ok) {
    if (start >= 0 && t === prev + HOUR_MS) prev = t;
    else { flush(); start = t; prev = t; }
  }
  flush();
  return out;
}
export const toWindow = (r: { startMs: number; endMs: number }): SprayWindow => ({ from: hhmm(r.startMs), to: hhmm(r.endMs) });

export const isDayHour = (ms: number, date: string): boolean => { const p = localParts(ms); return p.date === date && p.hour >= DAY_START_HOUR && p.hour < DAY_END_HOUR; };
export const isNightHour = (ms: number, date: string): boolean => {
  const p = localParts(ms);
  return (p.date === date && p.hour >= DAY_END_HOUR) || (p.date === addDaysIso(date, 1) && p.hour < DAY_START_HOUR);
};

const num = (n: number) => String(n).replace('.', ',');
export function reasonText(r: HourReason, rules: SprayRules): string {
  switch (r) {
    case 'WIND': return `tuul üle ${num(rules.maxWindMs)} m/s`;
    case 'GUST': return `puhangud üle ${num(rules.maxGustMs)} m/s`;
    case 'TEMP_LOW': return `temperatuur alla ${num(rules.minTempC)} °C`;
    case 'TEMP_HIGH': return `temperatuur üle ${num(rules.maxTempC)} °C`;
    case 'HUMIDITY': return `õhuniiskus alla ${num(rules.minHumidityPct)} %`;
    case 'RAIN': return 'sajuoht';
  }
}

/** Miks päeva tundides akent pole (candidates = päeva tavaakna tunnid, mis pole veel möödas). */
export function explainNoWindow(ev: Evaluation, rules: SprayRules, candidates: number[]): string {
  const hours = candidates.filter((t) => ev.has(t));
  if (!hours.length) return 'päev on läbi';
  const counts = new Map<HourReason, number>();
  let free = 0;
  for (const t of hours) {
    const reasons = ev.get(t)!;
    if (!reasons.length) free++;
    for (const x of reasons) counts.set(x, (counts.get(x) ?? 0) + 1);
  }
  const whole = [...counts].filter(([, n]) => n === hours.length).map(([r]) => reasonText(r, rules));
  if (whole.length) return `${whole.slice(0, 2).join(' ja ')} kogu päeva`;
  if (free > 0) return `sobivaid tunde on, aga alla ${rules.minWindowHours} tunni järjest`;
  return [...counts].sort((a, b) => b[1] - a[1]).slice(0, 2).map(([r, n]) => `${reasonText(r, rules)} (${n} h)`).join(', ');
}

const inRanges = (ms: number, rs: { startMs: number; endMs: number }[]) => rs.some((r) => ms >= r.startMs && ms < r.endMs);

/**
 * Ühe päeva ilm ja aknad ühe või mitme ruudu (põldude rühma) kohta. cells = iga ruudu kogu tunniprognoos (sajukontrolli ees-tunnid
 * võetakse sealt); nowMs: möödunud tunnid ei lähe aknasse; withNight: lähima 7 päeva plaanis on tolmeldajatele ohtlik toode.
 * Null, kui mõne ruudu andmetes pole sel päeval ühtegi tundi.
 */
export function buildWeatherDay(date: string, cells: ForecastHour[][], rules: SprayRules, nowMs: number, withNight: boolean): WeatherDay | null {
  if (!cells.length) return null;
  const perCell = cells.map((c) => c.filter((x) => localParts(hourMs(x)).date === date));
  if (perCell.some((d) => d.length === 0)) return null;
  const merged = mergeEvaluations(cells.map((c) => evaluate(c, rules)));
  const nowHour = Math.floor(nowMs / HOUR_MS) * HOUR_MS;

  const rng = (vals: number[]): Range => ({ min: r1(Math.min(...vals)), max: r1(Math.max(...vals)) });
  const gustMaxes = perCell.map((d) => d.map((x) => x.gustMs).filter((g): g is number => g !== null)).filter((g) => g.length).map((g) => Math.max(...g));
  const dayRanges = windowRanges(merged, rules, (t) => isDayHour(t, date) && t >= nowHour);
  const nightRanges = withNight ? windowRanges(merged, rules, (t) => isNightHour(t, date) && t >= nowHour) : [];

  const byCell = cells.map((c) => new Map(c.map((x) => [hourMs(x), x])));
  const hours: WeatherHourRow[] = perCell[0].map(hourMs).filter((ms) => merged.has(ms)).map((ms) => {
    const xs = byCell.map((m) => m.get(ms)!);
    const gusts = xs.map((x) => x.gustMs).filter((g): g is number => g !== null);
    return {
      time: hhmm(ms), tempC: rng(xs.map((x) => x.tempC)), precipMm: rng(xs.map((x) => x.precipMm)), windMs: rng(xs.map((x) => x.windMs)),
      gustMs: gusts.length ? rng(gusts) : null, ok: inRanges(ms, dayRanges) || inRanges(ms, nightRanges)
    };
  });

  return {
    date,
    temp: rng(perCell.flatMap((d) => d.map((x) => x.tempC))),
    precipMm: rng(perCell.map((d) => d.reduce((s, x) => s + x.precipMm, 0))),
    windMax: rng(perCell.map((d) => Math.max(...d.map((x) => x.windMs)))),
    gustMax: gustMaxes.length ? rng(gustMaxes) : null,
    windows: dayRanges.map(toWindow),
    nightWindows: withNight ? nightRanges.map(toWindow) : null,
    noWindowReason: dayRanges.length ? null : explainNoWindow(merged, rules, [...merged.keys()].filter((t) => isDayHour(t, date) && t >= nowHour)),
    hours
  };
}
