// src/server/morning/weatherBlock.ts — „Ilm ja pritsimisaknad“: täna ja homme, ruutude kaupa; valikud: „Kõik põllud“ (ainult kui ruute > 1) ja iga ruut.
// Prognoos puudub / põld ilma kujuta → ilmaploki asemel teade (muud plokid tulevad). Ettevõtte kontekstis.
import { buildWeatherDay } from '../../services/sprayWindows.ts';
import type { ForecastHour, WeatherBlock, WeatherDay, WeatherSelection } from '../../types/morning.ts';
import { addDays } from './days.ts';
import { loadCellGroups } from './fieldCells.ts';
import { getForecast, defaultForecastDeps, FORECAST_FAILED, type ForecastDeps } from './forecast.ts';
import { loadPppPlans } from './pppPlans.ts';
import { loadSprayRules } from './sprayRules.ts';

export const NO_GEOMETRY = 'Põldudel puudub kuju, ilmaprognoosi ei saa koostada';
export const NO_SEASONS = 'Ettevõttel pole ühtegi hooaega, ilmaprognoosi ei saa koostada';
const labelOf = (names: string[]) => (names.length <= 3 ? names.join(', ') : `${names.slice(0, 3).join(', ')} +${names.length - 3}`);

export async function buildWeatherBlock(o: { today: string; now: Date; deps?: ForecastDeps }): Promise<WeatherBlock> {
  const deps = o.deps ?? defaultForecastDeps;
  const [rules, { groups, skipped, noSeasons }, plans] = await Promise.all([loadSprayRules(), loadCellGroups(Number(o.today.slice(0, 4))), loadPppPlans(o.today, 7)]);
  if (noSeasons) return { available: false, message: NO_SEASONS };
  if (!groups.length) return { available: false, message: NO_GEOMETRY };
  const results = await Promise.all(groups.map((g) => getForecast(g.cell, deps)));
  const live = groups.flatMap((g, i) => {
    const r = results[i];
    return r.hours ? [{ g, hours: r.hours, fetchedAt: r.fetchedAt, stale: r.stale }] : [];
  });
  if (!live.length) return { available: false, message: FORECAST_FAILED };

  const nightOnlyProducts = [...new Set(plans.filter((p) => p.pollinatorNightOnly).map((p) => p.productName))].sort((a, b) => a.localeCompare(b, 'et'));
  const withNight = nightOnlyProducts.length > 0;
  const dates = [o.today, addDays(o.today, 1)];
  const nowMs = o.now.getTime();
  const select = (key: string, label: string, fieldNames: string[], cells: ForecastHour[][]): WeatherSelection => ({
    key, label, fieldNames,
    days: dates.map((d) => buildWeatherDay(d, cells, rules, nowMs, withNight)).filter((d): d is WeatherDay => d !== null)
  });
  const selections: WeatherSelection[] = [];
  if (live.length > 1) {
    const names = [...new Set(live.flatMap((x) => x.g.fieldNames))].sort((a, b) => a.localeCompare(b, 'et'));
    selections.push(select('all', 'Kõik põllud', names, live.map((x) => x.hours)));
  }
  for (const x of live) selections.push(select(x.g.key, labelOf(x.g.fieldNames), x.g.fieldNames, [x.hours]));
  if (selections.every((s) => !s.days.length)) return { available: false, message: FORECAST_FAILED };

  // Kujuta põllud (skipped) ja põllud, mille ruudu prognoos ebaõnnestus, on eraldi põhjused
  const failedFields = groups.filter((g) => !live.some((x) => x.g.key === g.key)).reduce((n, g) => n + g.fieldNames.length, 0);
  return {
    available: true,
    asOf: new Date(Math.min(...live.map((x) => x.fetchedAt.getTime()))).toISOString(),
    stale: live.some((x) => x.stale),
    nightOnlyProducts,
    skippedFields: skipped,
    failedFields,
    selections
  };
}
