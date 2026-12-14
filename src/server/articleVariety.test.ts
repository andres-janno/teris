// Seemneartikli sort PRIA sordiregistrist: olemasolev seotud sort, sama nimega sidumata sort, uus sort (ajutine ettevõte).
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { prisma, authDb, runAsTenant, tenantTransaction } from './db';
import { planSeedVariety, applySeedVariety } from './articleVariety';

const T = `test-tenant-artvariety-${process.pid}`;
const run = <R>(fn: () => Promise<R>) => runAsTenant(T, fn);
const SRID = 990000 + (process.pid % 9000); // platvormi tabel: unikaalne test-ID
let regA = '', regB = '', regC = '';

beforeAll(async () => {
  await authDb().tenant.create({ data: { id: T, name: 'Sordid OÜ' } });
  regA = (await authDb().priaVariety.create({ data: { srid: SRID, name: 'Testsort A', species: 'harilik nisu' } })).id;
  regB = (await authDb().priaVariety.create({ data: { srid: SRID + 1, name: 'Testsort B', species: 'harilik nisu' } })).id;
  regC = (await authDb().priaVariety.create({ data: { srid: SRID + 2, name: 'Testsort C', species: 'harilik nisu' } })).id;
  await run(async () => {
    await prisma.crop.create({ data: { id: `crop-${T}`, name: 'Suvinisu' } });
    await prisma.cropVariety.create({ data: { id: `v-a-${T}`, cropId: `crop-${T}`, name: 'Testsort A', priaVarietyId: regA } });
    await prisma.cropVariety.create({ data: { id: `v-b-${T}`, cropId: `crop-${T}`, name: 'testsort  b' } });
  });
});

afterAll(async () => {
  await run(async () => { await prisma.cropVariety.deleteMany({}); await prisma.crop.deleteMany({}); });
  await authDb().priaVariety.deleteMany({ where: { id: { in: [regA, regB, regC] } } });
  await authDb().tenant.delete({ where: { id: T } });
});

const plan = (b: unknown, seed = true) => run(() => planSeedVariety(b, seed));
const apply = (p: Awaited<ReturnType<typeof planSeedVariety>>) => run(() => tenantTransaction((tx) => applySeedVariety(tx, p as Exclude<typeof p, string>)));

describe('planSeedVariety / applySeedVariety', () => {
  it('valikuta sisend ei muuda; tühi valik või mitte-seeme tühjendab', async () => {
    expect(await plan({})).toEqual({ kind: 'keep' });
    expect(await plan({ priaVarietyId: null })).toEqual({ kind: 'clear' });
    expect(await plan({ priaVarietyId: regA }, false)).toEqual({ kind: 'clear' });
  });
  it('sama registrikirjega sort kasutatakse (kultuurita)', async () => {
    const p = await plan({ priaVarietyId: regA });
    expect(p).toEqual({ kind: 'use', cropVarietyId: `v-a-${T}` });
    expect(await apply(p)).toBe(`v-a-${T}`);
  });
  it('sama nimega sidumata sort kultuuris seotakse registriga', async () => {
    const p = await plan({ priaVarietyId: regB, varietyCropId: `crop-${T}` });
    expect(p).toMatchObject({ kind: 'link', cropVarietyId: `v-b-${T}` });
    await apply(p);
    expect((await run(async () => await prisma.cropVariety.findUniqueOrThrow({ where: { id: `v-b-${T}` } }))).priaVarietyId).toBe(regB);
  });
  it('uus sort lisatakse valitud kultuuri alla; kultuurita → veateade', async () => {
    expect(await plan({ priaVarietyId: regC })).toMatch(/Vali kultuur/);
    const id = await apply(await plan({ priaVarietyId: regC, varietyCropId: `crop-${T}` }));
    const v = await run(async () => await prisma.cropVariety.findUniqueOrThrow({ where: { id: id! } }));
    expect([v.name, v.cropId, v.priaVarietyId]).toEqual(['Testsort C', `crop-${T}`, regC]);
    expect(await plan({ priaVarietyId: 'puudub' })).toBe('Sordiregistri kirjet ei leitud');
  });
});
