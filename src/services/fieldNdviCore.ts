// src/services/fieldNdviCore.ts
// Põllu NDVI arvutuse ühine osa (ilma DOM-ita): põllu ala ja pildi mõõdud L-EST97-s ning pikslitest kokkuvõte.
// Pikslid laeb brauser (fieldNdvi.ts, lõuendiga) või server (server/satelliteNdvi.ts, PNG dekooderiga).
import * as turf from '@turf/turf';
import proj4 from 'proj4';
import type { Polygon, MultiPolygon } from 'geojson';
import { ndviFromColor, isCloudPixel, pointInRings, summarizeNdvi, type NdviSummary } from './ndvi.ts';

proj4.defs('EPSG:3301', '+proj=lcc +lat_1=59.33333333333334 +lat_2=58 +lat_0=57.51755393055556 +lon_0=24 +x_0=500000 +y_0=6375000 +ellps=GRS80 +towgs84=0,0,0,0,0,0,0 +units=m +no_defs');
const toLest = proj4('EPSG:4326', 'EPSG:3301');
const METERS_PER_PX = 5; // Sentinel-2 on 10 m; poolik samm teeb põllu servamaski täpsemaks
const MAX_PX = 1024;
const EDGE_BUFFER_M = 10;

export interface FieldNdviPlan {
  rings: [number, number][][];
  bbox: [number, number, number, number];
  width: number;
  height: number;
}

function toLestRings(geometry: Polygon | MultiPolygon): [number, number][][] {
  const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
  return polygons.flatMap((poly) => poly.map((ring) => ring.map((p) => toLest.forward([p[0], p[1]]) as [number, number])));
}

/** Põllu ala (10 m serv maha) ja pildi mõõdud; null, kui geomeetria on tühi. */
export function planFieldNdvi(geometry: Polygon | MultiPolygon): FieldNdviPlan | null {
  // Serv maha; väga kitsal põllul jääb alles terve põld
  let inner: Polygon | MultiPolygon = geometry;
  try {
    const buffered = turf.buffer(turf.feature(geometry), -EDGE_BUFFER_M, { units: 'meters' });
    if (buffered && turf.area(buffered) > 0) inner = buffered.geometry as Polygon | MultiPolygon;
  } catch {
    // vigane geomeetria — kasutame tervet põldu
  }
  const rings = toLestRings(inner);
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const ring of rings) {
    for (const [x, y] of ring) {
      minX = Math.min(minX, x); maxX = Math.max(maxX, x);
      minY = Math.min(minY, y); maxY = Math.max(maxY, y);
    }
  }
  if (!Number.isFinite(minX)) return null;
  const width = Math.max(1, Math.min(MAX_PX, Math.ceil((maxX - minX) / METERS_PER_PX)));
  const height = Math.max(1, Math.min(MAX_PX, Math.ceil((maxY - minY) / METERS_PER_PX)));
  return { rings, bbox: [minX, minY, maxX, maxY], width, height };
}

/** NDVI ja RGB pildi RGBA pikslitest põllu kokkuvõte (pilved ja andmeteta alad välja). */
export function summarizeFieldPixels(plan: FieldNdviPlan, ndviPx: ArrayLike<number>, rgbPx: ArrayLike<number>): NdviSummary | null {
  const { rings, bbox: [minX, minY, maxX, maxY], width, height } = plan;
  const values: number[] = [];
  let total = 0;
  let clouds = 0;
  const pxW = (maxX - minX) / width;
  const pxH = (maxY - minY) / height;
  for (let j = 0; j < height; j++) {
    const y = maxY - (j + 0.5) * pxH;
    for (let i = 0; i < width; i++) {
      if (!pointInRings(minX + (i + 0.5) * pxW, y, rings)) continue;
      total++;
      const o = (j * width + i) * 4;
      if (ndviPx[o + 3] < 255 || rgbPx[o + 3] < 255) continue; // andmed puuduvad (lennuribast väljas)
      if (isCloudPixel(rgbPx[o], rgbPx[o + 1], rgbPx[o + 2])) {
        clouds++;
        continue;
      }
      const v = ndviFromColor(ndviPx[o], ndviPx[o + 1], ndviPx[o + 2]);
      if (v !== null) values.push(v);
    }
  }
  return summarizeNdvi(values, total, clouds);
}
