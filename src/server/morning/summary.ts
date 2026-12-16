// src/server/morning/summary.ts — hommikuse kokkuvõtte koostamine: iga plokk eraldi, ühe ploki viga ei kaota teisi.
import { authDb, runAsTenant } from '../db.ts';
import { loadLicenseState, tallinnToday } from '../license.ts';
import type { BlockResult, MorningSummary } from '../../types/morning.ts';
import { yesterdayRange } from './days.ts';
import { buildWarningsBlock } from './warningsBlock.ts';
import { buildWeatherBlock } from './weatherBlock.ts';
import { buildWorksBlock } from './worksBlock.ts';
import { buildYesterdayBlock } from './yesterdayBlock.ts';

export const BLOCK_ERROR = 'Seda osa ei õnnestunud koostada';

export async function settle<T>(fn: () => Promise<T>): Promise<BlockResult<T>> {
  try { return { ok: true, data: await fn() }; }
  catch (err) { console.error('[Morning] ploki koostamine ebaõnnestus:', err); return { ok: false, message: BLOCK_ERROR }; }
}
export const anyBlockOk = (s: MorningSummary): boolean => s.warnings.ok || s.weather.ok || s.works.ok || s.yesterday.ok;
export const redWarningCount = (s: MorningSummary): number => (s.warnings.ok ? s.warnings.data.redCount : 0);

export interface SummaryDeps {
  weather: (o: { today: string; now: Date }) => ReturnType<typeof buildWeatherBlock>;
  warnings: (today: string) => ReturnType<typeof buildWarningsBlock>;
  works: (today: string) => ReturnType<typeof buildWorksBlock>;
  yesterday: typeof buildYesterdayBlock;
}
const defaults: SummaryDeps = { weather: buildWeatherBlock, warnings: (t) => buildWarningsBlock(t), works: buildWorksBlock, yesterday: buildYesterdayBlock };

export async function buildMorningSummary(o: { tenantId: string; now?: Date; weekdaysOnly?: boolean; deps?: Partial<SummaryDeps> }): Promise<MorningSummary> {
  const now = o.now ?? new Date();
  const today = tallinnToday(now);
  const d = { ...defaults, ...o.deps };
  const range = yesterdayRange(today, o.weekdaysOnly ?? false);
  const tenant = await authDb().tenant.findUniqueOrThrow({ where: { id: o.tenantId }, select: { name: true } });
  const lic = await loadLicenseState(o.tenantId, now);
  const telemetry = lic.modules.includes('TELEMETRY');
  return runAsTenant(o.tenantId, async () => {
    const [warnings, weather, works, yesterday] = await Promise.all([
      settle(() => d.warnings(today)), settle(() => d.weather({ today, now })),
      settle(() => d.works(today)), settle(() => d.yesterday(range, { telemetry }))
    ]);
    return { asOf: now.toISOString(), today, range, tenantName: tenant.name, warnings, weather, works, yesterday };
  }, 'morning-summary');
}
