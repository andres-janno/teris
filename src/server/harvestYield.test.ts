// Põllu saagikus partiist: „Põld kaalutud“, sulgemine, avamine, koristuse muutus (live-andmebaas, ajutine ettevõte).
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Readable } from 'stream';
import type { IncomingMessage, ServerResponse } from 'http';
import { prisma, authDb, runAsTenant, tenantTransaction } from './db';
import { setSessionUserForTest } from './authGate';
import { handleHarvestLots } from './harvestLotApi';
import { handleFieldWorks } from './fieldWorks';
import { handleStock } from './stockApi';
import { getDefaultWarehouseId } from './stock';
import { WEIGHED_REMOVED_NOTICE } from './harvestYield';

const T = `test-tenant-harvestyield-${process.pid}`;
const run = <R>(fn: () => Promise<R>): Promise<R> => runAsTenant(T, async () => await fn());
const USER = {
  id: `hy-${process.pid}`, username: `hy-${process.pid}`, displayName: null, passwordHash: '', isActive: true,
  isAdmin: true, isFinanceManager: true, mustChangePassword: false, tenantId: T
};
const WORKER = { ...USER, isAdmin: false, isFinanceManager: false };

async function call(method: string, path: string, body?: unknown, who = USER) {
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
  await run(async () => {
    if (await handleHarvestLots(req, res, url.pathname, method, url)) return;
    if (await handleStock(req, res, url.pathname, method, url)) return;
    await handleFieldWorks(req, res, url.pathname, method, url);
  });
  return { status: out.status, json: out.body ? JSON.parse(out.body) : null };
}

const s = { wh: '', silo: '', fields: {} as Record<string, { fs: number; fw: string }>, entries: {} as Record<string, string>, lot: '' };
const yieldOf = async (f: string) => (await run(() => prisma.fieldSeason.findUniqueOrThrow({ where: { id: s.fields[f].fs } }))).actualYieldTonsHa;
const harvest = (f: string, bunkers: number, extra: object = {}) =>
  call('POST', '/api/work-entries', { fieldWorkId: s.fields[f].fw, date: '2026-08-01', harvestBunkers: bunkers, harvest: { priaKind: 'Terad', priaSpec: 'Põhikultuur' }, ...extra });
const field = (d: any, f: string) => d.json.fields.find((x: any) => x.fieldSeasonId === s.fields[f].fs);

beforeAll(async () => {
  await authDb().tenant.create({ data: { id: T, name: 'Test saagikus' } });
  await authDb().user.create({ data: { id: USER.id, username: USER.username, passwordHash: '', isAdmin: true, isFinanceManager: true, tenantId: T } });
  await run(async () => {
    s.wh = await tenantTransaction((tx) => getDefaultWarehouseId(tx));
    s.silo = (await prisma.warehouse.create({ data: { name: 'Salv' } })).id;
    const crop = await prisma.crop.create({ data: { id: `crop-${T}`, name: 'Talinisu' } });
    const wt = await prisma.workType.create({ data: { name: 'Testkoristus', phase: 'HARVEST' } });
    for (const [i, [name, area]] of ([['A', 20], ['B', 60], ['C', 40], ['D', 5]] as [string, number][]).entries()) {
      const f = await prisma.field.create({ data: { num: String(i + 1), name, fieldCode: `HY-${name}` } });
      const fs = await prisma.fieldSeason.create({ data: { fieldId: f.id, year: 2026, areaHa: area, crop: 'Talinisu', cropId: crop.id, geometry: {}, actualYieldTonsHa: name === 'A' ? 9 : null } });
      s.fields[name] = { fs: fs.id, fw: (await prisma.fieldWork.create({ data: { fieldSeasonId: fs.id, workTypeId: wt.id, phase: 'HARVEST' } })).id };
    }
  });
});

