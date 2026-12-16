import { describe, it, expect } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { WeatherSection } from './WeatherSection';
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
  available: true, asOf: '2026-12-15T04:05:00Z', stale: false, skippedFields: 0, failedFields: 0,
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
  it('telefonil on päevadel kaardid, kus on kõik neli väärtust', () => {
    const h = html(block());
    const cards = h.slice(h.indexOf('data-testid="day-cards"'), h.indexOf('<table'));
    for (const label of ['Temperatuur, °C', 'Sademed, mm', 'Tuul, m/s', 'Puhangud, m/s']) expect(cards).toContain(label);
    expect(cards).toContain('8…12');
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
});
