// src/types/soilSample.ts

import { SOIL_LEVEL_COLOR, UNDETERMINED_CROP_COLOR, type SoilLevel } from '../lib/dataColors';

import type { SoilGeometry, SoilLab } from '../services/soilSampleFields';
export type { SoilGeometry, SoilLab };

export interface SoilLabRating {
  reference: number | null; // labori võrdlusväärtus
  rating: string;           // labori hinnang (nt "Väga madal")
}

export interface SoilSample {
  id: number;
  sampleNumber: string;
  fieldCode: string;
  year: number;
  lab: SoilLab;
  orderNo?: string | null;
  sampleName?: string | null;
  cropName?: string | null;
  sampledAt?: string | null; // 'YYYY-MM-DD'
  geometry: SoilGeometry | null;
  ph?: number | null;
  phosphorus?: number | null;
  potassium?: number | null;
  calcium?: number | null;
  magnesium?: number | null;
  copper?: number | null;
  manganese?: number | null;
  boron?: number | null;
  organicCarbon?: number | null;
  limeRequirement?: number | null;
  sulphur?: number | null;
  iron?: number | null;
  molybdenum?: number | null;
  sodium?: number | null;
  zinc?: number | null;
  cec?: number | null;
  organicMatter?: number | null;
  sand?: number | null;
  silt?: number | null;
  clay?: number | null;
  textureClass?: string | null;
  labRatings?: Record<string, SoilLabRating> | null;
}

export type SoilSampleMetricKey =
  | 'ph'
  | 'phosphorus'
  | 'potassium'
  | 'calcium'
  | 'magnesium'
  | 'organicCarbon'
  | 'limeRequirement'
  | 'age';

export { SOIL_LEVEL_COLOR, type SoilLevel };

interface SoilMetricThreshold {
  max: number;
  level: SoilLevel;
}

interface SoilMetricConfig {
  label: string;
  unit: string;
  /** Kasvavas järjekorras lävendid - esimene, mille "max" ületab väärtuse, määrab värvi.
   *  Puudub "vanus" näitajal, kus värv arvutatakse pidevalt (vt AGE_MAX_YEARS / getSoilMetricColor). */
  thresholds?: SoilMetricThreshold[];
}

// Proovi vanuse (aastates) juures, millest alates värv on täielikult punane.
export const AGE_MAX_YEARS = 5;

// Agronoomiliselt tavapärased lävendid (punane = probleemne/madal, roheline = hea).
// Lubjatarbe puhul on loogika ümber pööratud (kõrge väärtus = probleem).
export const SOIL_METRIC_CONFIG: Record<SoilSampleMetricKey, SoilMetricConfig> = {
  ph: {
    label: 'pH (mullareaktsioon)',
    unit: '',
    thresholds: [
      { max: 5.5, level: 'bad' },
      { max: 6.5, level: 'warn' },
      { max: Infinity, level: 'good' }
    ]
  },
  phosphorus: {
    label: 'Fosfor (P)',
    unit: 'mg/kg',
    thresholds: [
      { max: 40, level: 'bad' },
      { max: 80, level: 'warn' },
      { max: Infinity, level: 'good' }
    ]
  },
  potassium: {
    label: 'Kaalium (K)',
    unit: 'mg/kg',
    thresholds: [
      { max: 60, level: 'bad' },
      { max: 150, level: 'warn' },
      { max: Infinity, level: 'good' }
    ]
  },
  calcium: {
    label: 'Kaltsium (Ca)',
    unit: 'mg/kg',
    thresholds: [
      { max: 800, level: 'bad' },
      { max: 1600, level: 'warn' },
      { max: Infinity, level: 'good' }
    ]
  },
  magnesium: {
    label: 'Magneesium (Mg)',
    unit: 'mg/kg',
    thresholds: [
      { max: 60, level: 'bad' },
      { max: 120, level: 'warn' },
      { max: Infinity, level: 'good' }
    ]
  },
  organicCarbon: {
    label: 'Orgaaniline süsinik (Corg)',
    unit: '%',
    thresholds: [
      { max: 1, level: 'bad' },
      { max: 2, level: 'warn' },
      { max: Infinity, level: 'good' }
    ]
  },
  limeRequirement: {
    label: 'Lubjatarve',
    unit: 't/ha',
    thresholds: [
      { max: 1, level: 'good' },
      { max: 4, level: 'warn' },
      { max: Infinity, level: 'bad' }
    ]
  },
  age: {
    label: 'Vanus',
    unit: 'aastat'
    // pidev üleminek roheliselt punasele, vt getSoilMetricColor
  }
};

/**
 * Tagastab proovi vanuse (viimasest proovivõtust möödunud aastad) sujuva
 * rohelisest punaseks värviskaala: 0 aastat = roheline, > AGE_MAX_YEARS
 * aastat = punane, vahepeal lineaarne üleminek (läbi kollase-oranži HSL toonis).
 * Jagaja on AGE_MAX_YEARS + 1, et täielikult punane toon saabuks alles
 * järgmisel täisaastal pärast AGE_MAX_YEARS-i, mitte selle punktis endas.
 */
function ageToColor(age: number): string {
  const t = Math.max(0, Math.min(1, age / (AGE_MAX_YEARS + 1)));
  const hue = 142 - t * 142; // 142° roheline -> 0° punane
  const sat = 65;
  const light = 42;

  const c = (1 - Math.abs((2 * light) / 100 - 1)) * (sat / 100);
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = light / 100 - c / 2;
  let r = 0, g = 0, b = 0;
  if (hue < 60) { r = c; g = x; b = 0; }
  else if (hue < 120) { r = x; g = c; b = 0; }
  else { r = 0; g = c; b = x; }

  const toHex = (v: number) => Math.round((v + m) * 255).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

/** Näitaja tase lävendite järgi; vanus (pidev skaala) ja puuduv väärtus → 'none'. */
export function getSoilMetricLevel(metric: SoilSampleMetricKey, value?: number | null): SoilLevel | 'none' {
  if (value === undefined || value === null || isNaN(value) || metric === 'age') return 'none';
  const threshold = (SOIL_METRIC_CONFIG[metric].thresholds || []).find((t) => value <= t.max);
  return threshold ? threshold.level : 'none';
}

export function getSoilMetricColor(metric: SoilSampleMetricKey, value?: number | null): string {
  if (value === undefined || value === null || isNaN(value)) return UNDETERMINED_CROP_COLOR;
  if (metric === 'age') return ageToColor(value);
  const level = getSoilMetricLevel(metric, value);
  return level === 'none' ? UNDETERMINED_CROP_COLOR : SOIL_LEVEL_COLOR[level];
}

/** Loeb näitaja väärtuse proovilt - "vanus" on tuletatud (praegune aasta - proovi aasta), mitte otse salvestatud väli. */
export function getSoilMetricValue(sample: SoilSample, metric: SoilSampleMetricKey): number | null | undefined {
  if (metric === 'age') return new Date().getFullYear() - sample.year;
  return sample[metric];
}
