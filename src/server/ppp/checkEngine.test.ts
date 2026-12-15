import { describe, it, expect } from 'vitest';
import { checkPlantProtection, type PppCheckContext, type PppCheckSelf, type PppProduct, type PppUse } from './checkEngine';
import type { PppCheckResult } from '../../types/ppp';

const use = (o: Partial<PppUse> = {}): PppUse => ({
  cropLabel: 'Kaer', eppoCode: 'AVESA', doseMin: 0.2, doseMax: 0.4, unit: 'l/ha', place: 'Avamaa',
  maxApplications: 2, minIntervalDays: 14, phiDays: 35, waterBufferM: null, pollinatorNightOnly: false, ...o
});
const product = (o: Partial<PppProduct> = {}): PppProduct => ({
  id: 'p1', regNo: '383', name: 'Comet Pro', activeInRegister: true, inactiveSince: null, authorizationEndsAt: '2027-09-15', uses: [use()], ...o
});
const ctx = (o: Partial<PppCheckContext> = {}): PppCheckContext => ({
  cropName: 'Kaer', cropLabels: ['Kaer'], history: [], harvest: { doneFrom: null, plannedFrom: null }, waterBuffer: null,
  registryAsOf: '2026-12-14T04:10:00.000Z', today: '2026-12-15', ...o
});
const self = (o: Partial<PppCheckSelf> = {}): PppCheckSelf => ({
  mode: 'entry', key: '~', workId: 'w0', date: '2026-06-10', dateTo: null, startTime: '09:00', endTime: '10:00',
  lines: [{ product: product(), ratePerHa: 0.3, unit: 'l' }], ...o
});
const codes = (r: PppCheckResult) => r.messages.map((m) => `${m.severity}:${m.code}`);
const withLine = (p: PppProduct, ratePerHa: number | null, unit = 'l') => ({ lines: [{ product: p, ratePerHa, unit }] });
const hist = (key: string, date: string, dateTo: string | null = null, regNos = ['383'], workId = `w${key}`) => ({ key, kind: (key.startsWith('w:') ? 'plan' : 'entry') as 'entry' | 'plan', workId, date, dateTo, regNos });

describe('puhas kontroll', () => {
  it('kõik korras: teateid pole', () => {
    const r = checkPlantProtection(self(), ctx());
    expect(r.messages).toEqual([]);
    expect(r.checkedProducts).toBe(1);
  });
  it('ilma materjaliridadeta pole midagi kontrollida', () => {
    expect(checkPlantProtection(self({ lines: [] }), ctx({ registryAsOf: null }))).toMatchObject({ messages: [], checkedProducts: 0 });
  });
});

describe('luba', () => {
  it('registrist väljas: punane alates inactiveSince kuupäevast, vanem kanne mitte', () => {
    const p = product({ activeInRegister: false, inactiveSince: '2026-03-01' });
    expect(codes(checkPlantProtection(self(withLine(p, 0.3)), ctx()))).toEqual(['error:LICENSE_INACTIVE']);
    expect(codes(checkPlantProtection(self({ date: '2026-02-28', ...withLine(p, 0.3) }), ctx()))).toEqual([]);
  });
  it('registrist väljas ilma kuupäevata: alati punane', () => {
    const p = product({ activeInRegister: false, inactiveSince: null });
    expect(codes(checkPlantProtection(self({ date: '2020-01-01', ...withLine(p, 0.3) }), ctx()))).toContain('error:LICENSE_INACTIVE');
  });
  it('müügiluba lõppenud: ajapikenduse ajal (18 kuud) kollane, pärast seda punane; lõpupäev ise on korras', () => {
    const p = product({ authorizationEndsAt: '2026-06-09' });
    const r = checkPlantProtection(self(withLine(p, 0.3)), ctx());
    expect(codes(r)).toEqual(['warning:LICENSE_EXPIRED']);
    expect(r.messages[0].message).toBe('Toote turulelaskmise luba lõppes 09.06.2026 — kasutamise ajapikendus võib kehtida, kontrolli PMA registrist');
    expect(codes(checkPlantProtection(self({ date: '2026-06-09', ...withLine(p, 0.3) }), ctx()))).toEqual(['warning:LICENSE_ENDING']);
    const old = product({ authorizationEndsAt: '2024-06-09' });
    expect(codes(checkPlantProtection(self({ date: '2025-12-09', ...withLine(old, 0.3) }), ctx()))).toEqual(['warning:LICENSE_EXPIRED']);
    expect(codes(checkPlantProtection(self({ date: '2025-12-10', ...withLine(old, 0.3) }), ctx()))).toEqual(['error:LICENSE_EXPIRED']);
  });
  it('loa lõpp ≤ 60 päeva: kollane; 61 päeva: teadet pole', () => {
    expect(codes(checkPlantProtection(self(withLine(product({ authorizationEndsAt: '2026-08-09' }), 0.3)), ctx()))).toEqual(['warning:LICENSE_ENDING']);
    expect(codes(checkPlantProtection(self(withLine(product({ authorizationEndsAt: '2026-08-10' }), 0.3)), ctx()))).toEqual([]);
  });
});

