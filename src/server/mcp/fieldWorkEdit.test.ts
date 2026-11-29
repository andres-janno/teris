// update_field_work / delete_field_work päris MCP otspunkti ja SDK kliendiga (live-andmebaas, ajutised ettevõtted).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { handleMcpRequest } from './handler';
import { createTestTenant, type TestTenant } from './testTenant';
import { prisma, runAsTenant } from '../db';

let server: http.Server;
let base = '';
let A: TestTenant;
let B: TestTenant;
let lockedWorkId = '';

async function call(key: string, name: string, args: Record<string, unknown> = {}) {
  const client = new Client({ name: 'test', version: '1.0.0' });
  await client.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp/${key}`)));
  try {
    const r = await client.callTool({ name, arguments: args });
    const text = (r.content as { text?: string }[])[0]?.text ?? '';
    return { isError: r.isError === true, text, data: r.isError ? null : JSON.parse(text) };
  } finally {
    await client.close();
  }
}
const create = async (extra: Record<string, unknown> = {}) =>
  (await call(A.plainKey, 'create_field_work', { field: 'Toosi', workType: 'Väetamine', year: 2026, plannedAreaHa: 12.4, ...extra })).data as { id: string };

beforeAll(async () => {
  server = http.createServer((req, res) => void handleMcpRequest(req, res));
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  A = await createTestTenant('fwedit');
  B = await createTestTenant('fweditb');
  await runAsTenant(A.tenantId, async () => {
    const categoryId = (await prisma.article.findUniqueOrThrow({ where: { id: A.ids.articleId } })).categoryId;
    await prisma.article.create({ data: { name: 'Kaaliumkloriid', categoryId, unit: 'kg', kPct: 50 } });
    await prisma.relatedParty.create({ data: { name: 'Toomas Taimekaitse' } });
    // Lukus hooaeg 2027 ühe tööga
    const season = await prisma.season.create({ data: { year: 2027, name: '2027', isLocked: true } });
    const fs = await prisma.fieldSeason.create({ data: { fieldId: A.ids.fieldId, seasonId: season.id, year: 2027, areaHa: 12.4, crop: 'Oder', geometry: {} } });
    lockedWorkId = (await prisma.fieldWork.create({ data: { fieldSeasonId: fs.id, workTypeId: A.ids.workTypeId, phase: 'CARE' } })).id;
  });
}, 60_000);

afterAll(async () => {
  await runAsTenant(A.tenantId, async () => await prisma.relatedParty.deleteMany({})).catch((e) => console.error('Testi puhastus', e));
  await A?.cleanup();
  await B?.cleanup();
  await new Promise<void>((r) => server.close(() => r()));
});

describe('update_field_work', () => {
  it('muudab ainult antud välju; null tühjendab; teostaja nime järgi', async () => {
    const w = await create({ plannedDateFrom: '01.06.2026', method: 'Paisklaotamine', notes: 'vana märkus' });
    const r = (await call(A.plainKey, 'update_field_work', {
      id: w.id, plannedDateFrom: '10.06.2026', plannedDateTo: '12.06.2026', notes: null, plannedWorker: 'toomas', plannedAreaHa: 10
    })).data;
    expect(r).toMatchObject({ id: w.id, planned: '10.06.2026 – 12.06.2026', method: 'Paisklaotamine', notes: null, plannedWorker: 'Toomas Taimekaitse', plannedAreaHa: 10, status: 'PLANNED' });
    expect((await call(A.plainKey, 'update_field_work', { id: w.id, plannedDateTo: '01.06.2026' })).text).toContain('Alguskuupäev on hilisem');
    expect((await call(A.plainKey, 'update_field_work', { id: w.id, plannedWorker: null })).data.plannedWorker).toBeNull();
  });

  it('materjalid ükshaaval: norm, asendus, lisamine, eemaldamine; NPK arvutatakse uuesti', async () => {
    const w = await create({ plannedArticles: [{ article: 'Ammooniumnitraat', ratePerHa: 200 }], plannedHarvest: undefined });
    const rate = (await call(A.plainKey, 'update_field_work', { id: w.id, articles: [{ article: 'ammooniumnitraat', ratePerHa: 300 }] })).data;
    expect(rate.plannedArticles).toEqual([expect.objectContaining({ name: 'Ammooniumnitraat', ratePerHa: 300, unit: 'kg', nKgHa: 102 })]);

    const added = (await call(A.plainKey, 'update_field_work', { id: w.id, articles: [{ article: 'Kaaliumkloriid', ratePerHa: 100 }] })).data;
    expect(added.plannedArticles.map((l: { name: string }) => l.name)).toEqual(['Ammooniumnitraat', 'Kaaliumkloriid']);
    expect(added.plannedArticles[1]).toMatchObject({ ratePerHa: 100, kKgHa: 50 });

    // asendus: norm jääb, NPK uue artikli järgi; teine rida jääb puutumata
    const swapped = (await call(A.plainKey, 'update_field_work', { id: w.id, articles: [{ article: 'Ammooniumnitraat', replaceWith: 'Kaaliumkloriid' }] })).data;
    expect(swapped.plannedArticles[0]).toMatchObject({ name: 'Kaaliumkloriid', ratePerHa: 300, kKgHa: 150 });
    expect(swapped.plannedArticles[0].nKgHa).toBeUndefined();
    expect(swapped.plannedArticles[1]).toMatchObject({ name: 'Kaaliumkloriid', ratePerHa: 100 });

    const removed = (await call(A.plainKey, 'update_field_work', { id: w.id, articles: [{ article: 'Kaaliumkloriid', remove: true }] })).data;
    expect(removed.plannedArticles).toHaveLength(1);
    expect((await call(A.plainKey, 'update_field_work', { id: w.id, articles: [{ article: 'Ammooniumnitraat', remove: true }] })).text).toContain('selle töö plaanis pole');
  });

  it('plaanitud saak: lisamine, osaline muutmine, eemaldamine', async () => {
    const w = await create();
    const set = (await call(A.plainKey, 'update_field_work', { id: w.id, plannedHarvest: { ratePerHa: 7, priaKind: 'Terad' } })).data;
    expect(set.plannedHarvest).toEqual([expect.objectContaining({ ratePerHa: 7, unit: 't', priaKind: 'Terad' })]);
    const upd = (await call(A.plainKey, 'update_field_work', { id: w.id, plannedHarvest: { ratePerHa: 8 } })).data;
    expect(upd.plannedHarvest[0]).toMatchObject({ ratePerHa: 8, priaKind: 'Terad' });
    expect((await call(A.plainKey, 'update_field_work', { id: w.id, plannedHarvest: null })).data.plannedHarvest).toEqual([]);
  });

  it('lõpetamine ja avamine; lõpetatud tööd ei muudeta enne avamist', async () => {
    const w = await create();
    const done = (await call(A.plainKey, 'update_field_work', { id: w.id, status: 'DONE' })).data;
    expect(done.status).toBe('DONE');
    expect(done.finishedBy).toBe('Mari Tavaline');
    expect((await call(A.plainKey, 'update_field_work', { id: w.id, notes: 'x' })).text).toContain('ava see enne uuesti');
    const reopened = (await call(A.plainKey, 'update_field_work', { id: w.id, status: 'REOPEN', notes: 'avatud' })).data;
    expect(reopened).toMatchObject({ status: 'PLANNED', notes: 'avatud', finishedAt: null });
    expect((await call(A.plainKey, 'update_field_work', { id: w.id, status: 'REOPEN' })).isError).toBe(true);
  });

  it('töö põllu ja tööliigi järgi: mitu sobivat → id-dega loend', async () => {
    const r = await call(A.plainKey, 'update_field_work', { field: 'Toosi', workType: 'Väetamine', year: 2026, notes: 'x' });
    expect(r.isError).toBe(true);
    expect(r.text).toContain('mitu sobivat tööd');
  });

  it('lukus hooaeg, teise ettevõtte töö ja tundmatu id', async () => {
    expect((await call(A.plainKey, 'update_field_work', { id: lockedWorkId, notes: 'x' })).text).toContain('Lukus hooaja');
    const w = await create();
    expect((await call(B.plainKey, 'update_field_work', { id: w.id, notes: 'x' })).text).toBe('Tööd ei leitud');
    expect((await call(A.plainKey, 'update_field_work', { id: 'olematu', notes: 'x' })).text).toBe('Tööd ei leitud');
  });
});

describe('delete_field_work', () => {
  it('kustutab kandeta töö; teine kasutaja ei saa; kannetega, lõpetatud ja lukus tööd ei kustutata', async () => {
    const w = await create();
    expect((await call(A.financeKey, 'delete_field_work', { id: w.id })).text).toContain('kirje looja või admin');
    expect((await call(A.plainKey, 'delete_field_work', { id: w.id })).data).toMatchObject({ deleted: true, id: w.id, field: 'Nr 4 Toosi' });
    expect(await runAsTenant(A.tenantId, async () => await prisma.fieldWork.findUnique({ where: { id: w.id } }))).toBeNull();

    const withEntry = await create();
    await call(A.plainKey, 'create_work_entry', { fieldWorkId: withEntry.id, date: '16.06.2026', areaHa: 1 });
    expect((await call(A.plainKey, 'delete_field_work', { id: withEntry.id })).text).toContain('Kustuta enne kanded');

    const done = await create();
    await call(A.plainKey, 'update_field_work', { id: done.id, status: 'DONE' });
    expect((await call(A.plainKey, 'delete_field_work', { id: done.id })).text).toContain('Lõpetatud tööd ei saa kustutada');
    expect((await call(A.plainKey, 'delete_field_work', { id: lockedWorkId })).text).toContain('Lukus hooaja');
  });

  it('tööriist on märgitud pöördumatuks, muutmine mitte', async () => {
    const client = new Client({ name: 'test', version: '1.0.0' });
    await client.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp/${A.plainKey}`)));
    const { tools } = await client.listTools();
    await client.close();
    expect(tools.find((t) => t.name === 'delete_field_work')?.annotations).toMatchObject({ readOnlyHint: false, destructiveHint: true });
    expect(tools.find((t) => t.name === 'update_field_work')?.annotations).toMatchObject({ readOnlyHint: false, destructiveHint: false });
  });
});
