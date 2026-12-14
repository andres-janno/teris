import { describe, it, expect } from 'vitest';
import { buildActivity, type BuildInput, type BuildLine } from './buildActivity';
import { buildClassifierIndex } from './classifiers';
import { CLASSIFIER_SEED } from './classifierSeed';

const cls = buildClassifierIndex([
  ...Object.entries(CLASSIFIER_SEED).flatMap(([group, items]) => items.map((i) => ({ group, ...i }))),
  { group: 'SAAGI_TYYP', code: 'TERAD', name: 'Terad' },
  { group: 'SERTIFIKAAT', code: 'C1', name: 'C1' },
  { group: 'SERTIFIKAAT', code: 'C2', name: 'C2' },
  { group: 'KASVUFAAS', code: 'BBCH_31', name: 'BBCH 31' },
  { group: 'SEIRE_UMBROHUD', code: 'RUKKILILL', name: 'Rukkilill' }
]);
const FIELD = '11111111-1111-4111-8111-111111111111';

const base = (over: Partial<BuildInput> = {}): BuildInput => ({
  entry: { id: 'e1', date: new Date('2026-04-10T00:00:00Z'), dateTo: null, areaHa: null, notes: null, method: null,
    priaGrowthStage: null, priaHighPhosphorus: null, priaPhosphorusContent: null, priaSoilSampleYear: null, workerName: null },
  activityName: 'Kündmine',
  season: { year: 2026, areaHa: 10 },
  priaField: { exchangeId: FIELD, areaHa: 10 },
  tenantName: 'Talu OÜ',
  lines: [],
  ...over
});
const line = (over: Partial<BuildLine> = {}): BuildLine => ({
  kind: 'MATERIAL', articleId: 'a1', label: 'Toode', quantity: 20, unit: 'l', ratePerHa: 2, priaRegister: null, priaKind: null, priaSpec: null,
  nKgHa: null, pKgHa: null, kKgHa: null, priaSeedCertificate: null, priaTreated: null, priaResown: null, priaCatchCrop: null, priaUndersown: null,
  article: { name: 'Toode', offRegister: false, plantProtectionRegNo: null, fertilizerRegNo: null, priaRegister: null, priaSpec: null, variety: null }, ...over
});
const parts = (r: ReturnType<typeof buildActivity>) => { if (!('parts' in r)) throw new Error(JSON.stringify(r.blockers)); return r.parts; };
const blockers = (r: ReturnType<typeof buildActivity>) => ('blockers' in r ? r.blockers.map((b) => b.message) : []);

describe('buildActivity — üldine', () => {
  it('lisaomadusteta tegevus: kood, aeg Tallinna päeva piiridena, pindala hooajast', () => {
    const [p] = parts(buildActivity(base({ entry: { ...base().entry, notes: 'märkus' } }), cls));
    expect(p).toEqual({ poldAndmevahetuseId: FIELD, tegevus: 'KUNDMINE', pindala: 10, algus: Date.parse('2026-04-09T21:00:00Z'), lopp: Date.parse('2026-04-10T20:59:00Z'), markused: 'märkus' });
  });
  it('kande pindala ja vahemik', () => {
    const [p] = parts(buildActivity(base({ entry: { ...base().entry, areaHa: 4.5, dateTo: new Date('2026-04-12T00:00:00Z') } }), cls));
    expect([p.pindala, new Date(p.lopp).toISOString()]).toEqual([4.5, '2026-04-12T20:59:00.000Z']);
  });
  it('takistused: põld sidumata, tundmatu tegevus, aknast väljas, pindala > 2×', () => {
    expect(blockers(buildActivity(base({ priaField: null }), cls))).toEqual(['Põld pole PRIA põlluga seotud']);
    expect(blockers(buildActivity(base({ activityName: 'Tundmatu tegevus' }), cls))).toEqual(['PRIA tegevuse kood puudub: „Tundmatu tegevus“ (PRIA klassifikaator laadimata)']);
    expect(blockers(buildActivity(base({ entry: { ...base().entry, date: new Date('2025-06-30T00:00:00Z') } }), cls))).toEqual(['Kuupäev 30.06.2025 jääb väljapoole PRIA hooaja 2026 vahemikku 01.07.2025–09.02.2027']);
    expect(blockers(buildActivity(base({ entry: { ...base().entry, areaHa: 21 } }), cls))).toEqual(['Pindala 21 ha on üle kahe korra suurem kui PRIA põld (10 ha)']);
  });
  it('topeltkanne on takistus koos jääva kande lisamise kuupäevaga (Tallinna päev)', () => {
    const r = buildActivity(base({ entry: { ...base().entry, duplicateOf: { entryId: 'e0', createdAt: new Date('2026-10-21T22:30:00Z') } } }), cls);
    expect(blockers(r)).toEqual(['Topeltkanne: samal põllul ja päeval on juba sama töö sama pindala ja kogustega (lisatud 22.10.2026). Kustuta üleliigne kanne; kui need on kaks eri tööd, märgi kannetele kellaajad']);
  });
  it('märkused lühendatakse 1500 märgini', () => {
    const [p] = parts(buildActivity(base({ entry: { ...base().entry, notes: 'x'.repeat(1600) } }), cls));
    expect(p.markused).toHaveLength(1500);
  });
});

