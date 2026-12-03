import { describe, it, expect } from 'vitest';
import { matchFields, type SeasonForMatch, type PriaFieldForMatch } from './fieldMatch';

const sq = (x: number, size = 0.01): GeoJSON.Polygon => ({ type: 'Polygon', coordinates: [[[x, 58], [x + size, 58], [x + size, 58 + size], [x, 58 + size], [x, 58]]] });
const season = (over: Partial<SeasonForMatch>): SeasonForMatch => ({ seasonId: 1, fieldCode: '64812345678', num: '1', geometry: sq(25), priaFieldId: null, priaLinkMode: null, ...over });
const pf = (over: Partial<PriaFieldForMatch>): PriaFieldForMatch => ({ id: 'p1', blockId: '64812345678', fieldNo: '1', geometry: sq(25), ...over });

describe('matchFields', () => {
  it('massiiv + number + kuju → automaatne seos', () => {
    expect(matchFields([season({})], [pf({})]).auto).toEqual([{ seasonId: 1, priaFieldId: 'p1' }]);
  });
  it('number kirjapildist sõltumatult', () => {
    expect(matchFields([season({ num: '2-Varisoo SP' })], [pf({ fieldNo: '2,VARISOO SP' })]).auto).toHaveLength(1);
  });
  it('kuju erinev (kattuvus < 90%) → ainult pakkumine', () => {
    const r = matchFields([season({})], [pf({ geometry: sq(25.003) })]);
    expect(r.auto).toEqual([]);
    expect(r.suggestions).toEqual([{ seasonId: 1, priaFieldId: 'p1', overlap: expect.closeTo(0.7, 2), sameNumber: true }]);
  });
  it('number erinev, kuju sama → pakkumine', () => {
    const r = matchFields([season({ num: '9' })], [pf({})]);
    expect([r.auto.length, r.suggestions[0]?.sameNumber]).toEqual([0, false]);
  });
  it('kinnitatud/käsitsi seost ei puututa; juba seotud PRIA põldu teisele ei pakuta', () => {
    const r = matchFields([season({ priaFieldId: 'p1', priaLinkMode: 'MANUAL' }), season({ seasonId: 2 })], [pf({})]);
    expect([r.auto, r.suggestions]).toEqual([[], []]);
  });
  it('üks PRIA põld seotakse ainult ühe hooajaga (suurim kattuvus)', () => {
    const r = matchFields([season({ seasonId: 1, geometry: sq(25.0005) }), season({ seasonId: 2 })], [pf({})]);
    expect(r.auto).toEqual([{ seasonId: 2, priaFieldId: 'p1' }]);
  });
});
