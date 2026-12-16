import { describe, it, expect } from 'vitest';
import { mailSubject, renderMorningMail, buildMorningMail } from './morningMail';
import type { MorningSummary, WeatherDay, WeatherSelection, WorkRow } from '../../types/morning';

const day = (date: string, windows: { from: string; to: string }[] = [{ from: '07:00', to: '22:00' }], over: Partial<WeatherDay> = {}): WeatherDay => ({
  date, temp: { min: 2, max: 5 }, precipMm: { min: 0, max: 0 }, windMax: { min: 2, max: 3 }, gustMax: null,
  windows, nightWindows: null, noWindowReason: null, hours: [], ...over
});
const sel = (key: string, label: string, fieldNames: string[], days: WeatherDay[]): WeatherSelection => ({ key, label, fieldNames, days });
const work = (n: number, over: Partial<WorkRow> = {}): WorkRow => ({ workId: `w${n}`, year: 2026, fieldId: n, fieldName: `Põld ${n}`, workName: 'Kündmine', areaHa: 10, doneHa: 0, products: [], planFrom: null, planTo: null, daysLate: null, ...over });

const base = (): MorningSummary => ({
  asOf: '2026-12-15T04:00:00.000Z', today: '2026-12-15', range: { from: '2026-12-14', to: '2026-12-14' }, tenantName: 'Loisu Agro',
  warnings: { ok: true, data: { rows: [{ severity: 'error', code: 'STOCK_NEGATIVE', text: 'Karbamiid <b>: laojääk -3 t', link: null }], hidden: 0, redCount: 1 } },
  weather: { ok: true, data: { available: true, asOf: '2026-12-15T03:00:00Z', stale: false, nightOnlyProducts: [], skippedFields: 0, failedFields: 0, selections: [sel('58.15,25.90', 'Toosi', ['Toosi'], [day('2026-12-15')])] } },
  works: { ok: true, data: { today: [], late: [], olderLate: 0, inProgress: [] } },
  yesterday: { ok: true, data: { from: '2026-12-14', to: '2026-12-14', entries: [], trips: null, checks: [], hiddenChecks: 0 } }
});
const weatherOf = (s: MorningSummary) => { if (!s.weather.ok || !s.weather.data.available) throw new Error('x'); return s.weather.data; };
const U = { unsubscribeUrl: 'https://teris.ee/api/morning-summary/unsubscribe?t=abc' };

describe('mailSubject', () => {
  it('kuupäev pp.kk.aaaa ja ettevõte; punaste hoiatuste arv', () => {
    expect(mailSubject(base())).toBe('Teris — hommikune kokkuvõte 15.12.2026 (Loisu Agro) · 1 hoiatus');
    const s = base(); if (s.warnings.ok) s.warnings.data.redCount = 3;
    expect(mailSubject(s)).toContain('· 3 hoiatust');
    s.warnings = { ok: true, data: { rows: [], hidden: 0, redCount: 0 } };
    expect(mailSubject(s)).toBe('Teris — hommikune kokkuvõte 15.12.2026 (Loisu Agro)');
  });
});

describe('reavahetus ettevõtte nimes', () => {
  it('kiri koostatakse ja teema on ühel real', () => {
    const s = { ...base(), tenantName: 'Loisu\r\nAgro' };
    expect(mailSubject(s)).toContain('(Loisu Agro)');
    expect(() => buildMorningMail(s, { to: 'x@example.test', ...U })).not.toThrow();
  });
});

