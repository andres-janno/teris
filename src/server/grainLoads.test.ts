// Kevili koormate import: kaalumised ja ülekanded, topelt, partii valik, tagasivõtmine, õigused, teine ettevõte (live-andmebaas).
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Readable } from 'stream';
import type { IncomingMessage, ServerResponse } from 'http';
import { prisma, authDb, runAsTenant, tenantTransaction } from './db';
import { setSessionUserForTest } from './authGate';
import { handleHarvestLots } from './harvestLotApi';
import { getDefaultWarehouseId } from './stock';
import { parseGrainLoadRows } from '../services/grainLoadParser';
import { KEVILI_ROWS } from '../services/grainLoadFixture';
import { harvestTools, harvestWriteTools } from './mcp/tools/harvest';

const T = `test-tenant-grainload-${process.pid}`;
const T2 = `${T}-b`;
const user = (tenantId: string, finance = true) => ({
  id: `gl-${tenantId}-${finance}`, username: `gl-${tenantId}-${finance}`, displayName: null, passwordHash: '', isActive: true,
  isAdmin: false, isFinanceManager: finance, mustChangePassword: false, tenantId
});
const run = <R>(fn: () => Promise<R>, t = T): Promise<R> => runAsTenant(t, async () => await fn());

async function call(method: string, path: string, body?: unknown, who = user(T)) {
  const raw = body === undefined ? '' : JSON.stringify(body);
  const req = Object.assign(Readable.from(raw ? [Buffer.from(raw)] : []), {
    method, url: path, headers: { host: 'localhost', 'content-type': 'application/json' }, socket: {}
  }) as unknown as IncomingMessage;
  setSessionUserForTest(req, who);
  const out = { status: 200, body: '' };
  const res = {
    statusCode: 200,
    setHeader() {}, writeHead(code: number) { out.status = code; },
    end(chunk?: string) { out.body += chunk ?? ''; out.status = (res as any).statusCode; }
  } as unknown as ServerResponse;
  const url = new URL(path, 'http://localhost');
  await run(() => handleHarvestLots(req, res, url.pathname, method, url), who.tenantId);
  return { status: out.status, json: out.body ? JSON.parse(out.body) : null };
}

const loads = parseGrainLoadRows(KEVILI_ROWS);
const s = { kevili: '', silo: '', winter: '', spring: '', article: '', fsA: 0, fsB: 0 };
const row = (i: number, extra: object = {}) => ({ ...loads[i], source: 'FIELD', lotId: s.winter, fromWarehouseId: null, fields: [], ...extra });
const qty = (warehouseId: string) => run(async () => (await prisma.articleStock.findFirst({ where: { articleId: s.article, warehouseId } }))?.qty ?? 0);
const counts = () => run(async () => [await prisma.grainLoad.count(), await prisma.harvestLotWeighing.count(), await prisma.stockDocument.count()]);
const send = (rows: unknown[], who = user(T)) => call('POST', '/api/harvest-lots/loads', { warehouseId: s.kevili, rows }, who);

beforeAll(async () => {
  for (const t of [T, T2]) await authDb().tenant.create({ data: { id: t, name: 'Test koormad' } });
  await run(async () => {
    const main = await tenantTransaction((tx) => getDefaultWarehouseId(tx));
    s.kevili = (await prisma.warehouse.create({ data: { name: 'Kevili' } })).id;
    s.silo = (await prisma.warehouse.create({ data: { name: 'Salv' } })).id;
    const wt = await prisma.workType.create({ data: { name: 'Testkoristus', phase: 'HARVEST' } });
    for (const [key, name] of [['winter', 'Talinisu'], ['spring', 'Suvinisu']] as const) {
      const crop = await prisma.crop.create({ data: { id: `${key}-${T}`, name } });
      const lot = await call('POST', '/api/harvest-lots', { name: `${name} 2025`, year: 2025, cropId: crop.id, warehouseId: main });
      s[key] = lot.json.id;
      if (key === 'winter') s.article = lot.json.articleId;
    }
    for (const [k, name, bunkers] of [['fsA', 'A', 4], ['fsB', 'B', 5]] as const) {
      const f = await prisma.field.create({ data: { num: name, name, fieldCode: `GL-${name}` } });
      s[k] = (await prisma.fieldSeason.create({ data: { fieldId: f.id, year: 2025, areaHa: 10, crop: 'Talinisu', cropId: `winter-${T}`, geometry: {} } })).id;
      const fw = await prisma.fieldWork.create({ data: { fieldSeasonId: s[k], workTypeId: wt.id, phase: 'HARVEST' } });
      await prisma.workEntry.create({ data: { fieldWorkId: fw.id, date: new Date('2025-08-04T00:00:00Z'), harvestLotId: s.winter, harvestBunkers: bunkers, lines: { create: [{ kind: 'HARVEST', label: 'Saak', quantity: 0, unit: 't' }] } } });
    }
  });
});

