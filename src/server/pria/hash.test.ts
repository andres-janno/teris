import { describe, it, expect } from 'vitest';
import { activityHash, SENT_KEYS } from './hash';
import { buildActivity, type BuildInput, type BuildLine } from './buildActivity';
import { buildClassifierIndex } from './classifiers';
import { CLASSIFIER_SEED } from './classifierSeed';

const p = { poldAndmevahetuseId: 'f', tegevus: 'VAETAMINE', pindala: 10, algus: 1, lopp: 2,
  lisaomadused: { vaetamine: { vaetamisviis: 'PINDLAOTAMINE', suurFosforiKogus: false, materjalid: [{ materjal: 'KOMPOST', tooteNimi: 'K', kogus: 1, kogusKokku: 10, yhik: 'TONN_HA', yhikKokku: 'TONN' }] } } };

describe('activityHash', () => {
  it('võtmete järjekord ei mõjuta', () => {
    expect(activityHash({ lopp: 2, algus: 1, pindala: 10, tegevus: 'VAETAMINE', poldAndmevahetuseId: 'f', lisaomadused: p.lisaomadused })).toBe(activityHash(p));
  });
  it('PRIA lisatud väljad (andmevahetuseId, olek, bilanss, vaetiseLiik) ei mõjuta', () => {
    const fromPria = { ...p, andmevahetuseId: 'x', olek: 'SISESTATUD', aasta: 2026, bilanss: { nBilanss: 1 },
      lisaomadused: { vaetamine: { ...p.lisaomadused.vaetamine, materjalid: [{ ...p.lisaomadused.vaetamine.materjalid[0], vaetiseLiik: 'X', lisamisAeg: 5 }] } } };
    expect(activityHash(fromPria as any)).toBe(activityHash(p));
  });
  it('PRIA lisatud tühi loend (sordi materjalid: []) ei mõjuta', () => {
    const k = { ...p, tegevus: 'KULVAMINE', lisaomadused: { kulvamine: { sordid: [{ sordiNimi: 'Cult', kogus: 4 }] } } };
    expect(activityHash({ ...k, lisaomadused: { kulvamine: { sordid: [{ sordiNimi: 'Cult', kogus: 4, materjalid: [] }] } } } as any)).toBe(activityHash(k as any));
  });
  it('PRIA täidetud registritoode (nimi registrist, lupjamise ained) ei mõjuta', () => {
    const sent = { ...p, tegevus: 'LUPJAMINE', lisaomadused: { lupjamine: { materjalid: [
      { materjal: 'LUBIVAETIS', klfId: '2850', tooteNimi: 'Sopimetsa II lubiväetis (OSAÜHING MOREEN)', kogus: 3.9, kogusKokku: 90.71, yhik: 'TONN_HA', yhikKokku: 'TONN' }] } } };
    const back = { ...sent, lisaomadused: { lupjamine: { materjalid: [{ ...sent.lisaomadused.lupjamine.materjalid[0], tooteNimi: 'Sopimetsa II lubiväetis',
      vaetiseLiik: 'Lubjakivi sõelmed', neutraliseerimiseVoime: 36.4 }], ained: [{ aine: 'CAO', osakaal: 46.45, kogus: 1811.55, yhik: 'KG', kogusKokku: 42136.65, yhikKokku: 'KG', yhikOsakaal: 'PROTSENT' }] } } };
    expect(activityHash(back as any)).toBe(activityHash(sent as any));
    // registrivälise toote nimi loeb endiselt
    const off = { ...p, lisaomadused: { vaetamine: { ...p.lisaomadused.vaetamine, materjalid: [{ ...p.lisaomadused.vaetamine.materjalid[0], tooteNimi: 'Teine' }] } } };
    expect(activityHash(off)).not.toBe(activityHash(p));
  });
  it('algus/lõpp võrreldakse päeva täpsusega (PRIA lõpp 00:00 vs Teris 23:59)', () => {
    const t = { ...p, algus: Date.parse('2026-04-21T21:00:00Z'), lopp: Date.parse('2026-04-22T20:59:00Z') };
    expect(activityHash({ ...t, lopp: Date.parse('2026-04-21T21:00:00Z') })).toBe(activityHash(t));
    expect(activityHash({ ...t, lopp: Date.parse('2026-04-22T21:00:00Z') })).not.toBe(activityHash(t)); // järgmine päev
  });
  it('sisu muutus muudab', () => {
    expect(activityHash({ ...p, pindala: 9 })).not.toBe(activityHash(p));
  });
});