describe('renderMorningMail', () => {
  const r = renderMorningMail(base(), U);
  it('HTML on escape-itud, sisaldab akent ja linki Terisse; tekstiversioon olemas', () => {
    expect(r.html).toContain('Karbamiid &lt;b&gt;');
    expect(r.html).not.toContain('<b>:');
    expect(r.html).toContain('07:00–22:00');
    expect(r.html).toContain('/#summary');
    expect(r.html).toContain('unsubscribe?t=abc');
    expect(r.text).toContain('Karbamiid <b>: laojääk -3 t');
    expect(r.text).toContain('07:00–22:00');
  });
  it('jalus: allikas ja Loobu kokkuvõttest mõlemas osas', () => {
    expect(r.html).toContain('Met Norway (CC BY 4.0)');
    expect(r.html).toContain('Loobu kokkuvõttest');
    expect(r.text).toContain('Met Norway (CC BY 4.0)');
    expect(r.text).toContain('Loobu kokkuvõttest: https://teris.ee/api/morning-summary/unsubscribe?t=abc');
  });
  it('tolmeldajatele ohtliku vahendi hoiatus on mõlemas osas ja ainult siis, kui vahend on plaanis', () => {
    expect(r.text).not.toContain('päevased aknad ei sobi');
    const s = base(); weatherOf(s).nightOnlyProducts = ['Karate Zeon'];
    const x = renderMorningMail(s, U);
    for (const part of [x.html, x.text]) expect(part).toContain('ohtlik vahend: Karate Zeon. Selle jaoks päevased aknad ei sobi');
  });
  it('„Ava Terises“ iga ploki lõpus', () => {
    expect(r.html.match(/Ava Terises/g)!.length).toBe(4);
    expect(r.text.match(/Ava Terises/g)!.length).toBe(4);
  });
  it('ebaõnnestunud plokk näitab teadet, mitte tühja osa', () => {
    const s = base(); s.works = { ok: false, message: 'Seda osa ei õnnestunud koostada' };
    expect(renderMorningMail(s, U).html).toContain('Seda osa ei õnnestunud koostada');
  });
  it('hoiatusteta ei ole hoiatuste plokki', () => {
    const s = base(); s.warnings = { ok: true, data: { rows: [], hidden: 0, redCount: 0 } };
    const x = renderMorningMail(s, U);
    expect(x.html).not.toContain('Hoiatused');
    expect(x.text).not.toContain('HOIATUSED');
  });
  it('tühjad plokid annavad ühe rea; mitme päeva vahemik nimetatakse', () => {
    expect(r.text).toContain('Eile kandeid ega sõite polnud');
    expect(r.text).toContain('Täna plaanitud ega hilinenud töid pole');
    const s = base(); s.yesterday = { ok: true, data: { from: '2026-12-13', to: '2026-12-14', entries: [], trips: null, checks: [], hiddenChecks: 0 } };
    const x = renderMorningMail(s, U);
    expect(x.text).toContain('13.12.2026–14.12.2026 kandeid ega sõite polnud');
    expect(x.text).not.toContain('Eile kandeid');
  });
});

describe('ilmaplokk', () => {
  it('päeva rida: temperatuur, sademed, tuul ja puhangud', () => {
    const s = base();
    weatherOf(s).selections = [sel('a', 'Toosi', ['Toosi'], [day('2026-12-15', undefined, { temp: { min: -2, max: 5.5 }, precipMm: { min: 0, max: 1.2 }, windMax: { min: 2, max: 6 }, gustMax: { min: 5, max: 9 } })])];
    const t = renderMorningMail(s, U).text;
    expect(t).toContain('−2…5,5 °C');
    expect(t).toContain('sademed 0–1,2 mm');
    expect(t).toContain('tuul kuni 2–6 m/s');
    expect(t).toContain('puhangud kuni 5–9 m/s');
  });
  it('puhanguid ei näidata, kui pole teada', () => { expect(renderMorningMail(base(), U).text).not.toContain('puhangud'); });
  it('mitu valikut: esimene täis, teistest ainult erinevad aknad koos põldude nimedega', () => {
    const s = base();
    weatherOf(s).selections = [
      sel('all', 'Kõik põllud', ['A', 'B', 'C'], [day('2026-12-15')]),
      sel('c1', 'A', ['A'], [day('2026-12-15')]),
      sel('c2', 'B ja C', ['B', 'C'], [day('2026-12-15', [{ from: '09:00', to: '12:00' }])])
    ];
    const t = renderMorningMail(s, U).text;
    expect(t).toContain('Kõik põllud');
    expect(t).toContain('B, C: ');
    expect(t).toContain('09:00–12:00');
    expect(t).not.toMatch(/^- A: /m);
  });
  it('failedFields, skippedFields ja vananenud prognoos', () => {
    const s = base();
    Object.assign(weatherOf(s), { failedFields: 2, skippedFields: 1, stale: true, asOf: '2026-12-15T01:30:00Z' });
    const t = renderMorningMail(s, U).text;
    expect(t).toContain('2 põllu prognoos ei ole saadaval');
    expect(t).toContain('1 põllul puudub kuju');
    expect(t).toContain('Prognoos seisuga 03:30');
  });
  it('prognoosita ilmaplokk annab teate', () => {
    const s = base(); s.weather = { ok: true, data: { available: false, message: 'Ilmaprognoosi ei õnnestunud laadida' } };
    expect(renderMorningMail(s, U).text).toContain('Ilmaprognoosi ei õnnestunud laadida');
  });
});

