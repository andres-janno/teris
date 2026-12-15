import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { parsePppUses, splitCropLabel, waterBufferM, pollinatorNightOnly } from './pppUses';

const xml = readFileSync(new URL('./__fixtures__/taimekaitse-kasutusalad.xml', import.meta.url), 'utf8');
const parsed = parsePppUses(xml);
const by = (regNo: string) => parsed.products.find((p) => p.regNo === regNo)!;

describe('parsePppUses (päris registri väljavõte)', () => {
  it('Comet Pro: loa lõpp, norm ainult Kulunorm2 → max, kordi ja vahe', () => {
    const p = by('383');
    expect(p.authorizationEndsAt).toEqual(new Date('2027-09-15T00:00:00Z'));
    expect(p.uses).toHaveLength(5);
    expect(p.uses[0]).toMatchObject({
      cropLabel: 'Suvinisu', eppoCode: 'TRZAS', doseMin: null, doseMax: 1.25, unit: 'l/ha', place: 'Avamaa',
      maxApplications: 2, minIntervalDays: 21, phiDays: 35, waterBufferM: null, pollinatorNightOnly: false
    });
  });
  it('Goltix: Kulunorm1+2, vahemikud (suurem kordi, väiksem vahe), puuduv ooteaeg', () => {
    const u = by('206').uses;
    expect(u[0]).toMatchObject({ cropLabel: 'Harilik kuusk', doseMin: null, doseMax: 1, maxApplications: 3, minIntervalDays: null, phiDays: null });
    expect(u[1]).toMatchObject({ cropLabel: 'Söödapeet', doseMin: 0.5, doseMax: 1.5, maxApplications: 4, minIntervalDays: 7 });
    expect(u[3]).toMatchObject({ cropLabel: 'Söögipeet', doseMin: 0.75, doseMax: 1.5, maxApplications: 4, minIntervalDays: 7 });
  });
  it('tolmeldajate märge (Revydas 22:00–05:00)', () => {
    expect(by('883').uses.every((u) => u.pollinatorNightOnly)).toBe(true);
    expect(by('383').uses.some((u) => u.pollinatorNightOnly)).toBe(false);
  });
  it('puhver: pinnaveekogust 10/20 m, põllumajanduses mittekasutatav 15 m ja 5 m ei lähe arvesse', () => {
    expect(by('795').uses[0]).toMatchObject({ waterBufferM: 10, maxApplications: 2, minIntervalDays: 8, phiDays: 90, doseMin: 0.5, doseMax: 1.2 });
    expect(by('704').uses.every((u) => u.waterBufferM === 20)).toBe(true);
  });
  it('kasvuhoone read jäävad kirja place-väärtusega; EPPO kood võib puududa', () => {
    const rows = by('513').uses;
    expect(rows.filter((u) => u.place === 'Kasvuhoone')).toHaveLength(2);
    expect(rows.filter((u) => u.place === 'Avamaa')).toHaveLength(3);
    expect(rows[0]).toMatchObject({ cropLabel: 'Mittepõllumajanduslikud alad', eppoCode: 'YNKKX', doseMin: 6, doseMax: 25, unit: 'kg/ha', maxApplications: 4 });
    expect(rows[1]).toMatchObject({ cropLabel: 'Söödavad kultuurid', eppoCode: null, place: 'Kasvuhoone' });
  });
  it('Toooode on teadaolev ignoreeritud väli, päris tundmatu silt läheb loendurisse', () => {
    expect(parsed.unreadFields).toBe(0);
    const x = `<Taimekaitsevahendid><Taimekaitsevahend><RegistreerimiseNumber>9</RegistreerimiseNumber><Kasutusalad><Kasutusala><Kasutusala>Kaer</Kasutusala><Uusvali>1</Uusvali><Toooode>5</Toooode></Kasutusala></Kasutusalad></Taimekaitsevahend></Taimekaitsevahendid>`;
    expect(parsePppUses(x).unreadFields).toBe(1);
  });
  it('üksik Kulunorm1 ja vigased väärtused', () => {
    const x = `<Taimekaitsevahendid><Taimekaitsevahend><RegistreerimiseNumber>9</RegistreerimiseNumber><TaimekaitsevahendiNimi>X</TaimekaitsevahendiNimi><TurulelaskmiseLoaLopptahtaeg>kunagi</TurulelaskmiseLoaLopptahtaeg><Kasutusalad><Kasutusala><Kasutusala>Kaer(AVESA)</Kasutusala><Kulunorm1>2.5</Kulunorm1><Uhik>l/ha</Uhik><KasutamiseKoht>Avamaa</KasutamiseKoht><Piirangud></Piirangud><Ooteaeg>kaks</Ooteaeg><TootlemiskordiKasvuperioodil>1</TootlemiskordiKasvuperioodil><TootlemisteIntervall></TootlemisteIntervall></Kasutusala></Kasutusalad></Taimekaitsevahend></Taimekaitsevahendid>`;
    const r = parsePppUses(x);
    expect(r.products[0].authorizationEndsAt).toBeNull();
    expect(r.products[0].uses[0]).toMatchObject({ doseMin: null, doseMax: 2.5, phiDays: null });
    expect(r.unreadFields).toBe(2); // loa kuupäev + ooteaeg
  });
});

