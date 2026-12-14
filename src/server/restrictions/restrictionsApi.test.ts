// src/server/restrictions/restrictionsApi.test.ts — kokkuvõtte vormindus (puhas).
import { describe, it, expect } from 'vitest';
import { seasonRestrictionsSummary } from './restrictionsApi';

describe('seasonRestrictionsSummary', () => {
  it('vormindab kuupäevad ISO-ks ja järjestab liigid kindlas järjekorras', () => {
    const s = seasonRestrictionsSummary({
      id: 7, usableAreaHa: 9.5, restrictionsComputedAt: new Date('2026-12-14T10:00:00Z'), restrictionsError: null, restrictionsErrorAt: null,
      restrictions: [
        { kind: 'DITCH', areaHa: 0, lengthM: 320, sources: [] },
        { kind: 'WATER_PROTECTION', areaHa: 0.1, lengthM: null, sources: [{ name: 'Oja', code: null, widthM: 10, note: null }] }
      ]
    });
    expect(s).toEqual({
      fieldSeasonId: 7, usableAreaHa: 9.5, computedAt: '2026-12-14T10:00:00.000Z', error: null, errorAt: null,
      items: [
        { kind: 'WATER_PROTECTION', areaHa: 0.1, lengthM: null, sources: [{ name: 'Oja', code: null, widthM: 10, note: null }] },
        { kind: 'DITCH', areaHa: 0, lengthM: 320, sources: [] }
      ]
    });
  });
});
