// src/types/ppp.ts — taimekaitsevahendi kontrolli tüübid (server ja klient).
export type PppSeverity = 'error' | 'warning';

export const PPP_CODES = [
  'LICENSE_INACTIVE', 'LICENSE_EXPIRED', 'LICENSE_ENDING', 'CROP_NOT_ALLOWED', 'CROP_UNLINKED',
  'DOSE_ABOVE_MAX', 'DOSE_BELOW_MIN', 'UNIT_INCOMPARABLE', 'APPLICATIONS_EXCEEDED', 'INTERVAL_TOO_SHORT',
  'PHI_VIOLATED', 'PHI_HARVEST_PLANNED', 'WATER_BUFFER', 'POLLINATOR_TIME', 'POLLINATOR_TIME_MISSING', 'REGISTRY_STALE'
] as const;
export type PppCode = (typeof PPP_CODES)[number];

/** Põhjuse lühinimi (kokkuvõtted, nimekirjade tooltip). */
export const PPP_CODE_LABEL: Record<PppCode, string> = {
  LICENSE_INACTIVE: 'Toode pole registris',
  LICENSE_EXPIRED: 'Müügiluba aegunud',
  LICENSE_ENDING: 'Müügiluba lõppemas',
  CROP_NOT_ALLOWED: 'Kultuur pole lubatud',
  CROP_UNLINKED: 'Kultuur pole registriga seotud',
  DOSE_ABOVE_MAX: 'Kulunorm üle lubatu',
  DOSE_BELOW_MIN: 'Kulunorm alla soovitatu',
  UNIT_INCOMPARABLE: 'Ühikut ei saa võrrelda',
  APPLICATIONS_EXCEEDED: 'Töötluskordi liiga palju',
  INTERVAL_TOO_SHORT: 'Töötluste vahe liiga lühike',
  PHI_VIOLATED: 'Ooteaeg rikutud',
  PHI_HARVEST_PLANNED: 'Planeeritud koristus ooteajal',
  WATER_BUFFER: 'Puhver pinnaveekogust',
  POLLINATOR_TIME: 'Pritsimine tolmeldajate ajal',
  POLLINATOR_TIME_MISSING: 'Kellaaeg puudub',
  REGISTRY_STALE: 'Register aegunud'
};

export interface PppMessage {
  severity: PppSeverity;
  code: PppCode;
  productId: string | null;   // null = kultuuri- või registritasandi teade
  productName: string | null;
  message: string;
  basis: string | null;       // registri põhjendus, nt 'Registri järgi Kaer: 0,2–0,4 l/ha'
}

export interface PppCheckResult {
  messages: PppMessage[];     // punased enne kollaseid
  checkedProducts: number;    // registriga seotud tooteridade arv
  registryAsOf: string | null; // ISO: registri viimane õnnestunud laadimine
}

export interface PppCheckRequest {
  mode: 'entry' | 'plan';
  fieldSeasonId: number;
  fieldWorkId: string | null;
  entryId: string | null;
  date: string | null;        // YYYY-MM-DD (kanne) või plaani algus
  dateTo: string | null;
  startTime: string | null;   // HH:MM
  endTime: string | null;
  areaHa: number | null;
  lines: { articleId: string; ratePerHa: number | null; quantity: number | null; unit?: string | null }[]; // unit puudub = artikli ühik
}

/** Nimekirja kontroll: kandeid ja kandeta plaane, mille kohta kontroll jooksis (teateid võib olla 0). */
export interface PppBatchChecks {
  entries: Record<string, PppMessage[]>;
  works: Record<string, PppMessage[]>;
}

export interface PppUseDto {
  cropLabel: string; eppoCode: string | null; pests: string;
  doseMin: number | null; doseMax: number | null; unit: string; place: string;
  maxApplications: number | null; minIntervalDays: number | null; phiDays: number | null;
  restrictions: string; waterBufferM: number | null; pollinatorNightOnly: boolean;
}

export interface PppProductUsesDto {
  product: { id: string; name: string; regNo: string; activeInRegister: boolean; authorizationEndsAt: string | null };
  uses: PppUseDto[];
  registryAsOf: string | null;
}

export interface PppCropLabelsDto { auto: string[]; all: string[] }
