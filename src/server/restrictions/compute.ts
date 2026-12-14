// src/server/restrictions/compute.ts — põllu ja piirangukihtide lõikamine (WGS84, turf). Puhas funktsioon.
// Sama liigi tükid liidetakse (kattuvus üks kord); kasutatav = hooaja pindala − lahutatavate liikide ühend.
import * as turf from '@turf/turf';
import type { Feature, Geometry, LineString, MultiPolygon, Polygon } from 'geojson';
import { DEDUCTIBLE_KINDS, RESTRICTION_KINDS, type RestrictionKind, type RestrictionSourceInfo } from '../../types/restrictions.ts';

export const DITCH_REACH_M = 10;
const MIN_AREA_M2 = 1;
const MIN_LENGTH_M = 0.5;

export interface SourceFeature { kind: RestrictionKind; geometry: Geometry; info: RestrictionSourceInfo }
export interface RestrictionRow { kind: RestrictionKind; areaHa: number; lengthM: number | null; geometry: Geometry; sources: RestrictionSourceInfo[] }

export class InvalidGeometryError extends Error {
  constructor(message: string) { super(message); this.name = 'InvalidGeometryError'; }
}

type Area = Feature<Polygon | MultiPolygon>;
const round2 = (n: number) => Math.round(n * 100) / 100;

function repairField(g: Polygon | MultiPolygon): Area {
  try {
    const f = turf.cleanCoords(turf.feature(g)) as Area;
    if (turf.kinks(f).features.length === 0) return f;
    const parts = turf.flatten(f).features.flatMap((p) => turf.unkinkPolygon(p).features);
    const merged = parts.length === 1 ? parts[0] : turf.union(turf.featureCollection(parts));
    if (!merged) throw new Error('tühi');
    return merged as Area;
  } catch (e) {
    throw new InvalidGeometryError(`Põllu kuju on vigane: ${(e as Error).message}`);
  }
}

function unionAll(parts: Area[]): Area | null {
  if (!parts.length) return null;
  if (parts.length === 1) return parts[0];
  return turf.union(turf.featureCollection(parts)) as Area | null;
}

const uniqueInfos = (xs: RestrictionSourceInfo[]) => {
  const seen = new Set<string>();
  return xs.filter((x) => { const k = JSON.stringify(x); if (seen.has(k)) return false; seen.add(k); return true; });
};

/** Joone osad, mis jäävad ala sisse: tükeldatakse ala servaga, alles jäävad tükid, mille keskpunkt on sees. */
function clipLine(line: Feature<LineString>, area: Area): Feature<LineString>[] {
  const pieces = turf.flatten(area).features.flatMap((poly) => {
    const split = turf.lineSplit(line, turf.polygonToLine(poly) as Feature<LineString>).features;
    const segs = split.length ? split : [line];
    return segs.filter((s) => {
      const len = turf.length(s, { units: 'meters' });
      return len > 0 && turf.booleanPointInPolygon(turf.along(s, len / 2, { units: 'meters' }), poly);
    });
  });
  return pieces as Feature<LineString>[];
}

export function computeRestrictions(
  field: Polygon | MultiPolygon, seasonAreaHa: number, features: SourceFeature[]
): { rows: RestrictionRow[]; usableAreaHa: number } {
  const fieldF = repairField(field);
  const rows: RestrictionRow[] = [];
  const merged = new Map<RestrictionKind, Area>();

  for (const kind of RESTRICTION_KINDS) {
    const own = features.filter((f) => f.kind === kind);
    if (!own.length) continue;
    if (kind === 'DITCH') {
      const reach = turf.buffer(fieldF, DITCH_REACH_M, { units: 'meters' }) as Area;
      const segs: Feature<LineString>[] = [];
      const infos: RestrictionSourceInfo[] = [];
      for (const f of own) {
        const lines = turf.flatten(turf.feature(f.geometry)).features.filter((x) => x.geometry.type === 'LineString') as Feature<LineString>[];
        const inside = lines.flatMap((l) => clipLine(l, reach));
        if (inside.length) { segs.push(...inside); infos.push(f.info); }
      }
      const lengthM = segs.reduce((s, x) => s + turf.length(x, { units: 'meters' }), 0);
      if (lengthM < MIN_LENGTH_M) continue;
      rows.push({ kind, areaHa: 0, lengthM: Math.round(lengthM), geometry: { type: 'MultiLineString', coordinates: segs.map((s) => s.geometry.coordinates) }, sources: uniqueInfos(infos) });
      continue;
    }
    const pieces: Area[] = [];
    const infos: RestrictionSourceInfo[] = [];
    for (const f of own) {
      if (f.geometry.type !== 'Polygon' && f.geometry.type !== 'MultiPolygon') continue;
      let cut: Area | null;
      try { cut = turf.intersect(turf.featureCollection([fieldF, turf.cleanCoords(turf.feature(f.geometry)) as Area])) as Area | null; }
      catch (e) { throw new Error(`${kind}: lõikamine ebaõnnestus (${(e as Error).message})`); }
      if (cut && turf.area(cut) >= MIN_AREA_M2) { pieces.push(cut); infos.push(f.info); }
    }
    const m = unionAll(pieces);
    if (!m) continue;
    const areaM2 = turf.area(m);
    if (areaM2 < MIN_AREA_M2) continue;
    merged.set(kind, m);
    rows.push({ kind, areaHa: round2(areaM2 / 10_000), lengthM: null, geometry: m.geometry, sources: uniqueInfos(infos) });
  }

  const deduct = unionAll(DEDUCTIBLE_KINDS.map((k) => merged.get(k)).filter((x): x is Area => !!x));
  const deductHa = deduct ? turf.area(deduct) / 10_000 : 0;
  return { rows, usableAreaHa: Math.max(0, round2(seasonAreaHa - deductHa)) };
}
