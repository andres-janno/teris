import { describe, expect, it } from 'vitest';
import { newRecordId, withSavedRecord } from './newRecordId';

describe('newRecordId', () => {
  it('tunnusel on kirje liigi eesliide', () => {
    expect(newRecordId('veh')).toMatch(/^veh-\d+$/);
  });
});

describe('withSavedRecord', () => {
  const a = { id: 'a', name: 'A' };
  const b = { id: 'b', name: 'B' };

  it('uus kirje lisatakse lõppu või algusesse', () => {
    expect(withSavedRecord([a], b)).toEqual([a, b]);
    expect(withSavedRecord([a], b, 'start')).toEqual([b, a]);
  });

  it('sama tunnusega kirje asendatakse, mitte ei kordu', () => {
    expect(withSavedRecord([a, b], { id: 'a', name: 'uus' })).toEqual([{ id: 'a', name: 'uus' }, b]);
  });
});
