import { describe, it, expect } from 'vitest';
import { lestToWgs } from './geometry';

describe('lestToWgs', () => {
  it('L-EST97 alguspunkt → WGS84', () => {
    const g = lestToWgs({ type: 'Point', coordinates: [500000, 6375000] }) as GeoJSON.Point;
    expect(g.coordinates[0]).toBeCloseTo(24, 6);
    expect(g.coordinates[1]).toBeCloseTo(57.51755393055556, 6);
  });
  it('polügon säilitab struktuuri', () => {
    const g = lestToWgs({ type: 'Polygon', coordinates: [[[500000, 6375000], [500100, 6375000], [500100, 6375100], [500000, 6375000]]] }) as GeoJSON.Polygon;
    expect(g.coordinates[0]).toHaveLength(4);
  });
});