describe('abifunktsioonid', () => {
  it('splitCropLabel', () => {
    expect(splitCropLabel('Talinisu(TRZAW)')).toEqual({ cropLabel: 'Talinisu', eppoCode: 'TRZAW' });
    expect(splitCropLabel('Brokoli (spargelkapsas)(BRSOK)')).toEqual({ cropLabel: 'Brokoli (spargelkapsas)', eppoCode: 'BRSOK' });
    expect(splitCropLabel('Dekoratiivtaimed (NNNZZ)')).toEqual({ cropLabel: 'Dekoratiivtaimed', eppoCode: 'NNNZZ' });
    expect(splitCropLabel('Söödavad kultuurid')).toEqual({ cropLabel: 'Söödavad kultuurid', eppoCode: null });
  });
  it('waterBufferM', () => {
    expect(waterBufferM('Veeorganismide kaitsmiseks pidada kinni mittepritsitavast puhvervööndist 10 m pinnaveekogudest.')).toBe(10);
    expect(waterBufferM('Pidada kinni mittepritsitavast puhvervööndist 15 m põllumajanduses mittekasutatavast maast või 5m kombineeritult 50% triivi vähendavate otsikutega.')).toBeNull();
    expect(waterBufferM('Veeorganismide kaitsmiseks pidada kinni mittepritsitavast puhvervööndist 20 m pinnaveekogudest või puhvervööndist 10 m koos 50 % triivi vähendavate otsakutega')).toBe(20);
    expect(waterBufferM('Mittepritsitav puhvertsoon 30 m veepiirist veeorganismide kaitseks')).toBe(30);
    expect(waterBufferM('Kulunormiga 0,5 l/ha ei tohi pritsida veekogudele lähemal kui 5 m')).toBe(5);
    expect(waterBufferM('Veeorganismide kaitsmiseks pidada kinni mittepritsitavast puhvervööndist 10 m pinnaveekogudest. Mittesihtmärktaimede kaitsmiseks pidada kinni mittepritsitavast puhvervööndist 5 m põllumajanduses mittekasutatavast maast.')).toBe(10);
    expect(waterBufferM('Veeorganismide kaitsmiseks pidada kinni mittepritsitavast puhvervööndist 20 meetrit (kui kulunorm on 0,5 l/ha) või 30 meetrit (kui kulunorm on 0,75 l/ha) pinnaveekogudest.')).toBe(30);
    expect(waterBufferM('Veeorganismide kaitsmiseks pidada kinni mittepritsitavast puhvervööndist 10 meetrit pinnaveekogust. Mittesihtmärktaimede kaitsmiseks pidada kinni mittepritsitavast puhvervööndist 5 meetrit (kui kulunorm on 1,0 l/ha) või 10 meetrit (kui kulunorm on 1,5 l/ha) põllumajanduses mittekasutatavast maast.')).toBe(10);
    expect(waterBufferM('')).toBeNull();
  });
  it('pollinatorNightOnly', () => {
    expect(pollinatorNightOnly('Mesilastele ja teistele tolmeldajatele ohtlik, lubatud pritsida ajavahemikus 22:00-05:00')).toBe(true);
    expect(pollinatorNightOnly('Keelatud kasutada õitsvatel põllumajanduskultuuridel. Kui ei esine õitsvaid taimi, siis on lubatud kasutada ajavahemikus 22:00-05:00')).toBe(false);
    expect(pollinatorNightOnly('')).toBe(false);
  });
});
