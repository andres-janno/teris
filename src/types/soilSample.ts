// src/types/soilSample.ts

import { SOIL_LEVEL_COLOR, UNDETERMINED_CROP_COLOR, type SoilLevel } from '../lib/dataColors';

import { getSoilMetricLevel, type SoilSampleMetricKey } from '../services/soilMetrics';
export { SOIL_METRIC_CONFIG, SOIL_METRIC_GROUPS, getSoilMetricLevel, type SoilSampleMetricKey } from '../services/soilMetrics';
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
  attachmentCount?: number; // manuste arv (ainult lugemiseks)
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

export { SOIL_LEVEL_COLOR, type SoilLevel };

// Proovi vanuse (aastates) juures, millest alates värv on täielikult punane.
export const AGE_MAX_YEARS = 5;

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
