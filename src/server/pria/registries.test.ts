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
