import { describe, it, expect } from 'vitest';
import { addDays, weekdayOf, daysBetween, yesterdayRange, dayStartMs, dayEndMs, fmtDate, fmtNum } from './days';

describe('päevaaritmeetika', () => {
  it('addDays ja weekdayOf', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
    expect(weekdayOf('2026-12-15')).toBe(2); // teisipäev
    expect(weekdayOf('2026-12-13')).toBe(0); // pühapäev
    expect(daysBetween('2026-12-10', '2026-12-15')).toBe(5);
  });
  it('eilne vahemik: esmaspäeval koos reede, laupäeva ja pühapäevaga ainult siis, kui „ainult tööpäevadel“', () => {
    expect(yesterdayRange('2026-12-15', true)).toEqual({ from: '2026-12-14', to: '2026-12-14' });
    expect(yesterdayRange('2026-12-14', false)).toEqual({ from: '2026-12-13', to: '2026-12-13' });
    expect(yesterdayRange('2026-12-14', true)).toEqual({ from: '2026-12-11', to: '2026-12-13' }); // reede + la + pühap
  });
  it('esmaspäeval „ainult tööpäevadel“ hõlmab reede (laupäeval ja pühapäeval kirja ei saadeta)', () => {
    const r = yesterdayRange('2026-12-14', true);
    expect(weekdayOf(r.from)).toBe(5); // reede
    expect(weekdayOf(r.to)).toBe(0); // pühapäev
  });
  it('päeva algus ja lõpp Tallinna ajas suveaja vahetusel (23 ja 25 tundi)', () => {
    expect(dayStartMs('2026-03-29')).toBe(Date.parse('2026-03-28T22:00:00Z'));
    expect(dayEndMs('2026-03-29') - dayStartMs('2026-03-29')).toBe(23 * 3_600_000);
    expect(dayEndMs('2026-10-25') - dayStartMs('2026-10-25')).toBe(25 * 3_600_000);
    expect(dayStartMs('2026-12-15')).toBe(Date.parse('2026-12-14T22:00:00Z'));
  });
  it('vormindus', () => {
    expect(fmtDate('2026-12-05')).toBe('05.12.2026');
    expect(fmtNum(4)).toBe('4');
    expect(fmtNum(1.25)).toBe('1,3');
    expect(fmtNum(-3)).toBe('−3');
    expect(fmtNum(2.5, 2)).toBe('2,50');
  });
});
