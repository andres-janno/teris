import { describe, it, expect } from 'vitest';
import { filterRows, sendCounts, selectedVisible, pruneSelection, PRIA_STATUS_META } from './priaStatus';
import type { PriaOverviewRow } from '../../types/pria';

const row = (key: string, status: PriaOverviewRow['status'], over: Partial<PriaOverviewRow> = {}): PriaOverviewRow =>
  ({ key, entryId: key, fieldWorkId: 'w', syncIds: [], seasonId: 1, fieldName: 'Kodu', workName: 'Künd', date: '2026-04-01', areaHa: 1, parts: 1, status, blockers: [], errors: [], sentAt: null, adjusted: false, ...over });

describe('priaStatus', () => {
  it('sildid eesti keeles', () => {
    expect(Object.values(PRIA_STATUS_META).map((m) => m.label)).toEqual(['Valmis saatma', 'Muutunud', 'Saadetud', 'Viga', 'Puudub andmeid', 'Kustutamisel', 'Välja jäetud']);
  });
  it('filter staatuse, põllu ja töö järgi', () => {
    const rows = [row('a', 'READY'), row('b', 'SENT', { fieldName: 'Mets' }), row('c', 'READY', { workName: 'Külv' })];
    expect(filterRows(rows, { status: 'READY', field: '', work: '' }).map((r) => r.key)).toEqual(['a', 'c']);
    expect(filterRows(rows, { status: '', field: 'Mets', work: '' }).map((r) => r.key)).toEqual(['b']);
    expect(filterRows(rows, { status: '', field: '', work: 'Külv' }).map((r) => r.key)).toEqual(['c']);
  });
  it('kinnituse loendurid: lisatakse / kirjutatakse üle / kustutatakse; takistused ja saadetud ei loe', () => {
    const rows = [row('a', 'READY', { parts: 2 }), row('b', 'CHANGED'), row('c', 'ERROR'), row('d', 'PENDING_DELETE'), row('e', 'BLOCKED'), row('f', 'SENT')];
    expect(sendCounts(rows, new Set(['a', 'b', 'c', 'd', 'e', 'f']))).toEqual({ add: 2, update: 2, remove: 1, total: 5 });
  });
  it('valitud ja nähtavad: peidetud valik ei lähe saatmisele', () => {
    const rows = [row('a', 'READY'), row('b', 'READY', { fieldName: 'Mets' }), row('c', 'SENT')];
    const sel = new Set(['a', 'b', 'c']);
    expect(selectedVisible(rows, { status: '', field: 'Mets', work: '' }, sel).map((r) => r.key)).toEqual(['b']);
    expect(selectedVisible(rows, { status: '', field: '', work: '' }, sel).map((r) => r.key)).toEqual(['a', 'b']);
  });
  it('valiku kärpimine nähtavatele ridadele', () => {
    const rows = [row('a', 'READY'), row('b', 'READY', { fieldName: 'Mets' })];
    expect([...pruneSelection(rows, { status: '', field: 'Mets', work: '' }, new Set(['a', 'b']))]).toEqual(['b']);
  });
});
