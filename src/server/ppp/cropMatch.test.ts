import { describe, it, expect } from 'vitest';
import { matchCropLabels, normalizePppLabels, type PppCropRef } from './cropMatch';

const labels = ['Kaer', 'Suvinisu', 'Talinisu', 'Teravili', 'Taliteraviljad', 'Suviteraviljad', 'Rohumaad', 'Kõrrelised heintaimed', 'Tritikale', 'Taliraps', 'Suviraps', 'Hernes'];
const crop = (o: Partial<PppCropRef>): PppCropRef => ({ name: 'Kummel', priaName: null, group: 'OTHER', isWinterCrop: false, pppCropLabels: [], ...o });
const m = (o: Partial<PppCropRef>) => matchCropLabels(crop(o), labels);

describe('matchCropLabels', () => {
  it('nime järgi (tõstutundetu, tühikud normaliseeritud) ja rühma järgi', () => {
    expect(m({ name: 'Kaer', group: 'CEREAL' })).toEqual({ labels: ['Kaer', 'Teravili', 'Suviteraviljad'], manual: false });
    expect(m({ name: ' talinisu  ', group: 'OTHER' }).labels).toEqual(['Talinisu']);
  });
  it('esimene sõna ja PRIA nimi', () => {
    expect(m({ name: 'Suvinisu Ilmar' }).labels).toEqual(['Suvinisu']);
    expect(m({ name: 'Põlduba', priaName: 'Hernes' }).labels).toEqual(['Hernes']);
  });
  it('rühm: talivili ja rohumaa', () => {
    expect(m({ name: 'Rukis', group: 'CEREAL', isWinterCrop: true }).labels).toEqual(['Teravili', 'Taliteraviljad']);
    expect(m({ name: 'Karjamaa', group: 'FORAGE_GRASS' }).labels).toEqual(['Rohumaad', 'Kõrrelised heintaimed']);
  });
  it('tritikale nimelisele lisandub „Tritikale“', () => {
    expect(m({ name: 'Talitritikale', group: 'CEREAL', isWinterCrop: true }).labels).toEqual(['Tritikale', 'Teravili', 'Taliteraviljad']);
  });
  it('käsitsi valik võidab automaatse', () => {
    expect(m({ name: 'Kaer', group: 'CEREAL', pppCropLabels: ['Hernes'] })).toEqual({ labels: ['Hernes'], manual: true });
  });
  it('vaste puudub → tühi loend', () => {
    expect(m({ name: 'Kummel' })).toEqual({ labels: [], manual: false });
  });
});

describe('normalizePppLabels', () => {
  it('kärbib, eemaldab kordused ja tühjad', () => {
    expect(normalizePppLabels([' Kaer ', 'Kaer', '', 5, 'Hernes'])).toEqual(['Kaer', 'Hernes']);
    expect(normalizePppLabels(undefined)).toEqual([]);
  });
});
