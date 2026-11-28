import { describe, expect, it } from 'vitest';
import { geometryLatLngs, isoDateOrNull, isSoilGeometry, toSoilGeometry } from './soilSampleFields';

describe('mullaproovi asukoht', () => {
  it('toSoilGeometry: 0 → null, 1 → Point, ≥2 → LineString; [lat,lng] → [lng,lat]', () => {
    expect(toSoilGeometry([])).toBeNull();
    expect(toSoilGeometry([[58.1, 25.9]])).toEqual({ type: 'Point', coordinates: [25.9, 58.1] });
    expect(toSoilGeometry([[58.1, 25.9], [58.2, 26.0]])).toEqual({ type: 'LineString', coordinates: [[25.9, 58.1], [26.0, 58.2]] });
  });
  it('geometryLatLngs pöörab tagasi [lat,lng]-ks; null → []', () => {
    expect(geometryLatLngs({ type: 'Point', coordinates: [25.9, 58.1] })).toEqual([[58.1, 25.9]]);
    expect(geometryLatLngs({ type: 'LineString', coordinates: [[25.9, 58.1], [26, 58.2]] })).toEqual([[58.1, 25.9], [58.2, 26]]);
    expect(geometryLatLngs(null)).toEqual([]);
  });
  it('isSoilGeometry lükkab tagasi vigase kuju', () => {
    expect(isSoilGeometry({ type: 'Point', coordinates: [25.9, 58.1] })).toBe(true);
    expect(isSoilGeometry({ type: 'LineString', coordinates: [[25.9, 58.1], [26, 58.2]] })).toBe(true);
    expect(isSoilGeometry({ type: 'LineString', coordinates: [[25.9, 58.1]] })).toBe(false);
    expect(isSoilGeometry({ type: 'Point', coordinates: [200, 58] })).toBe(false);
    expect(isSoilGeometry({ type: 'Polygon', coordinates: [] })).toBe(false);
    expect(isSoilGeometry(null)).toBe(false);
  });
  it('isoDateOrNull', () => {
    expect(isoDateOrNull('2025-10-30')).toBe('2025-10-30');
    expect(isoDateOrNull('2025-10-30T00:00:00.000Z')).toBe('2025-10-30');
    expect(isoDateOrNull('30.10.2025')).toBeNull();
    expect(isoDateOrNull('')).toBeNull();
    expect(isoDateOrNull(null)).toBeNull();
  });
});
