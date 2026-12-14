import { describe, it, expect } from 'vitest';
import { lestToWgs, priaGeometry } from './geometry';

describe('lestToWgs', () => {
  it('L-EST97 alguspunkt → WGS84', () => {
    const g = lestToWgs({ type: 'Point', coordinates: [500000, 6375000] }) as GeoJSON.Point;
    expect(g.coordinates[0]).toBeCloseTo(24, 6);
    expect(g.coordinates[1]).toBeCloseTo(57.51755393055556, 6);
  });
  it('PRIA Feature → geomeetria (päris vastuse kuju)', () => {
    const poly: GeoJSON.Polygon = { type: 'Polygon', coordinates: [[[611103.68, 6443379.51], [611098.45, 6443379.4], [611100, 6443390], [611103.68, 6443379.51]]] };
    expect(priaGeometry({ type: 'Feature', id: 'pold_26204409', properties: null, geometry: poly })).toBe(poly);
    expect(priaGeometry(poly)).toBe(poly);
  });
  it('polügon säilitab struktuuri', () => {
    const g = lestToWgs({ type: 'Polygon', coordinates: [[[500000, 6375000], [500100, 6375000], [500100, 6375100], [500000, 6375000]]] }) as GeoJSON.Polygon;
    expect(g.coordinates[0]).toHaveLength(4);
  });
});
