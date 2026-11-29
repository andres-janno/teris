// Kande DTO manuste arv (live-andmebaas, ajutine ettevõte).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { authDb, prisma, runAsTenant } from './db';
import { ENTRY_INCLUDE, entryDto } from './fieldWorks';

const T = `test-att-count-${process.pid}`;
const run = <R>(fn: () => Promise<R>) => runAsTenant(T, async () => await fn());
let entryId = '';

beforeAll(async () => {
  await authDb().tenant.create({ data: { id: T, name: 'Test manuste arv' } });
  await run(async () => {
    const field = await prisma.field.create({ data: { num: '1', name: 'Testpõld', fieldCode: 'T-1' } });
    const fs = await prisma.fieldSeason.create({ data: { fieldId: field.id, year: 2026, areaHa: 2, crop: 'test', geometry: {} } });
    const wt = await prisma.workType.create({ data: { name: 'Seire', phase: 'CARE' } });
    const fw = await prisma.fieldWork.create({ data: { fieldSeasonId: fs.id, workTypeId: wt.id, phase: 'CARE' } });
    entryId = (await prisma.workEntry.create({ data: { fieldWorkId: fw.id, date: new Date('2026-06-12T00:00:00Z') } })).id;
  });
});
afterAll(async () => {
  await run(async () => {
    await prisma.attachment.deleteMany({});
    await prisma.workEntry.deleteMany({});
    await prisma.fieldWork.deleteMany({});
    await prisma.workType.deleteMany({});
    await prisma.fieldSeason.deleteMany({});
    await prisma.field.deleteMany({});
  }).catch((e) => console.error('Testi puhastus ebaõnnestus', e));
  await authDb().tenant.deleteMany({ where: { id: T } });
});

describe('kande manuste arv', () => {
  it('entryDto annab attachmentCount', async () => {
    const load = () => run(() => prisma.workEntry.findUniqueOrThrow({ where: { id: entryId }, include: ENTRY_INCLUDE }));
    expect(entryDto(await load(), false).attachmentCount).toBe(0);
    await run(() => prisma.attachment.create({ data: { workEntryId: entryId, kind: 'IMAGE', fileName: 'a.jpg', mimeType: 'image/jpeg', sizeBytes: 1, storageKey: `${T}/2026/c1.jpg` } }));
    expect(entryDto(await load(), false).attachmentCount).toBe(1);
  });
});
