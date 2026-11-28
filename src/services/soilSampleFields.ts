// src/services/soilSampleFields.ts — mullaproovi väljad ja asukoha (GeoJSON) abifunktsioonid.
// Sõltuvusteta: kasutavad nii brauser kui server (server impordib .ts laiendiga).

export type SoilLab = 'PMK' | 'YARA';

export type SoilGeometry =
  | { type: 'Point'; coordinates: [number, number] }
  | { type: 'LineString'; coordinates: [number, number][] };

export type SoilNumericField =
  | 'ph' | 'phosphorus' | 'potassium' | 'calcium' | 'magnesium' | 'copper' | 'manganese' | 'boron'
  | 'organicCarbon' | 'limeRequirement' | 'sulphur' | 'iron' | 'molybdenum' | 'sodium' | 'zinc' | 'cec'
  | 'organicMatter' | 'sand' | 'silt' | 'clay';

export const SOIL_NUMERIC_FIELDS: readonly SoilNumericField[] = [
  'ph', 'phosphorus', 'potassium', 'calcium', 'magnesium', 'copper', 'manganese', 'boron',
  'organicCarbon', 'limeRequirement', 'sulphur', 'iron', 'molybdenum', 'sodium', 'zinc', 'cec',
  'organicMatter', 'sand', 'silt', 'clay'
];

export const SOIL_LAB_LABEL: Record<SoilLab, string> = { PMK: 'PMK', YARA: 'Yara' };

const isLngLat = (c: unknown): c is [number, number] =>
  Array.isArray(c) && c.length === 2 &&
  typeof c[0] === 'number' && typeof c[1] === 'number' &&
  Math.abs(c[0]) <= 180 && Math.abs(c[1]) <= 90;

export function isSoilGeometry(v: unknown): v is SoilGeometry {
  if (!v || typeof v !== 'object') return false;
  const g = v as { type?: unknown; coordinates?: unknown };
  if (g.type === 'Point') return isLngLat(g.coordinates);
  if (g.type === 'LineString') return Array.isArray(g.coordinates) && g.coordinates.length >= 2 && g.coordinates.every(isLngLat);
  return false;
}

/** Leafleti [lat, lng] punktid → GeoJSON; 1 punkt = Point, ≥ 2 = LineString. */
export function toSoilGeometry(latLngs: [number, number][]): SoilGeometry | null {
  if (latLngs.length === 0) return null;
  const coords = latLngs.map(([lat, lng]) => [lng, lat] as [number, number]);
  return coords.length === 1 ? { type: 'Point', coordinates: coords[0] } : { type: 'LineString', coordinates: coords };
}

/** GeoJSON → Leafleti [lat, lng] punktid. */
export function geometryLatLngs(g: SoilGeometry | null | undefined): [number, number][] {
  if (!g) return [];
  const coords = g.type === 'Point' ? [g.coordinates] : g.coordinates;
  return coords.map(([lng, lat]) => [lat, lng] as [number, number]);
}

export function isoDateOrNull(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const m = /^(\d{4}-\d{2}-\d{2})(T.*)?$/.exec(v.trim());
  return m ? m[1] : null;
}
