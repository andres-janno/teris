// src/services/fieldNdvi.ts
// Põllu NDVI kokkuvõte valitud kuupäeva Satiladu pildist. Brauser laeb põllu ümbruse NDVI ja RGB pildi
// L-EST97-s (WMS lubab CORS-i, seega saab piksleid lugeda); arvutus on fieldNdviCore.ts-is (sama ka serveris).
import type { Polygon, MultiPolygon } from 'geojson';
import { satelliteWmsUrl } from './satelliteWms';
import { planFieldNdvi, summarizeFieldPixels } from './fieldNdviCore';
import type { NdviSummary } from './ndvi';

function loadPixels(url: string, width: number, height: number): Promise<Uint8ClampedArray> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) return reject(new Error('Lõuend pole saadaval'));
      ctx.drawImage(img, 0, 0, width, height);
      resolve(ctx.getImageData(0, 0, width, height).data);
    };
    img.onerror = () => reject(new Error('Satelliidipilti ei saanud laadida'));
    img.src = url;
  });
}

export async function computeFieldNdvi(geometry: Polygon | MultiPolygon, date: string): Promise<NdviSummary | null> {
  const plan = planFieldNdvi(geometry);
  if (!plan) return null;
  const { bbox, width, height } = plan;
  const [ndviPx, rgbPx] = await Promise.all([
    loadPixels(satelliteWmsUrl('ndvi', date, bbox, width, height), width, height),
    loadPixels(satelliteWmsUrl('rgb', date, bbox, width, height), width, height)
  ]);
  return summarizeFieldPixels(plan, ndviPx, rgbPx);
}
