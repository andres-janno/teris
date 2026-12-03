// Saatmine PRIA aseaine vastu (ajutine ettevõte): lisamine, ülekirjutamine, kustutamine, välja jätmine, vead, kadunud vastus.
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { prisma, authDb, runAsTenant } from '../db';
import { MockPriaTransport } from './mockTransport';
import { sendToPria } from './sync';

const T = `test-tenant-priasync-${process.pid}`;
const run = <R>(fn: () => Promise<R>) => runAsTenant(T, fn);
const u = { country: 'EST', personalCode: '38001010000' };
const F = '11111111-1111-4111-8111-111111111111';
let mock: MockPriaTransport;
let fwId = '', userId = '';

const send = (entryIds: string[], syncIds: string[] = []) => run(async () => await sendToPria({ year: 2026, entryIds, syncIds, user: u, userId, clientId: 1, transport: mock }));
const newEntry = (date = '2026-04-10', areaHa = 10) => run(async () => (await prisma.workEntry.create({ data: { fieldWorkId: fwId, date: new Date(`${date}T00:00:00Z`), areaHa } })).id);
const syncsOf = (id: string) => run(async () => await prisma.priaActivitySync.findMany({ where: { workEntryId: id }, orderBy: { partNo: 'asc' } }));

beforeAll(async () => {
  await authDb().tenant.create({ data: { id: T, name: 'Saatmine OÜ' } });
  await run(async () => {
    userId = (await prisma.user.create({ data: { username: `priasync-${process.pid}`, passwordHash: '' } })).id;
    const pf = await prisma.priaField.create({ data: { year: 2026, exchangeId: F, fieldNo: '1', areaHa: 10, geometry: {}, raw: {}, fetchedAt: new Date() } });
    await prisma.priaYearState.create({ data: { year: 2026, fetchedAt: new Date() } });
    const field = await prisma.field.create({ data: { num: '1', name: 'P', fieldCode: '64812345678' } });
    const fs = await prisma.fieldSeason.create({ data: { fieldId: field.id, year: 2026, areaHa: 10, crop: 'Nisu', geometry: {}, priaFieldId: pf.id, priaLinkMode: 'AUTO' } });
    const wt = await prisma.workType.create({ data: { name: 'Künd', phase: 'PREPARATION', priaCode: 'Karjatamine' } });
    fwId = (await prisma.fieldWork.create({ data: { fieldSeasonId: fs.id, workTypeId: wt.id, phase: 'PREPARATION' } })).id;
  });
});

beforeEach(() => {
  mock = new MockPriaTransport();
  mock.fieldsByYear.set(2026, [{ aasta: 2026, andmevahetuseId: F, geom: { type: 'Polygon', coordinates: [] }, massiivXyId: null, poldNr: '1', poldPindala: 10, pollukultuur: null }]);
});

afterAll(async () => {
  await run(async () => {
    await prisma.priaActivitySync.deleteMany({}); await prisma.priaYearState.deleteMany({}); await prisma.workEntry.deleteMany({});
    await prisma.fieldWork.deleteMany({}); await prisma.workType.deleteMany({}); await prisma.fieldSeason.deleteMany({});
    await prisma.field.deleteMany({}); await prisma.priaField.deleteMany({}); await prisma.user.deleteMany({});
  });
  await authDb().tenant.delete({ where: { id: T } });
});

