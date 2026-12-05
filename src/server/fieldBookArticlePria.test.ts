// PRIA põlluraamatu import: materjali PRIA andmed lähevad artiklile, mitte plaani/kande reale (ajutine ettevõte, live-andmebaas).
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { prisma, authDb, runAsTenant, tenantTransaction } from './db';
import { importFieldSeasonOperations } from './fieldBookImport';
import { categoryIdForPriaKind } from './articleCategories';

const T = `test-tenant-fbartpria-${process.pid}`;
const run = <R>(fn: () => Promise<R>): Promise<R> => runAsTenant(T, async () => await fn());
let fsId = 0;
let warehouseId: string | null = null;

const product = (name: string, over: Record<string, unknown> = {}) => ({
  category: 'Väetis registrist', name, kind: 'NPK väetis', spec: null, amount: 100, unit: 'kg/ha',
  nKgHa: null, pKgHa: null, kKgHa: null, activeIngredient: 'Toimeaine X', ...over
});
const op = (type: string, dateFrom: string, products: any[], method: string | null = null) => ({
  type, dateFrom, dateTo: null, areaHa: 10, method, performerId: null, notes: null, products
});
const doImport = (ops: any[]) => run(() => tenantTransaction((t) => importFieldSeasonOperations(t as any, fsId, ops, { userId: null, fieldAreaHa: 10, warehouseId })));

beforeAll(async () => {
  await authDb().tenant.create({ data: { id: T, name: 'Test PRIA artikkel' } });
  await run(async () => {
    const field = await prisma.field.create({ data: { num: '3', name: 'Testpõld', fieldCode: 'F-3' } });
    fsId = (await prisma.fieldSeason.create({ data: { fieldId: field.id, year: 2026, areaHa: 10, crop: 'Kaer', geometry: {} } })).id;
  });
});

afterAll(async () => {
  await run(async () => {
    await prisma.workEntry.deleteMany({});
    await prisma.fieldWork.deleteMany({});
    await prisma.workType.deleteMany({});
    await prisma.fieldSeason.deleteMany({});
    await prisma.field.deleteMany({});
    await prisma.article.deleteMany({});
    await prisma.articleCategory.deleteMany({});
  }).catch((e) => console.error('Testi puhastus ebaõnnestus', e));
  await authDb().tenant.deleteMany({ where: { id: T } });
});

describe('PRIA import: materjali PRIA andmed artiklile', () => {
  it('uus artikkel saab PRIA väärtused; plaani ja kande materjalirida jääb tühjaks; koristuse saagi tüübid jäävad kandele', async () => {
    await doImport([
      op('Väetamine', '2026-04-10', [product('Testväetis A')]),
      op('Saagikoristus', '2026-08-10', [{ ...product('Saak'), category: null, kind: 'Terad', spec: null, unit: 't/ha', amount: 4, activeIngredient: null }], 'Põhikultuur')
    ]);
    await run(async () => {
      const art = await prisma.article.findFirst({ where: { name: 'Testväetis A' } });
      expect(art).toMatchObject({ priaRegister: 'Väetis registrist', priaKind: 'NPK väetis', activeIngredient: 'Toimeaine X' });
      const planMat = await prisma.fieldWorkLine.findFirst({ where: { label: 'Testväetis A' } });
      expect(planMat).toMatchObject({ priaRegister: null, priaKind: null, priaSpec: null, activeIngredient: null });
      const entryMat = await prisma.workEntryLine.findFirst({ where: { label: 'Testväetis A' } });
      expect(entryMat).toMatchObject({ priaRegister: null, priaKind: null, priaSpec: null, activeIngredient: null });
      // plaanil pole HARVEST rida, kandel on (saagi tüüp + kultuuri tüüp)
      expect(await prisma.fieldWorkLine.count({ where: { kind: 'HARVEST' } })).toBe(0);
      const harvest = await prisma.workEntryLine.findFirst({ where: { kind: 'HARVEST' } });
      expect(harvest).toMatchObject({ priaKind: 'Terad', priaSpec: 'Põhikultuur' });
    });
  });

  it('olemasoleva artikli täidetud välju ei muudeta; tühjad täidetakse', async () => {
    await run(async () => {
      const categoryId = await tenantTransaction((t) => categoryIdForPriaKind(t as any, 'FERTILIZER'));
      await prisma.article.create({ data: { name: 'Testväetis B', categoryId, unit: 'kg', priaRegister: 'Registriväline', priaKind: null } });
    });
    await doImport([op('Väetamine', '2026-05-10', [product('Testväetis B', { category: 'Väetis registrist', kind: 'PK väetis' })])]);
    await run(async () => {
      const art = await prisma.article.findFirst({ where: { name: 'Testväetis B' } });
      expect(art).toMatchObject({ priaRegister: 'Registriväline', priaKind: 'PK väetis', activeIngredient: 'Toimeaine X' });
    });
  });

  it('sama artikli teine rida samas impordis ei kirjuta esimese täidetut üle', async () => {
    await doImport([
      op('Väetamine', '2026-06-01', [product('Testväetis C', { kind: 'Esimene' })]),
      op('Väetamine', '2026-06-20', [product('Testväetis C', { kind: 'Teine', category: 'Muu register' })])
    ]);
    await run(async () => {
      const arts = await prisma.article.findMany({ where: { name: 'Testväetis C' } });
      expect(arts).toHaveLength(1);
      expect(arts[0]).toMatchObject({ priaKind: 'Esimene', priaRegister: 'Väetis registrist' });
    });
  });

  it('seire (OBSERVATION) rea PRIA liik jääb kande reale alles', async () => {
    await doImport([op('Seire', '2026-07-01', [product('Kahjurid', { category: 'Kahjurid', kind: null, activeIngredient: null })])]);
    await run(async () => {
      const line = await prisma.workEntryLine.findFirst({ where: { kind: 'OBSERVATION', label: 'Kahjurid' } });
      expect(line).toMatchObject({ priaRegister: 'Kahjurid' });
    });
  });
});
