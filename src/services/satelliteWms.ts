// src/services/satelliteWms.ts
// Satiladu (Maa- ja Ruumiamet) Sentinel-2 WMS-i päringu URL. Eraldi failis, et seda saaks kasutada nii
// brauser (kaardikiht, põllu NDVI) kui ka server (AI ühenduse NDVI) — satelliteLayer.ts sõltub Leafletist.

export type SatelliteProductId = 'rgb' | 'nrg' | 'ndvi' | 'ndpi' | 'dnp';

/** bbox L-EST97-s (EPSG:3301): [minX, minY, maxX, maxY] */
export function satelliteWmsUrl(product: SatelliteProductId, date: string, bbox: [number, number, number, number], width: number, height: number): string {
  const params = new URLSearchParams({
    date,
    service: 'WMS',
    request: 'GetMap',
    version: '1.1.1',
    layers: `sentinel_2_${product}`,
    styles: '',
    format: 'image/png',
    transparent: 'true',
    srs: 'EPSG:3301',
    bbox: bbox.join(','),
    width: String(width),
    height: String(height)
  });
  return `https://teenus.maaamet.ee/ows/wms-sentinel-2-${product}?${params}`;
}
