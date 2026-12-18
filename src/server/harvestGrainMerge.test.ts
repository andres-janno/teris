// Kultuuri vilja muutmine liidab sama hooaja lahtised partiid (ajutine ettevõte, live-andmebaas).
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Readable } from 'stream';
import type { IncomingMessage, ServerResponse } from 'http';
import { handleApiRequest } from './apiHandler';
import { hashToken } from './auth';
import { prisma, authDb, runAsTenant, tenantTransaction } from './db';
import { applyEntryHarvest } from './harvestLots';
import { buildEntryLines } from './fieldWorkRules';
import { previewGrainMerge, applyGrainMerge } from './harvestGrainMerge';
import { lotOverview } from './harvestYield';
import { harvestWriteTools } from './mcp/tools/harvest';

const T = `test-tenant-grainmerge-${process.pid}`;
const run = <R>(fn: () => Promise<R>): Promise<R> => runAsTenant(T, async () => await fn());
const tx = <R>(fn: (t: any) => Promise<R>) => run(() => tenantTransaction(fn));
const d = (s: string) => new Date(`${s}T00:00:00Z`);
const draft = () => buildEntryLines({ harvest: { tonnes: null, ratePerHa: null, priaKind: null, priaSpec: null, withBunkers: true } });
const input = (fieldSeasonId: number) => ({ fieldSeasonId, areaHa: null, fieldAreaHa: 10, bunkers: 4, manual: false, requestedLotId: null, old: null });
const s = { tali: '', suvi: '', fsTali: 0, fsSuvi: 0, fwTali: '', fwSuvi: '', lotTali: '', lotSuvi: '' };

// Koristuskanne partiis
const entry = (fieldWorkId: string, lotId: string, bunkers: number) => run(() => prisma.workEntry.create({
  data: { fieldWorkId, date: d('2026-08-01'), harvestLotId: lotId, harvestBunkers: bunkers, lines: { create: [{ kind: 'HARVEST', label: 'Saak', quantity: 0, unit: 't' }] } }
}));

beforeAll(async () => {
  await authDb().tenant.create({ data: { id: T, name: 'Test vilja liitmine' } });
  await run(async () => {
    const wt = await prisma.workType.create({ data: { name: 'Testkoristus', phase: 'HARVEST' } });
    for (const [k, name] of [['tali', 'Talioder'], ['suvi', 'Suvioder']] as const) {
      s[k] = (await prisma.crop.create({ data: { id: `crop-${k}-${T}`, name } })).id;
      const f = await prisma.field.create({ data: { num: k, name: `Põld ${k}`, fieldCode: `GM-${k}` } });
      const fs = (await prisma.fieldSeason.create({ data: { fieldId: f.id, year: 2026, areaHa: 10, crop: name, cropId: s[k], geometry: {} } })).id;
      const fw = (await prisma.fieldWork.create({ data: { fieldSeasonId: fs, workTypeId: wt.id, phase: 'HARVEST' } })).id;
      if (k === 'tali') { s.fsTali = fs; s.fwTali = fw; } else { s.fsSuvi = fs; s.fwSuvi = fw; }
    }
  });
  s.lotTali = (await tx((t) => applyEntryHarvest(t, draft(), input(s.fsTali))))!;
  s.lotSuvi = (await tx((t) => applyEntryHarvest(t, draft(), input(s.fsSuvi))))!;
  await entry(s.fwTali, s.lotTali, 4);
  await entry(s.fwSuvi, s.lotSuvi, 6);
  await run(async () => {
    const tali = await prisma.harvestLot.findUniqueOrThrow({ where: { id: s.lotTali } });
    await prisma.harvestLotWeighing.create({ data: { lotId: s.lotTali, date: d('2026-08-02'), tonnes: 10 } });
    await prisma.harvestLotCost.create({ data: { lotId: s.lotSuvi, date: d('2026-08-03'), articleId: tali.articleId, quantity: 1 } });
    // Eelmise aasta suletud suviodra partii oma artikliga
    const s25 = await prisma.season.create({ data: { year: 2025, name: 'Hooaeg 2025' } });
    const cat = (await prisma.article.findUniqueOrThrow({ where: { id: tali.articleId } })).categoryId;
    const old = await prisma.article.create({ data: { name: 'Suvioder vana', categoryId: cat, unit: 't' } });
    await prisma.harvestLot.create({ data: { name: 'Suvioder 2025', grainName: 'Suvioder', status: 'CLOSED', seasonId: s25.id, cropId: s.suvi, articleId: old.id, warehouseId: tali.warehouseId } });
  });
});