afterAll(async () => {
  await run(async () => {
    await prisma.workEntry.deleteMany({});
    await prisma.stockDocument.deleteMany({});
    await prisma.harvestLot.deleteMany({});
    await prisma.fieldWork.deleteMany({});
    await prisma.workType.deleteMany({});
    await prisma.fieldSeason.deleteMany({});
    await prisma.articleStock.deleteMany({});
    await prisma.article.deleteMany({});
    await prisma.articleCategory.deleteMany({});
    await prisma.warehouse.deleteMany({});
    await prisma.field.deleteMany({});
    await prisma.crop.deleteMany({});
    await prisma.season.deleteMany({});
  }).catch((e) => console.error('Testi puhastus ebaõnnestus', e));
  await authDb().tenant.deleteMany({ where: { id: { in: [T, T2] } } });
});

describe('Kevili koormate import', () => {
  it('töötajal pole õigust; teise ettevõtte partiid ega ladu ei näe', async () => {
    expect((await call('POST', '/api/harvest-lots/loads/preview', { rows: loads }, user(T, false))).status).toBe(403);
    const other = await call('POST', '/api/harvest-lots/loads/preview', { rows: loads }, user(T2));
    expect(other.json.lots.TST0001).toEqual([]);
    expect((await send([row(0)], user(T2))).json.error).toBe('Ladu ei leitud');
  });

  it('eelvaade pakub „NISU“ koormale mõlemat nisupartiid koos põldudega', async () => {
    const r = await call('POST', '/api/harvest-lots/loads/preview', { rows: loads });
    expect(r.status).toBe(200);
    expect(r.json.imported).toEqual([]);
    expect(r.json.warehouseId).toBeNull();
    expect(r.json.lots.TST0001.map((l: any) => l.name).sort()).toEqual(['Suvinisu 2025', 'Talinisu 2025']);
    expect(r.json.lots.TST0001.find((l: any) => l.id === s.winter).fields.map((f: any) => f.label)).toEqual(['A A', 'B B']);
    expect(r.json.lots.TST0001.find((l: any) => l.id === s.winter).storeIds).toEqual([]); // kaalutud vilja pole üheski salves
  });

  it('vigane rida lükkab tagasi kogu impordi', async () => {
    const bad = await send([row(0), row(1, { lotId: '' })]);
    expect(bad.status).toBe(400);
    expect(bad.json.error).toBe('Saateleht TST0002: vali saagipartii');
    expect((await send([row(0), row(0)])).json.error).toBe('Sama saateleht on failis mitu korda');
    expect((await send([row(0), row(1, { source: 'STORE' })])).json.error).toBe('Saateleht TST0002: vali salv, kust koorem viidi');
    expect((await send([row(0), row(1, { source: 'STORE', fromWarehouseId: s.silo })])).json.error).toContain('saadaval 0');
    expect((await send([row(0, { goods: '00KAER' })])).json.error).toContain('vili ei sobi');
    expect((await send([row(0, { date: '2026-08-05' })])).json.error).toContain('teise aasta');
    expect(await counts()).toEqual([0, 0, 0]);
    expect(await qty(s.kevili)).toBe(0);
  });

  it('põllult tulnud koormad on kaalumised puhta kaaluga; mitme põllu koorem jaguneb punkrite järgi', async () => {
    const r = await send([row(0, { fields: [{ fieldSeasonId: s.fsA, bunkers: 3 }, { fieldSeasonId: s.fsB, bunkers: 1 }] }), row(1)]);
    expect(r.json).toEqual({ weighings: 2, transfers: 0, skipped: 0 });
    expect(await qty(s.kevili)).toBeCloseTo(27.561 + 28.773, 6);
    const d = await call('GET', `/api/harvest-lots/${s.winter}`);
    expect(d.json.weighings[0]).toMatchObject({ tonnes: 27.561, warehouseName: 'Kevili', load: { waybillNo: 'TST0001', wetTonnes: 29.86, moisturePct: 19, goodsDetail: '03TOIDUNISU III' } });
    expect(d.json.weighings[0].load.quality['PROTEIIN (%)']).toBe(12.1);
    expect(d.json.fields.map((f: any) => f.taggedTonnes)).toEqual([20.67075, 6.89025]);
  });

  it('kordusimport jätab olemasolevad vahele ja pakub sama ladu', async () => {
    const p = await call('POST', '/api/harvest-lots/loads/preview', { rows: loads });
    expect(p.json.imported.sort()).toEqual(['TST0001', 'TST0002']);
    expect(p.json.warehouseId).toBe(s.kevili);
    expect((await send([row(0), row(1), row(2)])).json).toEqual({ weighings: 1, transfers: 0, skipped: 2 });
    expect((await counts())[1]).toBe(3);
  });

  it('salvest viidud koorem on ülekanne ega suurenda saaki', async () => {
    await call('POST', `/api/harvest-lots/${s.winter}/weighings`, { date: '2025-08-05', tonnes: 40, warehouseId: s.silo });
    const p = await call('POST', '/api/harvest-lots/loads/preview', { rows: loads });
    expect(p.json.lots.TST0004.find((l: any) => l.id === s.winter).storeIds.sort()).toEqual([s.kevili, s.silo].sort());
    const before = await qty(s.kevili);
    const weighed = (await call('GET', `/api/harvest-lots/${s.winter}`)).json.weighedTonnes;
    expect((await send([row(3, { source: 'STORE', fromWarehouseId: s.silo })])).json).toEqual({ weighings: 0, transfers: 1, skipped: 0 });
    expect(await qty(s.silo)).toBeCloseTo(40 - 23.397, 6);
    expect(await qty(s.kevili)).toBeCloseTo(before + 23.397, 6);
    expect((await call('GET', `/api/harvest-lots/${s.winter}`)).json.weighedTonnes).toBe(weighed);
  });

  it('kaalumise kustutamisel saab koorma uuesti importida', async () => {
    const d = await call('GET', `/api/harvest-lots/${s.winter}`);
    const w = d.json.weighings.find((x: any) => x.load?.waybillNo === 'TST0003');
    expect((await call('DELETE', `/api/harvest-lots/${s.winter}/weighings/${w.id}`)).status).toBe(200);
    expect((await send([row(2)])).json.weighings).toBe(1);
  });

  it('AI ühendus: koorma põllud, „Põld kaalutud“ ja koormate andmed', async () => {
    const ctx = { user: user(T), license: { readOnly: false, modules: [] } } as never;
    const tool = (name: string) => [...harvestTools, ...harvestWriteTools].find((t) => t.name === name) as unknown as { run: (a: object, c: never) => Promise<any> };
    const lot = 'Talinisu 2025';
    const before = await run(() => tool('get_harvest_lot').run({ lot }, ctx));
    const load = before.weighings.find((w: any) => w.load?.waybillNo === 'TST0002');
    expect(load).toMatchObject({ warehouse: 'Kevili', fields: [], load: { wetTonnes: 30.8, moisturePct: 18.2 } });
    const set = await run(() => tool('set_harvest_lot_fields').run({ lot, weighingId: load.id, fields: [{ field: 'A' }], field: 'A', weighed: true }, ctx));
    expect(set.fields[0]).toMatchObject({ weighed: true, known: true, taggedTonnes: 49.44, yieldTHa: 4.94 });
    expect(set.fields[1]).toMatchObject({ weighed: false, known: false });
    expect((await run(() => prisma.fieldSeason.findUniqueOrThrow({ where: { id: s.fsA } }))).actualYieldTonsHa).toBeCloseTo(4.944, 2);
  });

  it('eelvaade leiab partii vilja nime järgi (kultuuri nimi kaubaga ei klapi)', async () => {
    const lot = await run(async () => {
      const crop = await prisma.crop.create({ data: { id: `kesa-${T}`, name: 'Kesavili', harvestGrain: 'Kaer' } });
      const base = await prisma.harvestLot.findUniqueOrThrow({ where: { id: s.winter } });
      return prisma.harvestLot.create({ data: { name: 'Kaer 2025', grainName: 'Kaer', seasonId: base.seasonId, cropId: crop.id, articleId: base.articleId, warehouseId: base.warehouseId } });
    });
    const r = await call('POST', '/api/harvest-lots/loads/preview', { rows: [{ ...loads[0], waybillNo: 'KAER-1', goods: '11KAER' }] });
    expect(r.json.lots['KAER-1'].map((l: any) => l.id)).toEqual([lot.id]);
    const list = await call('GET', '/api/harvest-lots?year=2025');
    expect(list.json.find((l: any) => l.id === lot.id)).toMatchObject({ grainName: 'Kaer', cropNames: ['Kesavili'], cropName: 'Kesavili' });
    await run(() => prisma.harvestLot.delete({ where: { id: lot.id } }));
  });

  it('suletud partiisse kaalumist ei impordita, salvest ülekanne on lubatud', async () => {
    expect((await call('POST', `/api/harvest-lots/${s.winter}/close`)).status).toBe(200);
    const r = await send([row(4)]);
    expect(r.status).toBe(409);
    expect(r.json.error).toBe('Saateleht TST0005: Partii „Talinisu 2025“ on suletud — ava partii uuesti');
    // Järgmisel kevadel salvest: eelmise aasta partii sobib
    const spring = row(19, { date: '2026-03-10', netTonnes: 10, source: 'STORE', fromWarehouseId: s.silo });
    expect((await send([spring])).json).toEqual({ weighings: 0, transfers: 1, skipped: 0 });
  });
});
