// „Too PRIA andmed“ aseaine vastu (ajutine ettevõte).
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { prisma, authDb, runAsTenant } from '../db';
import { MockPriaTransport } from './mockTransport';
import { PriaUnavailableError } from './types';
import { fetchPriaData, fallbackPart, priaPhosphorus } from './fetchPria';
import type { BuildLine } from './buildActivity';

const T = `test-tenant-priafetch-${process.pid}`;
const run = <R>(fn: () => Promise<R>) => runAsTenant(T, fn);
const u = { country: 'EST', personalCode: '38001010000' };
const F1 = '11111111-1111-4111-8111-111111111111', F2 = '22222222-2222-4222-8222-222222222222';
// L-EST97 ruut (500 m) ja sama ruut WGS84-s Terise hooajal
const lestSq = (x: number): GeoJSON.Polygon => ({ type: 'Polygon', coordinates: [[[x, 6500000], [x + 500, 6500000], [x + 500, 6500500], [x, 6500500], [x, 6500000]]] });
let seasonId = 0, entryId = '';
// Klassifikaatorite värskendus on süstitud: päris platvormi seisurida jääb puutumata (testid jooksevad paralleelselt)
const deps = { refreshClassifiers: async () => 0, recordClassifierError: async (_m: string, _n: Date) => {} };
const go = (transport: MockPriaTransport = mock, d = deps) => run(() => fetchPriaData({ year: 2026, user: u, userName: 'tester', clientId: 1, transport, deps: d }));
const mock = new MockPriaTransport();

beforeAll(async () => {
  await authDb().tenant.create({ data: { id: T, name: 'Toomine OÜ' } });
  const { lestToWgs } = await import('./geometry');
  mock.fieldsByYear.set(2026, [
    { aasta: 2026, andmevahetuseId: F1, geom: lestSq(600000), massiivXyId: '64812345678', poldNr: '1', poldPindala: 25, pollukultuur: null },
    { aasta: 2026, andmevahetuseId: F2, geom: lestSq(610000), massiivXyId: '64899999999', poldNr: '7', poldPindala: 25, pollukultuur: null }
  ]);
  mock.stored.push({ aasta: 2026, andmevahetuseId: '33333333-3333-4333-8333-333333333333', poldAndmevahetuseId: F1, tegevus: 'SAAGIKORISTUS', pindala: 25,
    algus: Date.parse('2026-04-20T06:00:00Z'), lopp: Date.parse('2026-04-20T06:00:00Z') });
  mock.stored.push({ aasta: 2026, andmevahetuseId: '44444444-4444-4444-8444-444444444444', poldAndmevahetuseId: F2, tegevus: 'SAAGIKORISTUS', pindala: 25,
    algus: Date.parse('2026-04-21T22:30:00Z'), lopp: Date.parse('2026-04-21T22:30:00Z') }); // 22.04 kell 01:30 Tallinnas
  await run(async () => {
    const field = await prisma.field.create({ data: { num: '1', name: 'Kodu', fieldCode: '64812345678' } });
    const fs = await prisma.fieldSeason.create({ data: { fieldId: field.id, year: 2026, num: '1', areaHa: 25, crop: 'Nisu', geometry: lestToWgs(lestSq(600000)) as any } });
    seasonId = fs.id;
    const wt = await prisma.workType.create({ data: { name: 'Koristus', phase: 'HARVEST', priaCode: 'Saagikoristus' } });
    const fw = await prisma.fieldWork.create({ data: { fieldSeasonId: fs.id, workTypeId: wt.id, phase: 'HARVEST' } });
    entryId = (await prisma.workEntry.create({ data: { fieldWorkId: fw.id, date: new Date('2026-04-21T00:00:00Z') } })).id;
  });
});

afterAll(async () => {
  await run(async () => {
    await prisma.priaActivitySync.deleteMany({}); await prisma.priaYearState.deleteMany({});
    await prisma.workEntry.deleteMany({}); await prisma.fieldWork.deleteMany({}); await prisma.workType.deleteMany({});
    await prisma.fieldSeason.deleteMany({}); await prisma.field.deleteMany({}); await prisma.priaField.deleteMany({});
  });
  await authDb().tenant.delete({ where: { id: T } });
});

