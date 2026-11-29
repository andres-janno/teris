import { describe, expect, it } from 'vitest';
import { clusterPhotos } from './photoClusters';

describe('clusterPhotos', () => {
  it('samas kohas pildid liituvad, keskpunkt on keskmine', () => {
    const r = clusterPhotos([{ id: 'a', lat: 58.1, lng: 25.9 }, { id: 'b', lat: 58.1, lng: 25.9 }], 15);
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ ids: ['a', 'b'], lat: 58.1, lng: 25.9 });
  });
  it('kaugel asuvad pildid jäävad eraldi, üksiku pildi koordinaat on täpne', () => {
    const r = clusterPhotos([{ id: 'a', lat: 58.1, lng: 25.9 }, { id: 'b', lat: 59.1, lng: 26.9 }], 12);
    expect(r).toHaveLength(2);
    expect(r.find((c) => c.ids[0] === 'a')).toMatchObject({ lat: 58.1, lng: 25.9 });
  });
  it('väikesel suurendusel liituvad ka lähedased, suurel mitte', () => {
    const near = [{ id: 'a', lat: 58.1, lng: 25.9 }, { id: 'b', lat: 58.1, lng: 25.9 + 0.0005 }]; // ~30 m
    expect(clusterPhotos(near, 10)).toHaveLength(1);
    expect(clusterPhotos(near, 19)).toHaveLength(2);
  });
  it('tühi sisend', () => {
    expect(clusterPhotos([], 10)).toEqual([]);
  });
});
