import { describe, it, expect } from 'vitest';
import { DEFAULT_SPRAY_RULES, type ForecastHour, type SprayRules } from '../types/morning';
import { HOUR_MS, evaluate, mergeEvaluations, windowRanges, toWindow, isDayHour, isNightHour, explainNoWindow, buildWeatherDay, hhmm } from './sprayWindows';

// Test päev 2026-06-10, Tallinn = UTC+3: kohalik tund L on 2026-06-10T00:00Z + (L − 3) h (L võib ületada 24)
const BASE = Date.UTC(2026, 5, 10, 0, 0);
const msOf = (local: number) => BASE + (local - 3) * HOUR_MS;
const h = (local: number, o: Partial<ForecastHour> = {}): ForecastHour => ({
  time: new Date(msOf(local)).toISOString(), tempC: 12, humidityPct: 70, windMs: 2, gustMs: 4, precipMm: 0, precipProb: 0, ...o
});
const range = (from: number, to: number, o: (l: number) => Partial<ForecastHour> = () => ({})) =>
  Array.from({ length: to - from + 1 }, (_, i) => h(from + i, o(from + i)));
const rules = (o: Partial<SprayRules> = {}): SprayRules => ({ ...DEFAULT_SPRAY_RULES, ...o });
const okAt = (hours: ForecastHour[], local: number, r = rules()) => evaluate(hours, r).get(msOf(local))!.length === 0;
const windows = (hours: ForecastHour[], r = rules(), from = 5) => windowRanges(evaluate(hours, r), r, (t) => isDayHour(t, '2026-06-10') && t >= msOf(from)).map(toWindow);

describe('evaluate: igal piiril on lubatud, piirist üle mitte', () => {
  const day = range(5, 23);
  it('tuul 4 sobib, 4,1 mitte', () => {
    expect(okAt(range(5, 23, (l) => (l === 10 ? { windMs: 4 } : {})), 10)).toBe(true);
    expect(okAt(range(5, 23, (l) => (l === 10 ? { windMs: 4.1 } : {})), 10)).toBe(false);
  });
  it('puhang 7 sobib, 7,1 mitte; puhang puudub → ei kontrollita', () => {
    expect(okAt(range(5, 23, (l) => (l === 10 ? { gustMs: 7 } : {})), 10)).toBe(true);
    expect(okAt(range(5, 23, (l) => (l === 10 ? { gustMs: 7.1 } : {})), 10)).toBe(false);
    expect(okAt(range(5, 23, (l) => (l === 10 ? { gustMs: null } : {})), 10)).toBe(true);
  });
  it('temperatuur 5 ja 25 sobivad, 4,9 ja 25,1 mitte', () => {
    for (const [t, ok] of [[5, true], [25, true], [4.9, false], [25.1, false]] as const) expect(okAt(range(5, 23, (l) => (l === 10 ? { tempC: t } : {})), 10), String(t)).toBe(ok);
  });
  it('niiskus 50 sobib, 49,9 mitte', () => {
    expect(okAt(range(5, 23, (l) => (l === 10 ? { humidityPct: 50 } : {})), 10)).toBe(true);
    expect(okAt(range(5, 23, (l) => (l === 10 ? { humidityPct: 49.9 } : {})), 10)).toBe(false);
  });
  it('vihm: sel ja 2 järgmisel tunnil; tund enne vihma-eelset kolmikut sobib', () => {
    const hours = range(5, 23, (l) => (l === 12 ? { precipMm: 0.2 } : {}));
    expect([9, 10, 11, 12, 13].map((l) => okAt(hours, l))).toEqual([true, false, false, false, true]);
  });
  it('viimane tund ilma järgmiste tundide kinnituseta loetakse sajuohuks', () => {
    expect(okAt(day, 23)).toBe(false);
    expect(okAt(day, 21)).toBe(true);
  });
  it('dryHoursAfter = 0 kontrollib ainult sedasama tundi', () => {
    const hours = range(5, 23, (l) => (l === 12 ? { precipMm: 0.2 } : {}));
    expect(okAt(hours, 11, rules({ dryHoursAfter: 0 }))).toBe(true);
    expect(okAt(hours, 12, rules({ dryHoursAfter: 0 }))).toBe(false);
  });
});

