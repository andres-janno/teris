// src/types/morning.ts — hommikuse kokkuvõtte jagatud tüübid (server, klient, e-kiri).

/** Saatmise kellaajad (Tallinna aeg): 05:00–09:00 poole tunni kaupa. */
export const SUMMARY_TIME_OPTIONS = ['05:00', '05:30', '06:00', '06:30', '07:00', '07:30', '08:00', '08:30', '09:00'] as const;
export type SummaryTime = (typeof SUMMARY_TIME_OPTIONS)[number];
export const DEFAULT_SUMMARY_TIME: SummaryTime = '06:00';

/** Pritsimisreeglid; piiril lubatud (tuul = 4 sobib). */
export interface SprayRules {
  maxWindMs: number; maxGustMs: number; dryHoursAfter: number;
  minTempC: number; maxTempC: number; minHumidityPct: number; minWindowHours: number;
}
export const DEFAULT_SPRAY_RULES: SprayRules = {
  maxWindMs: 4, maxGustMs: 7, dryHoursAfter: 2, minTempC: 5, maxTempC: 25, minHumidityPct: 50, minWindowHours: 2
};
export interface SprayRuleLimit { min: number; max: number; integer: boolean; label: string; unit: string }
export const SPRAY_RULE_LIMITS: Record<keyof SprayRules, SprayRuleLimit> = {
  maxWindMs: { min: 0, max: 30, integer: false, label: 'Tuul kuni', unit: 'm/s' },
  maxGustMs: { min: 0, max: 40, integer: false, label: 'Puhangud kuni', unit: 'm/s' },
  dryHoursAfter: { min: 0, max: 12, integer: true, label: 'Sajuta tunde pärast', unit: 'h' },
  minTempC: { min: -10, max: 40, integer: false, label: 'Temperatuur vähemalt', unit: '°C' },
  maxTempC: { min: -10, max: 50, integer: false, label: 'Temperatuur kuni', unit: '°C' },
  minHumidityPct: { min: 0, max: 100, integer: false, label: 'Õhuniiskus vähemalt', unit: '%' },
  minWindowHours: { min: 1, max: 12, integer: true, label: 'Akna pikkus vähemalt', unit: 'h' }
};

/** Met Norway tunniprognoos (ainult tunnised read; `time` on tunni algus, ISO UTC). */
export interface ForecastHour {
  time: string;
  tempC: number; humidityPct: number; windMs: number;
  gustMs: number | null;
  precipMm: number;            // next_1_hours.precipitation_amount
  precipProb: number | null;   // next_1_hours.probability_of_precipitation (kui olemas)
}

export interface Range { min: number; max: number }
export interface SprayWindow { from: string; to: string } // 'HH:MM' Tallinna aeg; to < from = järgmise päeva hommik (öine aken)
export interface WeatherHourRow { time: string; tempC: Range; precipMm: Range; windMs: Range; gustMs: Range | null; ok: boolean }
export interface WeatherDay {
  date: string;                 // YYYY-MM-DD
  temp: Range; precipMm: Range; windMax: Range; gustMax: Range | null;
  windows: SprayWindow[];       // tavaaknad 05:00–22:00
  nightWindows: SprayWindow[] | null; // tolmeldajate aknad 22:00–05:00; null = lähima 7 päeva plaanis tolmeldajatele ohtlikku toodet pole
  noWindowReason: string | null;
  hours: WeatherHourRow[];      // 'HH:MM' tunniread
}
/** Valik vaates: 'all' (kõik ruudud koos, ainult kui ruute on > 1) või üks ruut. */
export interface WeatherSelection { key: string; label: string; fieldNames: string[]; days: WeatherDay[] }
export type WeatherBlock =
  | { available: true; asOf: string; stale: boolean; nightOnlyProducts: string[]; skippedFields: number; failedFields: number; selections: WeatherSelection[] }
  | { available: false; message: string };

/** Viide rakenduse kohale, kuhu rea klõps viib. */
export type SummaryLink =
  | { kind: 'work'; workId: string; year: number }
  | { kind: 'field'; fieldId: number }
  | { kind: 'fleet' }
  | { kind: 'stock'; warehouseId: string };

export type WarningCode = 'PPP_ERROR' | 'STOCK_NEGATIVE' | 'PRIA_ERROR' | 'PRIA_UNSENT' | 'PPP_LICENSE_ENDING' | 'REGISTRY_STALE';
export interface WarningRow { severity: 'error' | 'warning'; code: WarningCode; text: string; link: SummaryLink | null }
export interface WarningsBlock { rows: WarningRow[]; hidden: number; redCount: number }

export interface WorkRow {
  workId: string; year: number; fieldId: number; fieldName: string; workName: string;
  areaHa: number | null; doneHa: number; products: string[];
  planFrom: string | null; planTo: string | null; daysLate: number | null;
}
export interface WorksBlock { today: WorkRow[]; late: WorkRow[]; olderLate: number; inProgress: WorkRow[] }

export interface YesterdayEntryRow { workId: string; year: number; fieldId: number; fieldName: string; workName: string; areaHa: number | null; materials: string[] }
export interface YesterdayTripRow { vehicle: string; trips: number; km: number; hours: number; fieldHa: number | null; fuelL: number | null }
export interface YesterdayCheck { kind: 'TRIP_NO_ENTRY' | 'ENTRY_NO_TRIP' | 'GAP'; text: string; link: SummaryLink | null }
export interface YesterdayBlock {
  from: string; to: string;
  entries: YesterdayEntryRow[];
  trips: YesterdayTripRow[] | null;   // null = ettevõttel pole telemeetriamoodulit
  checks: YesterdayCheck[]; hiddenChecks: number;
}

export type BlockResult<T> = { ok: true; data: T } | { ok: false; message: string };
export interface MorningSummary {
  asOf: string;                       // ISO
  today: string;                      // YYYY-MM-DD (Tallinn)
  range: { from: string; to: string }; // „eile“ (esmaspäeval „ainult tööpäevadel“ korral ka nädalavahetus)
  tenantName: string;
  warnings: BlockResult<WarningsBlock>;
  weather: BlockResult<WeatherBlock>;
  works: BlockResult<WorksBlock>;
  yesterday: BlockResult<YesterdayBlock>;
}

/** Kasutaja seaded; aadress on kasutaja olemasolev e-post (ainult lugemiseks), saatmise lüliti on morningSummaryEmail. */
export interface MorningSettings { email: string | null; enabled: boolean; time: SummaryTime; weekdaysOnly: boolean }
/** Seadete muutmise päring (aadressi muuta ei saa). */
export interface MorningSettingsUpdate { enabled: boolean; time: SummaryTime; weekdaysOnly: boolean }
