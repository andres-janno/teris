import { describe, expect, it } from 'vitest';
import type { Polygon } from 'geojson';
import { fieldBounds, geometryLeavesField, sampleBelongsToField } from './soilSampleGeometry';
import type { SoilSample } from '../types/soilSample';

const field: Polygon = { type: 'Polygon', coordinates: [[[25, 58], [26, 58], [26, 59], [25, 59], [25, 58]]] };
const base: SoilSample = { id: 1, sampleNumber: 'X', fieldCode: '610', year: 2025, lab: 'YARA', geometry: null };

describe('proovi kuuluvus põllule', () => {
  it('asukohata: põllu numbri järgi', () => {
    expect(sampleBelongsToField(base, '610', field)).toBe(true);
    expect(sampleBelongsToField(base, '611', field)).toBe(false);
  });
  it('asukohaga: kuju järgi, põllu number ei loe (massiiv võib olla mitu põldu)', () => {
    const outside = { ...base, geometry: { type: 'Point' as const, coordinates: [27, 58.5] as [number, number] } };
    expect(sampleBelongsToField(outside, '610', field)).toBe(false);
    const line = { ...base, fieldCode: '999', geometry: { type: 'LineString' as const, coordinates: [[24, 58.5], [25.5, 58.5]] as [number, number][] } };
    expect(sampleBelongsToField(line, '610', field)).toBe(true);
  });
  it('kujuta põld: ainult numbri järgi', () => {
    const pt = { ...base, geometry: { type: 'Point' as const, coordinates: [25.5, 58.5] as [number, number] } };
    expect(sampleBelongsToField(pt, '610', null)).toBe(false);
    expect(sampleBelongsToField(base, '610', null)).toBe(true);
  });
});

describe('geometryLeavesField / fieldBounds', () => {
  it('mõni tipp väljas → true', () => {
    expect(geometryLeavesField({ type: 'LineString', coordinates: [[25.2, 58.2], [25.8, 58.8]] }, field)).toBe(false);
    expect(geometryLeavesField({ type: 'LineString', coordinates: [[25.2, 58.2], [26.5, 58.8]] }, field)).toBe(true);
  });
  it('piirid Leafleti kujul', () => {
    expect(fieldBounds(field)).toEqual([[58, 25], [59, 26]]);
  });
});
