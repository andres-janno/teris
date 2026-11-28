import { describe, expect, it } from 'vitest';
import { SOIL_METRIC_CONFIG, SOIL_METRIC_GROUPS, getSoilMetricLevel, type SoilSampleMetricKey } from './soilMetrics';

describe('uute näitajate piirid (≤ max → klass)', () => {
  const cases: [SoilSampleMetricKey, number, string][] = [
    ['sulphur', 5, 'bad'], ['sulphur', 7, 'bad'], ['sulphur', 10, 'warn'], ['sulphur', 16, 'good'],
    ['copper', 1.7, 'bad'], ['copper', 3, 'warn'], ['copper', 4.1, 'good'],
    ['zinc', 1.3, 'bad'], ['zinc', 3, 'warn'], ['zinc', 5, 'good'],
    ['boron', 0.7, 'bad'], ['boron', 0.93, 'warn'], ['boron', 1.7, 'good'],
    ['manganese', 8, 'bad'], ['manganese', 20, 'warn'], ['manganese', 50, 'good'],
    ['iron', 20, 'bad'], ['iron', 40, 'warn'], ['iron', 358, 'good'],
    ['molybdenum', 0.05, 'bad'], ['molybdenum', 0.5, 'warn'], ['molybdenum', 0.7, 'good'],
    ['cec', 7, 'bad'], ['cec', 8.4, 'warn'], ['cec', 16, 'good'],
    ['organicMatter', 1.5, 'bad'], ['organicMatter', 2.3, 'warn'], ['organicMatter', 3.1, 'good']
  ];
  it.each(cases)('%s %d → %s', (k, v, level) => expect(getSoilMetricLevel(k, v)).toBe(level));
  it('olemasolevad piirid ei muutunud', () => {
    expect(getSoilMetricLevel('ph', 6.0)).toBe('warn');
    expect(getSoilMetricLevel('calcium', 1600)).toBe('warn');
    expect(getSoilMetricLevel('limeRequirement', 5)).toBe('bad');
  });
  it('iga näitaja on täpselt ühes rühmas ja rühmi on kolm', () => {
    const all = SOIL_METRIC_GROUPS.flatMap((g) => g.keys);
    expect(SOIL_METRIC_GROUPS.map((g) => g.label)).toEqual(['Põhitoitained', 'Mikroelemendid', 'Mulla omadused']);
    expect(new Set(all).size).toBe(all.length);
    expect([...all].sort()).toEqual((Object.keys(SOIL_METRIC_CONFIG) as SoilSampleMetricKey[]).sort());
  });
});
