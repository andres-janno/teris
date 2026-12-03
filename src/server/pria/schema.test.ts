// PRIA tabelid: ettevõtte eraldus ja kande kustutamise triger (päris andmebaas, ajutine ettevõte).
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { prisma, authDb, runAsTenant } from '../db';

const T = `test-tenant-priaschema-${process.pid}`;
const T2 = `test-tenant-priaschema2-${process.pid}`;
const run = <R>(t: string, fn: () => Promise<R>) => runAsTenant(t, fn);
let entryId = '';

beforeAll(async () => {
  await authDb().tenant.createMany({ data: [{ id: T, name: 'PRIA skeem' }, { id: T2, name: 'PRIA skeem 2' }] });
  await run(T, async () => {
    const field = await prisma.field.create({ data: { num: '1', name: 'P', fieldCode: '64812345678' } });
    const fs = await prisma.fieldSeason.create({ data: { fieldId: field.id, year: 2026, areaHa: 10, crop: 'Nisu', geometry: {} } });
    const wt = await prisma.workType.create({ data: { name: 'Künd', phase: 'PREPARATION', priaCode: 'Kündmine' } });
    const fw = await prisma.fieldWork.create({ data: { fieldSeasonId: fs.id, workTypeId: wt.id, phase: 'PREPARATION' } });
    entryId = (await prisma.workEntry.create({ data: { fieldWorkId: fw.id, date: new Date('2026-04-10T00:00:00Z') } })).id;
  });
});

afterAll(async () => {
  for (const t of [T, T2]) await run(t, async () => {
    await prisma.priaActivitySync.deleteMany({});
    await prisma.workEntry.deleteMany({});
    await prisma.fieldWork.deleteMany({});
    await prisma.workType.deleteMany({});
    await prisma.fieldSeason.deleteMany({});
    await prisma.field.deleteMany({});
  });
  await authDb().tenant.deleteMany({ where: { id: { in: [T, T2] } } });
});

describe('pria_activity_syncs', () => {
  it('teine ettevõte ei näe ridu', async () => {
    await run(T, async () => await prisma.priaActivitySync.create({ data: { workEntryId: entryId, partNo: 0, exchangeId: crypto.randomUUID(), year: 2026, status: 'SENT', sentHash: 'h' } }));
    expect(await run(T2, async () => await prisma.priaActivitySync.count())).toBe(0);
  });

  it('kande kustutamine: saadetud osa → PENDING_DELETE, saatmata osa kustub', async () => {
    await run(T, async () => await prisma.priaActivitySync.create({ data: { workEntryId: entryId, partNo: 1, exchangeId: crypto.randomUUID(), year: 2026, status: 'ERROR' } }));
    await run(T, async () => await prisma.workEntry.delete({ where: { id: entryId } }));
    const rows = await run(T, async () => await prisma.priaActivitySync.findMany({ orderBy: { partNo: 'asc' } }));
    expect(rows.map((r) => [r.partNo, r.status, r.workEntryId])).toEqual([[0, 'PENDING_DELETE', null]]);
  });
});