describe('aknad', () => {
  it('vihm keset päeva lõikab päeva kaheks aknaks', () => {
    const hours = range(5, 23, (l) => (l === 12 ? { precipMm: 0.2 } : {}));
    expect(windows(hours)).toEqual([{ from: '05:00', to: '10:00' }, { from: '13:00', to: '22:00' }]);
  });
  it('tavaaken ei lähe üle 22:00 (öö kuulub tolmeldajate aknale)', () => {
    expect(windows(range(5, 26))).toEqual([{ from: '05:00', to: '22:00' }]);
  });
  it('miinimumpikkus: üks sobiv tund ei ole aken, kaks on', () => {
    const lone = range(5, 23, (l) => (l === 10 ? {} : { windMs: 9 }));
    expect(windows(lone)).toEqual([]);
    const two = range(5, 23, (l) => (l === 10 || l === 11 ? {} : { windMs: 9 }));
    expect(windows(two)).toEqual([{ from: '10:00', to: '12:00' }]);
    expect(windows(lone, rules({ minWindowHours: 1 }))).toEqual([{ from: '10:00', to: '11:00' }]);
  });
  it('eelmised tunnid (enne praegust) ei lähe aknasse', () => {
    expect(windows(range(5, 26), rules(), 9)).toEqual([{ from: '09:00', to: '22:00' }]);
  });
  it('mitme ruudu ühine aken: ainult tunnid, mis sobivad kõigis ruutudes', () => {
    const a = evaluate(range(5, 26), rules());
    const b = evaluate(range(5, 26, (l) => (l >= 10 && l <= 12 ? { windMs: 6 } : {})), rules());
    const merged = mergeEvaluations([a, b]);
    const common = windowRanges(merged, rules(), (t) => isDayHour(t, '2026-06-10')).map(toWindow);
    expect(common).toEqual([{ from: '05:00', to: '10:00' }, { from: '13:00', to: '22:00' }]);
    expect(windowRanges(a, rules(), (t) => isDayHour(t, '2026-06-10')).map(toWindow)).toEqual([{ from: '05:00', to: '22:00' }]);
  });
  it('tolmeldajate öine aken 22:00–05:00 (öö algab päeva kuupäeval) ja puhang lõikab selle', () => {
    const night = (hours: ForecastHour[]) => windowRanges(evaluate(hours, rules()), rules(), (t) => isNightHour(t, '2026-06-10')).map(toWindow);
    expect(night(range(20, 31))).toEqual([{ from: '22:00', to: '05:00' }]);
    expect(night(range(20, 31, (l) => (l === 25 ? { gustMs: 9 } : {})))).toEqual([{ from: '22:00', to: '01:00' }, { from: '02:00', to: '05:00' }]);
  });
  it('hhmm annab Tallinna kellaaja', () => {
    expect(hhmm(msOf(9))).toBe('09:00');
    expect(hhmm(Date.parse('2026-12-15T07:00:00Z'))).toBe('09:00'); // talv UTC+2
  });
});

describe('aknata päeva põhjus', () => {
  const cand = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => msOf(from + i));
  it('tuul kogu päeva', () => {
    const hours = range(5, 23, () => ({ windMs: 6 }));
    expect(explainNoWindow(evaluate(hours, rules()), rules(), cand(5, 21))).toBe('tuul üle 4 m/s kogu päeva');
  });
  it('sobivad tunnid liiga lühikesed', () => {
    const hours = range(5, 23, (l) => (l % 2 ? {} : { windMs: 6 }));
    expect(explainNoWindow(evaluate(hours, rules()), rules(), cand(5, 21))).toContain('alla 2 tunni järjest');
  });
  it('segapõhjused: kaks sagedasemat arvuga', () => {
    const hours = range(5, 23, (l) => (l < 12 ? { windMs: 6 } : { tempC: 2 }));
    const s = explainNoWindow(evaluate(hours, rules()), rules(), cand(5, 21));
    expect(s).toContain('tuul üle 4 m/s (7 h)');
    expect(s).toContain('temperatuur alla 5 °C (10 h)');
  });
  it('päev läbi', () => {
    expect(explainNoWindow(new Map(), rules(), [])).toBe('päev on läbi');
  });
});