describe('buildActivity — taimekaitse', () => {
  const tkv = (over: Partial<BuildInput> = {}) => base({ activityName: 'Taimekaitsevahendi kasutamine', entry: { ...base().entry, workerName: 'Jaan Tamm', priaGrowthStage: 'BBCH_31' }, ...over });
  it('registritoode: TKV_REGISTRIST + klfId, ühikud, teostaja', () => {
    const [p] = parts(buildActivity(tkv({ lines: [line({ article: { ...line().article!, plantProtectionRegNo: '792' } })] }), cls));
    expect(p.lisaomadused).toEqual({ taimekaitsevahendiKasutamine: { kasvufaas: 'BBCH_31', teostaja: 'Jaan Tamm', materjalid: [
      { materjal: 'TKV_REGISTRIST', klfId: '792', tooteNimi: 'Toode', kogus: 2, kogusKokku: 20, yhik: 'LIITER_HA', yhikKokku: 'LIITER' }] } });
  });
  it('registriväline → TKV_MUU vaba nimega; teostajata → ettevõtte nimi', () => {
    const r = buildActivity(tkv({ entry: { ...tkv().entry, workerName: null }, lines: [line({ label: 'Kodune segu', article: { ...line().article!, name: 'Kodune segu', offRegister: true } })] }), cls);
    const m = (parts(r)[0].lisaomadused!.taimekaitsevahendiKasutamine! as any);
    expect([m.teostaja, m.materjalid[0].materjal, m.materjalid[0].tooteNimi, m.materjalid[0].klfId]).toEqual(['Talu OÜ', 'TKV_MUU', 'Kodune segu', undefined]);
  });
  it('takistused: registrinumber puudub; kasvufaas alates 2027; ühik ei sobi', () => {
    expect(blockers(buildActivity(tkv({ lines: [line()] }), cls))).toEqual(['Toode: puudub PRIA registrinumber (või märgi registriväliseks)']);
    expect(blockers(buildActivity(tkv({ season: { year: 2027, areaHa: 10 }, entry: { ...tkv().entry, date: new Date('2027-05-01T00:00:00Z'), priaGrowthStage: null },
      lines: [line({ article: { ...line().article!, plantProtectionRegNo: '792' } })] }), cls))).toEqual(['Kasvufaas puudub (kohustuslik alates hooajast 2027)']);
    expect(blockers(buildActivity(tkv({ lines: [line({ unit: 't', article: { ...line().article!, plantProtectionRegNo: '792' } })] }), cls))).toEqual(['Toode: ühik „t“ ei sobi PRIA-sse (lubatud g, kg, l, ml)']);
    const [ml] = parts(buildActivity(tkv({ lines: [line({ unit: 'ml', ratePerHa: 80, quantity: 800, article: { ...line().article!, plantProtectionRegNo: '203' } })] }), cls));
    expect((ml.lisaomadused!.taimekaitsevahendiKasutamine as any).materjalid[0]).toMatchObject({ kogus: 80, kogusKokku: 800, yhik: 'MILLILIITER_HA', yhikKokku: 'MILLILIITER' });
  });
  it('kogus ha kohta arvutatakse, kui ratePerHa puudub', () => {
    const [p] = parts(buildActivity(tkv({ entry: { ...tkv().entry, areaHa: 8 }, lines: [line({ ratePerHa: null, quantity: 20, article: { ...line().article!, plantProtectionRegNo: '792' } })] }), cls));
    expect((p.lisaomadused!.taimekaitsevahendiKasutamine! as any).materjalid[0].kogus).toBe(2.5);
  });
});

