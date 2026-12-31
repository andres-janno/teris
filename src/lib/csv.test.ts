import { describe, expect, it } from 'vitest';
import { csvCell, toCsv } from './csv';

describe('csv', () => {
  it('jutumärk, koma, reavahetus ja # jäävad välja sisse', () => {
    expect(csvCell('Põld "Suur", 5 #2')).toBe('"Põld ""Suur"", 5 #2"');
    expect(csvCell('üks\nkaks')).toBe('"üks\nkaks"');
  });
  it('arv on jutumärkideta, puuduv väärtus tühi, 0 on päris väärtus', () => {
    expect([12.5, 0, null, undefined, ''].map(csvCell)).toEqual(['12.5', '0', '', '', '']);
  });
  it('päis ja read', () => {
    expect(toCsv(['Nimi', 'Pindala (ha)'], [['A', 1], ['B', null]])).toBe('"Nimi","Pindala (ha)"\n"A",1\n"B",');
  });
});
