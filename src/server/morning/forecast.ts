// src/server/morning/forecast.ts — Met Norway locationforecast 2.0 (CC BY 4.0): parser, 0,05° ruudud ja vahemälu platvormi tabelis.
// Päring ainult kui expiresAt on möödas; If-Modified-Since (304 → expiresAt ja fetchedAt); viga → viimane prognoos, kui ≤ 12 h vana;
// 429/403 → 1 h paus kõigile päringutele; 203 (deprecated) → üks hoiatus päevas. User-Agent on üldine rakenduse tunnus (isikuandmeteta).
import type { Prisma } from '@prisma/client';
import { prisma } from '../db.ts';
import { tallinnToday } from '../license.ts';
import type { ForecastHour } from '../../types/morning.ts';

export const MET_URL = 'https://api.met.no/weatherapi/locationforecast/2.0/complete';
export const MET_USER_AGENT = 'Teris/1.0 https://teris.ee';
export const FORECAST_MAX_AGE_MS = 12 * 3_600_000;
export const BLOCKED_PAUSE_MS = 3_600_000;
const DEFAULT_TTL_MS = 30 * 60_000; // kui Expires puudub
const ERROR_RETRY_MS = 5 * 60_000; // pärast viga ei kordata iga vaate avamisel
export const FORECAST_FAILED = 'Ilmaprognoosi ei õnnestunud laadida';

export interface ForecastCell { lat: number; lon: number }
const STEP = 0.05;
const snap = (x: number) => Number((Math.round(x / STEP) * STEP).toFixed(2));
/** Põld kuulub ruutu oma keskpunkti järgi; päring tehakse ruudu keskpunkti kohta. */
export const cellOf = (lat: number, lon: number): ForecastCell => ({ lat: snap(lat), lon: snap(lon) });
export const cellKey = (c: ForecastCell): string => `${c.lat.toFixed(2)},${c.lon.toFixed(2)}`;

type MetRow = { time?: unknown; data?: { instant?: { details?: Record<string, unknown> }; next_1_hours?: { details?: Record<string, unknown> } } };
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** Ainult tunnised read (next_1_hours olemas); 6-tunnised read jäetakse välja. */
export function parseForecast(json: unknown): ForecastHour[] {
  const series = (json as { properties?: { timeseries?: unknown } } | null)?.properties?.timeseries;
  if (!Array.isArray(series)) throw new Error('Met Norway vastuses puudub prognoos');
  const out: ForecastHour[] = [];
  for (const row of series as MetRow[]) {
    const inst = row?.data?.instant?.details;
    const next = row?.data?.next_1_hours?.details;
    if (!inst || !next || typeof row.time !== 'string') continue;
    const t = num(inst.air_temperature), rh = num(inst.relative_humidity), w = num(inst.wind_speed), p = num(next.precipitation_amount);
    if (t === null || rh === null || w === null || p === null) continue;
    out.push({ time: new Date(row.time).toISOString(), tempC: t, humidityPct: rh, windMs: w, gustMs: num(inst.wind_speed_of_gust), precipMm: p, precipProb: num(next.probability_of_precipitation) });
  }
  if (!out.length) throw new Error('Met Norway vastuses puuduvad tunniread');
  return out.sort((a, b) => a.time.localeCompare(b.time));
}

export interface ForecastDeps { now: () => Date; fetch: (url: string, init: RequestInit) => Promise<Response> }
export const defaultForecastDeps: ForecastDeps = { now: () => new Date(), fetch: (url, init) => fetch(url, init) };

export type ForecastResult = { hours: ForecastHour[]; fetchedAt: Date; stale: boolean } | { hours: null; error: string };

let pausedUntil = 0;
let deprecatedLoggedDay: string | null = null;
const inflight = new Map<string, Promise<ForecastResult>>();
/** Ainult testid: lähtestab mooduli oleku (paus, logipäev, pooleli päringud). */
export function resetForecastState(): void { pausedUntil = 0; deprecatedLoggedDay = null; inflight.clear(); }

const hoursOf = (row: { hours: unknown } | null): ForecastHour[] => (row && Array.isArray(row.hours) ? (row.hours as unknown as ForecastHour[]) : []);

