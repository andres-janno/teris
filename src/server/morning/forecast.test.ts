import { describe, it, expect, beforeEach, afterAll, vi } from 'vitest';
import { readFileSync } from 'fs';
import { prisma } from '../db';
import { parseForecast, cellOf, cellKey, getForecast, resetForecastState, MET_USER_AGENT, type ForecastDeps } from './forecast';
import { fakeHours, seedTestCell, cleanupTestCell, TEST_CELL } from './morningTestData';

const sample = JSON.parse(readFileSync(new URL('./__fixtures__/metno-locationforecast.json', import.meta.url), 'utf8'));

describe('parseForecast (päris vastuse väljavõte)', () => {
  const hours = parseForecast(sample);
  it('ainult tunnised read: 6-tunnised read (ilma next_1_hours-ita) jäävad välja', () => {
    expect(hours).toHaveLength(5);
    expect(hours.map((h) => h.time)).not.toContain('2026-12-18T00:00:00.000Z');
  });
  it('väljad: temperatuur, niiskus, tuul, puhang, sademed, sademe tõenäosus', () => {
    expect(hours[0]).toEqual({ time: '2026-12-15T19:00:00.000Z', tempC: -2.5, humidityPct: 91.3, windMs: 4.3, gustMs: 8.8, precipMm: 1.2, precipProb: 100 });
    expect(hours[4]).toEqual({ time: '2026-12-17T23:00:00.000Z', tempC: 2.5, humidityPct: 100, windMs: 2.2, gustMs: 5.8, precipMm: 0, precipProb: 31 });
  });
  it('puuduv puhang ja tõenäosus → null; puuduv kohustuslik väli jätab rea välja; tühi vastus viskab', () => {
    const row = { time: '2026-06-10T07:00:00Z', data: { instant: { details: { air_temperature: 10, relative_humidity: 60, wind_speed: 3 } }, next_1_hours: { details: { precipitation_amount: 0 } } } };
    const bad = { time: '2026-06-10T08:00:00Z', data: { instant: { details: { air_temperature: 10 } }, next_1_hours: { details: { precipitation_amount: 0 } } } };
    const r = parseForecast({ properties: { timeseries: [row, bad] } });
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ gustMs: null, precipProb: null });
    expect(() => parseForecast({ properties: { timeseries: [bad] } })).toThrow();
    expect(() => parseForecast({})).toThrow();
  });
});

describe('ruudustik', () => {
  it('põld kuulub ruutu keskpunkti järgi, päring ruudu keskpunkti kohta', () => {
    expect(cellOf(58.14, 25.89)).toEqual({ lat: 58.15, lon: 25.9 });
    expect(cellOf(58.124, 25.874)).toEqual({ lat: 58.1, lon: 25.85 });
    expect(cellKey({ lat: 11, lon: 21 })).toBe('11.00,21.00');
  });
});

type Reply = { status: number; headers?: Record<string, string> } | Error;
function fakeFetch(replies: Reply[]) {
  const calls: { url: string; headers: Record<string, string> }[] = [];
  let i = 0;
  const fetch: ForecastDeps['fetch'] = async (url, init) => {
    calls.push({ url: String(url), headers: { ...((init?.headers as Record<string, string>) ?? {}) } });
    const r = replies[Math.min(i++, replies.length - 1)];
    if (r instanceof Error) throw r;
    return new Response(r.status === 304 ? null : JSON.stringify(sample), { status: r.status, headers: r.headers });
  };
  return { fetch, calls };
}