describe('buildActivity + räsi', () => {
  it('artikli registrinumbri muutus muudab räsi; kandeväline (finantsi) muutus ei puutu sisendisse', async () => {
    const { activityHash } = await import('./hash');
    const mk = (regNo: string) => parts(buildActivity(base({ activityName: 'Taimekaitsevahendi kasutamine', entry: { ...base().entry, priaGrowthStage: 'BBCH_31' },
      lines: [line({ article: { ...line().article!, plantProtectionRegNo: regNo } })] }), cls))[0];
    expect(activityHash(mk('792'))).toBe(activityHash(mk('792')));
    expect(activityHash(mk('793'))).not.toBe(activityHash(mk('792')));
  });
});

describe('buildActivity — väetamine ja lupjamine', () => {
  const fert = (over: Partial<BuildInput> = {}) => base({ activityName: 'Väetamine', entry: { ...base().entry, method: 'Pindlaotamine', priaHighPhosphorus: false }, ...over });
  it('kaks väetist → kaks osa, igaühes üks materjal ja oma N/P/K', () => {
    const r = buildActivity(fert({ lines: [
      line({ label: 'AN', unit: 'kg', ratePerHa: 200, quantity: 2000, nKgHa: 68, priaRegister: 'VAETIS_REGISTRIST', article: { ...line().article!, name: 'AN', fertilizerRegNo: '16' } }),
      line({ articleId: 'a2', label: 'Läga', unit: 't', ratePerHa: 30, quantity: 300, priaRegister: 'VEDELSONNIK', article: { ...line().article!, name: 'Läga' } })
    ] }), cls);
    const ps = parts(r);
    expect(ps).toHaveLength(2);
    expect(ps[0].lisaomadused).toEqual({ vaetamine: { vaetamisviis: 'PINDLAOTAMINE', suurFosforiKogus: false,
      ained: [{ aine: 'N', osakaal: 34, yhikOsakaal: 'PROTSENT', kogus: 68, kogusKokku: 680, yhik: 'KG', yhikKokku: 'KG' }],
      materjalid: [{ materjal: 'VAETIS_REGISTRIST', klfId: '16', tooteNimi: 'AN', kogus: 200, kogusKokku: 2000, yhik: 'KG_HA', yhikKokku: 'KG' }] } });
    expect((ps[1].lisaomadused!.vaetamine! as any).materjalid[0]).toEqual({ materjal: 'VEDELSONNIK', tooteNimi: 'Läga', kogus: 30, kogusKokku: 300, yhik: 'TONN_HA', yhikKokku: 'TONN' });
  });
  it('aine osakaal artiklilt; aine kogus = toote kogus × osakaal (PRIA kontroll)', () => {
    const r = buildActivity(fert({ lines: [line({ label: 'AN', unit: 't', ratePerHa: 0.2, quantity: 2, nKgHa: 68, priaRegister: 'VAETIS_REGISTRIST',
      article: { ...line().article!, name: 'AN', fertilizerRegNo: '16', nPct: 34.4, pPct: null, kPct: 0 } })] }), cls);
    expect((parts(r)[0].lisaomadused!.vaetamine as any).ained).toEqual([{ aine: 'N', osakaal: 34.4, yhikOsakaal: 'PROTSENT', kogus: 68.8, kogusKokku: 688, yhik: 'KG', yhikKokku: 'KG' }]);
  });
  it('takistused: väetamisviis, suur fosfori kogus ja sellega seotud väljad', () => {
    const l = [line({ unit: 'kg', priaRegister: 'Tahesõnnik sh töödeldult' })];
    expect(blockers(buildActivity(fert({ entry: { ...fert().entry, method: null, priaHighPhosphorus: null }, lines: l }), cls)))
      .toEqual(['Väetamisviis puudub', 'Märgi, kas kasutati suure fosfori kogusega tooteid']);
    expect(blockers(buildActivity(fert({ entry: { ...fert().entry, priaHighPhosphorus: true }, lines: l }), cls)))
      .toEqual(['Suure fosfori koguse korral on vaja mulla fosforisisaldust ja mullaproovi aastat']);
  });
  it('lupjamine: kg teisendatakse tonnideks, materjal LUBIVAETIS registrist', () => {
    const [p] = parts(buildActivity(base({ activityName: 'Lupjamine', lines: [line({ unit: 'kg', ratePerHa: 3000, quantity: 30000, priaRegister: 'Lubiväetis registrist', article: { ...line().article!, name: 'Dolokivi', fertilizerRegNo: '2001' } })] }), cls));
    expect(p.lisaomadused).toEqual({ lupjamine: { materjalid: [{ materjal: 'LUBIVAETIS', klfId: '2001', tooteNimi: 'Dolokivi', kogus: 3, kogusKokku: 30, yhik: 'TONN_HA', yhikKokku: 'TONN' }] } });
  });
  it('materjalideta väetamine on takistus', () => {
    expect(blockers(buildActivity(fert(), cls))).toEqual(['Kandel pole ühtegi materjali']);
  });
});