describe('kultuur', () => {
  it('kultuuril pole avamaa kasutusala: punane põhjendusega ja muid kultuurist sõltuvaid kontrolle ei tehta', () => {
    const r = checkPlantProtection(self(withLine(product({ uses: [use({ cropLabel: 'Hernes' })] }), 5)), ctx());
    expect(codes(r)).toEqual(['error:CROP_NOT_ALLOWED']);
    expect(r.messages[0].basis).toContain('Hernes');
  });
  it('kasvuhoone rida ei lähe arvesse', () => {
    expect(codes(checkPlantProtection(self(withLine(product({ uses: [use({ place: 'Kasvuhoone' })] }), 0.3)), ctx()))).toEqual(['error:CROP_NOT_ALLOWED']);
  });
  it('kultuur pole registriga seotud: üks kollane teade, luba kontrollitakse ikka', () => {
    const two = { lines: [{ product: product(), ratePerHa: 5, unit: 'l' }, { product: product({ id: 'p2', regNo: '9', authorizationEndsAt: '2024-01-01' }), ratePerHa: 5, unit: 'l' }] };
    const r = checkPlantProtection(self(two), ctx({ cropLabels: [] }));
    expect(codes(r)).toEqual(['error:LICENSE_EXPIRED', 'warning:CROP_UNLINKED']);
    expect(r.messages[1].productId).toBeNull();
  });
  it('hooajal kultuuri pole: kollane', () => {
    expect(codes(checkPlantProtection(self(), ctx({ cropName: null, cropLabels: null })))).toEqual(['warning:CROP_UNLINKED']);
  });
  it('kasutusalad puuduvad (toode registrist kadunud): kultuuri ei kontrollita', () => {
    const p = product({ activeInRegister: false, inactiveSince: '2026-01-01', uses: [] });
    expect(codes(checkPlantProtection(self(withLine(p, 0.3)), ctx()))).toEqual(['error:LICENSE_INACTIVE']);
  });
});

