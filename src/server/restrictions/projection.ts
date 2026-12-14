// src/server/restrictions/projection.ts — EPSG:3301 (L-EST97) ↔ WGS84 GeoJSON geomeetriatele.
import proj4 from 'proj4';
import * as turf from '@turf/turf';
import type { Geometry, Position } from 'geojson';

proj4.defs('EPSG:3301', '+proj=lcc +lat_1=59.33333333333334 +lat_2=58 +lat_0=57.51755393055556 +lon_0=24 +x_0=500000 +y_0=6375000 +ellps=GRS80 +towgs84=0,0,0,0,0,0,0 +units=m +no_defs');
const fwd = proj4('EPSG:3301', 'EPSG:4326');

export type Bbox3301 = [minX: number, minY: number, maxX: number, maxY: number];

type Fn = (p: Position) => Position;
function mapCoords(g: Geometry, fn: Fn): Geometry {
  const m = (c: unknown): unknown => (typeof (c as number[])[0] === 'number' ? fn(c as Position) : (c as unknown[]).map(m));
  if (g.type === 'GeometryCollection') return { ...g, geometries: g.geometries.map((x) => mapCoords(x, fn)) };
  return { ...g, coordinates: m(g.coordinates) } as Geometry;
}

export const toWgs84 = (g: Geometry): Geometry => mapCoords(g, (p) => fwd.forward([p[0], p[1]]));
export const toLest = (g: Geometry): Geometry => mapCoords(g, (p) => fwd.inverse([p[0], p[1]]));

/** WGS84 geomeetria ümbritsev ristkülik EPSG:3301-s, varuga meetrites. */
export function lestBbox(g: Geometry, marginM: number): Bbox3301 {
  const [minX, minY, maxX, maxY] = turf.bbox(toLest(g));
  return [minX - marginM, minY - marginM, maxX + marginM, maxY + marginM];
}
