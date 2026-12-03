// src/server/pria/geometry.ts — PRIA põldude geomeetria EPSG:3301 (L-EST97) → WGS84 (Terise koordinaadid).
import proj4 from 'proj4';

proj4.defs('EPSG:3301', '+proj=lcc +lat_1=59.33333333333334 +lat_2=58 +lat_0=57.51755393055556 +lon_0=24 +x_0=500000 +y_0=6375000 +ellps=GRS80 +towgs84=0,0,0,0,0,0,0 +units=m +no_defs');
const toWgs = proj4('EPSG:3301', 'EPSG:4326');

const mapCoords = (c: unknown): unknown =>
  Array.isArray(c) && typeof c[0] === 'number' ? toWgs.forward([c[0] as number, c[1] as number]) : (c as unknown[]).map(mapCoords);

export function lestToWgs(g: GeoJSON.Geometry): GeoJSON.Geometry {
  if (g.type === 'GeometryCollection') return { ...g, geometries: g.geometries.map(lestToWgs) };
  return { ...g, coordinates: mapCoords(g.coordinates) } as GeoJSON.Geometry;
}
