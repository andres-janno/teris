// src/services/soilSampleGeometry.ts — mullaproovi asukoht vs põllu kuju (turf; ainult brauser).
import * as turf from '@turf/turf';
import type { MultiPolygon, Polygon } from 'geojson';
import type { SoilSample } from '../types/soilSample';
import { geometryLatLngs, type SoilGeometry } from './soilSampleFields';

const inside = (lat: number, lng: number, field: Polygon | MultiPolygon) => {
  try { return turf.booleanPointInPolygon(turf.point([lng, lat]), field); } catch { return false; }
};

/** Asukohaga proov: mõni tipp põllu sees. Asukohata proov: põllu number klapib. */
export function sampleBelongsToField(s: SoilSample, fieldCode: string | undefined, field: Polygon | MultiPolygon | null): boolean {
  const pts = geometryLatLngs(s.geometry);
  if (pts.length === 0) return !!fieldCode && s.fieldCode === fieldCode;
  return !!field && pts.some(([lat, lng]) => inside(lat, lng, field));
}

export function geometryLeavesField(g: SoilGeometry, field: Polygon | MultiPolygon): boolean {
  return geometryLatLngs(g).some(([lat, lng]) => !inside(lat, lng, field));
}

export function fieldBounds(field: Polygon | MultiPolygon): [[number, number], [number, number]] {
  const [w, s, e, n] = turf.bbox(field);
  return [[s, w], [n, e]];
}
