import { describe, it, expect } from 'vitest';
import { latestPhosphorus } from './soilPhosphorus.ts';

describe('latestPhosphorus', () => {
  it('võtab viimase aasta proovide keskmise', () => {
    expect(latestPhosphorus([
      { year: 2021, phosphorus: 300 },
      { year: 2024, phosphorus: 100 },
      { year: 2024, phosphorus: 125 },
      { year: 2024, phosphorus: null }
    ])).toEqual({ phosphorus: 112.5, year: 2024 });
  });
  it('proovideta tagastab tühjad väärtused', () => {
    expect(latestPhosphorus([{ year: 2024, phosphorus: null }])).toEqual({ phosphorus: null, year: null });
  });
});
