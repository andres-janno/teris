// src/services/photoClusters.ts — kaardi piltide rühmitus: ruudustik ekraanipikslites (Web Mercator), rühma keskpunkt on keskmine.
// Lihtne ruudustik asendab leaflet.markercluster'i: sõltuvust pole vaja ja pilte on kuni mõni tuhat.
export interface PhotoPoint { id: string; lat: number; lng: number }
export interface PhotoCluster { lat: number; lng: number; ids: string[] }

const TILE = 256;

function project(lat: number, lng: number, zoom: number): { x: number; y: number } {
  const scale = TILE * 2 ** zoom;
  const sin = Math.min(Math.max(Math.sin((lat * Math.PI) / 180), -0.9999), 0.9999);
  return { x: ((lng + 180) / 360) * scale, y: (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * scale };
}

export function clusterPhotos(points: PhotoPoint[], zoom: number, cellPx = 56): PhotoCluster[] {
  const cells = new Map<string, { latSum: number; lngSum: number; ids: string[] }>();
  for (const p of points) {
    const { x, y } = project(p.lat, p.lng, zoom);
    const key = `${Math.floor(x / cellPx)}:${Math.floor(y / cellPx)}`;
    const c = cells.get(key) ?? { latSum: 0, lngSum: 0, ids: [] };
    c.latSum += p.lat;
    c.lngSum += p.lng;
    c.ids.push(p.id);
    cells.set(key, c);
  }
  return [...cells.values()].map((c) => ({ lat: c.latSum / c.ids.length, lng: c.lngSum / c.ids.length, ids: c.ids }));
}