describe('kulunorm', () => {
  const run = (rate: number | null, unit: string, u: Partial<PppUse> = {}) => checkPlantProtection(self(withLine(product({ uses: [use(u)] }), rate, unit)), ctx());
  it('norm = max on korras, üle max punane põhjendusega', () => {
    expect(codes(run(0.4, 'l'))).toEqual([]);
    const r = run(0.41, 'l');
    expect(codes(r)).toEqual(['error:DOSE_ABOVE_MAX']);
    expect(r.messages[0].basis).toBe('Registri järgi Kaer: 0,2–0,4 l/ha');
  });
  it('alla min on kollane', () => expect(codes(run(0.1, 'l'))).toEqual(['warning:DOSE_BELOW_MIN']));
  it('ml ↔ l ja g ↔ kg teisendatakse', () => {
    expect(codes(run(300, 'ml'))).toEqual([]);
    expect(codes(run(500, 'ml'))).toEqual(['error:DOSE_ABOVE_MAX']);
    expect(codes(run(2400, 'g', { unit: 'kg/ha', doseMin: null, doseMax: 2.4 }))).toEqual([]);
    expect(codes(run(2500, 'g', { unit: 'kg/ha', doseMin: null, doseMax: 2.4 }))).toEqual(['error:DOSE_ABOVE_MAX']);
    expect(codes(run(0.3, 'l', { unit: 'ml/ha', doseMin: 100, doseMax: 400 }))).toEqual([]);
  });
  it('teisendamatu ühik (l vs kg/ha) on kollane', () => expect(codes(run(0.3, 'l', { unit: 'kg/ha' }))).toEqual(['warning:UNIT_INCOMPARABLE']));
  it('registri ühik pole /ha (l/t) → normi ei kontrollita; kogus puudub → samuti mitte', () => {
    expect(codes(run(50, 'l', { unit: 'l/t' }))).toEqual([]);
    expect(codes(run(null, 'l'))).toEqual([]);
  });
  it('mitu rida samale kultuurile: leebeim (suurim max)', () => {
    const p = product({ uses: [use({ doseMax: 0.4 }), use({ doseMax: 0.6 })] });
    expect(codes(checkPlantProtection(self(withLine(p, 0.5)), ctx()))).toEqual([]);
    const r = checkPlantProtection(self(withLine(p, 0.7)), ctx());
    expect(codes(r)).toEqual(['error:DOSE_ABOVE_MAX']);
    expect(r.messages[0].basis).toBe('Registri järgi Kaer: 0,2–0,6 l/ha');
  });
});

describe('töötluskorrad ja vahe', () => {
  it('järjekorranumber üle piiri → punane ainult sellel kandel', () => {
    const two = [hist('e:1', '2026-04-01'), hist('e:2', '2026-05-01')];
    expect(codes(checkPlantProtection(self(), ctx({ history: two })))).toEqual(['error:APPLICATIONS_EXCEEDED']);
    expect(codes(checkPlantProtection(self(), ctx({ history: [two[0]] })))).toEqual([]);
  });
  it('hilisemad kanded ja teise toote kanded ei lähe arvesse; sama päeva kanded järjestab võti', () => {
    const h = [hist('e:1', '2026-07-01'), hist('e:2', '2026-04-01', null, ['999']), hist('e:3', '2026-05-01')];
    expect(codes(checkPlantProtection(self(), ctx({ history: h })))).toEqual([]);
    const free = product({ uses: [use({ minIntervalDays: null })] });
    const sameDay = [hist('e:1', '2026-06-10'), hist('e:2', '2026-06-10')];
    expect(codes(checkPlantProtection(self({ key: 'e:3', ...withLine(free, 0.3) }), ctx({ history: sameDay })))).toEqual(['error:APPLICATIONS_EXCEEDED']);
    expect(codes(checkPlantProtection(self({ key: 'e:0', ...withLine(free, 0.3) }), ctx({ history: sameDay })))).toEqual([]);
  });
  it('vahe < minIntervalDays → punane; piisav vahe → korras', () => {
    expect(codes(checkPlantProtection(self(), ctx({ history: [hist('e:1', '2026-06-01')] })))).toEqual(['error:INTERVAL_TOO_SHORT']);
    expect(codes(checkPlantProtection(self(), ctx({ history: [hist('e:1', '2026-05-27')] })))).toEqual([]);
  });
  it('mitmepäevane eelmine kanne: vahe tema viimasest päevast; kattuv kanne on liiga lühike', () => {
    expect(codes(checkPlantProtection(self(), ctx({ history: [hist('e:1', '2026-05-20', '2026-06-05')] })))).toEqual(['error:INTERVAL_TOO_SHORT']);
    expect(codes(checkPlantProtection(self(), ctx({ history: [hist('e:1', '2026-06-08', '2026-06-12')] })))).toEqual(['error:INTERVAL_TOO_SHORT']);
  });
  it('piirangut pole (tühi väli) → ei kontrollita', () => {
    const p = product({ uses: [use({ maxApplications: null, minIntervalDays: null })] });
    expect(codes(checkPlantProtection(self(withLine(p, 0.3)), ctx({ history: [hist('e:1', '2026-06-09'), hist('e:2', '2026-06-09')] })))).toEqual([]);
  });
});