describe('buildActivity — külv, koristus, seire, mullaproov', () => {
  it('külv: sordiregistri sort, sertifikaat, täisarvuline kogus', () => {
    const [p] = parts(buildActivity(base({ activityName: 'Külvamine/istutamine', lines: [line({ unit: 'kg', ratePerHa: 180.4, quantity: 1804, priaRegister: 'Eesti sordiregister', priaSeedCertificate: 'C1', priaTreated: true,
      article: { ...line().article!, name: 'Rukis Sangaste', variety: { name: 'Sangaste', srid: 412 } } })] }), cls));
    expect(p.lisaomadused).toEqual({ kulvamine: { sordid: [{ sordiRegister: 'SORT_EST', klfSortId: 412, sordiNimi: 'Sangaste', seemneSertifikaat: 'C1',
      puhis: true, umberkulv: false, allakulv: false, vahekultuur: false, kogus: 180, kogusKokku: 1804, yhik: 'KG_HA', yhikKokku: 'KG' }] } });
  });
  it('külv: ümberkülv ja sertifikaadita sort on takistused', () => {
    expect(blockers(buildActivity(base({ activityName: 'Külvamine/istutamine', lines: [line({ unit: 'kg', priaRegister: 'Muu', priaResown: true })] }), cls)))
      .toEqual(['Toode: seemne sertifikaat puudub', 'Toode: ümberkülvi põhjus (seire) tuleb PRIA-s märkida käsitsi']);
  });
  it('saagikoristus', () => {
    const [p] = parts(buildActivity(base({ activityName: 'Saagikoristus', lines: [line({ kind: 'HARVEST', label: 'Saak', unit: 't', ratePerHa: null, quantity: 55, priaRegister: 'Põhikultuur', priaKind: 'Terad', article: null })] }), cls));
    expect(p.lisaomadused).toEqual({ saagikoristus: { kultuuriTyyp: 'POHIKULTUUR', saagiTyyp: 'TERAD', kogus: 5.5, kogusKokku: 55, yhik: 'TONN_HA', yhikKokku: 'TONN' } });
  });
  it('seire: umbrohu leid', () => {
    const [p] = parts(buildActivity(base({ activityName: 'Seire', lines: [line({ kind: 'OBSERVATION', label: 'Rukkilill', unit: 'taime/m2', quantity: 12, priaRegister: 'Umbrohud', article: null })] }), cls));
    expect(p.lisaomadused).toEqual({ seire: { tulemid: [{ seireLiik: 'UMBROHUD', umbroht: 'RUKKILILL', esinemine: 12, yhik: 'TAIME_RUUT_MEETER' }] } });
  });
  it('mullaproovi võtmine: labor kande viisist', () => {
    const cls2 = buildClassifierIndex([{ group: 'TEGEVUS', code: 'MULLAPROOVI_VOTMINE', name: 'Mullaproovi võtmine' }, ...CLASSIFIER_SEED.LABOR.map((i) => ({ group: 'LABOR', ...i }))]);
    const [p] = parts(buildActivity(base({ activityName: 'Mullaproovi võtmine', entry: { ...base().entry, method: 'EMÜ', workerName: 'Mari' } }), cls2));
    expect(p.lisaomadused).toEqual({ mullaprooviVotmine: { labor: 'EMU', tooTeostaja: 'Mari' } });
  });
});

