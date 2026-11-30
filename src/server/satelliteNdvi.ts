// src/server/satelliteNdvi.ts
// Põllu NDVI serveris (AI ühendus): laeb Satiladu WMS-ist põllu NDVI ja RGB pildi ning arvutab kokkuvõtte
// sama koodiga mis brauser (services/fieldNdviCore.ts).
import type { Polygon, MultiPolygon } from 'geojson';
import { decodePng } from './pngDecode.ts';
import { satelliteWmsUrl, type SatelliteProductId } from '../services/satelliteWms.ts';
import { planFieldNdvi, summarizeFieldPixels, type FieldNdviPlan } from '../services/fieldNdviCore.ts';
import type { NdviSummary } from '../services/ndvi.ts';

const FETCH_TIMEOUT_MS = 30_000;

async function loadPixels(product: SatelliteProductId, date: string, plan: FieldNdviPlan): Promise<Uint8Array> {
  const res = await fetch(satelliteWmsUrl(product, date, plan.bbox, plan.width, plan.height), { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
  if (!res.ok) throw new Error(`Satiladu WMS ${product}: HTTP ${res.status}`);
  const png = decodePng(Buffer.from(await res.arrayBuffer()));
  if (png.width !== plan.width || png.height !== plan.height) throw new Error(`Satiladu WMS ${product}: vale pildi suurus ${png.width}×${png.height}`);
  return png.rgba;
}

export async function computeFieldNdviServer(geometry: Polygon | MultiPolygon, date: string): Promise<NdviSummary | null> {
  const plan = planFieldNdvi(geometry);
  if (!plan) return null;
  const [ndviPx, rgbPx] = await Promise.all([loadPixels('ndvi', date, plan), loadPixels('rgb', date, plan)]);
  return summarizeFieldPixels(plan, ndviPx, rgbPx);
}
