import { describe, it, expect } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { WeatherSection, hourRowKey } from './WeatherSection';
import type { WeatherBlock, WeatherDay } from '../../types/morning';

const r = (min: number, max = min) => ({ min, max });
const day: WeatherDay = {
  date: '2026-12-15', temp: r(8, 12), precipMm: r(0), windMax: r(3), gustMax: r(6),
  windows: [{ from: '07:00', to: '12:00' }], nightWindows: [{ from: '22:00', to: '04:00' }], noWindowReason: null,
  hours: [
    { time: '07:00', tempC: r(8), precipMm: r(0), windMs: r(2), gustMs: r(4), ok: true },
    { time: '13:00', tempC: r(10), precipMm: r(1.2), windMs: r(5), gustMs: null, ok: false }
  ]
};
const block = (over: Partial<Extract<WeatherBlock, { available: true }>> = {}): WeatherBlock => ({
  available: true, asOf: '2026-12-15T04:05:00Z', stale: false, nightOnlyProducts: [], skippedFields: 0, failedFields: 0,
  selections: [{ key: 'all', label: 'Kõik põllud', fieldNames: ['Põld A'], days: [day] }], ...over
});
const html = (b: WeatherBlock) => renderToStaticMarkup(createElement(WeatherSection, { block: b, today: '2026-12-15' }));

describe('WeatherSection', () => {
  it('sobivad tunnid on märgitud tekstiga, aknad ja öised aknad nähtaval, allikas olemas', () => {
    const h = html(block());
    expect(h).toContain('07:00–12:00');
    expect(h).toContain('sobib');
    expect(h).toContain('22:00–04:00');
    expect(h).toContain('Met Norway (CC BY 4.0)');
    expect(h).toContain('Prognoos 15.12.2026 06:05');
  });
  it('tolmeldajatele ohtliku vahendi korral hoiatab, et päevased aknad selle jaoks ei sobi; muidu hoiatust pole', () => {
    expect(html(block({ nightOnlyProducts: ['Karate Zeon'] }))).toContain('Plaanis on tolmeldajatele ohtlik vahend: Karate Zeon. Selle jaoks päevased aknad ei sobi');
    expect(html(block({ nightOnlyProducts: ['A', 'B'] }))).toContain('ohtlikud vahendid: A, B. Nende jaoks');
    expect(html(block())).not.toContain('päevased aknad ei sobi');
  });
  it('telefonil on päevadel kaardid, kus on kõik neli väärtust', () => {
    const h = html(block());
    const cards = h.slice(h.indexOf('data-testid="day-cards"'), h.indexOf('<table'));
    for (const label of ['Temperatuur, °C', 'Sademed, mm', 'Tuul, m/s', 'Puhangud, m/s']) expect(cards).toContain(label);
    expect(cards).toContain('8,0…12,0');
    expect(cards).toContain('07:00–12:00');
  });
  it('tunnitabelis on kõik tunnid ilma sisemise püstkeritamiseta', () => {
    const h = html(block());
    expect(h).not.toContain('max-h-[40vh]');
  });
  it('ebaõnnestunud ja vahele jäetud põllud, vananenud prognoos', () => {
    const h = html(block({ failedFields: 2, skippedFields: 3, stale: true }));
    expect(h).toContain('2 põllu prognoos ei ole saadaval');
    expect(h).toContain('3 põllul puudub kuju');
    expect(h).toContain('Prognoos on vananenud');
  });
  it('ploki viga näidatakse teatena', () => {
    expect(html({ available: false, message: 'Ilmaprognoos pole saadaval' })).toContain('Ilmaprognoos pole saadaval');
  });

  it('temperatuur, tuul ja puhangud on 1 komakohaga (4,4 m/s ei näi 4-na): päevatabel, päevakaardid ja tunnitabel', () => {
    const d: WeatherDay = { ...day, temp: r(8.25, 12.4), windMax: r(4.4), gustMax: r(7.6), hours: [{ time: '07:00', tempC: r(8.3), precipMm: r(0), windMs: r(4.4), gustMs: r(7.6), ok: false }] };
    const h = html(block({ selections: [{ key: 'all', label: 'Kõik põllud', fieldNames: ['Põld A'], days: [d] }] }));
    expect(h.split('4,4').length - 1).toBeGreaterThanOrEqual(3); // kaart, päevatabel, tunnitabel
    expect(h.split('7,6').length - 1).toBeGreaterThanOrEqual(3);
    expect(h).toContain('8,3…12,4');
    expect(h).not.toMatch(/>4</);
  });
  it('sobiv tund on ekraanilugejale telefonilaiuses kuuldav (sr-only „sobib“ linnukese kõrval)', () => {
    const h = html(block());
    expect(h).toContain('<span class="sr-only hidden max-[561px]:inline">sobib</span>'); // töölaual loeb ekraanilugeja ainult veerus „Pritsimiseks“
  });
  it('sügisese kellakeeramise päeva korduv 03:00 annab erineva rea võtme', () => {
    const times = ['02:00', '03:00', '03:00', '04:00'];
    expect(new Set(times.map((t, i) => hourRowKey(t, i))).size).toBe(4);
  });
});
