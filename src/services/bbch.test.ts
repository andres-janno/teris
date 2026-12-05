import { describe, it, expect } from 'vitest';
import { bbchGroup, bbchStages } from './bbch';

describe('bbchGroup', () => {
  it('tunneb kultuuri nime järgi', () => {
    expect(bbchGroup('Talinisu')).toBe('cereal');
    expect(bbchGroup('Suvioder')).toBe('cereal');
    expect(bbchGroup('Taliraps')).toBe('rapeseed');
    expect(bbchGroup('Põldhernes')).toBe('legume');
    expect(bbchGroup('Põlduba')).toBe('legume');
    expect(bbchGroup('Kartul')).toBe('potato');
    expect(bbchGroup('Põldhein')).toBe('general');
    expect(bbchGroup(null)).toBe('general');
  });
  it('koodid on kahekohalised ja kasvavas järjekorras', () => {
    for (const crop of ['Talinisu', 'Taliraps', 'Hernes', 'Kartul', 'muu']) {
      const codes = bbchStages(crop).map((s) => s.code);
      expect(codes.every((c) => /^\d\d$/.test(c))).toBe(true);
      expect([...codes].sort()).toEqual(codes);
    }
  });
});