afterAll(async () => {
  await run(async () => {
    await prisma.workEntry.deleteMany({});
    await prisma.harvestLotCost.deleteMany({});
    await prisma.harvestLotWeighing.deleteMany({});
    await prisma.harvestLot.deleteMany({});
    await prisma.fieldWork.deleteMany({});
    await prisma.workType.deleteMany({});
    await prisma.fieldSeason.deleteMany({});
    await prisma.articleStock.deleteMany({});
    await prisma.warehouse.deleteMany({});
    await prisma.field.deleteMany({});
    await prisma.article.deleteMany({});
    await prisma.articleCategory.deleteMany({});
    await prisma.crop.deleteMany({});
    await prisma.season.deleteMany({});
  }).catch((e) => console.error('Testi puhastus ebaõnnestus', e));
  await authDb().tenant.deleteMany({ where: { id: T } });
});

describe('vilja muutmine liidab partiid', () => {
  it('esimene kultuur viljaga: liitmist pole, partii ja artiklid saavad vilja nime', async () => {
    expect((await tx((t) => previewGrainMerge(t, s.tali, 'Oder'))).merges).toEqual([]);
    await tx((t) => applyGrainMerge(t, s.tali, 'Oder'));
    const lot = await run(() => prisma.harvestLot.findUniqueOrThrow({ where: { id: s.lotTali }, include: { article: true, bunkerArticle: true } }));
    expect(lot).toMatchObject({ name: 'Oder 2026', grainName: 'Oder' });
    expect(lot.article.name).toBe('Oder terad');
    expect(lot.bunkerArticle!.name).toBe('Oder punkrid');
    expect((await run(() => prisma.crop.findUniqueOrThrow({ where: { id: s.tali } }))).harvestGrain).toBe('Oder');
  });

  it('teise kultuuri eelvaade näitab liidetavat ja suletud partiid', async () => {
    const p = await tx((t) => previewGrainMerge(t, s.suvi, ' oder'));
    expect(p.merges).toEqual([{ year: 2026, target: { id: s.lotTali, name: 'Oder 2026' }, merged: [{ id: s.lotSuvi, name: 'Suvioder 2026' }], newName: 'Oder 2026' }]);
    expect(p.closedLeft).toEqual(['Suvioder 2025']);
  });

  it('liitmine tõstab kanded, kaalumised ja kulud; punkrid ühisel artiklil; vana artikkel mitteaktiivne', async () => {
    const suviLot = await run(() => prisma.harvestLot.findUniqueOrThrow({ where: { id: s.lotSuvi } }));
    await tx((t) => applyGrainMerge(t, s.suvi, 'Oder'));
    const lot = await run(() => prisma.harvestLot.findUniqueOrThrow({ where: { id: s.lotTali }, include: { entries: true, weighings: true, costs: true } }));
    expect(lot.name).toBe('Oder 2026');
    expect(lot.entries.map((e) => e.harvestBunkers).sort()).toEqual([4, 6]);
    expect(lot.weighings).toHaveLength(1);
    expect(lot.costs).toHaveLength(1);
    expect(await run(() => prisma.harvestLot.count({ where: { id: s.lotSuvi } }))).toBe(0);
    expect(await run(() => prisma.harvestLot.count({ where: { name: 'Suvioder 2025', status: 'CLOSED' } }))).toBe(1);
    const qty = (articleId: string) => run(() => prisma.articleStock.aggregate({ where: { articleId }, _sum: { qty: true } })).then((r) => r._sum.qty ?? 0);
    expect(await qty(lot.bunkerArticleId!)).toBe(10);
    expect(await qty(suviLot.bunkerArticleId!)).toBe(0);
    expect((await run(() => prisma.article.findUniqueOrThrow({ where: { id: suviLot.articleId } }))).isActive).toBe(false);
    expect((await run(() => prisma.article.findUniqueOrThrow({ where: { id: suviLot.bunkerArticleId! } }))).isActive).toBe(false);
  });

  it('sulgemise hoiatus näitab mõlema kultuuri koristamata põlde', async () => {
    await run(async () => {
      const f = await prisma.field.create({ data: { num: 'k3', name: 'Põld kolm', fieldCode: 'GM-k3' } });
      await prisma.fieldSeason.create({ data: { fieldId: f.id, year: 2026, areaHa: 5, crop: 'Suvioder', cropId: s.suvi, geometry: {} } });
    });
    expect((await tx((t) => lotOverview(t, s.lotTali))).missingFields).toEqual(['k3 Põld kolm']);
  });

  it('uus suviodra kanne läheb ühisesse partiisse; viljast eemaldamisel kultuuri enda partiisse', async () => {
    expect(await tx((t) => applyEntryHarvest(t, draft(), input(s.fsSuvi)))).toBe(s.lotTali);
    await tx((t) => applyGrainMerge(t, s.suvi, null));
    expect(await tx((t) => applyEntryHarvest(t, draft(), input(s.fsSuvi)))).not.toBe(s.lotTali);
    expect(await run(() => prisma.workEntry.count({ where: { harvestLotId: s.lotTali } }))).toBe(2); // senised kanded jäid
  });
});

