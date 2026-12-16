// src/server/morning/forecastLoader.ts — Met Norway prognoosi öine värskendus (~04:30 Tallinna aja järgi) kõigi aktiivse litsentsiga ettevõtete põldude ruutudele.
// Vaate avamisel värskendab aegunud ruudud getForecast ise; siin ainult eellaadimine.
import { authDb, runAsTenant } from '../db.ts';
import { licenseState, tallinnToday } from '../license.ts';
import { hhmm } from '../../services/sprayWindows.ts';
import { loadCellGroups } from './fieldCells.ts';
import { getForecast, defaultForecastDeps, cellKey, type ForecastCell, type ForecastDeps } from './forecast.ts';

export const NIGHTLY_FROM = '04:30';
export const NIGHTLY_UNTIL = '08:00'; // taaskäivituse järel jõuab veel järele
const PAUSE_BETWEEN_MS = 300;
const TICK_MS = 5 * 60_000;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function shouldRunNightly(now: Date, lastRunDay: string | null): boolean {
  if (lastRunDay === tallinnToday(now)) return false;
  const hm = hhmm(now.getTime());
  return hm >= NIGHTLY_FROM && hm < NIGHTLY_UNTIL;
}

export async function refreshAllForecasts(deps: ForecastDeps = defaultForecastDeps, opts: { tenantId?: string; pauseMs?: number } = {}): Promise<{ cells: number; failed: number }> {
  const now = deps.now();
  const today = tallinnToday(now);
  const licenses = await authDb().tenantLicense.findMany({ where: opts.tenantId ? { tenantId: opts.tenantId } : {}, select: { tenantId: true, modules: true, validUntil: true } });
  const activeIds = new Set((await authDb().tenant.findMany({ where: { status: 'ACTIVE', id: { in: licenses.map((l) => l.tenantId) } }, select: { id: true } })).map((t) => t.id));
  const cells = new Map<string, ForecastCell>();
  for (const l of licenses.filter((x) => activeIds.has(x.tenantId) && !licenseState(x, today).readOnly)) {
    try {
      await runAsTenant(l.tenantId, async () => { for (const g of (await loadCellGroups(Number(today.slice(0, 4)))).groups) cells.set(cellKey(g.cell), g.cell); });
    } catch (err) { console.error(`[Morning] ruudud ${l.tenantId} ebaõnnestusid:`, err); }
  }
  let failed = 0;
  for (const c of cells.values()) {
    try {
      const r = await getForecast(c, deps);
      if (r.hours === null || r.stale) failed++;
    } catch (err) { failed++; console.error(`[Morning] ruudu ${cellKey(c)} laadimine ebaõnnestus:`, err); }
    await sleep(opts.pauseMs ?? PAUSE_BETWEEN_MS);
  }
  return { cells: cells.size, failed };
}

let lastRunDay: string | null = null;
let running = false;
export function startForecastScheduler(): void {
  const tick = () => {
    const now = new Date();
    if (running || !shouldRunNightly(now, lastRunDay)) return;
    running = true;
    lastRunDay = tallinnToday(now);
    refreshAllForecasts()
      .then((r) => console.log(`[Morning] prognoos värskendatud: ${r.cells} ruutu, ${r.failed} ebaõnnestus`))
      .catch((err) => console.error('[Morning] prognoosi öine laadimine ebaõnnestus:', err))
      .finally(() => { running = false; });
  };
  setInterval(tick, TICK_MS).unref();
  setTimeout(tick, 30_000).unref();
}