afterAll(async () => {
  await run(async () => {
    await prisma.workEntry.deleteMany({});
    await prisma.harvestLot.deleteMany({});
    await prisma.stockDocument.deleteMany({});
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
  await authDb().user.deleteMany({ where: { id: USER.id } });
  await authDb().tenant.deleteMany({ where: { id: T } });
});

describe('põllu saagikus partiist', () => {
  it('koristus punkritega: saagikus selgub hiljem, varasem käsitsi väärtus tühjeneb', async () => {
    for (const [f, b] of [['A', 12.5], ['B', 40], ['C', 28]] as [string, number][]) {
      const r = await harvest(f, b);
      expect(r.status).toBe(200);
      s.entries[f] = r.json.id;
      s.lot = r.json.harvestLotId;
    }
    expect(await yieldOf('A')).toBeNull();
    const d = await call('GET', `/api/harvest-lots/${s.lot}`);
    expect(d.json.missingFields).toEqual(['4 D']);
    expect(d.json.closeError).toBe('Partiil pole ühtegi kaalumist');
    expect(field(d, 'A')).toMatchObject({ bunkers: 12.5, known: false, tonnes: null, yieldTHa: null });
  });

  it('kaalutud põllu saagikus on näha kohe, teiste oma alles sulgemisel', async () => {
    const mark = `/api/harvest-lots/${s.lot}/fields/${s.fields.A.fs}/weighed`;
    const no = await call('POST', mark);
    expect(no.status).toBe(400);
    expect(no.json.error).toBe('Põllule pole märgitud ühtegi kaalumist');
    expect((await call('POST', `/api/harvest-lots/${s.lot}/weighings`, { date: '2026-08-02', tonnes: 60, warehouseId: s.silo, fields: [{ fieldSeasonId: s.fields.A.fs }] })).status).toBe(200);
    expect(await yieldOf('A')).toBeNull(); // koorem märgitud, põld mitte kaalutud
    expect((await call('POST', mark)).status).toBe(200);
    expect(await yieldOf('A')).toBe(3);
    await call('POST', `/api/harvest-lots/${s.lot}/weighings`, { date: '2026-08-03', tonnes: 28, fields: [{ fieldSeasonId: s.fields.A.fs, bunkers: null }] });
    expect(await yieldOf('A')).toBe(4.4); // uus koorem arvutab põllu uuesti
    await call('POST', `/api/harvest-lots/${s.lot}/weighings`, { date: '2026-08-03', tonnes: 448.6 });
    const d = await call('GET', `/api/harvest-lots/${s.lot}`);
    expect(field(d, 'A')).toMatchObject({ weighed: true, known: true, taggedTonnes: 88, bunkerTonnes: 7.04, yieldTHa: 4.4, deviates: false });
    expect(field(d, 'B')).toMatchObject({ known: false, bunkerTonnes: 6.597059 });
    expect(await yieldOf('B')).toBeNull();
    expect(d.json.weighings[0]).toMatchObject({ warehouseName: 'Salv', fields: [{ fieldName: '1 A' }] });
  });

  it('töötaja partiid ega põllu märget muuta ei saa', async () => {
    expect((await call('DELETE', `/api/harvest-lots/${s.lot}/fields/${s.fields.A.fs}/weighed`, undefined, WORKER)).status).toBe(403);
  });

  it('kaalumise põllud: võõras põld, topelt põld ja punkriteta mitu põldu keelatakse', async () => {
    const add = (fields: unknown) => call('POST', `/api/harvest-lots/${s.lot}/weighings`, { date: '2026-08-03', tonnes: 1, fields });
    expect((await add([{ fieldSeasonId: s.fields.D.fs }])).json.error).toBe('Põllul pole selles partiis koristuskannet');
    expect((await add([{ fieldSeasonId: s.fields.A.fs }, { fieldSeasonId: s.fields.B.fs }])).json.error).toBe('Mitme põllu koormal sisesta iga põllu punkrid');
    expect((await add([{ fieldSeasonId: s.fields.A.fs, bunkers: 1 }, { fieldSeasonId: s.fields.A.fs, bunkers: 1 }])).json.error).toBe('Sama põld on koormal mitu korda');
    expect((await add('A')).status).toBe(400);
  });

  it('sulgemine täidab kõigi põldude saagikuse; laokaart avaneb ja punkreid ladudesse ei jää', async () => {
    expect((await call('POST', `/api/harvest-lots/${s.lot}/close`)).status).toBe(200);
    expect(await yieldOf('A')).toBe(4.4);
    expect(await yieldOf('B')).toBe(4.398); // 40 × 6,597059 / 60
    const bunkers = await run(() => prisma.article.findFirstOrThrow({ where: { category: { systemKind: 'BUNKERS' } } }));
    const left = await run(() => prisma.articleStock.findMany({ where: { articleId: bunkers.id } }));
    expect(left.reduce((sum, x) => sum + Math.abs(x.qty), 0)).toBe(0);
    const card = await call('GET', `/api/stock/articles/${bunkers.id}/movements`);
    expect(card.status).toBe(200);
    expect(new Set(card.json.movements.map((m: any) => m.lotMovement))).toEqual(new Set(['HARVEST', 'CLOSE']));
    expect((await harvest('D', 1)).json.error).toContain('on suletud');
    expect((await call('POST', `/api/harvest-lots/${s.lot}/fields/${s.fields.B.fs}/weighed`)).status).toBe(409);
  });

  it('suletud partii kande pindala muutus arvutab saagikuse uuesti', async () => {
    const r = await call('PUT', `/api/work-entries/${s.entries.B}`, { date: '2026-08-01', areaHa: 30, harvestBunkers: 40, harvest: { priaKind: 'Terad', priaSpec: 'Põhikultuur' } });
    expect(r.status).toBe(200);
    expect(await yieldOf('B')).toBe(8.796);
  });

  it('avamine tühjendab keskmisest arvutatud saagikuse, kaalutud põllu oma jääb', async () => {
    expect((await call('POST', `/api/harvest-lots/${s.lot}/reopen`)).status).toBe(200);
    expect(await yieldOf('A')).toBe(4.4);
    expect(await yieldOf('B')).toBeNull();
  });

  it('uus koristus kaalutud põllul võtab märke maha ja teatab sellest', async () => {
    const r = await harvest('A', 0.5);
    expect(r.json.harvestNotice).toBe(WEIGHED_REMOVED_NOTICE);
    expect(await yieldOf('A')).toBeNull();
    const d = await call('GET', `/api/harvest-lots/${s.lot}`);
    expect(field(d, 'A')).toMatchObject({ weighed: false, bunkers: 13 });
    expect(d.json.entries.filter((e: any) => e.fieldName === 'A').map((e: any) => e.tonnes)).toEqual([0, 0]);
    expect((await call('DELETE', `/api/work-entries/${r.json.id}`)).status).toBe(200);
  });

  it('kaalumise põllu eemaldamine võtab märke maha; viimase kande kustutamine tühjendab saagikuse', async () => {
    await call('POST', `/api/harvest-lots/${s.lot}/fields/${s.fields.A.fs}/weighed`);
    expect(await yieldOf('A')).toBe(4.4);
    const d = await call('GET', `/api/harvest-lots/${s.lot}`);
    for (const w of d.json.weighings.filter((x: any) => x.fields.length)) {
      expect((await call('PUT', `/api/harvest-lots/${s.lot}/weighings/${w.id}/fields`, { fields: [] })).status).toBe(200);
    }
    expect(await yieldOf('A')).toBeNull();
    expect(field(await call('GET', `/api/harvest-lots/${s.lot}`), 'A').weighed).toBe(false);
    expect((await call('DELETE', `/api/work-entries/${s.entries.A}`)).status).toBe(200);
    expect(await yieldOf('A')).toBeNull();
  });
});