describe('fetchPriaData', () => {
  it('salvestab põllud, seob automaatselt, seob olemasoleva tegevuse, ülejäänu „Ainult PRIA-s“', async () => {
    const s = await go();
    expect(s).toMatchObject({ fields: 2, autoLinked: 1, activitiesLinked: 1, priaOnly: 1 });
    const season = await run(async () => await prisma.fieldSeason.findUniqueOrThrow({ where: { id: seasonId }, include: { priaField: true } }));
    expect([season.priaField?.exchangeId, season.priaLinkMode]).toEqual([F1, 'AUTO']);
    const sync = await run(async () => await prisma.priaActivitySync.findFirstOrThrow({ where: { workEntryId: entryId } }));
    expect([sync.exchangeId, sync.status, sync.priaFieldExchangeId]).toEqual(['33333333-3333-4333-8333-333333333333', 'SENT', F1]);
    const state = await run(async () => await prisma.priaYearState.findFirstOrThrow({ where: { year: 2026 } }));
    expect((state.priaOnly as any[]).map((a) => [a.exchangeId, a.date])).toEqual([['44444444-4444-4444-8444-444444444444', '2026-04-22']]); // Tallinna päev
  });

  it('PRIA-st kadunud põld eemaldab seose ja kirje', async () => {
    mock.fieldsByYear.set(2026, mock.fieldsByYear.get(2026)!.filter((f) => f.andmevahetuseId !== F1));
    const s = await go();
    expect(s.unlinkedRemoved).toBe(1);
    const season = await run(async () => await prisma.fieldSeason.findUniqueOrThrow({ where: { id: seasonId } }));
    expect([season.priaFieldId, season.priaLinkMode]).toEqual([null, null]);
  });

  it('aegunud automaatne seos eemaldatakse, käsitsi seost ei puututa', async () => {
    const orig = (await mock.fields(u, 1, 2026)).length; // F1 on eelmise testi järel puudu
    expect(orig).toBe(1);
    mock.fieldsByYear.set(2026, [
      { aasta: 2026, andmevahetuseId: F1, geom: lestSq(600000), massiivXyId: '64812345678', poldNr: '1', poldPindala: 25, pollukultuur: null },
      { aasta: 2026, andmevahetuseId: F2, geom: lestSq(610000), massiivXyId: '64899999999', poldNr: '7', poldPindala: 25, pollukultuur: null }
    ]);
    await go();
    expect((await run(async () => await prisma.fieldSeason.findUniqueOrThrow({ where: { id: seasonId } }))).priaLinkMode).toBe('AUTO');
    // F1 kuju liigub mujale: seos ei kvalifitseeru enam
    mock.fieldsByYear.get(2026)![0].geom = lestSq(700000);
    const s = await go();
    expect(s.unlinkedRemoved).toBe(1);
    const cleared = await run(async () => await prisma.fieldSeason.findUniqueOrThrow({ where: { id: seasonId } }));
    expect([cleared.priaFieldId, cleared.priaLinkMode]).toEqual([null, null]);
    // käsitsi seos jääb alles
    const pf = await run(async () => await prisma.priaField.findFirstOrThrow({ where: { exchangeId: F1 } }));
    await run(async () => await prisma.fieldSeason.update({ where: { id: seasonId }, data: { priaFieldId: pf.id, priaLinkMode: 'MANUAL' } }));
    await go();
    const kept = await run(async () => await prisma.fieldSeason.findUniqueOrThrow({ where: { id: seasonId } }));
    expect([kept.priaFieldId, kept.priaLinkMode]).toEqual([pf.id, 'MANUAL']);
  });

  it('klassifikaatorite võrguviga ei katkesta toomist ja salvestatakse', async () => {
    const recorded: string[] = [];
    const failing = { refreshClassifiers: async () => { throw new PriaUnavailableError('võrk maas'); }, recordClassifierError: async (m: string) => { recorded.push(m); } };
    const s = await go(mock, failing);
    expect(s.fields).toBe(2);
    expect(recorded).toEqual(['võrk maas']);
  });

  it('tegevuste päring ebaõnnestub: ühtegi põldu ega seost ei muudeta', async () => {
    const before = await run(async () => ({ f: await prisma.priaField.findMany({ orderBy: { exchangeId: 'asc' } }), s: await prisma.fieldSeason.findMany(), a: await prisma.priaActivitySync.count() }));
    const broken = Object.create(mock) as MockPriaTransport;
    broken.activities = async () => { throw new PriaUnavailableError(); };
    mock.fieldsByYear.get(2026)!.push({ aasta: 2026, andmevahetuseId: '55555555-5555-4555-8555-555555555555', geom: lestSq(620000), massiivXyId: null, poldNr: '9', poldPindala: 25, pollukultuur: null });
    await expect(go(broken)).rejects.toThrow(PriaUnavailableError);
    const after = await run(async () => ({ f: await prisma.priaField.findMany({ orderBy: { exchangeId: 'asc' } }), s: await prisma.fieldSeason.findMany(), a: await prisma.priaActivitySync.count() }));
    expect(after).toEqual(before);
    mock.fieldsByYear.get(2026)!.pop();
  });

  it('teine toomine on idempotentne', async () => {
    const snap = async () => run(async () => ({
      fields: await prisma.priaField.count({ where: { year: 2026 } }), syncs: await prisma.priaActivitySync.count({ where: { year: 2026 } }),
      only: (await prisma.priaYearState.findFirstOrThrow({ where: { year: 2026 } })).priaOnly
    }));
    mock.fieldsByYear.set(2026, mock.fieldsByYear.get(2026)!.map((f) => (f.andmevahetuseId === F1 ? { ...f, geom: lestSq(600000) } : f)));
    await go();
    const first = await snap();
    await go();
    expect(await snap()).toEqual(first);
    expect(first.fields).toBe(2);
  });
});