describe('buildWeatherDay', () => {
  const cell = (o: (l: number) => Partial<ForecastHour> = () => ({})) => range(0, 31, o);
  it('vahemikud mitme ruudu vahel, ühine aken, tunnitabel ja roheline riba', () => {
    const a = cell((l) => ({ tempC: 8 + (l === 14 ? 4 : 0), precipMm: l === 3 ? 0.4 : 0 }));
    const b = cell((l) => ({ tempC: 7, windMs: l === 11 ? 5 : 2, gustMs: l === 11 ? 8 : 4 }));
    const d = buildWeatherDay('2026-06-10', [a, b], rules(), msOf(5), false)!;
    expect(d.temp).toEqual({ min: 7, max: 12 });
    expect(d.precipMm).toEqual({ min: 0, max: 0.4 });
    expect(d.windMax).toEqual({ min: 2, max: 5 });
    expect(d.gustMax).toEqual({ min: 4, max: 8 });
    expect(d.windows).toEqual([{ from: '05:00', to: '11:00' }, { from: '12:00', to: '22:00' }]);
    expect(d.nightWindows).toBeNull();
    expect(d.noWindowReason).toBeNull();
    expect(d.hours).toHaveLength(24);
    expect(d.hours.find((r) => r.time === '11:00')!.ok).toBe(false);
    expect(d.hours.find((r) => r.time === '12:00')!.ok).toBe(true);
    expect(d.hours.find((r) => r.time === '03:00')!.ok).toBe(false);
  });
  it('tolmeldajate aken ainult kui küsitud; aknata päeval põhjus', () => {
    const calm = buildWeatherDay('2026-06-10', [cell()], rules(), msOf(5), true)!;
    expect(calm.nightWindows).toEqual([{ from: '22:00', to: '05:00' }]);
    const windy = buildWeatherDay('2026-06-10', [cell(() => ({ windMs: 7 }))], rules(), msOf(5), false)!;
    expect(windy.windows).toEqual([]);
    expect(windy.noWindowReason).toBe('tuul üle 4 m/s kogu päeva');
  });
  it('päev puudub ühe ruudu andmetest → null', () => {
    expect(buildWeatherDay('2026-06-12', [cell()], rules(), msOf(5), false)).toBeNull();
    expect(buildWeatherDay('2026-06-10', [], rules(), msOf(5), false)).toBeNull();
  });
});

describe('kellakeeramise päevad', () => {
  const day = (startIso: string, count: number) => Array.from({ length: count }, (_, i): ForecastHour => ({
    time: new Date(Date.parse(startIso) + i * HOUR_MS).toISOString(), tempC: 12, humidityPct: 70, windMs: 2, gustMs: 4, precipMm: 0, precipProb: 0
  }));
  it('sügisel 25 tundi (03:00 kaks korda), kevadel 23 tundi; aknad jäävad 05:00–22:00', () => {
    const autumn = day('2027-10-30T21:00:00Z', 40);
    const a = buildWeatherDay('2027-10-31', [autumn], rules(), Date.parse('2027-10-30T21:00:00Z'), true)!;
    expect(a.hours).toHaveLength(25);
    expect(a.hours.filter((x) => x.time === '03:00')).toHaveLength(2);
    expect(a.windows).toEqual([{ from: '05:00', to: '22:00' }]);
    const spring = day('2027-03-27T22:00:00Z', 40);
    const b = buildWeatherDay('2027-03-28', [spring], rules(), Date.parse('2027-03-27T22:00:00Z'), true)!;
    expect(b.hours).toHaveLength(23);
    expect(b.hours.some((x) => x.time === '03:00')).toBe(false);
    expect(b.windows).toEqual([{ from: '05:00', to: '22:00' }]);
  });
  it('öine aken üle sügisese kellakeeramise jääb üheks aknaks 22:00–05:00', () => {
    const d = buildWeatherDay('2027-10-30', [day('2027-10-29T21:00:00Z', 48)], rules(), Date.parse('2027-10-29T21:00:00Z'), true)!;
    expect(d.nightWindows).toEqual([{ from: '22:00', to: '05:00' }]);
  });
});
