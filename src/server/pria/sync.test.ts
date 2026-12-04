// Saatmine PRIA aseaine vastu (ajutine ettevõte): lisamine, ülekirjutamine, kustutamine, välja jätmine, vead, kadunud vastus.
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { prisma, authDb, runAsTenant } from '../db';
import { MockPriaTransport } from './mockTransport';
import { sendToPria } from './sync';
import { buildOverview } from './overview';
import { PriaRequestError } from './types';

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

describe('sendToPria parandused (ring 1)', () => {
  const lock = (since: Date | null) => run(async () => await prisma.priaYearState.updateMany({ where: { year: 2026 }, data: { sendingSince: since } }));
  const lockOf = () => run(async () => (await prisma.priaYearState.findFirstOrThrow({ where: { year: 2026 } })).sendingSince);

  it('lukk: käimasolev saatmine keelab teise, mock jääb tühjaks; lukk vabaneb ja aegunud lukk võetakse üle', async () => {
    const id = await newEntry('2026-05-01');
    await lock(new Date());
    await expect(send([id])).rejects.toThrow('PRIA saatmine selle aasta kohta juba käib, proovi hetke pärast uuesti');
    expect(mock.stored).toEqual([]);
    expect(await lockOf()).not.toBeNull(); // teise saatmise lukku ei vabastata
    await lock(new Date(Date.now() - 11 * 60_000));
    expect((await send([id])).added).toBe(1);
    expect(await lockOf()).toBeNull();
    await expect(send(['puudub'])).resolves.toBeDefined();
    expect(await lockOf()).toBeNull();
  });

  it('kaks samaaegset saatmist → ainult üks tegevus PRIA-s', async () => {
    const id = await newEntry('2026-05-02');
    const rs = await Promise.allSettled([send([id]), send([id])]);
    expect(rs.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(mock.stored).toHaveLength(1);
  });

  it('ebaõnnestunud DELETE: PENDING_DELETE jääb PENDING_DELETE ja läheb järgmisel korral kustutusse', async () => {
    const id = await newEntry('2026-05-03');
    await send([id]);
    const [s] = await syncsOf(id);
    await run(async () => await prisma.workEntry.delete({ where: { id } }));
    mock.deleteActivities = async (_u, _c, _y, ids) => ({ success: false, kustutatudTegevused: [], vigasedTegevused: ids.map((tegevus) => ({ tegevus, veateated: [{ kood: 'VIGA_099', kirjeldus: 'PRIA viga' }] })) });
    expect(await send([], [s.id])).toMatchObject({ deleted: 0, failed: 1 });
    const mid = await run(async () => await prisma.priaActivitySync.findUniqueOrThrow({ where: { id: s.id } }));
    expect([mid.status, (mid.lastErrors as any[])[0].kood]).toEqual(['PENDING_DELETE', 'VIGA_099']);
    expect(mock.stored).toHaveLength(1);
    delete (mock as any).deleteActivities;
    expect(await send([], [s.id])).toMatchObject({ deleted: 1, failed: 0 });
    expect(mock.stored).toEqual([]);
  });

  it('ebaõnnestunud DELETE: SENDING jääb SENDING, SENT muutub ERROR', async () => {
    const a = await newEntry('2026-05-04');
    await send([a]);
    await run(async () => await prisma.workEntry.update({ where: { id: a }, data: { priaExcluded: true } }));
    mock.deleteActivities = async (_u, _c, _y, ids) => ({ success: false, kustutatudTegevused: [], vigasedTegevused: ids.map((tegevus) => ({ tegevus, veateated: [{ kood: 'VIGA_099', kirjeldus: 'PRIA viga' }] })) });
    await send([a]);
    expect((await syncsOf(a))[0].status).toBe('ERROR');
    delete (mock as any).deleteActivities;
    expect((await send([a])).deleted).toBe(1); // ERROR + sentHash → uuesti DELETE
    const b = await newEntry('2026-05-05');
    mock.dropNextResponse = true;
    await send([b]); // SENDING
    await run(async () => await prisma.workEntry.update({ where: { id: b }, data: { priaExcluded: true } }));
    mock.deleteActivities = async (_u, _c, _y, ids) => ({ success: false, kustutatudTegevused: [], vigasedTegevused: ids.map((tegevus) => ({ tegevus, veateated: [{ kood: 'VIGA_099', kirjeldus: 'PRIA viga' }] })) });
    await send([b]);
    expect((await syncsOf(b))[0].status).toBe('SENDING');
    delete (mock as any).deleteActivities;
    expect((await send([b])).deleted).toBe(1);
    expect(mock.stored).toEqual([]);
  });

  it('orb: töötüüp pole enam PRIA töötüüp → PRIA tegevus kustutatakse', async () => {
    const id = await newEntry('2026-05-06');
    const wtId = await run(async () => (await prisma.fieldWork.findUniqueOrThrow({ where: { id: fwId } })).workTypeId);
    await send([id]);
    expect(mock.stored).toHaveLength(1);
    await run(async () => await prisma.workType.update({ where: { id: wtId }, data: { priaCode: null } }));
    try {
      expect(await send([id])).toMatchObject({ deleted: 1, failed: 0 });
      expect(mock.stored).toEqual([]);
      expect((await syncsOf(id))[0].status).toBe('DELETED');
    } finally {
      await run(async () => await prisma.workType.update({ where: { id: wtId }, data: { priaCode: 'Karjatamine' } }));
    }
  });

  it('vastus ei maini tegevust: rida jääb SENDING, järgmine kord VERIFY → PUT (ei duplikaati)', async () => {
    const id = await newEntry('2026-05-07');
    mock.omitNextSaved = 1;
    const r = await send([id]);
    expect([r.added, r.failed]).toEqual([0, 1]);
    const [s] = await syncsOf(id);
    expect([s.status, s.sentHash]).toEqual(['SENDING', null]);
    expect(mock.stored).toHaveLength(1);
    expect(await send([id])).toMatchObject({ added: 0, updated: 1 });
    expect(mock.stored).toHaveLength(1);
    expect((await syncsOf(id))[0].status).toBe('SENT');
  });

  it('kogu POST-partii PriaRequestError → aborted + lastErrors partii ridadel, rida jääb SENDING', async () => {
    const id = await newEntry('2026-05-08');
    mock.saveActivities = async () => { throw new PriaRequestError([{ kood: 'VIGA_001', kirjeldus: 'Õigus puudub' }]); };
    const r = await send([id]);
    expect(r.aborted).toContain('VIGA_001');
    const [s] = await syncsOf(id);
    expect([s.status, (s.lastErrors as any[])[0].kood]).toEqual(['SENDING', 'VIGA_001']);
  });

  it('lukk: vabastamine puudutab ainult oma lukku (üle võetud lukk jääb alles)', async () => {
    const id = await newEntry('2026-05-09');
    const other = new Date(Date.now() + 60_000);
    other.setMilliseconds(0);
    const orig = mock.saveActivities.bind(mock);
    mock.saveActivities = async (...a) => { await lock(other); return orig(...a); }; // teine saatmine võttis aegunud luku üle
    await send([id]);
    expect((await lockOf())?.getTime()).toBe(other.getTime());
  });
});

describe('koondvaade → saatmine (orvud, välja jäetud, sünkroonrea filter)', () => {
  beforeEach(async () => { await run(async () => await prisma.priaYearState.updateMany({ where: { year: 2026 }, data: { sendingSince: null } })); }); // eelmine test võib luku jätta
  const setPria = async (code: string | null) => {
    const wtId = await run(async () => (await prisma.fieldWork.findUniqueOrThrow({ where: { id: fwId } })).workTypeId);
    await run(async () => await prisma.workType.update({ where: { id: wtId }, data: { priaCode: code } }));
  };
  const rowOf = async (id: string) => (await run(async () => await buildOverview(2026))).rows.find((r) => r.entryId === id);
  const sendRow = (r: NonNullable<Awaited<ReturnType<typeof rowOf>>>) => send(r.entryId ? [r.entryId] : [], r.entryId ? [] : r.syncIds);

  it('töötüüp muutub mitte-PRIA-ks: koondvaade näitab PENDING_DELETE, saatmine kustutab PRIA-st', async () => {
    const id = await newEntry('2026-06-01');
    await send([id]);
    expect(mock.stored).toHaveLength(1);
    try {
      await setPria(null);
      const row = await rowOf(id);
      expect(row).toMatchObject({ status: 'PENDING_DELETE', entryId: id, workName: 'Künd', date: '2026-06-01', parts: 1 });
      expect(await sendRow(row!)).toMatchObject({ deleted: 1, failed: 0 });
      expect(mock.stored).toEqual([]);
      expect((await syncsOf(id))[0].status).toBe('DELETED');
      expect(await rowOf(id)).toBeUndefined(); // kustutatud, rohkem ei näidata
    } finally { await setPria('Karjatamine'); }
  });

  it('välja jäetud kanne: koondvaade PENDING_DELETE → saatmine kustutab → EXCLUDED', async () => {
    const id = await newEntry('2026-06-02');
    await send([id]);
    await run(async () => await prisma.workEntry.update({ where: { id }, data: { priaExcluded: true } }));
    const row = await rowOf(id);
    expect(row?.status).toBe('PENDING_DELETE');
    expect(await sendRow(row!)).toMatchObject({ deleted: 1 });
    expect(mock.stored).toEqual([]);
    expect((await rowOf(id))?.status).toBe('EXCLUDED');
  });

  it('syncIds: teise aasta või mitte-PENDING_DELETE rida ei kustutata selle aasta all', async () => {
    const id = await newEntry('2026-06-03');
    await send([id]);
    const [s] = await syncsOf(id);
    await run(async () => await prisma.workEntry.delete({ where: { id } }));
    const upd = (data: object) => run(async () => await prisma.priaActivitySync.update({ where: { id: s.id }, data }));
    await upd({ year: 2025 });
    expect(await send([], [s.id])).toMatchObject({ deleted: 0 });
    expect(mock.stored).toHaveLength(1);
    await upd({ year: 2026, status: 'SENT' });
    expect(await send([], [s.id])).toMatchObject({ deleted: 0 });
    expect(mock.stored).toHaveLength(1);
    await upd({ status: 'PENDING_DELETE' });
    expect(await send([], [s.id])).toMatchObject({ deleted: 1 });
    expect(mock.stored).toEqual([]);
  });
});