type Art = NonNullable<BuildLine['article']>;
const ART: Art = { name: 'X', offRegister: false, plantProtectionRegNo: null, fertilizerRegNo: null, priaRegister: null, priaSpec: null, variety: null };
const line = (o: { label?: string; article?: Partial<Art> }): BuildLine => ({
  kind: 'MATERIAL', articleId: null, label: o.label ?? 'X', quantity: 1, unit: 'kg', ratePerHa: null, priaRegister: null, priaKind: null, priaSpec: null,
  nKgHa: null, pKgHa: null, kKgHa: null, priaSeedCertificate: null, priaTreated: null, priaResown: null, priaCatchCrop: null, priaUndersown: null,
  article: o.article ? { ...ART, ...o.article } : null
});

describe('fallbackPart', () => {
  it('tooteta tüüp: ainult põld, tegevus ja kuupäev', () => {
    expect(fallbackPart(F1, 'SAAGIKORISTUS', '2026-05-02')).toHaveLength(1);
    expect(fallbackPart(undefined, 'SAAGIKORISTUS', '2026-05-02')).toEqual([]);
  });
  it('tootega tüüp: ridadeta pole kandidaati, ridadega toote võti (registrinumber või nimi)', () => {
    expect(fallbackPart(F1, 'VAETAMINE', '2026-05-02')).toEqual([]);
    const parts = fallbackPart(F1, 'VAETAMINE', '2026-05-02', [line({ article: { name: 'NPK', fertilizerRegNo: '123' } }), line({ label: 'Sõnnik' })]);
    expect(parts.map((p) => p.lisaomadused)).toEqual([{ vaetamine: { materjalid: [{ klfId: '123' }] } }, { vaetamine: { materjalid: [{ tooteNimi: 'Sõnnik' }] } }]);
    const sow = fallbackPart(F1, 'KULVAMINE', '2026-05-02', [line({ article: { name: 'Nisu', variety: { name: 'Troy', srid: null } } })]);
    expect(sow[0].lisaomadused).toEqual({ kulvamine: { sordid: [{ sordiNimi: 'Troy' }] } });
  });
});

describe('priaPhosphorus', () => {
  const act = (tegevus: string, v?: object) => ({ aasta: 2026, andmevahetuseId: 'a', poldAndmevahetuseId: F1, tegevus, pindala: 1, algus: 0, lopp: 0, ...(v ? { lisaomadused: { vaetamine: v } } : {}) }) as any;
  it('võtab PRIA väärtuse, mitmest osast võidab „jah“, muud tegevused ja tühi väli vahele', () => {
    const m = priaPhosphorus([
      { workEntryId: 'e1', activity: act('VAETAMINE', { suurFosforiKogus: false }) },
      { workEntryId: 'e2', activity: act('VAETAMINE', { suurFosforiKogus: false }) },
      { workEntryId: 'e2', activity: act('VAETAMINE', { suurFosforiKogus: true, fosforiSisaldus: 120, mullaprooviAasta: 2024 }) },
      { workEntryId: 'e3', activity: act('VAETAMINE', {}) },
      { workEntryId: 'e4', activity: act('KULVAMINE') }
    ]);
    expect([...m]).toEqual([['e1', { high: false, content: null, year: null }], ['e2', { high: true, content: 120, year: 2024 }]]);
  });
});