describe('buildActivity — täiendavad kontrollid', () => {
  const harvest = (over: Partial<BuildLine> = {}, entryOver: Partial<BuildInput['entry']> = {}) =>
    base({ activityName: 'Saagikoristus', entry: { ...base().entry, ...entryOver },
      lines: [line({ kind: 'HARVEST', label: 'Saak', unit: 't', ratePerHa: null, quantity: 55, priaRegister: null, priaSpec: 'Põhikultuur', priaKind: 'Terad', article: null, ...over })] });
  it('koristus: kultuuri tüüp tuleb priaSpec-ist; vaikeväärtust pole', () => {
    expect(parts(buildActivity(harvest(), cls))).toHaveLength(1);
    expect(blockers(buildActivity(harvest({ priaSpec: null, priaRegister: null }), cls))).toEqual(['Kultuuri tüüp puudub']);
  });
  it('koristus: kogus ja ühik', () => {
    expect(blockers(buildActivity(harvest({ quantity: 0 }), cls))).toEqual(['Saagi kogus puudub (kanne peab sisaldama koguse > 0)']);
    expect(blockers(buildActivity(harvest({ unit: 'l' }), cls))).toEqual(['Saagi ühik peab olema kg või t']);
  });
  it('kuupäevade järjekord ja pindala', () => {
    expect(blockers(buildActivity(base({ entry: { ...base().entry, dateTo: new Date('2026-04-09T00:00:00Z') } }), cls))).toEqual(['Lõppkuupäev 09.04.2026 on varasem kui algkuupäev 10.04.2026']);
    expect(blockers(buildActivity(base({ entry: { ...base().entry, areaHa: 0 } }), cls))).toEqual(['Pindala peab olema suurem kui 0 ha']);
  });
  it('külvinorm, mis ümardub nulliks, on takistus', () => {
    const r = buildActivity(base({ activityName: 'Külvamine/istutamine', lines: [line({ unit: 'kg', ratePerHa: 0.3, quantity: 3, priaRegister: 'Muu', priaSeedCertificate: 'C1' })] }), cls);
    expect(blockers(r)).toEqual(['Toode: külvinorm 0,3 kg/ha ümardub PRIA täisarvuna nulliks']);
  });
});

