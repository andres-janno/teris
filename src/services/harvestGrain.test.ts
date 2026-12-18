// Saagipartii vili: mitu kultuuri ühes partiis
import { describe, it, expect } from 'vitest';
import { grainOf, sameGrain, grainArticleName } from './harvestGrain';

describe('saagipartii vili', () => {
  it('tühi vili = kultuuri nimi; tühikud ja suurtähed ei loe', () => {
    expect(grainOf({ name: 'Talioder', harvestGrain: null })).toBe('Talioder');
    expect(grainOf({ name: 'Talioder', harvestGrain: '  Oder ' })).toBe('Oder');
    expect(grainOf({ name: 'Talioder', harvestGrain: '  ' })).toBe('Talioder');
    expect(sameGrain('Oder', ' oder')).toBe(true);
    expect(sameGrain('Oder', 'Nisu')).toBe(false);
    expect(grainArticleName('Oder', 'GRAIN')).toBe('Oder terad');
    expect(grainArticleName('Oder', 'BUNKERS')).toBe('Oder punkrid');
  });
});
