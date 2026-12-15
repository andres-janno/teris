import { describe, it, expect } from 'vitest';
import { pppCounts, groupPppMessages, pppTooltip, pppHasError, sortPppMessages, pppCodeCounts } from './pppFormat';
import type { PppMessage } from '../types/ppp';

const msg = (o: Partial<PppMessage>): PppMessage => ({ severity: 'warning', code: 'WATER_BUFFER', productId: 'p1', productName: 'Comet Pro', message: 'm', basis: null, ...o });

describe('pppFormat', () => {
  const ms = [msg({ message: 'a' }), msg({ severity: 'error', code: 'DOSE_ABOVE_MAX', message: 'b' }), msg({ productId: null, productName: null, code: 'CROP_UNLINKED', message: 'c' }), msg({ productId: 'p2', productName: 'Revydas', severity: 'error', code: 'POLLINATOR_TIME', message: 'd' })];
  it('loendurid ja punase tuvastus', () => {
    expect(pppCounts(ms)).toEqual({ errors: 2, warnings: 2 });
    expect(pppHasError(ms)).toBe(true);
    expect(pppHasError([msg({})])).toBe(false);
    expect(pppHasError(undefined)).toBe(false);
  });
  it('punased enne, stabiilselt', () => {
    expect(sortPppMessages(ms).map((m) => m.message)).toEqual(['b', 'd', 'a', 'c']);
  });
  it('rühmitus toote kaupa: üldised esimesena, punased grupis enne', () => {
    const g = groupPppMessages(ms);
    expect(g.map((x) => x.productName)).toEqual([null, 'Comet Pro', 'Revydas']);
    expect(g[1].messages.map((m) => m.message)).toEqual(['b', 'a']);
  });
  it('tooltip ja põhjuste kokkuvõte', () => {
    expect(pppTooltip([msg({ severity: 'error', message: 'x' }), msg({ message: 'y' })])).toBe('● Comet Pro: x\n○ Comet Pro: y');
    expect(pppCodeCounts(ms, 'error')).toEqual([{ code: 'DOSE_ABOVE_MAX', label: 'Kulunorm üle lubatu', count: 1 }, { code: 'POLLINATOR_TIME', label: 'Pritsimine tolmeldajate ajal', count: 1 }]);
  });
});