describe('ooteaeg', () => {
  const h = (o: Partial<PppCheckContext['harvest']>): Partial<PppCheckContext> => ({ harvest: { doneFrom: null, plannedFrom: null, ...o } });
  it('koristus enne kuupäev + ooteaeg → punane; täpselt ooteaja lõpus → korras', () => {
    expect(codes(checkPlantProtection(self(), ctx(h({ doneFrom: '2026-07-14' }))))).toEqual(['error:PHI_VIOLATED']);
    expect(codes(checkPlantProtection(self(), ctx(h({ doneFrom: '2026-07-15' }))))).toEqual([]);
  });
  it('mitmepäevane kanne: ooteaeg viimasest päevast', () => {
    expect(codes(checkPlantProtection(self({ dateTo: '2026-06-12' }), ctx(h({ doneFrom: '2026-07-15' }))))).toEqual(['error:PHI_VIOLATED']);
  });
  it('koristust pole, aga planeeritud ooteajal → kollane; kumbagi pole → teadet pole', () => {
    expect(codes(checkPlantProtection(self(), ctx(h({ plannedFrom: '2026-07-01' }))))).toEqual(['warning:PHI_HARVEST_PLANNED']);
    expect(codes(checkPlantProtection(self(), ctx(h({}))))).toEqual([]);
  });
  it('tehtud koristus läheb planeeritust ette; koristus enne pritsimist (kõrrepõld) ei loe', () => {
    expect(codes(checkPlantProtection(self(), ctx(h({ doneFrom: '2026-09-01', plannedFrom: '2026-07-01' }))))).toEqual([]);
    expect(codes(checkPlantProtection(self(), ctx(h({ doneFrom: '2026-06-01' }))))).toEqual([]);
  });
  it('ooteaeg puudub (null) → piirangut pole', () => {
    const p = product({ uses: [use({ phiDays: null })] });
    expect(codes(checkPlantProtection(self(withLine(p, 0.3)), ctx(h({ doneFrom: '2026-06-11' }))))).toEqual([]);
  });
});

describe('puhver ja kellaaeg', () => {
  const buf = product({ uses: [use({ waterBufferM: 10 })] });
  it('veekaitsevöönd või kraav ja registri puhver → kollane teade nimedega', () => {
    const r = checkPlantProtection(self(withLine(buf, 0.3)), ctx({ waterBuffer: { names: ['Vooru oja', 'kraav'] } }));
    expect(codes(r)).toEqual(['warning:WATER_BUFFER']);
    expect(r.messages[0].message).toBe('Jäta 10 m pritsimata puhver (Vooru oja / kraav)');
  });
  it('hooaeg arvutamata või puhvrit pole → teadet pole; plaanil puhvrit ei kontrollita', () => {
    expect(codes(checkPlantProtection(self(withLine(buf, 0.3)), ctx({ waterBuffer: null })))).toEqual([]);
    expect(codes(checkPlantProtection(self({ mode: 'plan', ...withLine(buf, 0.3) }), ctx({ waterBuffer: { names: ['kraav'] } })))).toEqual([]);
  });
  const night = product({ uses: [use({ pollinatorNightOnly: true })] });
  const at = (start: string | null, end: string | null, mode: 'entry' | 'plan' = 'entry') =>
    codes(checkPlantProtection(self({ mode, startTime: start, endTime: end, ...withLine(night, 0.3) }), ctx()));
  it('rangelt 05:00 ja 22:00 vahel on punane; 22:00 ja 05:00 on lubatud', () => {
    expect(at('14:00', '15:00')).toEqual(['error:POLLINATOR_TIME']);
    expect(at('22:00', '23:30')).toEqual([]);
    expect(at('23:00', '05:00')).toEqual([]);
    expect(at('23:00', '05:01')).toEqual(['error:POLLINATOR_TIME']);
    expect(at('21:59', '23:00')).toEqual(['error:POLLINATOR_TIME']);
    expect(at('22:00', '24:00')).toEqual([]);
  });
  it('ajavahemik: kattumine päevase aknaga on punane, vigane aeg = puudub', () => {
    expect(at('04:00', '23:00')).toEqual(['error:POLLINATOR_TIME']);
    expect(at('21:30', '23:00')).toEqual(['error:POLLINATOR_TIME']);
    expect(at('22:00', '05:00')).toEqual([]);
    expect(at('22:00', null)).toEqual([]);
    expect(at('abc', 'xx')).toEqual(['warning:POLLINATOR_TIME_MISSING']);
    expect(at('25:00', null)).toEqual(['warning:POLLINATOR_TIME_MISSING']);
  });
  it('kellaaeg puudub → kollane; üks aeg olemas ja korras → korras; plaanil ei kontrollita', () => {
    expect(at(null, null)).toEqual(['warning:POLLINATOR_TIME_MISSING']);
    expect(at('23:00', null)).toEqual([]);
    expect(at('14:00', '15:00', 'plan')).toEqual([]);
  });
  it('mitu rida: leebeim (üks rida ilma piiranguta → kontrolli pole)', () => {
    const mixed = product({ uses: [use({ pollinatorNightOnly: true }), use({ pollinatorNightOnly: false })] });
    expect(codes(checkPlantProtection(self({ startTime: '14:00', ...withLine(mixed, 0.3) }), ctx()))).toEqual([]);
  });
});

