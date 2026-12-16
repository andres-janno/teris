import { describe, it, expect } from 'vitest';
import { fmtRange, fmtWindows, weatherAsOfLabel, linkTarget, dayLabel, yesterdayTitle, yesterdayEmptyText, WORKS_EMPTY_TEXT, WARNINGS_EMPTY_TEXT } from './morningFormat';

describe('morningFormat', () => {
  it('vahemik: üks väärtus kui min = max; komakoht eesti keeles', () => {
    expect(fmtRange({ min: 2, max: 5 })).toBe('2…5');
    expect(fmtRange({ min: 3, max: 3 })).toBe('3');
    expect(fmtRange({ min: 4.4, max: 4.4 }, 1)).toBe('4,4');
    expect(fmtRange({ min: 5, max: 5 }, 1)).toBe('5,0');
    expect(fmtRange({ min: 0.4, max: 1.25 }, 1)).toBe('0,4…1,3');
    expect(fmtRange({ min: -2.5, max: -1.8 }, 1)).toBe('−2,5…−1,8');
  });
  it('aknad', () => {
    expect(fmtWindows([{ from: '07:00', to: '12:00' }, { from: '15:00', to: '22:00' }])).toBe('07:00–12:00, 15:00–22:00');
    expect(fmtWindows([])).toBe('aken puudub');
  });
  it('prognoosi seis: pp.kk.aaaa HH:MM Tallinna ajas, vananenud märgitud', () => {
    expect(weatherAsOfLabel('2026-12-15T04:05:00Z', false)).toBe('Prognoos 15.12.2026 06:05');
    expect(weatherAsOfLabel('2026-12-15T04:05:00Z', true)).toBe('Prognoos 15.12.2026 06:05 (vananenud, uut ei õnnestunud laadida)');
  });
  it('päeva silt: täna, homme, muidu kuupäev', () => {
    expect(dayLabel('2026-12-15', '2026-12-15')).toBe('Täna');
    expect(dayLabel('2026-12-16', '2026-12-15')).toBe('Homme');
    expect(dayLabel('2026-12-31', '2026-12-30')).toBe('Homme');
    expect(dayLabel('2027-01-01', '2026-12-30')).toBe('01.01.2027');
  });
  it('lingi kaardistus', () => {
    expect(linkTarget({ kind: 'work', workId: 'w1', year: 2026 })).toEqual({ kind: 'work', workId: 'w1', year: 2026 });
    expect(linkTarget({ kind: 'field', fieldId: 7 })).toEqual({ kind: 'field', fieldId: 7 });
    expect(linkTarget({ kind: 'fleet' })).toEqual({ kind: 'view', view: 'fleet' });
    expect(linkTarget({ kind: 'stock', warehouseId: 'L1' })).toEqual({ kind: 'warehouse', warehouseId: 'L1' });
  });
  it('tühjade plokkide tekstid on samad mis e-kirjas', () => {
    expect(WARNINGS_EMPTY_TEXT).toBe('Hoiatusi pole');
    expect(WORKS_EMPTY_TEXT).toBe('Täna plaanitud ega hilinenud töid pole');
    expect(yesterdayTitle({ from: '2026-12-14', to: '2026-12-14' })).toBe('Eile tehtud');
    expect(yesterdayTitle({ from: '2026-12-13', to: '2026-12-14' })).toBe('Tehtud 13.12.2026–14.12.2026');
    expect(yesterdayEmptyText({ from: '2026-12-14', to: '2026-12-14' })).toBe('Eile kandeid ega sõite polnud');
    expect(yesterdayEmptyText({ from: '2026-12-13', to: '2026-12-14' })).toBe('13.12.2026–14.12.2026 kandeid ega sõite polnud');
  });
});