describe('hash katab kõik ehitaja väljad', () => {
  const cls = buildClassifierIndex([
    ...Object.entries(CLASSIFIER_SEED).flatMap(([group, items]) => items.map((i) => ({ group, ...i }))),
    { group: 'SAAGI_TYYP', code: 'TERAD', name: 'Terad' }, { group: 'SERTIFIKAAT', code: 'C1', name: 'C1' }, { group: 'KASVUFAAS', code: 'BBCH_31', name: 'BBCH 31' }
  ]);
  const entry = { id: 'e', date: new Date('2026-04-10T00:00:00Z'), dateTo: null, areaHa: null, notes: null, method: 'Pindlaotamine',
    priaGrowthStage: 'BBCH_31', priaHighPhosphorus: true, priaPhosphorusContent: 5, priaSoilSampleYear: 2025, workerName: 'Jaan' };
  const mk = (activityName: string, ln: Partial<BuildLine>): BuildInput => ({ entry, activityName, season: { year: 2026, areaHa: 10 },
    priaField: { exchangeId: 'f', areaHa: 10 }, tenantName: 'T', lines: [{ kind: 'MATERIAL', articleId: 'a', label: 'X', quantity: 20, unit: 'kg', ratePerHa: 2, priaRegister: null, priaKind: null, priaSpec: null,
      nKgHa: 10, pKgHa: 5, kKgHa: 3, priaSeedCertificate: 'C1', priaTreated: true, priaResown: false, priaCatchCrop: false, priaUndersown: false,
      article: { name: 'X', offRegister: false, plantProtectionRegNo: '1', fertilizerRegNo: '2', priaRegister: null, priaSpec: null, variety: { name: 'S', srid: 4 } }, ...ln }] });
  const inputs = [
    mk('Külvamine/istutamine', { priaRegister: 'Eesti sordiregister' }),
    mk('Väetamine', { priaRegister: 'VAETIS_REGISTRIST' }),
    mk('Saagikoristus', { kind: 'HARVEST', unit: 't', priaSpec: 'Põhikultuur', priaKind: 'Terad', article: null })
  ];
  const keys = (v: unknown, out = new Set<string>()): Set<string> => {
    if (Array.isArray(v)) v.forEach((x) => keys(x, out));
    else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) { out.add(k); keys(x, out); }
    return out;
  };
  it('iga ehitaja väljastatud võti on räsi valges nimekirjas ja mõjutab räsi', () => {
    for (const input of inputs) {
      const r = buildActivity(input, cls);
      if (!('parts' in r)) throw new Error(JSON.stringify(r.blockers));
      const lis = r.parts[0].lisaomadused;
      for (const k of keys(lis)) expect(SENT_KEYS.has(k), k).toBe(true);
      const leafKeys = (v: unknown, path: string[] = [], out: string[][] = []): string[][] => {
        if (Array.isArray(v)) v.forEach((x, i) => leafKeys(x, [...path, String(i)], out));
        else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) leafKeys(x, [...path, k], out);
        else out.push(path);
        return out;
      };
      for (const path of leafKeys(lis)) {
        const clone = structuredClone(lis) as any;
        let o = clone; for (const seg of path.slice(0, -1)) o = o[seg];
        const last = path[path.length - 1]; const x = o[last];
        if (last === 'tooteNimi' && o.klfId != null) continue; // registritoote nime määrab PRIA registrist (teadlik erand)
        o[last] = typeof x === 'number' ? x + 1 : typeof x === 'boolean' ? !x : x + 'x';
        expect(activityHash({ ...r.parts[0], lisaomadused: clone }), path.join('.')).not.toBe(activityHash(r.parts[0]));
      }
    }
  });
});
