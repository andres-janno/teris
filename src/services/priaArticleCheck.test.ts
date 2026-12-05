import { describe, it, expect } from 'vitest';
import { articlePriaGaps, type PriaArticleInfo } from './priaArticleCheck';
import { buildActivity, type BuildInput, type BuildLine } from '../server/pria/buildActivity';
import { buildClassifierIndex } from '../server/pria/classifiers';
import { CLASSIFIER_SEED } from '../server/pria/classifierSeed';

const CASES: [string, PriaArticleInfo, string[]][] = [
  ['Taimekaitsevahendi kasutamine', {}, ['Artiklil puudub PRIA registrinumber (või märgi registriväliseks)']],
  ['Taimekaitsevahendi kasutamine', { priaPlantProtectionId: 'x' }, []],
  ['Taimekaitsevahendi kasutamine', { priaRegister: 'Kasvuinhibiitor' }, []],
  ['Väetamine', {}, ['Artiklil puudub PRIA registrinumber']],
  ['Väetamine', { priaRegister: 'EL väetisetooted ja muud' }, []],
  ['Väetamine', { priaOffRegister: true }, ['Registriväline väetis — vali artiklil väetise liik']],
  ['Lupjamine', { priaFertilizerId: 'f' }, []],
  ['Külvamine/istutamine', {}, ['Artiklil puudub sordiregister']],
  ['Külvamine/istutamine', { cropVarietyId: 'v' }, []],
  ['Kündmine', {}, []]
];

describe('articlePriaGaps', () => {
  it.each(CASES)('%s %j', (activity, art, expected) => expect(articlePriaGaps(activity, art)).toEqual(expected));
});

const cls = buildClassifierIndex([
  ...Object.entries(CLASSIFIER_SEED).flatMap(([group, items]) => items.map((i) => ({ group, ...i }))),
  { group: 'TEGEVUS', code: 'KYNDMINE', name: 'Kündmine' },
  { group: 'SERTIFIKAAT', code: 'C1', name: 'C1' }
]);
const FIELD = '11111111-1111-4111-8111-111111111111';

describe('articlePriaGaps — kooskõla ehitajaga', () => {
  it.each(CASES.filter(([a, art]) => !(a === 'Külvamine/istutamine' && art.cropVarietyId)))('%s %j', (activity, art) => {
    const sowing = activity === 'Külvamine/istutamine';
    const input: BuildInput = {
      entry: { id: 'e1', date: new Date('2026-04-10T00:00:00Z'), dateTo: null, areaHa: null, notes: null, method: null,
        priaGrowthStage: 'BBCH_31', priaHighPhosphorus: null, priaPhosphorusContent: null, priaSoilSampleYear: null, workerName: null },
      activityName: activity,
      season: { year: 2026, areaHa: 10 },
      priaField: { exchangeId: FIELD, areaHa: 10 },
      tenantName: 'Talu OÜ',
      lines: [{
        kind: 'MATERIAL', articleId: 'a1', label: 'Toode', quantity: sowing ? 2000 : 20, unit: sowing ? 'kg' : 'l', ratePerHa: sowing ? 200 : 2,
        priaRegister: null, priaKind: null, priaSpec: null, nKgHa: null, pKgHa: null, kKgHa: null,
        priaSeedCertificate: sowing ? 'C1' : null, priaTreated: null, priaResown: null, priaCatchCrop: null, priaUndersown: null,
        article: { name: 'Toode', offRegister: !!art.priaOffRegister, plantProtectionRegNo: art.priaPlantProtectionId ?? null,
          fertilizerRegNo: art.priaFertilizerId ?? null, priaRegister: art.priaRegister ?? null, priaSpec: null, variety: null }
      } as BuildLine]
    };
    // Väetise/lubiväetise ühikud: kg
    if (activity === 'Väetamine' || activity === 'Lupjamine') { input.lines[0].unit = 'kg'; input.lines[0].quantity = 200; input.lines[0].ratePerHa = 20; }
    const r = buildActivity(input, cls);
    const hasArticleBlocker = 'blockers' in r && r.blockers.some((b) => b.target === 'ARTICLE');
    expect(articlePriaGaps(activity, art).length > 0).toBe(hasArticleBlocker);
  });
});
