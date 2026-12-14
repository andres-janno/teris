// src/server/restrictions/compute.test.ts — lõikamine, liitmine, kraavid, kasutatav pindala.
import { describe, it, expect } from 'vitest';
import * as turf from '@turf/turf';
import type { Polygon } from 'geojson';
import { computeRestrictions, InvalidGeometryError, type SourceFeature } from './compute';

// ~100 m × ~100 m ruut 58,5° laiusel (1° lon ≈ 58,2 km; 1° lat ≈ 111,2 km)
const LON = 0.1 / 58.2, LAT = 0.1 / 111.2;
const rect = (x0: number, y0: number, x1: number, y1: number): Polygon => ({
  type: 'Polygon', coordinates: [[[25 + x0 * LON, 58.5 + y0 * LAT], [25 + x1 * LON, 58.5 + y0 * LAT], [25 + x1 * LON, 58.5 + y1 * LAT], [25 + x0 * LON, 58.5 + y1 * LAT], [25 + x0 * LON, 58.5 + y0 * LAT]]]
});
const FIELD = rect(0, 0, 1, 1); // ~1 ha
const info = (name: string) => ({ name, code: null, widthM: 10, note: null });
const sf = (kind: SourceFeature['kind'], geometry: SourceFeature['geometry'], name = 'x'): SourceFeature => ({ kind, geometry, info: info(name) });
const ha = (p: Polygon) => turf.area(p) / 10_000;
const r2 = (n: number) => Math.round(n * 100) / 100; // arvutus ümardab 2 komakohale

describe('computeRestrictions', () => {
  it('osaline kattuvus annab õige pindala ja kasutatava', () => {
    const r = computeRestrictions(FIELD, 1, [sf('WATER_PROTECTION', rect(0, 0, 0.1, 1), 'Oja')]);
    const w = r.rows.find((x) => x.kind === 'WATER_PROTECTION')!;
    expect(w.areaHa).toBeCloseTo(r2(ha(rect(0, 0, 0.1, 1))), 5);
    expect(w.sources).toEqual([info('Oja')]);
    expect(r.usableAreaHa).toBeCloseTo(r2(1 - ha(rect(0, 0, 0.1, 1))), 5);
  });
  it('kattuvad vööndid ja keeluala ei lähe topelt', () => {
    const r = computeRestrictions(FIELD, 1, [
      sf('WATER_PROTECTION', rect(0, 0, 0.2, 1), 'A'),
      sf('WATER_PROTECTION', rect(0.1, 0, 0.3, 1), 'B'),
      sf('FERTILIZER_PPP_BAN', rect(0, 0, 0.3, 1), 'C')
    ]);
    expect(r.rows.find((x) => x.kind === 'WATER_PROTECTION')!.areaHa).toBeCloseTo(r2(ha(rect(0, 0, 0.3, 1))), 5);
    expect(r.rows.find((x) => x.kind === 'WATER_PROTECTION')!.sources.map((s) => s.name)).toEqual(['A', 'B']);
    expect(r.usableAreaHa).toBeCloseTo(r2(1 - ha(rect(0, 0, 0.3, 1))), 5);
  });
  it('osaliselt kattuvad vesi ja keeluala: kasutatav on ühend, mitte summa ega maksimum', () => {
    const r = computeRestrictions(FIELD, 1, [
      sf('WATER_PROTECTION', rect(0, 0, 0.2, 1)),
      sf('FERTILIZER_PPP_BAN', rect(0.1, 0, 0.3, 1))
    ]);
    expect(r.usableAreaHa).toBeCloseTo(r2(1 - ha(rect(0, 0, 0.3, 1))), 5); // 0.7; summa annaks 0.6, maksimum 0.8
  });
  it('põllust väljas olev objekt ei anna rida', () => {
    const r = computeRestrictions(FIELD, 1, [sf('KARST', rect(2, 2, 3, 3))]);
    expect(r.rows).toEqual([]);
    expect(r.usableAreaHa).toBe(1);
  });
  it('mittelahutatav liik ei vähenda kasutatavat', () => {
    const r = computeRestrictions(FIELD, 1, [sf('DRAINAGE_AREA', FIELD), sf('UNPROTECTED_GROUNDWATER', rect(0, 0, 0.5, 1))]);
    expect(r.rows.map((x) => x.kind).sort()).toEqual(['DRAINAGE_AREA', 'UNPROTECTED_GROUNDWATER']);
    expect(r.usableAreaHa).toBe(1);
  });
  it('kraav: sees, servas ≤ 10 m, kaugel', () => {
    const line = (y: number) => ({ type: 'LineString' as const, coordinates: [[25 - 0.5 * LON, 58.5 + y * LAT], [25 + 1.5 * LON, 58.5 + y * LAT]] });
    const inside = computeRestrictions(FIELD, 1, [sf('DITCH', line(0.5), 'Peakraav')]).rows[0];
    expect(inside.kind).toBe('DITCH');
    expect(inside.areaHa).toBe(0);
    expect(inside.lengthM!).toBeGreaterThan(115); expect(inside.lengthM!).toBeLessThan(125); // 100 m + 2 × 10 m puhver
    expect(computeRestrictions(FIELD, 1, [sf('DITCH', line(1.05))]).rows).toHaveLength(1); // 5 m servast
    expect(computeRestrictions(FIELD, 1, [sf('DITCH', line(1.5))]).rows).toHaveLength(0);  // 50 m servast
  });
  it('kraav: MultiLineString täielikult põllul annab segmentide pikkuste summa', () => {
    const seg = (y: number) => [[25 + 0.2 * LON, 58.5 + y * LAT], [25 + 0.8 * LON, 58.5 + y * LAT]];
    const multi = { type: 'MultiLineString' as const, coordinates: [seg(0.3), seg(0.7)] };
    const row = computeRestrictions(FIELD, 1, [sf('DITCH', multi)]).rows[0];
    expect(row.lengthM!).toBeGreaterThan(117); expect(row.lengthM!).toBeLessThan(123); // 2 × ~60 m
  });
  it('mitmeosaline põld', () => {
    const multi = { type: 'MultiPolygon' as const, coordinates: [rect(0, 0, 1, 1).coordinates, rect(3, 0, 4, 1).coordinates] };
    const r = computeRestrictions(multi, 2, [sf('WATER_PROTECTION', rect(0, 0, 4, 0.1))]);
    expect(r.rows[0].areaHa).toBeCloseTo(r2(2 * ha(rect(0, 0, 1, 0.1))), 5);
  });
  it('iseennast lõikav põld parandatakse ja annab positiivse pindalaga rea', () => {
    const bow: Polygon = { type: 'Polygon', coordinates: [[[25, 58.5], [25 + LON, 58.5 + LAT], [25 + LON, 58.5], [25, 58.5 + LAT], [25, 58.5]]] };
    const r = computeRestrictions(bow, 1, [sf('KARST', FIELD)]);
    const k = r.rows.find((x) => x.kind === 'KARST')!;
    expect(k).toBeDefined();
    expect(k.areaHa).toBeGreaterThan(0);
  });
  it('parandamatu põld annab InvalidGeometryError', () => {
    const bad: Polygon = { type: 'Polygon', coordinates: [[[NaN, NaN], [NaN, NaN], [NaN, NaN], [NaN, NaN]]] };
    expect(() => computeRestrictions(bad, 1, [sf('KARST', FIELD)])).toThrow(InvalidGeometryError);
  });
  it('kasutatav ei lähe alla nulli', () => {
    expect(computeRestrictions(FIELD, 0.5, [sf('WATER_PROTECTION', FIELD)]).usableAreaHa).toBe(0);
  });
});
