// Sõltuvusteta (MCP server impordib .ts laiendiga). Piirid: Terise ühtne skaala; uute näitajate rohelise alampiir = Yara võrdlusväärtus (vt spec 2026-11-28).

export type SoilLevel = 'bad' | 'warn' | 'good';

export type SoilSampleMetricKey =
  | 'ph' | 'phosphorus' | 'potassium' | 'calcium' | 'magnesium' | 'sulphur'
  | 'copper' | 'zinc' | 'boron' | 'manganese' | 'iron' | 'molybdenum'
  | 'organicCarbon' | 'organicMatter' | 'cec' | 'limeRequirement' | 'age';

export interface SoilMetricThreshold {
  max: number;
  level: SoilLevel;
}

export interface SoilMetricConfig {
  label: string;
  /** Lühinimi tabelitesse */
  short: string;
  unit: string;
  /** Kasvavas järjekorras lävendid - esimene, mille "max" ületab väärtuse, määrab värvi.
   *  Puudub "vanus" näitajal, kus värv arvutatakse pidevalt (vt AGE_MAX_YEARS / getSoilMetricColor). */
  thresholds?: SoilMetricThreshold[];
}

const t = (bad: number, warn: number): SoilMetricThreshold[] => [
  { max: bad, level: 'bad' }, { max: warn, level: 'warn' }, { max: Infinity, level: 'good' }
];

// Agronoomiliselt tavapärased lävendid (punane = probleemne/madal, roheline = hea).
// Lubjatarbe puhul on loogika ümber pööratud (kõrge väärtus = probleem).
// Järjekord = rühmade järjekord.
export const SOIL_METRIC_CONFIG: Record<SoilSampleMetricKey, SoilMetricConfig> = {
  ph: { label: 'pH (mullareaktsioon)', short: 'pH', unit: '', thresholds: t(5.5, 6.5) },
  phosphorus: { label: 'Fosfor (P)', short: 'P', unit: 'mg/kg', thresholds: t(40, 80) },
  potassium: { label: 'Kaalium (K)', short: 'K', unit: 'mg/kg', thresholds: t(60, 150) },
  calcium: { label: 'Kaltsium (Ca)', short: 'Ca', unit: 'mg/kg', thresholds: t(800, 1600) },
  magnesium: { label: 'Magneesium (Mg)', short: 'Mg', unit: 'mg/kg', thresholds: t(60, 120) },
  sulphur: { label: 'Väävel (S)', short: 'S', unit: 'mg/kg', thresholds: t(7, 15) },
  copper: { label: 'Vask (Cu)', short: 'Cu', unit: 'mg/kg', thresholds: t(2, 4) },
  zinc: { label: 'Tsink (Zn)', short: 'Zn', unit: 'mg/kg', thresholds: t(2, 4) },
  boron: { label: 'Boor (B)', short: 'B', unit: 'mg/kg', thresholds: t(0.8, 1.6) },
  manganese: { label: 'Mangaan (Mn)', short: 'Mn', unit: 'mg/kg', thresholds: t(10, 25) },
  iron: { label: 'Raud (Fe)', short: 'Fe', unit: 'mg/kg', thresholds: t(25, 50) },
  molybdenum: { label: 'Molübdeen (Mo)', short: 'Mo', unit: 'mg/kg', thresholds: t(0.3, 0.6) },
  organicCarbon: { label: 'Orgaaniline süsinik (Corg)', short: 'Corg', unit: '%', thresholds: t(1, 2) },
  organicMatter: { label: 'Orgaaniline aine', short: 'OA', unit: '%', thresholds: t(2, 3) },
  cec: { label: 'Katioonide neelamisvõime (CEC)', short: 'CEC', unit: 'meq/100 g', thresholds: t(8, 15) },
  limeRequirement: {
    label: 'Lubjatarve',
    short: 'Lubi',
    unit: 't/ha',
    thresholds: [
      { max: 1, level: 'good' },
      { max: 4, level: 'warn' },
      { max: Infinity, level: 'bad' }
    ]
  },
  age: {
    label: 'Vanus',
    short: 'Vanus',
    unit: 'aastat'
    // pidev üleminek roheliselt punasele, vt getSoilMetricColor
  }
};

export const SOIL_METRIC_GROUPS: { label: string; keys: SoilSampleMetricKey[] }[] = [
  { label: 'Põhitoitained', keys: ['ph', 'phosphorus', 'potassium', 'calcium', 'magnesium', 'sulphur'] },
  { label: 'Mikroelemendid', keys: ['copper', 'zinc', 'boron', 'manganese', 'iron', 'molybdenum'] },
  { label: 'Mulla omadused', keys: ['organicCarbon', 'organicMatter', 'cec', 'limeRequirement', 'age'] }
];

/** Näitaja tase lävendite järgi; vanus (pidev skaala) ja puuduv väärtus → 'none'. */
export function getSoilMetricLevel(metric: SoilSampleMetricKey, value?: number | null): SoilLevel | 'none' {
  if (value === undefined || value === null || isNaN(value) || metric === 'age') return 'none';
  const threshold = (SOIL_METRIC_CONFIG[metric].thresholds || []).find((th) => value <= th.max);
  return threshold ? threshold.level : 'none';
}
