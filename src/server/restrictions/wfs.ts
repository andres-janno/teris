// src/server/restrictions/wfs.ts — riigi WFS (GeoServer) GetFeature. WFS 1.1.0 + EPSG:3301: bbox telgede järjekord
// on ymin,xmin,ymax,xmax (2.0.0 + urn CRS andis tühja vastuse). Viga tuleb XML-ina (ows:ExceptionReport).
import type { Feature } from 'geojson';
import type { Bbox3301 } from './projection.ts';

export const WFS_URL = 'https://gsavalik.envir.ee/geoserver/ows';
const MAX_PAGES = 20;

export class WfsError extends Error {
  constructor(message: string) { super(message); this.name = 'WfsError'; }
}

export function buildGetFeatureUrl(typeName: string, [minX, minY, maxX, maxY]: Bbox3301, startIndex: number, pageSize: number): string {
  const u = new URL(WFS_URL);
  u.search = new URLSearchParams({
    service: 'WFS', version: '1.1.0', request: 'GetFeature', typeName, outputFormat: 'application/json',
    maxFeatures: String(pageSize), startIndex: String(startIndex), bbox: `${minY},${minX},${maxY},${maxX}`
  }).toString();
  return u.toString();
}

export async function fetchLayer(
  typeName: string, bbox: Bbox3301,
  opts: { fetchFn?: typeof fetch; pageSize?: number; timeoutMs?: number } = {}
): Promise<Feature[]> {
  const { fetchFn = fetch, pageSize = 1000, timeoutMs = 60_000 } = opts;
  const out: Feature[] = [];
  for (let page = 0; page < MAX_PAGES; page++) {
    let text: string;
    try {
      const res = await fetchFn(buildGetFeatureUrl(typeName, bbox, page * pageSize, pageSize), { signal: AbortSignal.timeout(timeoutMs) });
      text = await res.text();
      if (!res.ok) throw new WfsError(`${typeName}: HTTP ${res.status}`);
    } catch (e) {
      if (e instanceof WfsError) throw e;
      throw new WfsError(`${typeName}: ${(e as Error).message}`);
    }
    if (text.trimStart().startsWith('<')) {
      const msg = /<ows:ExceptionText>([\s\S]*?)<\/ows:ExceptionText>/.exec(text)?.[1]?.trim() ?? 'tundmatu viga';
      throw new WfsError(`${typeName}: ${msg}`);
    }
    let features: Feature[];
    try { features = (JSON.parse(text) as { features?: Feature[] }).features ?? []; }
    catch { throw new WfsError(`${typeName}: vastus pole JSON`); }
    out.push(...features.filter((f) => f.geometry));
    if (features.length < pageSize) return out;
  }
  throw new WfsError(`${typeName}: liiga palju objekte (> ${MAX_PAGES * pageSize})`);
}