describe('kultuuri salvestus (API)', () => {
  it('vilja muutus, mis liidab partiid: ilma kinnituseta 409 eelvaatega, kinnitusega liidab', async () => {
    const ORIGIN = 'http://localhost:test';
    const token = `grainmerge-token-${process.pid}`;
    const user = await authDb().user.create({ data: { username: `grainmerge-${process.pid}`, passwordHash: '', isAdmin: true, tenantId: T } });
    const post = async (body: object) => {
      const raw = JSON.stringify(body);
      const req = Object.assign(Readable.from([Buffer.from(raw)]), {
        method: 'POST', url: '/api/crops',
        headers: { host: 'localhost', origin: ORIGIN, cookie: `teris_session=${token}`, 'content-type': 'application/json', 'content-length': String(Buffer.byteLength(raw)) }, socket: {}
      }) as unknown as IncomingMessage;
      const out = { status: 0, body: '' };
      const res = { statusCode: 200, setHeader() {}, appendHeader() {}, writeHead(code: number) { out.status = code; }, end(chunk?: string) { out.body += chunk ?? ''; out.status = (res as any).statusCode; } } as unknown as ServerResponse;
      await handleApiRequest(req, res, { allowedOrigins: [ORIGIN], requireAuth: true, platformAllowedOrigins: [] });
      return { status: out.status, json: out.body ? JSON.parse(out.body) : null };
    };
    try {
      await authDb().tenantLicense.create({ data: { tenantId: T, validUntil: new Date('2099-12-31'), modules: ['TELEMETRY' as const] } });
      await authDb().session.create({ data: { userId: user.id, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + 3600_000) } });
      const crop = { id: s.suvi, name: 'Suvioder', group: 'CEREAL', harvestGrain: 'Oder' };
      const first = await post(crop);
      expect(first.status).toBe(409);
      expect(first.json.grainMerge.merges[0].newName).toBe('Oder 2026');
      expect((await run(() => prisma.crop.findUniqueOrThrow({ where: { id: s.suvi } }))).harvestGrain).toBeNull();
      const ok = await post({ ...crop, confirmGrainMerge: true });
      expect(ok.status).toBe(200);
      expect((await run(() => prisma.crop.findUniqueOrThrow({ where: { id: s.suvi } }))).harvestGrain).toBe('Oder');
      expect(await run(() => prisma.harvestLot.count({ where: { name: 'Suvioder 2026' } }))).toBe(0);
      // Teine vorm ilma vilja väljata ei muuda vilja
      expect((await post({ id: s.suvi, name: 'Suvioder', group: 'CEREAL' })).status).toBe(200);
      expect((await run(() => prisma.crop.findUniqueOrThrow({ where: { id: s.suvi } }))).harvestGrain).toBe('Oder');
    } finally {
      await authDb().session.deleteMany({ where: { userId: user.id } });
      await authDb().user.delete({ where: { id: user.id } });
      await authDb().tenantLicense.deleteMany({ where: { tenantId: T } });
    }
  });
});

describe('AI ühendus', () => {
  const ctx = (finance: boolean) => ({ user: { id: 'u', username: 'u', isAdmin: false, isFinanceManager: finance, tenantId: T }, license: { readOnly: false, modules: [] } }) as never;
  const tool = harvestWriteTools.find((t) => t.name === 'set_crop_harvest_grain') as unknown as { run: (a: object, c: never) => Promise<any>; when: (c: never) => boolean };
  it('set_crop_harvest_grain: eelvaade ei muuda, salvestus muudab; töötaja ei näe', async () => {
    expect(tool.when(ctx(false))).toBe(false);
    const dry = await run(() => tool.run({ crop: 'Suvioder', grain: null, dryRun: true }, ctx(true)));
    expect(dry).toMatchObject({ crop: 'Suvioder', saved: false, merges: [] });
    expect((await run(() => prisma.crop.findUniqueOrThrow({ where: { id: s.suvi } }))).harvestGrain).toBe('Oder');
    const done = await run(() => tool.run({ crop: 'Suvioder', grain: null }, ctx(true)));
    expect(done).toMatchObject({ grain: 'Suvioder', saved: true });
    expect((await run(() => prisma.crop.findUniqueOrThrow({ where: { id: s.suvi } }))).harvestGrain).toBeNull();
  });
});
