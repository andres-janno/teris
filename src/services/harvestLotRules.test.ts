import { describe, expect, it } from 'vitest';
import {
  computeBunkerTonnes, entryHarvestTonnes, lotCostShares, defaultLotName, lotServicePrice, taggedTonnes, splitLot, harvestedArea, yieldTHa, bunkerWeightDeviates, allocateBunkerWriteOff, externalShare, EXTERNAL_KEY
} from './harvestLotRules';

const e = (key: string, bunkers: number | null, manual = false, tonnes = 0) => ({ key, bunkers, manual, tonnes });

describe('computeBunkerTonnes', () => {
  it('(kaalutud − lukustatud tonnid) / lukustamata punkrid', () => {
    expect(computeBunkerTonnes(30, [e('a', 4), e('b', 6), e('c', 2, true, 5)])).toEqual({ ok: true, bunkerTonnes: 2.5 });
  });
  it('lukustamata punkriteta ja negatiivse tulemusega keelatakse', () => {
    expect(computeBunkerTonnes(30, [e('c', 2, true, 5)])).toEqual({ ok: false, error: 'Partiis pole punkritega kandeid, mille tonne arvutada' });
    expect(computeBunkerTonnes(4, [e('a', 4), e('c', null, true, 5)])).toEqual({ ok: false, error: 'Kaalutud kogus on väiksem kui käsitsi sisestatud tonnid' });
  });
});

describe('entryHarvestTonnes', () => {
  it('punkrid × punkri kaal; lahtises partiis või punkriteta 0', () => {
    expect(entryHarvestTonnes(4, 2.5)).toBe(10);
    expect(entryHarvestTonnes(4, null)).toBe(0);
    expect(entryHarvestTonnes(null, 2.5)).toBe(0);
  });
});

describe('lotCostShares', () => {
  it('suletud partii: lukustatud kanne tonnid / punkri kaal, sama võti liidetakse', () => {
    const s = lotCostShares(2.5, [e('f1', 4), e('f2', 6), e('f1', 2, true, 5)]);
    expect(s.get('f1')).toBeCloseTo(0.5, 9); // (4 + 5/2,5) / 12
    expect(s.get('f2')).toBeCloseTo(0.5, 9);
  });
  it('lahtine partii: lukustatud kanne oma punkritega; punkriteta tühi', () => {
    const s = lotCostShares(null, [e('f1', 1), e('f2', 3, true, 9)]);
    expect(s.get('f1')).toBeCloseTo(0.25, 9);
    expect(s.get('f2')).toBeCloseTo(0.75, 9);
    expect(lotCostShares(null, [e('f1', null, true, 5)]).size).toBe(0);
  });
});

describe('defaultLotName ja lotServicePrice', () => {
  it('võetud nime korral number juurde', () => {
    expect(defaultLotName('Talinisu', 2026, [])).toBe('Talinisu 2026');
    expect(defaultLotName('Talinisu', 2026, ['Talinisu 2026', 'Talinisu 2026 2'])).toBe('Talinisu 2026 3');
  });
  it('teenuse hind: artikli hind, puudumisel vaikimisi teenuse hind', () => {
    expect(lotServicePrice(12, 30)).toBe(12);
    expect(lotServicePrice(null, 30)).toBe(30);
    expect(lotServicePrice(null, null)).toBeNull();
  });
});

// --- Põld kaalumisel, saagikus, punkrite mahakandmine (2026-12-17) ---
const en = (key: string, bunkers: number | null, manual = false, tonnes = 0) => ({ key, bunkers, manual, tonnes });
const w = (tonnes: number, ...fields: [string, number | null][]) => ({ tonnes, fields: fields.map(([key, bunkers]) => ({ key, bunkers })) });
const none = new Set<string>();

describe('taggedTonnes', () => {
  it('ühe põllu koorem läheb tervikuna põllule, mitme põllu koorem punkrite järgi', () => {
    const t = taggedTonnes([w(28, ['A', 3], ['B', 1]), w(10, ['A', null]), w(5)]);
    expect(t.get('A')).toBe(31);
    expect(t.get('B')).toBe(7);
    expect(t.size).toBe(2);
  });
});