describe('sendToPria', () => {
  it('lisamine → ülekirjutamine → välja jätmine kustutab', async () => {
    const id = await newEntry();
    expect(await send([id])).toMatchObject({ added: 1, failed: 0, aborted: null });
    const [s] = await syncsOf(id);
    expect([s.status, mock.stored.map((a) => a.andmevahetuseId)]).toEqual(['SENT', [s.exchangeId]]);
    expect(await send([id])).toMatchObject({ added: 0, updated: 0 }); // muutuseta
    await run(async () => await prisma.workEntry.update({ where: { id }, data: { areaHa: 8 } }));
    expect(await send([id])).toMatchObject({ updated: 1 });
    expect(mock.stored[0].pindala).toBe(8);
    await run(async () => await prisma.workEntry.update({ where: { id }, data: { priaExcluded: true } }));
    expect(await send([id])).toMatchObject({ deleted: 1 });
    expect(mock.stored).toEqual([]);
    expect((await syncsOf(id))[0].status).toBe('DELETED');
  });

  it('kustutatud kanne → PENDING_DELETE rida saadetakse syncIds kaudu', async () => {
    const id = await newEntry('2026-04-11');
    await send([id]);
    const [s] = await syncsOf(id);
    await run(async () => await prisma.workEntry.delete({ where: { id } }));
    expect(await send([], [s.id])).toMatchObject({ deleted: 1 });
    expect(mock.stored).toEqual([]);
    expect((await run(async () => await prisma.priaActivitySync.findUniqueOrThrow({ where: { id: s.id } }))).status).toBe('DELETED');
  });

  it('PRIA viga → ERROR koos PRIA tekstiga, teised lähevad läbi', async () => {
    // Terise andmetes on PRIA põld 10 ha (ehitaja lubab ≤ 20 ha), aseaine PRIA-s 5 ha → 12 ha tegevuse lükkab tagasi PRIA, mitte ehitaja
    mock.fieldsByYear.get(2026)![0].poldPindala = 5;
    const ok = await newEntry('2026-04-12', 10);
    const bad = await newEntry('2026-04-12', 12);
    const r = await send([ok, bad]);
    expect([r.added, r.failed]).toEqual([1, 1]);
    const [s] = await syncsOf(bad);
    expect([s.status, s.sentHash, (s.lastErrors as any[])[0].kirjeldus]).toEqual(['ERROR', null, expect.stringContaining('pindala')]);
  });

  it('VIGA_037 katkestab, midagi ei märgita saadetuks', async () => {
    const id = await newEntry('2026-04-13');
    mock.closed = true;
    const r = await send([id]);
    expect(r.aborted).toBe('PRIA ei võta praegu vastu, proovi hiljem');
    const rows = await syncsOf(id);
    expect(rows.every((x) => x.status === 'SENDING' && x.sentHash === null)).toBe(true);
  });

  it('kadunud vastus + kordus → PUT, mitte duplikaat', async () => {
    const id = await newEntry('2026-04-14');
    mock.dropNextResponse = true;
    expect((await send([id])).aborted).not.toBeNull();
    expect((await syncsOf(id))[0].status).toBe('SENDING');
    const r = await send([id]);
    expect([r.added, r.updated, r.aborted]).toEqual([0, 1, null]);
    expect(mock.stored).toHaveLength(1);
    expect((await syncsOf(id))[0].status).toBe('SENT');
  });

  it('kadunud vastus + PUT-i viga → jääb SENDING, järgmine kord PUT (mitte POST duplikaat)', async () => {
    mock.fieldsByYear.get(2026)![0].poldPindala = 5;
    const id = await newEntry('2026-04-16', 8);
    mock.dropNextResponse = true;
    await send([id]);
    await run(async () => await prisma.workEntry.update({ where: { id }, data: { areaHa: 12 } }));
    const r = await send([id]);
    expect([r.updated, r.failed]).toEqual([0, 1]);
    expect((await syncsOf(id))[0].status).toBe('SENDING');
    await run(async () => await prisma.workEntry.update({ where: { id }, data: { areaHa: 8 } }));
    expect((await send([id])).updated).toBe(1);
    expect(mock.stored).toHaveLength(1);
    expect((await syncsOf(id))[0].status).toBe('SENT');
  });

  it('esimene saatmine nõuab toomist', async () => {
    await run(async () => await prisma.priaYearState.deleteMany({}));
    await expect(send([await newEntry('2026-04-15')])).rejects.toThrow('Too enne PRIA andmed');
    await run(async () => await prisma.priaYearState.create({ data: { year: 2026, fetchedAt: new Date() } }));
  });
});
