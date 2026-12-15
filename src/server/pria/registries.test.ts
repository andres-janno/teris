import { describe, it, expect, afterAll } from 'vitest';
import { readFileSync } from 'fs';
import { prisma } from '../db';
import { parsePlantProtection, parseFertilizers, parseVarieties, syncRegistrySource } from './registries';

const fx = (f: string) => readFileSync(new URL(`./__fixtures__/${f}`, import.meta.url), 'utf8');
const PREFIX = `zz-test-${process.pid}-`;

describe('parserid', () => {
  it('taimekaitsevahendid', () => {
    expect(parsePlantProtection(fx('taimekaitsevahendid.xml'))).toEqual([
      { regNo: '792', name: 'Balaya', kind: 'Fungitsiid', activeIngredients: 'Mefentriflukonasool 100 g/l; Püraklostrobiin 100 g/l' },
      { regNo: '0412', name: 'Roundup Flex', kind: 'Herbitsiid', activeIngredients: 'Glüfosaat 480 g/l' }
    ]);
  });
  it('väetised: N/P/K ainult täpse koostisosa nimega', () => {
    expect(parseFertilizers(fx('vaetised.xml'))).toEqual([
      { regNo: '16', name: 'CroxX Kickstart', kind: null, registerType: 'PMA_REGISTER_EL_VAETISTOODE', nPct: 10, pPct: 19.62, kPct: null },
      { regNo: '2001', name: 'Dolokivi', kind: 'Dolomiitlubjakivi (2521 00 00)', registerType: 'PMA_REGISTER_VAETIS', nPct: null, pPct: null, kPct: null }
    ]);
  });
  it('sordid', () => {
    expect(parseVarieties(fx('sordid.xml'))[1]).toEqual({ srid: 412, name: 'Sangaste', species: 'rukis', status: 'Sordilehes / Registered' });
  });
  it('numbrilised märgiviited teisendatakse (sordiregister: &#xF6; → ö)', () => {
    const xml = '<avaandmed_sordid_v><row><srid>2005</srid><sordinimi>J&#xF5;geva &amp; Co</sordinimi><liiginimi>harilik hernes (s&#xF6;&#xF6;dakultuur)</liiginimi></row></avaandmed_sordid_v>';
    expect(parseVarieties(xml)[0]).toMatchObject({ name: 'Jõgeva & Co', species: 'harilik hernes (söödakultuur)' });
  });
});

describe('syncRegistrySource', () => {
  afterAll(async () => { await prisma.priaVariety.deleteMany({ where: { name: { startsWith: PREFIX } } }); });

  it('lisab, uuendab ja märgib kadunud kirjed mitteaktiivseks', async () => {
    const xml = (rows: [number, string][]) => `<avaandmed_sordid_v>${rows.map(([s, n]) => `<row><srid>${s}</srid><sordinimi>${PREFIX}${n}</sordinimi><liiginimi>rukis</liiginimi></row>`).join('')}</avaandmed_sordid_v>`;
    const base = 900_000_000 + (process.pid % 1000) * 10;
    await syncRegistrySource('VARIETY', xml([[base, 'A'], [base + 1, 'B']]), { onlyIds: [base, base + 1] });
    await syncRegistrySource('VARIETY', xml([[base, 'A2']]), { onlyIds: [base, base + 1] });
    const rows = await prisma.priaVariety.findMany({ where: { srid: { in: [base, base + 1] } }, orderBy: { srid: 'asc' } });
    expect(rows.map((r) => [r.name.replace(PREFIX, ''), r.activeInRegister])).toEqual([['A2', true], ['B', false]]);
  });

  it('tühi allikas visatakse veana ega muuda kirjeid', async () => {
    await expect(syncRegistrySource('VARIETY', '<avaandmed_sordid_v></avaandmed_sordid_v>')).rejects.toThrow('tühi');
  });
});

