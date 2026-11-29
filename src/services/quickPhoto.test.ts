import { describe, expect, it } from 'vitest';
import type { GeoPoint } from './attachmentTypes';
import { distanceToMachineM, fieldAtPoint, sortFieldsByDistance, sortMachinesByDistance, formatDistance, seasonFields, type QuickField, type QuickMachine } from './quickPhoto';
import { decideMonitoring } from './quickMonitoring';

const square = (lng: number, lat: number, size = 0.01): QuickField['geometry'] => ({
  type: 'Polygon',
  coordinates: [[[lng, lat], [lng + size, lat], [lng + size, lat + size], [lng, lat + size], [lng, lat]]]
});
const pt = (lng: number, lat: number): GeoPoint => ({ type: 'Point', coordinates: [lng, lat] });
const A: QuickField = { fieldSeasonId: 1, name: 'Alfa', geometry: square(25, 58) };
const B: QuickField = { fieldSeasonId: 2, name: 'Beeta', geometry: square(25.05, 58) };
const C: QuickField = { fieldSeasonId: 3, name: 'Ceeta', geometry: square(25.2, 58) };
const D: QuickField = { fieldSeasonId: 4, name: 'Delta', geometry: null };
const E: QuickField = { fieldSeasonId: 5, name: 'Eta', geometry: { type: 'MultiPolygon', coordinates: [(square(26, 58) as { coordinates: number[][][] }).coordinates] } };

describe('fieldAtPoint', () => {
  it('leiab põllu, mille sees punkt on', () => {
    expect(fieldAtPoint([A, B], pt(25.005, 58.005))?.fieldSeasonId).toBe(1);
    expect(fieldAtPoint([A, B], pt(25.055, 58.005))?.fieldSeasonId).toBe(2);
  });
  it('MultiPolygon töötab', () => {
    expect(fieldAtPoint([E], pt(26.005, 58.005))?.fieldSeasonId).toBe(5);
  });
  it('väljaspool, asukohata ja geomeetriata põllul annab null', () => {
    expect(fieldAtPoint([A, B], pt(25.03, 58.005))).toBeNull();
    expect(fieldAtPoint([A, B], null)).toBeNull();
    expect(fieldAtPoint([D], pt(25, 58))).toBeNull();
  });
});

describe('sortFieldsByDistance', () => {
  it('lähim esimesena, sees olev põld kõige ees', () => {
    const p = pt(25.04, 58.005); // A ja B vahel, B-le lähemal
    expect(sortFieldsByDistance([C, A, B], p).map((f) => f.name)).toEqual(['Beeta', 'Alfa', 'Ceeta']);
    expect(sortFieldsByDistance([C, A, B], pt(25.005, 58.005))[0].name).toBe('Alfa');
  });
  it('geomeetriata põld läheb lõppu', () => {
    expect(sortFieldsByDistance([D, C, A], pt(25, 58)).map((f) => f.name)).toEqual(['Alfa', 'Ceeta', 'Delta']);
  });
  it('asukohata järjestab nime järgi', () => {
    expect(sortFieldsByDistance([C, B, A], null).map((f) => f.name)).toEqual(['Alfa', 'Beeta', 'Ceeta']);
  });
});

describe('sortMachinesByDistance', () => {
  const m = (id: string, name: string, position?: [number, number]): QuickMachine => ({ id, name, position });
  const list = [m('1', 'Zetor'), m('2', 'Claas', [58.1, 25.1]), m('3', 'Fendt', [58.0, 25.0]), m('4', 'Arva')];
  it('teadaoleva asukohaga masinad kauguse järgi, ülejäänud nime järgi pärast', () => {
    expect(sortMachinesByDistance(list, pt(25.0, 58.001)).map((x) => x.name)).toEqual(['Fendt', 'Claas', 'Arva', 'Zetor']);
  });
  it('pildi asukohata kõik nime järgi', () => {
    expect(sortMachinesByDistance(list, null).map((x) => x.name)).toEqual(['Arva', 'Claas', 'Fendt', 'Zetor']);
  });
  it('kaugus meetrites; asukohata on lõpmatu', () => {
    expect(distanceToMachineM(m('x', 'x', [58, 25]), pt(25, 58))).toBe(0);
    expect(distanceToMachineM(m('x', 'x'), pt(25, 58))).toBe(Infinity);
  });
});

describe('decideMonitoring', () => {
  const T = '2026-11-29';
  it('tänane kanne olemas → kasuta seda', () => {
    expect(decideMonitoring([{ id: 'w1', status: 'IN_PROGRESS', entries: [{ id: 'e1', date: '2026-11-20' }, { id: 'e2', date: T }] }], T)).toEqual({ kind: 'useEntry', entryId: 'e2' });
  });
  it('lõpetamata töö ilma tänase kandeta → lisa kanne', () => {
    expect(decideMonitoring([{ id: 'w1', status: 'PLANNED', entries: [] }], T)).toEqual({ kind: 'addEntry', workId: 'w1' });
  });
  it('lõpetatud tööd ei avata: tänane kanne lõpetatud töös ei loe', () => {
    expect(decideMonitoring([{ id: 'w1', status: 'DONE', entries: [{ id: 'e1', date: T }] }], T)).toEqual({ kind: 'createWork' });
  });
  it('lõpetatud ja lõpetamata töö korraga → lõpetamata', () => {
    expect(decideMonitoring([{ id: 'w1', status: 'DONE', entries: [] }, { id: 'w2', status: 'IN_PROGRESS', entries: [] }], T)).toEqual({ kind: 'addEntry', workId: 'w2' });
  });
  it('töid pole → loo töö', () => {
    expect(decideMonitoring([], T)).toEqual({ kind: 'createWork' });
  });
});

describe('formatDistance', () => {
  it('meetrid ja kilomeetrid', () => {
    expect(formatDistance(119.6)).toBe('120 m');
    expect(formatDistance(1234)).toBe('1,2 km');
    expect(formatDistance(Infinity)).toBe('');
  });
});

describe('seasonFields', () => {
  it('võtab hooaja kirjega põllud, piirid hooaja või baaspiirid', () => {
    const g = square(25, 58);
    const out = seasonFields([
      { name: 'A', num: '1', geometry: g, history: [{ year: 2026, fieldSeasonId: 10 }, { year: 2025, fieldSeasonId: 9 }] },
      { name: 'B', geometry: g, history: [{ year: 2025, fieldSeasonId: 8 }] },
      { name: 'C', geometry: g, history: [{ year: 2026 }] },
      { name: 'D', history: [{ year: 2026, fieldSeasonId: 11, num: '4-1', geometry: square(26, 58) }] }
    ], 2026);
    expect(out.map((f) => f.fieldSeasonId)).toEqual([10, 11]);
    expect(out[0].geometry).toBe(g);
    expect(out[1].num).toBe('4-1');
  });
});
