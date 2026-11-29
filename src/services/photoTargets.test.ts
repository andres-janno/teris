import { describe, expect, it } from 'vitest';
import { filterMapPhotos, photoGroupOf, resolvePhotoOwner, yearInTallinn } from './photoTargets';

describe('yearInTallinn', () => {
  it('aasta Tallinna ajas (uusaasta piiril)', () => {
    expect(yearInTallinn('2025-12-31T22:30:00Z')).toBe(2026); // 00:30 Tallinnas
    expect(yearInTallinn('2026-12-31T21:30:00Z')).toBe(2026); // 23:30 Tallinnas
    expect(yearInTallinn('2025-06-12T10:00:00Z')).toBe(2025);
  });
  it('puudub või vigane → null', () => {
    expect(yearInTallinn(null)).toBeNull();
    expect(yearInTallinn('')).toBeNull();
    expect(yearInTallinn('mitte-kuupäev')).toBeNull();
  });
});

describe('resolvePhotoOwner', () => {
  const base = { ownerId: 5, workId: null, year: null };
  it('mullaproov: leitud / puudub', () => {
    expect(resolvePhotoOwner({ ...base, ownerType: 'soilSample' }, () => ({ fieldId: 9 }))).toEqual({ kind: 'soilSample', fieldId: 9, sampleId: 5 });
    expect(resolvePhotoOwner({ ...base, ownerType: 'soilSample' }, () => null)).toEqual({ kind: 'missing' });
  });
  it('kanne: ilma töö id-ta või aastata on puuduv, mitte Tehnika', () => {
    expect(resolvePhotoOwner({ ...base, ownerType: 'workEntry', workId: 'w1', year: 2026 }, () => null)).toEqual({ kind: 'workEntry', workId: 'w1', year: 2026 });
    expect(resolvePhotoOwner({ ...base, ownerType: 'workEntry', workId: null, year: 2026 }, () => null)).toEqual({ kind: 'missing' });
    expect(resolvePhotoOwner({ ...base, ownerType: 'workEntry', workId: 'w1', year: null }, () => null)).toEqual({ kind: 'missing' });
  });
  it('masin ja haakeriist → Tehnika', () => {
    expect(resolvePhotoOwner({ ...base, ownerType: 'vehicle' }, () => null)).toEqual({ kind: 'fleet' });
    expect(resolvePhotoOwner({ ...base, ownerType: 'implement' }, () => null)).toEqual({ kind: 'fleet' });
  });
});

describe('pildipanga rühmad', () => {
  it('masin ja haakeriist on tehnika, ülejäänud (kanne, mullaproov) seire', () => {
    expect(photoGroupOf('vehicle')).toBe('fleet');
    expect(photoGroupOf('implement')).toBe('fleet');
    expect(photoGroupOf('workEntry')).toBe('monitoring');
    expect(photoGroupOf('soilSample')).toBe('monitoring');
  });
  it('filtreerib valitud rühmade järgi', () => {
    const photos = [{ ownerType: 'workEntry' as const, id: 'a' }, { ownerType: 'vehicle' as const, id: 'b' }, { ownerType: 'soilSample' as const, id: 'c' }];
    expect(filterMapPhotos(photos, { monitoring: true, fleet: false }).map((p) => p.id)).toEqual(['a', 'c']);
    expect(filterMapPhotos(photos, { monitoring: false, fleet: true }).map((p) => p.id)).toEqual(['b']);
    expect(filterMapPhotos(photos, { monitoring: false, fleet: false })).toEqual([]);
  });
});
