// Koristuse vaikeväärtused: saagi tüüp tuleb sama kultuuri viimaselt koristuskandelt (live-andmebaas,
// ajutine ettevõte); kustutatakse testi lõpus.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { prisma, authDb, runAsTenant } from './db';
import { harvestTypeDefaults } from './harvestDefaults';

const T = `test-tenant-harvestdef-${process.pid}`;
const run = <R>(fn: () => Promise<R>): Promise<R> => runAsTenant(T, async () => await fn());
const d = (s: string) => new Date(`${s}T00:00:00Z`);
const s = { oldSeason: 0, newSeason: 0, noCropSeason: 0, noCropOther: 0, otherCropSeason: 0 };

beforeAll(async () => {
  await authDb().tenant.create({ data: { id: T, name: 'Test koristuse vaikeväärtused' } });
  await run(async () => {
    const crop = await prisma.crop.create({ data: { id: `crop-hd-${process.pid}`, name: 'Oder' } });
    const other = await prisma.crop.create({ data: { id: `crop-hd2-${process.pid}`, name: 'Kaer' } });
    const wt = await prisma.workType.create({ data: { name: 'Koristus', phase: 'HARVEST' } });
    const mk = async (num: string, year: number, crop_: string, cropId: string | null) => {
      const f = await prisma.field.create({ data: { num, name: `Põld ${num}`, fieldCode: `HD-${num}` } });
      return (await prisma.fieldSeason.create({ data: { fieldId: f.id, year, areaHa: 5, crop: crop_, cropId, geometry: {} } })).id;
    };
    s.oldSeason = await mk('1', 2025, 'Oder', crop.id);
    s.newSeason = await mk('2', 2026, 'Oder', crop.id);
    s.otherCropSeason = await mk('3', 2026, 'Kaer', other.id);
    s.noCropSeason = await mk('4', 2026, 'Muu põlduba', null);
    s.noCropOther = await mk('5', 2025, 'Muu põlduba', null);
    const entry = async (seasonId: number, date: string, priaKind: string | null) => {
      const fw = await prisma.fieldWork.create({ data: { fieldSeasonId: seasonId, workTypeId: wt.id, phase: 'HARVEST' } });
      await prisma.workEntry.create({ data: { fieldWorkId: fw.id, date: d(date), lines: { create: [{ kind: 'HARVEST', label: 'Saak', quantity: 0, unit: 't', priaKind }] } } });
    };
    await entry(s.oldSeason, '2025-08-01', 'Terad');
    await entry(s.oldSeason, '2025-08-10', 'Pallisilo');
    await entry(s.noCropOther, '2025-08-05', 'Rohusilo');
  });
});

afterAll(async () => {
  await run(async () => {
    await prisma.workEntry.deleteMany({});
    await prisma.fieldWork.deleteMany({});
    await prisma.workType.deleteMany({});
    await prisma.fieldSeason.deleteMany({});
    await prisma.field.deleteMany({});
    await prisma.crop.deleteMany({});
  }).catch((e) => console.error('Testi puhastus ebaõnnestus', e));
  await authDb().tenant.deleteMany({ where: { id: T } });
});

describe('harvestTypeDefaults', () => {
  it('sama kultuuri viimane koristuskanne annab saagi tüübi', async () => {
    expect(await run(() => harvestTypeDefaults(s.newSeason))).toEqual({ priaSpec: 'Põhikultuur', priaKind: 'Pallisilo' });
  });
  it('kultuuri ajalooga puudumisel Terad', async () => {
    expect(await run(() => harvestTypeDefaults(s.otherCropSeason))).toEqual({ priaSpec: 'Põhikultuur', priaKind: 'Terad' });
  });
  it('cropId puudub: sama kultuuri nimi', async () => {
    expect(await run(() => harvestTypeDefaults(s.noCropSeason))).toEqual({ priaSpec: 'Põhikultuur', priaKind: 'Rohusilo' });
  });
});
