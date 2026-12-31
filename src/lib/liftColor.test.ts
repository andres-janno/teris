import { describe, expect, it } from 'vitest';
import { contrastRatio, parseColor } from '../tooling/contrast';
import { liftForDark } from './liftColor';

describe('liftForDark', () => {
  it('tume värv muutub heledamaks, kuni paistab tumedal taustal', () => {
    for (const c of ['#7f1d1d', '#000000', '#1e3a8a']) {
      expect(liftForDark(c)).not.toBe(c);
      expect(contrastRatio(parseColor(liftForDark(c)), parseColor('#0f172a'))).toBeGreaterThanOrEqual(4.5);
    }
  });
  it('hele ja tundmatu värv jäävad samaks', () => {
    expect(liftForDark('#22c55e')).toBe('#22c55e');
    expect(liftForDark('red')).toBe('red');
  });
});