describe('buildActivity — register artiklilt', () => {
  const tkv = (over: Partial<BuildLine>) => base({ activityName: 'Taimekaitsevahendi kasutamine', entry: { ...base().entry, workerName: 'Mari' }, lines: [line(over)] });
  it('artikli register võidab rea vana väärtuse', () => {
    const r = buildActivity(tkv({ priaRegister: 'Kasvuinhibiitor', article: { ...line().article!, priaRegister: 'Taimekaitsevahendid registrist', plantProtectionRegNo: '0123' } }), cls);
    const m = (parts(r)[0].lisaomadused as any).taimekaitsevahendiKasutamine.materjalid[0];
    expect(m).toMatchObject({ materjal: 'TKV_REGISTRIST', klfId: '0123' });
  });
  it('artiklil register tühi → rea vana väärtus jääb varuks', () => {
    const r = buildActivity(tkv({ priaRegister: 'Kasvuinhibiitor', article: { ...line().article!, priaRegister: null, plantProtectionRegNo: null } }), cls);
    const m = (parts(r)[0].lisaomadused as any).taimekaitsevahendiKasutamine.materjalid[0];
    expect(m).toMatchObject({ materjal: 'KASVUINH' });
    expect(blockers(r)).toEqual([]);
  });
  it('külv: Eesti sordiregistri sort ilma registriviiteta → takistus', () => {
    const r = buildActivity(base({ activityName: 'Külvamine/istutamine', lines: [line({ unit: 'kg', quantity: 2000, ratePerHa: 200, priaSeedCertificate: 'C1',
      article: { ...line().article!, name: 'WPB Troy', priaRegister: 'Eesti sordiregister', variety: { name: 'WPB Troy', srid: null } } })] }), cls);
    expect(blockers(r)).toEqual(['WPB Troy: sort pole seotud Eesti sordiregistri kirjega (seo sort sordiregistriga või vali teine register)']);
  });
  it('külv: sordiregistri register artiklilt võidab rea väärtuse', () => {
    const seed = (l: Partial<BuildLine>) => base({ activityName: 'Külvamine/istutamine', lines: [line({ unit: 'kg', quantity: 2000, ratePerHa: 200, ...l })] });
    const art = { ...line().article!, priaRegister: 'EL ühtne sordileht', priaSpec: 'C1', variety: { name: 'Sangaste', srid: null } };
    const sordid = (r: ReturnType<typeof buildActivity>) => (parts(r)[0].lisaomadused as any).kulvamine.sordid;
    expect(sordid(buildActivity(seed({ priaRegister: 'Eesti sordiregister', article: art }), cls))[0].sordiRegister).toBe('SORT_EL');
  });
  it('külv: sertifikaat realt, muidu rea vana kategooria, muidu artikli kategooria', () => {
    const seed = (l: Partial<BuildLine>) => base({ activityName: 'Külvamine/istutamine', lines: [line({ unit: 'kg', quantity: 2000, ratePerHa: 200, ...l })] });
    const art = { ...line().article!, priaRegister: 'Eesti sordiregister', priaSpec: 'C1', variety: { name: 'Sangaste', srid: 412 } };
    const sordid = (r: ReturnType<typeof buildActivity>) => (parts(r)[0].lisaomadused as any).kulvamine.sordid;
    const cert = (l: Partial<BuildLine>) => sordid(buildActivity(seed({ article: art, ...l }), cls))[0].seemneSertifikaat;
    expect(cert({})).toBe('C1');
    expect(cert({ priaSpec: 'C2' })).toBe('C2');
    expect(cert({ priaSpec: 'C2', priaSeedCertificate: 'C2' })).toBe('C2');
    expect(cert({ priaSeedCertificate: 'C2', priaSpec: 'C1' })).toBe('C2');
    expect(cert({ priaSeedCertificate: 'C2', priaSpec: 'C1', article: { ...art, priaSpec: 'C1' } })).toBe('C2');
    expect(cert({ priaSpec: 'C2', article: { ...art, priaSpec: 'C1' } })).toBe('C2');
  });
});