describe('splitLot', () => {
  const entries = [en('A', 12.5), en('B', 40), en('C', 28)];
  it('ilma märgeteta jagatakse kogu kaal kõigile punkritele', () => {
    const r = splitLot([w(536.6)], entries, none);
    expect(r.ok && r.bunkerTonnes).toBeCloseTo(6.665839, 6);
    expect(r.ok && yieldTHa(12.5 * r.bunkerTonnes, 20)).toBeCloseTo(4.17, 2);
  });
  it('kaalutud põld saab oma koormad, teised ülejäänu keskmise', () => {
    const r = splitLot([w(88, ['A', null]), w(448.6)], entries, new Set(['A']));
    expect(r.ok && r.fieldBunkerTonnes.get('A')).toBe(7.04);
    expect(r.ok && r.bunkerTonnes).toBeCloseTo(6.597059, 6);
    expect(yieldTHa(88, 20)).toBe(4.4);
  });
  it('märgitud, kuid mitte lõpuni kaalutud põld jääb keskmisse', () => {
    const r = splitLot([w(60, ['A', null]), w(476.6)], entries, none);
    expect(r.ok && r.bunkerTonnes).toBeCloseTo(6.665839, 6);
    expect(r.ok && r.fieldBunkerTonnes.size).toBe(0);
  });
  it('pool punkrit loeb poole kaaluga', () => {
    const r = splitLot([w(15)], [en('A', 0.5), en('B', 2)], none);
    expect(r.ok && r.bunkerTonnes).toBe(6);
    expect(r.ok && entryHarvestTonnes(0.5, r.bunkerTonnes)).toBe(3);
  });
  it('kaalutud põllu käsitsi kanne lahutatakse tema koormatest, teiste oma ühisest kaalust', () => {
    const r = splitLot([w(30, ['A', null]), w(45)], [en('A', 4), en('A', null, true, 10), en('B', 5), en('B', null, true, 5)], new Set(['A']));
    expect(r.ok && r.fieldBunkerTonnes.get('A')).toBe(5);
    expect(r.ok && r.bunkerTonnes).toBe(8);
  });
  it('kaalutud põllu käsitsi tonnid üle koormate kaalu on viga', () => {
    expect(splitLot([w(5, ['A', null]), w(45)], [en('A', 4), en('A', null, true, 10), en('B', 5)], new Set(['A'])).ok).toBe(false);
  });
  it('kõik põllud kaalutud: jääk põlluta on viga, jäägita keskmine on kogukaal punkrite kohta', () => {
    const all = new Set(['A', 'B']);
    const es = [en('A', 2), en('B', 3)];
    const bad = splitLot([w(10, ['A', null]), w(20, ['B', null]), w(4.5)], es, all);
    expect(bad).toEqual({ ok: false, error: 'Kõik põllud on kaalutud, aga 4,5 t on põlluta — märgi koormale põld või eemalda mõnelt põllult märge' });
    const ok = splitLot([w(10, ['A', null]), w(20, ['B', null])], es, all);
    expect(ok.ok && ok.bunkerTonnes).toBe(6);
  });
  it('kaalumisteta, punkriteta ja liiga väikese kaaluga partii on viga', () => {
    expect(splitLot([], [en('A', 2)], none)).toEqual({ ok: false, error: 'Partiil pole ühtegi kaalumist' });
    expect(splitLot([w(5)], [], none)).toEqual({ ok: false, error: 'Partiis pole punkritega kandeid, mille tonne arvutada' });
    expect(splitLot([w(5)], [en('A', 2), en('B', null, true, 8)], none).ok).toBe(false);
  });
});

describe('harvestedArea ja yieldTHa', () => {
  it('kannete pindalade summa, kuid mitte üle põllu pindala; puuduv pindala → põllu pindala', () => {
    expect(harvestedArea([6, 4], 20)).toBe(10);
    expect(harvestedArea([20, 20], 20)).toBe(20);
    expect(harvestedArea([6, null], 20)).toBe(20);
    expect(harvestedArea([], 20)).toBe(20);
  });
  it('pindalata või saagita põllul saagikust pole', () => {
    expect(yieldTHa(10, 0)).toBeNull();
    expect(yieldTHa(0, 10)).toBeNull();
    expect(yieldTHa(10, 3)).toBe(3.333);
  });
});

describe('bunkerWeightDeviates', () => {
  it('hoiatab üle 25% erinevuse korral', () => {
    expect(bunkerWeightDeviates(7.04, 6.6)).toBe(false);
    expect(bunkerWeightDeviates(8.5, 6.6)).toBe(true);
    expect(bunkerWeightDeviates(4.5, 6.6)).toBe(true);
    expect(bunkerWeightDeviates(5, 0)).toBe(false);
  });
});

describe('allocateBunkerWriteOff', () => {
  it('vedudeta kantakse punkrid maha põllu laost', () => {
    expect(allocateBunkerWriteOff([{ warehouseId: 'fA', qty: 4 }, { warehouseId: 'fB', qty: 2.5 }], [])).toEqual([{ warehouseId: 'fA', qty: 4 }, { warehouseId: 'fB', qty: 2.5 }]);
  });
  it('osaline vedu ja edasivedu: punkrid sealt, kuhu need jõudsid', () => {
    const r = allocateBunkerWriteOff([{ warehouseId: 'fA', qty: 4 }, { warehouseId: 'fA', qty: 2 }], [
      { fromId: 'fA', toId: 'dryer', qty: 5 }, { fromId: 'dryer', toId: 'kevili', qty: 3 }
    ]);
    expect(Object.fromEntries(r.map((x) => [x.warehouseId, x.qty]))).toEqual({ fA: 1, dryer: 2, kevili: 3 });
  });
  it('võõraste punkrite vedu ei võta rohkem kui partiil on', () => {
    expect(allocateBunkerWriteOff([{ warehouseId: 'fA', qty: 2 }], [{ fromId: 'fA', toId: 'x', qty: 10 }, { fromId: 'muu', toId: 'x', qty: 3 }])).toEqual([{ warehouseId: 'x', qty: 2 }]);
  });
});

describe('splitLot: ülejäänud põldudele kaalu ei jää', () => {
  it('annab vea, mitte nullsaagi', () => {
    const entries = [{ key: 'a', bunkers: 5, manual: false, tonnes: 0 }, { key: 'b', bunkers: 3, manual: false, tonnes: 0 }] as Parameters<typeof splitLot>[1];
    const r = splitLot([{ tonnes: 40, fields: [{ key: 'a', bunkers: null }] }], entries, new Set(['a']));
    expect(r.ok).toBe(false);
  });
});

describe('importimata põllud (externalShare)', () => {
  it('punkrid lähevad punkri kaalu arvutusse ja kulude jaotusse', () => {
    const entries = [e('a', 10), ...externalShare(10)];
    const r = splitLot([{ tonnes: 100, fields: [] }], entries, new Set());
    expect(r).toMatchObject({ ok: true, bunkerTonnes: 5 });
    const shares = lotCostShares(5, entries);
    expect(shares.get('a')).toBeCloseTo(0.5);
    expect(shares.get(EXTERNAL_KEY)).toBeCloseTo(0.5);
  });
  it('tühi või 0 ei lisa midagi', () => {
    expect(externalShare(null)).toEqual([]);
    expect(externalShare(0)).toEqual([]);
  });
});