describe('getForecast (vahemälu, live platvormi tabel, võltsitud Met Norway)', () => {
  let now = new Date('2026-12-15T05:00:00Z');
  const deps = (f: ReturnType<typeof fakeFetch>): ForecastDeps => ({ now: () => now, fetch: f.fetch });
  const row = () => prisma.weatherForecastCell.findUnique({ where: { lat_lon: TEST_CELL } });
  beforeEach(async () => { resetForecastState(); await cleanupTestCell(); now = new Date('2026-12-15T05:00:00Z'); vi.restoreAllMocks(); });
  afterAll(cleanupTestCell);

  it('esimene päring salvestab, teine enne Expires-it ei päri; User-Agent on üldine rakenduse tunnus', async () => {
    const f = fakeFetch([{ status: 200, headers: { Expires: 'Tue, 15 Dec 2026 05:30:00 GMT', 'Last-Modified': 'Tue, 15 Dec 2026 04:55:00 GMT' } }]);
    const r1 = await getForecast(TEST_CELL, deps(f));
    expect(f.calls).toHaveLength(1);
    expect(f.calls[0].url).toBe('https://api.met.no/weatherapi/locationforecast/2.0/complete?lat=11.0000&lon=21.0000');
    expect(f.calls[0].headers['User-Agent']).toBe(MET_USER_AGENT);
    expect(MET_USER_AGENT).toBe('Teris/1.0 https://teris.ee');
    expect(f.calls[0].headers['If-Modified-Since']).toBeUndefined();
    expect(r1).toMatchObject({ stale: false });
    expect(r1.hours).toHaveLength(5);
    now = new Date('2026-12-15T05:10:00Z');
    await getForecast(TEST_CELL, deps(f));
    expect(f.calls).toHaveLength(1);
  });

  it('pärast Expires-it päring If-Modified-Since-ga; 304 uuendab expiresAt-i ja fetchedAt-i (andmed kinnitati värskeks)', async () => {
    const f = fakeFetch([
      { status: 200, headers: { Expires: 'Tue, 15 Dec 2026 05:30:00 GMT', 'Last-Modified': 'Tue, 15 Dec 2026 04:55:00 GMT' } },
      { status: 304, headers: { Expires: 'Tue, 15 Dec 2026 06:00:00 GMT' } }
    ]);
    await getForecast(TEST_CELL, deps(f));
    const first = await row();
    now = new Date('2026-12-15T05:31:00Z');
    const r2 = await getForecast(TEST_CELL, deps(f));
    expect(f.calls).toHaveLength(2);
    expect(f.calls[1].headers['If-Modified-Since']).toBe('Tue, 15 Dec 2026 04:55:00 GMT');
    const second = await row();
    expect(second!.expiresAt.toISOString()).toBe('2026-12-15T06:00:00.000Z');
    expect(first!.fetchedAt.toISOString()).toBe('2026-12-15T05:00:00.000Z');
    expect(second!.fetchedAt.toISOString()).toBe('2026-12-15T05:31:00.000Z');
    expect(second!.hours).toEqual(first!.hours);
    expect(r2).toMatchObject({ stale: false, fetchedAt: new Date('2026-12-15T05:31:00Z') });
    expect(r2.hours).toHaveLength(5);
  });

  it('viga: ≤ 12 h vana prognoos läheb edasi märkega „stale“, vanem mitte; viga logitakse tabelisse ja järgmine katse ootab 5 min', async () => {
    await seedTestCell(fakeHours('2026-12-15T00:00:00Z', 10), { fetchedAt: new Date('2026-12-15T03:00:00Z'), expiresAt: new Date('2026-12-15T04:00:00Z') });
    const f = fakeFetch([new Error('võrk maas')]);
    const r = await getForecast(TEST_CELL, deps(f));
    expect(r).toMatchObject({ stale: true });
    expect(r.hours).toHaveLength(10);
    expect((await row())!.error).toContain('võrk maas');
    await getForecast(TEST_CELL, deps(f));
    expect(f.calls).toHaveLength(1); // 5 min ooteaeg pärast viga
    await seedTestCell(fakeHours('2026-12-14T00:00:00Z', 10), { fetchedAt: new Date('2026-12-14T15:00:00Z'), expiresAt: new Date('2026-12-14T16:00:00Z') }); // 14 h vana
    const old = await getForecast(TEST_CELL, deps(fakeFetch([new Error('võrk maas')])));
    expect(old).toEqual({ hours: null, error: 'Ilmaprognoosi ei õnnestunud laadida' });
  });

  it.each([429, 403])('%i: 1 h paus kõigile päringutele, logi üks kord', async (status) => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    const f = fakeFetch([{ status }]);
    const r1 = await getForecast(TEST_CELL, deps(f));
    expect(r1.hours).toBeNull();
    now = new Date('2026-12-15T05:10:00Z');
    await getForecast(TEST_CELL, deps(f));
    await getForecast({ lat: 11.05, lon: 21 }, deps(f)); // teine ruut peatatud samuti
    expect(f.calls).toHaveLength(1);
    expect(err).toHaveBeenCalledTimes(1);
    now = new Date('2026-12-15T06:01:00Z');
    await getForecast(TEST_CELL, deps(f));
    expect(f.calls).toHaveLength(2);
    await prisma.weatherForecastCell.deleteMany({ where: { lat: 11.05, lon: 21 } });
  });

  it('203 (deprecated): andmed on kasutusel, hoiatus logis üks kord päevas', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const f = fakeFetch([{ status: 203 }]);
    const r = await getForecast(TEST_CELL, deps(f));
    expect(r.hours).toHaveLength(5);
    now = new Date('2026-12-15T05:40:00Z'); // vaikimisi 30 min aegumine möödas
    await getForecast(TEST_CELL, deps(f));
    expect(f.calls).toHaveLength(2);
    expect(warn).toHaveBeenCalledTimes(1);
  });
});
