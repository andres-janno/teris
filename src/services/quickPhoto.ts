// src/services/quickPhoto.ts — kiirpildistamise puhas loogika: põllu tuvastus punkti järgi ja järjestus kauguse järgi.
import * as turf from '@turf/turf';
import type { Polygon, MultiPolygon } from 'geojson';
import type { GeoPoint } from './attachmentTypes';

export interface QuickField {
  fieldSeasonId: number;
  name: string;
  num?: string | null;
  geometry: Polygon | MultiPolygon | null | undefined;
}

const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, 'et', { numeric: true });
const lngLat = (p: GeoPoint): [number, number] => p.coordinates;

/** Põld, mille sisse punkt jääb (esimene leitud); null, kui punkti pole või ükski põld seda ei sisalda. */
export function fieldAtPoint<T extends QuickField>(fields: T[], point: GeoPoint | null | undefined): T | null {
  if (!point) return null;
  const pt = turf.point(lngLat(point));
  for (const f of fields) {
    if (!f.geometry) continue;
    try {
      if (turf.booleanPointInPolygon(pt, turf.feature(f.geometry))) return f;
    } catch { /* vigane geomeetria jäetakse vahele */ }
  }
  return null;
}

/** Kaugus punktist põllu piirini meetrites (0, kui punkt on põllu sees); Infinity, kui geomeetriat pole. */
export function distanceToFieldM(field: QuickField, point: GeoPoint): number {
  if (!field.geometry) return Infinity;
  try {
    const pt = turf.point(lngLat(point));
    if (turf.booleanPointInPolygon(pt, turf.feature(field.geometry))) return 0;
    return Math.abs(turf.pointToPolygonDistance(pt, turf.feature(field.geometry), { units: 'meters' }));
  } catch {
    return Infinity;
  }
}

/** Põllud lähimast kaugemale; asukohata või geomeetriata põllud nime järgi lõppu. */
export function sortFieldsByDistance<T extends QuickField>(fields: T[], point: GeoPoint | null | undefined): T[] {
  if (!point) return [...fields].sort(byName);
  const withDist = fields.map((f) => ({ f, d: Math.abs(distanceToFieldM(f, point)) }));
  return withDist
    .sort((a, b) => {
      const ai = Number.isFinite(a.d);
      const bi = Number.isFinite(b.d);
      if (ai && bi && a.d !== b.d) return a.d - b.d;
      if (ai !== bi) return ai ? -1 : 1;
      return byName(a.f, b.f);
    })
    .map((x) => x.f);
}

export interface QuickMachine { id: string; name: string; position?: [number, number] | null } // position: [lat, lng]

/** Kaugus punktist masina asukohani meetrites; Infinity, kui asukohta pole. */
export function distanceToMachineM(m: QuickMachine, point: GeoPoint): number {
  if (!m.position) return Infinity;
  return turf.distance(turf.point(lngLat(point)), turf.point([m.position[1], m.position[0]]), { units: 'meters' });
}

/** Masinad: teadaoleva asukohaga lähimast kaugemale, ülejäänud nime järgi pärast neid. Pildi asukohata kõik nime järgi. */
export function sortMachinesByDistance<T extends QuickMachine>(machines: T[], point: GeoPoint | null | undefined): T[] {
  if (!point) return [...machines].sort(byName);
  const known = machines.filter((m) => m.position).map((m) => ({ m, d: distanceToMachineM(m, point) }));
  const rest = machines.filter((m) => !m.position).sort(byName);
  return [...known.sort((a, b) => a.d - b.d || byName(a.m, b.m)).map((x) => x.m), ...rest];
}

/** Kaugus lühidalt: „120 m“, „1,2 km“ (Infinity → tühi). */
export function formatDistance(m: number): string {
  if (!Number.isFinite(m)) return '';
  if (m < 1000) return `${Math.round(m)} m`;
  return `${(m / 1000).toFixed(1).replace('.', ',')} km`;
}

/** Põllu register → antud aasta hooaja põllud (ainult need, millel on hooaja kirje); piirid hooaja omad, muidu põllu baaspiirid. */
export function seasonFields(
  master: { name: string; num?: string; geometry?: QuickField['geometry']; history: { year: number; fieldSeasonId?: number; num?: string; geometry?: QuickField['geometry'] }[] }[],
  year: number
): QuickField[] {
  const out: QuickField[] = [];
  for (const f of master) {
    const h = f.history.find((r) => r.year === year);
    if (!h || h.fieldSeasonId === undefined) continue;
    out.push({ fieldSeasonId: h.fieldSeasonId, name: f.name, num: h.num ?? f.num ?? null, geometry: h.geometry ?? f.geometry });
  }
  return out;
}
