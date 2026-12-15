import { describe, it, expect } from 'vitest';
import { restrictionSummaryLine, sourceText, showUsable, restrictionCsvColumns, RESTRICTION_CSV_HEADERS } from './restrictionsFormat';
import type { SeasonRestrictions } from '../types/restrictions';

const r: SeasonRestrictions = {
  fieldSeasonId: 1, usableAreaHa: 9.9, computedAt: '2026-12-14T10:00:00Z', error: null, errorAt: null,
  items: [
    { kind: 'WATER_PROTECTION', areaHa: 0.1, lengthM: null, sources: [{ name: 'Oja', code: null, widthM: 10, note: 'Ranna või kalda veekaitsevöönd' }] },
    { kind: 'UNPROTECTED_GROUNDWATER', areaHa: 1.2, lengthM: null, sources: [] },
    { kind: 'DRAINAGE_AREA', areaHa: 8.4, lengthM: null, sources: [{ name: 'Pakla II', code: '6105', widthM: null, note: 'reguleeriv võrk' }] },
    { kind: 'DITCH', areaHa: 0, lengthM: 320, sources: [] }
  ]
};

describe('restrictionsFormat', () => {
  it('kokkuvõtte rida', () => {
    expect(restrictionSummaryLine(r)).toBe('Veekaitse 0,10 ha · Põhjavesi 1,20 ha · Drenaaž 8,40 ha · Kraavid 320 m');
    expect(restrictionSummaryLine(undefined)).toBe('');
  });
  it('allika tekst', () => {
    expect(sourceText(r.items[0].sources[0])).toBe('Oja, Ranna või kalda veekaitsevöönd, 10 m');
    expect(sourceText(r.items[2].sources[0])).toBe('Pakla II (6105), reguleeriv võrk');
  });
  it('kasutatav ainult kui erineb', () => {
    expect(showUsable(10, r)).toBe(true);
    expect(showUsable(9.9, r)).toBe(false);
    expect(showUsable(10, undefined)).toBe(false);
  });
  it('CSV veerud liikide järjekorras', () => {
    expect(RESTRICTION_CSV_HEADERS[0]).toBe('Kasutatav (ha)');
    expect(restrictionCsvColumns(r)).toEqual([9.9, 0.1, '', 1.2, '', 8.4, 320]);
    expect(restrictionCsvColumns(undefined)).toEqual(['', '', '', '', '', '', '']);
  });
});
