import { describe, expect, it } from 'vitest';
import { grainLoadDate, matchesGoods, parseGrainLoadRows } from './grainLoadParser';
import { KEVILI_ROWS } from './grainLoadFixture';

describe('Kevili koormate tabel', () => {
  it('loeb 20 koormat õigete kogukaaludega', () => {
    const loads = parseGrainLoadRows(KEVILI_ROWS);
    expect(loads).toHaveLength(20);
    expect(loads.reduce((s, l) => s + l.wetTonnes, 0)).toBeCloseTo(564.44, 6);
    expect(loads.reduce((s, l) => s + l.netTonnes, 0)).toBeCloseTo(536.613, 6);
    expect(loads[0]).toMatchObject({
      date: '2025-08-05', waybillNo: 'TST0001', terminal: 'Rõngu saakide terminal', vehicleNo: '123ABC', goods: '00NISU', goodsDetail: '03TOIDUNISU III',
      grossTonnes: 48.74, tareTonnes: 18.88, wetTonnes: 29.86, netTonnes: 27.561, moisturePct: 19, fromStore: false
    });
    expect(loads[0].quality).toMatchObject({ 'PROTEIIN (%)': 12.1, 'KLEEPVALK (NUMBER)': 24.1, 'TEMPERATUUR (°C)': 26.3, 'MAHUKAAL (KG/HL)': 78.8 });
    expect(Object.keys(loads[0].quality)).toHaveLength(12);
    expect(loads.at(-1)!.date).toBe('2025-08-21');
  });
  it('veergude järjekord ei loe, tühi rida jääb vahele', () => {
    const flip = KEVILI_ROWS.map((r) => [...r].reverse());
    expect(parseGrainLoadRows([...flip, KEVILI_ROWS[0].map(() => '')])).toEqual(parseGrainLoadRows(KEVILI_ROWS));
  });
  it('puuduv veerg ja vigane rida nimetatakse teates', () => {
    const i = KEVILI_ROWS[0].indexOf('Puhas kaal');
    expect(() => parseGrainLoadRows(KEVILI_ROWS.map((r) => r.filter((_, c) => c !== i)))).toThrow('puudub veerg: Puhas kaal');
    expect(() => parseGrainLoadRows([KEVILI_ROWS[0], KEVILI_ROWS[1].map((v, c) => (c === i ? '' : v))])).toThrow('Rida 2: märg või puhas kaal puudub');
    expect(() => parseGrainLoadRows([])).toThrow('puudub veerg');
  });
  it('kuupäev: Exceli arv ajavööndi nihkega või tekst', () => {
    expect(grainLoadDate('45874.083333333336')).toBe('2025-08-05');
    expect(grainLoadDate('45873.958333')).toBe('2025-08-05');
    expect(grainLoadDate('5.08.2025')).toBe('2025-08-05');
    expect(grainLoadDate('31.02.2025')).toBeNull();
    expect(grainLoadDate('')).toBeNull();
  });
  it('kaup sobib kultuuriga', () => {
    expect(matchesGoods('00NISU', 'Talinisu')).toBe(true);
    expect(matchesGoods('00NISU', 'Suvinisu')).toBe(true);
    expect(matchesGoods('01KAER', 'Kaer')).toBe(true);
    expect(matchesGoods('00NISU', 'Kaer')).toBe(false);
    expect(matchesGoods('00', 'Kaer')).toBe(false);
    expect(matchesGoods('06SÖÖDAODER', 'Talioder')).toBe(true);
    expect(matchesGoods('06SÖÖDAODER', 'Suvioder')).toBe(true);
    expect(matchesGoods('ÕLLEODER', 'Suvioder')).toBe(true);
    expect(matchesGoods('06SÖÖDAODER', 'Talinisu')).toBe(false);
    expect(matchesGoods('07RAPS', 'Taliraps')).toBe(true);
    expect(matchesGoods('11KAER', 'Kaer')).toBe(true);
    expect(matchesGoods('14UBA', 'Põlduba')).toBe(true);
  });
});
