import { describe, it, expect } from 'vitest';
import type { Polygon } from 'geojson';
import { planFieldNdvi, summarizeFieldPixels } from './fieldNdviCore.ts';

// ~200 × 200 m ruut Tartumaal
const square: Polygon = { type: 'Polygon', coordinates: [[[26.7, 58.3], [26.7034, 58.3], [26.7034, 58.3018], [26.7, 58.3018], [26.7, 58.3]]] };

function fill(n: number, rgba: [number, number, number, number]): Uint8Array {
  const out = new Uint8Array(n * 4);
  for (let i = 0; i < n; i++) out.set(rgba, i * 4);
  return out;
}

describe('planFieldNdvi', () => {
  it('annab L-EST97 ala ja 5 m pikslitega pildi mõõdud (serv maha)', () => {
    const plan = planFieldNdvi(square)!;
    expect(plan.width).toBeGreaterThan(30);
    expect(plan.width).toBeLessThan(45);
    expect(plan.bbox[2]).toBeGreaterThan(plan.bbox[0]);
  });
});

describe('summarizeFieldPixels', () => {
  it('ühtlane tihe taimkate → kõrge keskmine ja 100% tihe klass', () => {
    const plan = planFieldNdvi(square)!;
    const n = plan.width * plan.height;
    const s = summarizeFieldPixels(plan, fill(n, [1, 105, 61, 255]), fill(n, [60, 90, 40, 255]))!;
    expect(s.mean).toBeCloseTo(0.9, 2);
    expect(s.classShares[2]).toBe(1);
    expect(s.coverage).toBe(1);
    expect(s.cloudShare).toBe(0);
  });

  it('pilved ja andmeteta pikslid jäetakse välja', () => {
    const plan = planFieldNdvi(square)!;
    const n = plan.width * plan.height;
    expect(summarizeFieldPixels(plan, fill(n, [1, 105, 61, 255]), fill(n, [240, 240, 240, 255]))).toBeNull();
    expect(summarizeFieldPixels(plan, fill(n, [1, 105, 61, 0]), fill(n, [60, 90, 40, 0]))).toBeNull();
  });
});
