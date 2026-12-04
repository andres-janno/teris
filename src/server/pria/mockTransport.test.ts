import { describe, it, expect } from 'vitest';
import { MockPriaTransport } from './mockTransport';
import { PriaUnavailableError } from './types';

const u = { country: 'EST', personalCode: '38001010000' };
const FIELD = '11111111-1111-4111-8111-111111111111';
const day = (s: string) => Date.parse(`${s}T00:00:00Z`);

function mock() {
  const m = new MockPriaTransport();
  m.representedList = [{ id: 7, nimi: 'Talu OÜ', registrikood: '12345678', isikukood: null, onVaatamiseOigus: true, onSisestamiseOigus: true, onEsitamineOigus: false, onTaielikVolitus: false }];
  m.fieldsByYear.set(2026, [{ aasta: 2026, andmevahetuseId: FIELD, geom: { type: 'Polygon', coordinates: [] }, massiivXyId: '64812345678', poldNr: '1', poldPindala: 10, pollukultuur: null }]);
  return m;
}
const act = (over: Record<string, unknown> = {}) => ({ poldAndmevahetuseId: FIELD, andmevahetuseId: crypto.randomUUID(), algus: day('2026-04-10'), lopp: day('2026-04-10') + 86_340_000, pindala: 10, tegevus: 'KULVAMINE', ...over });

describe('MockPriaTransport', () => {
  it('demo laeb põllud ka saatmisel (pärast taaskäivitust pole põlde veel toodud)', async () => {
    const m = new MockPriaTransport();
    m.onFirstFields = async (year) => [{ aasta: year, andmevahetuseId: FIELD, geom: { type: 'Polygon', coordinates: [] }, massiivXyId: '1', poldNr: '1', poldPindala: 10, pollukultuur: null }];
    const r = await m.saveActivities(u, 'POST', 7, 2026, [act()]);
    expect(r.vigasedTegevused).toEqual([]);
    expect(r.salvestatudTegevused).toHaveLength(1);
  });

  it('lisab, kirjutab üle ja kustutab', async () => {
    const m = mock();
    const a = act();
    expect((await m.saveActivities(u, 'POST', 7, 2026, [a])).salvestatudTegevused).toHaveLength(1);
    expect((await m.saveActivities(u, 'PUT', 7, 2026, [{ ...a, pindala: 5 }])).salvestatudTegevused?.[0].pindala).toBe(5);
    expect((await m.activities(u, 7, 2026, FIELD)).map((x) => x.pindala)).toEqual([5]);
    expect((await m.deleteActivities(u, 7, 2026, [a.andmevahetuseId])).kustutatudTegevused).toEqual([a.andmevahetuseId]);
    expect(await m.activities(u, 7, 2026)).toEqual([]);
  });

  it('rakendab juhendi kontrolle', async () => {
    const m = mock();
    const r = await m.saveActivities(u, 'POST', 7, 2026, [
      act({ algus: day('2025-06-30'), lopp: day('2025-06-30') }), // aknast väljas
      act({ pindala: 21 }), // > 2× põld
      act({ poldAndmevahetuseId: '22222222-2222-4222-8222-222222222222' }), // VIGA_014
      act({ andmevahetuseId: 'pole-uuid' }), // VIGA_007
      act({ tegevus: '' }) // VIGA_038
    ]);
    expect(r.salvestatudTegevused).toEqual([]);
    expect(r.vigasedTegevused!.map((v) => v.veateated![0].kood)).toEqual(['VIGA_009', 'VIGA_013', 'VIGA_014', 'VIGA_007', 'VIGA_038']);
    const put = await m.saveActivities(u, 'PUT', 7, 2026, [act()]);
    expect(put.vigasedTegevused![0].veateated![0].kood).toBe('VIGA_018');
  });

  it('suletud teenus ja kadunud vastus', async () => {
    const m = mock();
    m.closed = true;
    await expect(m.fields(u, 7, 2026)).rejects.toBeInstanceOf(PriaUnavailableError);
    m.closed = false;
    m.dropNextResponse = true;
    const a = act();
    await expect(m.saveActivities(u, 'POST', 7, 2026, [a])).rejects.toBeInstanceOf(PriaUnavailableError);
    expect((await m.activities(u, 7, 2026)).map((x) => x.andmevahetuseId)).toEqual([a.andmevahetuseId]); // PRIA lõi siiski
  });

  it('POST olemasoleva ID-ga loob duplikaadi (halvim juhtum, mida sync peab vältima)', async () => {
    const m = mock();
    const a = act();
    await m.saveActivities(u, 'POST', 7, 2026, [a]);
    await m.saveActivities(u, 'POST', 7, 2026, [a]);
    expect(await m.activities(u, 7, 2026)).toHaveLength(2);
  });

  it('lükkab tagasi üle 1500 märgi märkused', async () => {
    const m = mock();
    const r = await m.saveActivities(u, 'POST', 7, 2026, [act({ markused: 'x'.repeat(1501) }), act({ markused: 'x'.repeat(1500) })]);
    expect(r.vigasedTegevused!.map((v) => v.veateated![0].kood)).toEqual(['VIGA_039']);
    expect(r.salvestatudTegevused).toHaveLength(1);
  });
});