describe('tööde ja eilse plokk', () => {
  it('tooted tööl; kuni 10 rida ja „… ja veel N“', () => {
    const s = base();
    s.works = { ok: true, data: { today: Array.from({ length: 12 }, (_, i) => work(i + 1, { products: i === 0 ? ['Roundup', 'Glyfos'] : [] })), late: [], olderLate: 0, inProgress: [] } };
    const t = renderMorningMail(s, U).text;
    expect(t).toContain('Põld 1 — Kündmine, 10,00 ha (Roundup, Glyfos)');
    expect(t).toContain('Põld 10 —');
    expect(t).not.toContain('Põld 11 —');
    expect(t).toContain('… ja veel 2');
  });
  it('eile: materjalid, sõidud km/h/põllul ha/kütus, kontrollid ja peidetud', () => {
    const s = base();
    s.yesterday = { ok: true, data: { from: '2026-12-14', to: '2026-12-14',
      entries: [{ workId: 'w', year: 2026, fieldId: 1, fieldName: 'Toosi', workName: 'Külv', areaHa: 12.5, materials: ['Nisu', 'Väetis'] }],
      trips: [{ vehicle: 'Claas', trips: 2, km: 40, hours: 5.5, fieldHa: 12, fuelL: 130 }, { vehicle: 'MTZ', trips: 1, km: 3, hours: 1, fieldHa: null, fuelL: null }],
      checks: [{ kind: 'TRIP_NO_ENTRY', text: 'Claas sõitis põllul', link: null }], hiddenChecks: 4 } };
    const t = renderMorningMail(s, U).text;
    expect(t).toContain('Toosi — Külv, 12,50 ha (Nisu, Väetis)');
    expect(t).toContain('Claas: 2 sõitu, 40,00 km, 5,50 h, põllul 12,00 ha, kütus 130,00 l');
    expect(t).toContain('MTZ: 1 sõit, 3,00 km, 1,00 h');
    expect(t).not.toContain('MTZ: 1 sõit, 3,00 km, 1,00 h,');
    expect(t).toContain('Kontrollida: Claas sõitis põllul');
    expect(t).toContain('… ja veel 4');
  });
});

describe('buildMorningMail', () => {
  it('multipart/alternative, List-Unsubscribe päised, teema kodeeritud', () => {
    const raw = buildMorningMail(base(), { to: 'a@example.test', unsubscribeUrl: 'https://teris.ee/u?t=abc' });
    expect(raw).toContain('multipart/alternative');
    expect(raw).toContain('List-Unsubscribe: <https://teris.ee/u?t=abc>');
    expect(raw).toContain('List-Unsubscribe-Post: List-Unsubscribe=One-Click');
    expect(raw).toContain('To: a@example.test');
    expect(raw).toContain('From: TERIS <');
    expect(raw).toMatch(/^Date: /m);
    expect(raw).toContain(`Subject: =?UTF-8?B?${Buffer.from('Teris — hommikune kokkuvõte 15.12.2026 (Loisu Agro) · 1 hoiatus').toString('base64')}?=`);
    expect(raw).not.toContain('\r');
  });
});
