// Ehitaja sisendid andmebaasist (ajutine ettevõte).
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { prisma, authDb, runAsTenant } from '../db';
import { loadEntryContexts } from './context';

const T = `test-tenant-priactx-${process.pid}`;
const run = <R>(fn: () => Promise<R>) => runAsTenant(T, fn);
let entryId = '';

beforeAll(async () => {
  await authDb().tenant.create({ data: { id: T, name: 'Kontekst OÜ' } });
  await run(async () => {
    const pf = await prisma.priaField.create({ data: { year: 2026, exchangeId: '11111111-1111-4111-8111-111111111111', fieldNo: '1', areaHa: 9.5, geometry: {}, raw: {}, fetchedAt: new Date() } });
    const field = await prisma.field.create({ data: { num: '1', name: 'Kodupõld', fieldCode: '64812345678' } });
    const fs = await prisma.fieldSeason.create({ data: { fieldId: field.id, year: 2026, areaHa: 10, crop: 'Nisu', geometry: {}, priaFieldId: pf.id, priaLinkMode: 'AUTO' } });
    const wt = await prisma.workType.create({ data: { name: 'Pritsimine', phase: 'CARE', priaCode: 'Taimekaitsevahendi kasutamine', usesMaterials: true } });
    const wt2 = await prisma.workType.create({ data: { name: 'Muu töö', phase: 'CARE' } });
    const fw = await prisma.fieldWork.create({ data: { fieldSeasonId: fs.id, workTypeId: wt.id, phase: 'CARE' } });
    const fw2 = await prisma.fieldWork.create({ data: { fieldSeasonId: fs.id, workTypeId: wt2.id, phase: 'CARE' } });
    const worker = await prisma.relatedParty.create({ data: { name: 'Jaan Tamm' } });
    const cat = await prisma.articleCategory.create({ data: { name: 'Taimekaitse', group: 'CONSUMABLE' } });
    const art = await prisma.article.create({ data: { name: 'Balaya', categoryId: cat.id, unit: 'l' } });
    const e = await prisma.workEntry.create({ data: { fieldWorkId: fw.id, date: new Date('2026-05-02T00:00:00Z'), workerId: worker.id, areaHa: 8,
      lines: { create: [{ kind: 'MATERIAL', articleId: art.id, label: 'Balaya', quantity: 8, unit: 'l', ratePerHa: 1 }, { kind: 'LABOR', label: 'Töö', quantity: 2, unit: 'h' }] } } });
    entryId = e.id;
    await prisma.workEntry.create({ data: { fieldWorkId: fw2.id, date: new Date('2026-05-03T00:00:00Z') } });
  });
});

afterAll(async () => {
  await run(async () => {
    await prisma.workEntryLine.deleteMany({}); await prisma.workEntry.deleteMany({}); await prisma.fieldWork.deleteMany({});
    await prisma.workType.deleteMany({}); await prisma.article.deleteMany({}); await prisma.articleCategory.deleteMany({}); await prisma.relatedParty.deleteMany({});
    await prisma.fieldSeason.deleteMany({}); await prisma.field.deleteMany({}); await prisma.priaField.deleteMany({});
  });
  await authDb().tenant.delete({ where: { id: T } });
});

describe('loadEntryContexts', () => {
  it('ainult PRIA tegevusega kanded; read ilma töö/masina ridadeta; töötaja ja PRIA põld', async () => {
    const ctx = await run(() => loadEntryContexts(2026));
    expect(ctx.map((c) => c.entryId)).toEqual([entryId]);
    const c = ctx[0];
    expect([c.fieldName, c.workName, c.date, c.input.activityName, c.input.entry.workerName, c.input.tenantName]).toEqual(['Kodupõld', 'Pritsimine', '2026-05-02', 'Taimekaitsevahendi kasutamine', 'Jaan Tamm', 'Kontekst OÜ']);
    expect(c.input.priaField).toEqual({ exchangeId: '11111111-1111-4111-8111-111111111111', areaHa: 9.5 });
    expect(c.input.lines.map((l) => [l.kind, l.label, l.article?.name])).toEqual([['MATERIAL', 'Balaya', 'Balaya']]);
  });
});