/** Vahemälus olev prognoos, kui see on ≤ 12 h vana; muidu viga. */
function fallback(row: { hours: unknown; fetchedAt: Date; error: string | null } | null, now: Date): ForecastResult {
  const hours = hoursOf(row);
  if (row && hours.length && now.getTime() - row.fetchedAt.getTime() <= FORECAST_MAX_AGE_MS) return { hours, fetchedAt: row.fetchedAt, stale: row.error !== null };
  return { hours: null, error: FORECAST_FAILED };
}

async function fetchAndStore(cell: ForecastCell, row: { lastModified: string | null } | null, deps: ForecastDeps): Promise<void> {
  const now = deps.now();
  const url = `${MET_URL}?lat=${cell.lat.toFixed(4)}&lon=${cell.lon.toFixed(4)}`;
  const headers: Record<string, string> = { 'User-Agent': MET_USER_AGENT, Accept: 'application/json' };
  if (row?.lastModified) headers['If-Modified-Since'] = row.lastModified;
  const res = await deps.fetch(url, { headers });
  if (res.status === 429 || res.status === 403) {
    if (now.getTime() >= pausedUntil) console.error(`[Morning] Met Norway keelas päringud (HTTP ${res.status}), paus 1 h`);
    pausedUntil = now.getTime() + BLOCKED_PAUSE_MS;
    throw new Error(`Met Norway keelas päringud (HTTP ${res.status})`);
  }
  const expiresHeader = Date.parse(res.headers.get('Expires') ?? '');
  const expiresAt = new Date(Number.isFinite(expiresHeader) && expiresHeader > now.getTime() ? expiresHeader : now.getTime() + DEFAULT_TTL_MS);
  if (res.status === 304) {
    if (!row) throw new Error('Met Norway vastas 304 ilma vahemäluta');
    await prisma.weatherForecastCell.update({ where: { lat_lon: cell }, data: { fetchedAt: now, expiresAt, error: null, errorAt: null } });
    return;
  }
  if (res.status === 203) {
    const day = tallinnToday(now);
    if (deprecatedLoggedDay !== day) { deprecatedLoggedDay = day; console.warn('[Morning] Met Norway locationforecast on märgitud aegunuks (HTTP 203), andmed on kasutusel'); }
  }
  if (!res.ok) throw new Error(`Met Norway vastas HTTP ${res.status}`);
  const hours = parseForecast(await res.json());
  const data = { fetchedAt: now, expiresAt, lastModified: res.headers.get('Last-Modified'), hours: hours as unknown as Prisma.InputJsonValue, error: null, errorAt: null };
  await prisma.weatherForecastCell.upsert({ where: { lat_lon: cell }, update: data, create: { ...cell, ...data } });
}

async function load(cell: ForecastCell, deps: ForecastDeps): Promise<ForecastResult> {
  const now = deps.now();
  const row = await prisma.weatherForecastCell.findUnique({ where: { lat_lon: cell } });
  if (row && row.expiresAt.getTime() > now.getTime()) return fallback(row, now);
  if (now.getTime() < pausedUntil) return fallback(row, now);
  try {
    await fetchAndStore(cell, row, deps);
  } catch (err) {
    const msg = (err instanceof Error ? err.message : String(err)).slice(0, 500);
    const data = { error: msg, errorAt: now, expiresAt: new Date(now.getTime() + ERROR_RETRY_MS) };
    await prisma.weatherForecastCell.upsert({ where: { lat_lon: cell }, update: data, create: { ...cell, ...data, fetchedAt: new Date(0), hours: [] } });
    return fallback(await prisma.weatherForecastCell.findUnique({ where: { lat_lon: cell } }), now);
  }
  return fallback(await prisma.weatherForecastCell.findUnique({ where: { lat_lon: cell } }), now);
}

/** Ruudu prognoos: vahemälu või värske päring; samaaegsed päringud sama ruudu kohta ühinevad. */
export function getForecast(cell: ForecastCell, deps: ForecastDeps = defaultForecastDeps): Promise<ForecastResult> {
  const key = cellKey(cell);
  const running = inflight.get(key);
  if (running) return running;
  const p = load(cell, deps).finally(() => inflight.delete(key));
  inflight.set(key, p);
  return p;
}