describe('ajalugu: tegemata plaanid ja töö enda kanded', () => {
  const free = (o: Partial<PppUse> = {}) => product({ uses: [use({ maxApplications: null, ...o })] });
  it('kandel ei loe tegemata plaan töötluseks ega vaheks', () => {
    const h = [hist('w:1', '2026-06-10')];
    expect(codes(checkPlantProtection(self({ date: '2026-06-12', ...withLine(free(), 0.3) }), ctx({ history: h })))).toEqual([]);
    const two = [hist('w:1', '2026-04-01'), hist('w:2', '2026-05-01')];
    expect(codes(checkPlantProtection(self(), ctx({ history: two })))).toEqual([]);
    expect(codes(checkPlantProtection(self({ date: '2026-06-12', ...withLine(free(), 0.3) }), ctx({ history: [hist('e:1', '2026-06-10')] })))).toEqual(['error:INTERVAL_TOO_SHORT']);
  });
  it('plaanil loeb teine plaan, aga mitte sama töö enda kanded', () => {
    const plan = (h: ReturnType<typeof hist>[]) => codes(checkPlantProtection(self({ mode: 'plan', key: 'w:9', workId: 'W9', date: '2026-06-12', ...withLine(free(), 0.3) }), ctx({ history: h })));
    expect(plan([hist('w:1', '2026-06-10')])).toEqual(['error:INTERVAL_TOO_SHORT']);
    expect(plan([hist('e:1', '2026-06-10', null, ['383'], 'W9')])).toEqual([]);
    expect(plan([hist('e:1', '2026-06-10', null, ['383'], 'W7')])).toEqual(['error:INTERVAL_TOO_SHORT']);
  });
});

describe('plaan, register ja järjestus', () => {
  it('plaan ilma kuupäevata: ainult kultuur ja norm', () => {
    const p = product({ authorizationEndsAt: '2020-01-01' });
    expect(codes(checkPlantProtection(self({ mode: 'plan', date: null, ...withLine(p, 0.5) }), ctx()))).toEqual(['error:DOSE_ABOVE_MAX']);
  });
  it('plaani kuupäev + teised plaanid loevad kordade hulka', () => {
    const h = [hist('w:1', '2026-04-01'), hist('e:2', '2026-05-01')];
    expect(codes(checkPlantProtection(self({ mode: 'plan', key: 'w:9', workId: 'W9' }), ctx({ history: h })))).toEqual(['error:APPLICATIONS_EXCEEDED']);
  });
  it('register vanem kui 14 päeva või laadimata → kollane', () => {
    expect(codes(checkPlantProtection(self(), ctx({ registryAsOf: '2026-11-30T04:00:00.000Z' })))).toEqual(['warning:REGISTRY_STALE']);
    expect(codes(checkPlantProtection(self(), ctx({ registryAsOf: '2026-12-01T04:00:00.000Z' })))).toEqual([]);
    expect(codes(checkPlantProtection(self(), ctx({ registryAsOf: null })))).toEqual(['warning:REGISTRY_STALE']);
  });
  it('punased enne kollaseid', () => {
    const p = product({ uses: [use({ waterBufferM: 10 })], authorizationEndsAt: '2026-06-20' });
    const r = checkPlantProtection(self(withLine(p, 0.5)), ctx({ waterBuffer: { names: ['kraav'] } }));
    expect(codes(r)).toEqual(['error:DOSE_ABOVE_MAX', 'warning:LICENSE_ENDING', 'warning:WATER_BUFFER']);
  });
});