describe('syncRegistrySource: taimekaitse kasutusalad', () => {
  const P = `zz-ppp-${process.pid}-`;
  const use = (crop: string, extra = '') => `<Kasutusala><Kasutusala>${crop} (AVESA)</Kasutusala><Kahjustaja>Umbrohi</Kahjustaja><Kulunorm1>0.2</Kulunorm1><Kulunorm2>0.4</Kulunorm2><Uhik>l/ha</Uhik><KasutamiseKoht>Avamaa</KasutamiseKoht><TootlemiskordiKasvuperioodil>1</TootlemiskordiKasvuperioodil><TootlemisteIntervall>14</TootlemisteIntervall><Ooteaeg>35</Ooteaeg><Piirangud>x</Piirangud>${extra}</Kasutusala>`;
  const product = (regNo: string, uses: string[]) => `<Taimekaitsevahend><RegistreerimiseNumber>${regNo}</RegistreerimiseNumber><TaimekaitsevahendiNimi>${P}${regNo}</TaimekaitsevahendiNimi><TaimekaitsevahendiLiik>Herbitsiid</TaimekaitsevahendiLiik><TurulelaskmiseLoaLopptahtaeg>2030-01-31</TurulelaskmiseLoaLopptahtaeg><Kasutusalad>${uses.join('')}</Kasutusalad></Taimekaitsevahend>`;
  const xml = (...ps: string[]) => `<Taimekaitsevahendid>${ps.join('')}</Taimekaitsevahendid>`;
  const ids = [`${P}1`, `${P}2`];
  afterAll(async () => { await prisma.priaPlantProtectionProduct.deleteMany({ where: { regNo: { startsWith: P } } }); });

  it('kirjutab load ja kasutusalad, asendab need uuel laadimisel', async () => {
    await syncRegistrySource('PLANT_PROTECTION', xml(product(`${P}1`, [use('Kaer'), use('Oder')]), product(`${P}2`, [use('Nisu')])), { onlyIds: ids });
    const p1 = await prisma.priaPlantProtectionProduct.findUnique({ where: { regNo: `${P}1` }, include: { uses: true } });
    expect(p1!.authorizationEndsAt!.toISOString().slice(0, 10)).toBe('2030-01-31');
    expect(p1!.uses.map((u) => u.cropLabel).sort()).toEqual(['Kaer', 'Oder']);
    expect(p1!.uses[0]).toMatchObject({ doseMin: 0.2, doseMax: 0.4, unit: 'l/ha', place: 'Avamaa', maxApplications: 1, minIntervalDays: 14, phiDays: 35 });
    await syncRegistrySource('PLANT_PROTECTION', xml(product(`${P}1`, [use('Rukis')]), product(`${P}2`, [use('Nisu')])), { onlyIds: ids });
    const again = await prisma.priaPlantProtectionProduct.findUnique({ where: { regNo: `${P}1` }, include: { uses: true } });
    expect(again!.uses.map((u) => u.cropLabel)).toEqual(['Rukis']);
  });

  it('registrist kadunud toode: inactiveSince seatakse, kasutusalad kustuvad; tagasi tulles nullitakse', async () => {
    const now = new Date('2026-12-01T03:00:00Z');
    await syncRegistrySource('PLANT_PROTECTION', xml(product(`${P}2`, [use('Nisu')])), { onlyIds: ids, now });
    const gone = await prisma.priaPlantProtectionProduct.findUnique({ where: { regNo: `${P}1` }, include: { uses: true } });
    expect(gone).toMatchObject({ activeInRegister: false });
    expect(gone!.inactiveSince!.toISOString()).toBe(now.toISOString());
    expect(gone!.uses).toHaveLength(0);
    await syncRegistrySource('PLANT_PROTECTION', xml(product(`${P}1`, [use('Kaer')]), product(`${P}2`, [use('Nisu')])), { onlyIds: ids });
    const back = await prisma.priaPlantProtectionProduct.findUnique({ where: { regNo: `${P}1` }, include: { uses: true } });
    expect(back).toMatchObject({ activeInRegister: true, inactiveSince: null });
    expect(back!.uses).toHaveLength(1);
  });

  it('kaitse: allikas ilma ühegi kasutusalata ei muuda midagi', async () => {
    await expect(syncRegistrySource('PLANT_PROTECTION', xml(product(`${P}2`, [])), { onlyIds: ids })).rejects.toThrow(/kasutusala/);
    const p = await prisma.priaPlantProtectionProduct.findUnique({ where: { regNo: `${P}2` }, include: { uses: true } });
    expect(p!.uses).toHaveLength(1);
  });

  it('tundmatu väli loendatakse lugemata väljaks', async () => {
    let unread = -1;
    await syncRegistrySource('PLANT_PROTECTION', xml(product(`${P}1`, [use('Kaer', '<Uusvali>5</Uusvali>')]), product(`${P}2`, [use('Nisu')])), { onlyIds: ids, onUnread: (n) => { unread = n; } });
    expect(unread).toBe(1);
  });

  it('kaitse: kasutusalade arv langeb alla poole → viga, vanad read jäävad', async () => {
    await syncRegistrySource('PLANT_PROTECTION', xml(product(`${P}1`, [use('Kaer'), use('Oder'), use('Rukis'), use('Nisu')]), product(`${P}2`, [use('Nisu')])), { onlyIds: ids });
    await expect(syncRegistrySource('PLANT_PROTECTION', xml(product(`${P}1`, [use('Kaer')]), product(`${P}2`, [])), { onlyIds: ids })).rejects.toThrow(/üle poole vähem/);
    const p = await prisma.priaPlantProtectionProduct.findUnique({ where: { regNo: `${P}1` }, include: { uses: true } });
    expect(p!.uses).toHaveLength(4);
  });
});