describe('leebeim liit: null = piirangut pole', () => {
  const two = (a: Partial<PppUse>) => product({ uses: [use(a), use({ doseMax: 0.4, maxApplications: 2, minIntervalDays: 14, phiDays: 35 })] });
  it('doseMax null → normi ei kontrollita', () => {
    expect(codes(checkPlantProtection(self(withLine(two({ doseMax: null, doseMin: null }), 9)), ctx()))).toEqual([]);
  });
  it('maxApplications null → kordi ei piirata', () => {
    const h = [hist('e:1', '2026-04-01'), hist('e:2', '2026-05-01')];
    expect(codes(checkPlantProtection(self(withLine(two({ maxApplications: null }), 0.3)), ctx({ history: h })))).toEqual([]);
  });
  it('minIntervalDays null → vahet ei kontrollita', () => {
    expect(codes(checkPlantProtection(self(withLine(two({ minIntervalDays: null }), 0.3)), ctx({ history: [hist('e:1', '2026-06-09')] })))).toEqual([]);
  });
  it('phiDays null → ooteaega ei kontrollita', () => {
    expect(codes(checkPlantProtection(self(withLine(two({ phiDays: null }), 0.3)), ctx({ harvest: { doneFrom: '2026-06-11', plannedFrom: null } })))).toEqual([]);
  });
  it('waterBufferM ainult siis, kui igal real on', () => {
    const w = { waterBuffer: { names: ['kraav'] } };
    expect(codes(checkPlantProtection(self(withLine(two({ waterBufferM: 10 }), 0.3)), ctx(w)))).toEqual([]);
    const both = product({ uses: [use({ waterBufferM: 10 }), use({ waterBufferM: 5 })] });
    expect(checkPlantProtection(self(withLine(both, 0.3)), ctx(w)).messages[0].message).toBe('Jäta 5 m pritsimata puhver (kraav)');
  });
  it('mitmepäevane kanne: luba kontrollitakse alguskuupäeva järgi', () => {
    const p = product({ authorizationEndsAt: '2026-06-11' });
    expect(codes(checkPlantProtection(self({ dateTo: '2026-06-14', ...withLine(p, 0.3) }), ctx()))).toEqual(['warning:LICENSE_ENDING']);
  });
  it('ilma normita /ha rida: kulule piirangut pole, ühikute võrdlust ei tehta', () => {
    const noNorm = product({ uses: [use({ doseMin: null, doseMax: null, unit: 'kg/ha' })] });
    expect(codes(checkPlantProtection(self(withLine(noNorm, 0.3)), ctx()))).toEqual([]);
    const mixed = product({ uses: [use({ doseMin: null, doseMax: null }), use()] });
    expect(codes(checkPlantProtection(self(withLine(mixed, 9)), ctx()))).toEqual([]);
  });
  it('ooteaeg: üks rida 35 päeva + üks null, koristus 10 päeva pärast → punast pole', () => {
    const p = product({ uses: [use({ phiDays: 35 }), use({ phiDays: null })] });
    expect(codes(checkPlantProtection(self(withLine(p, 0.3)), ctx({ harvest: { doneFrom: '2026-06-20', plannedFrom: null } })))).toEqual([]);
  });
  it('vahe: üks rida 14 päeva + üks null, eelmine 5 päeva tagasi → punast pole', () => {
    const p = product({ uses: [use({ minIntervalDays: 14 }), use({ minIntervalDays: null })] });
    expect(codes(checkPlantProtection(self(withLine(p, 0.3)), ctx({ history: [hist('e:1', '2026-06-05')] })))).toEqual([]);
  });
});
