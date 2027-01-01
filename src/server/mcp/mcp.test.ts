// MCP otspunkt päris HTTP serveriga (juhuslik port) ja SDK kliendiga; ajutised ettevõtted live-andmebaasis.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import http from 'node:http';
import { readFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { handleMcpRequest, isOAuthDiscoveryPath } from './handler';
import { createTestTenant, type TestTenant } from './testTenant';
import { MCP_INSTRUCTIONS_KEY, saveMcpInstructions, resetMcpInstructions, getMcpInstructionsAdmin, DEFAULT_MCP_INSTRUCTIONS } from './instructions';
import { authDb, prisma, runAsTenant } from '../db';

let server: http.Server;
let base = '';
let A: TestTenant;
let B: TestTenant;
let W: TestTenant;

async function connect(key: string): Promise<Client> {
  const client = new Client({ name: 'test', version: '1.0.0' });
  await client.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp/${key}`)));
  return client;
}

async function call(key: string, name: string, args: Record<string, unknown> = {}) {
  const client = await connect(key);
  try {
    const r = await client.callTool({ name, arguments: args });
    const textOut = (r.content as { type: string; text: string }[])[0]?.text ?? '';
    return { isError: r.isError === true, text: textOut, data: r.isError ? null : JSON.parse(textOut) };
  } finally {
    await client.close();
  }
}

beforeAll(async () => {
  server = http.createServer((req, res) => void handleMcpRequest(req, res));
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  A = await createTestTenant('a', { modules: ['TELEMETRY'] });
  B = await createTestTenant('b');
  W = await createTestTenant('w', { modules: ['WEATHER'] });
}, 60_000);

afterAll(async () => {
  await A?.cleanup();
  await B?.cleanup();
  await W?.cleanup();
  await new Promise<void>((r) => server.close(() => r()));
});

describe('autentimine', () => {
  it('vale võti → 401 sama teatega', async () => {
    const r = await fetch(`${base}/mcp/trs_vale`, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: '{}' });
    expect(r.status).toBe(401);
    expect(await r.json()).toEqual({ error: 'Vigane võti' });
  });
  it('vigane %-jada URL-is → 401 sama teatega', async () => {
    const r = await fetch(`${base}/mcp/%E0%A4%A`, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: '{}' });
    expect(r.status).toBe(401);
    expect(await r.json()).toEqual({ error: 'Vigane võti' });
  });
  it('võti päises töötab', async () => {
    const client = new Client({ name: 'test', version: '1.0.0' });
    await client.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp`), { requestInit: { headers: { Authorization: `Bearer ${A.plainKey}` } } }));
    const tools = await client.listTools();
    expect(tools.tools.some((t) => t.name === 'whoami')).toBe(true);
    await client.close();
  });
  it('isOAuthDiscoveryPath', () => {
    expect(isOAuthDiscoveryPath('/.well-known/oauth-protected-resource')).toBe(true);
    expect(isOAuthDiscoveryPath('/.well-known/oauth-protected-resource/mcp/x')).toBe(true);
    expect(isOAuthDiscoveryPath('/.well-known/oauth-authorization-server')).toBe(true);
    expect(isOAuthDiscoveryPath('/.well-known/other')).toBe(false);
    expect(isOAuthDiscoveryPath('/mcp')).toBe(false);
  });
  it('GET → 405', async () => {
    const r = await fetch(`${base}/mcp/${A.plainKey}`);
    expect(r.status).toBe(405);
  });
});

describe('server', () => {
  it('juhis ja tööriistade readOnlyHint märge', async () => {
    const client = await connect(A.plainKey);
    expect(client.getInstructions()).toContain('Teris');
    const { tools } = await client.listTools();
    expect(tools.length).toBeGreaterThan(0);
    for (const t of tools) {
      expect(t.annotations?.readOnlyHint, t.name).toBe(!['create_article', 'create_field_work', 'create_work_entry', 'update_field_target_yields', 'update_field_work', 'delete_field_work', 'create_attachment_upload_link'].includes(t.name));
    }
    await client.close();
  });
  it('whoami: tavakasutaja vs finantsjuht', async () => {
    expect((await call(A.plainKey, 'whoami')).data).toMatchObject({ user: 'Mari Tavaline', company: 'MCP test a', financeAccess: false, modules: ['TELEMETRY'] });
    expect((await call(A.financeKey, 'whoami')).data.financeAccess).toBe(true);
  });
  it('list_seasons näeb ainult oma ettevõtet', async () => {
    expect((await call(A.plainKey, 'list_seasons')).data).toEqual([{ year: 2026, name: '2026', locked: false }]);
  });
});

describe('põllud', () => {
  it('list_fields: aasta põllud, ümardatud pindala, geomeetriata', async () => {
    const r = (await call(A.plainKey, 'list_fields', { year: 2026 })).data;
    expect(r.total).toBe(1);
    expect(r.rows[0]).toMatchObject({ field: 'Nr 4 Toosi', areaHa: 12.4, crop: 'Talinisu', variety: 'Ada' });
    expect(JSON.stringify(r)).not.toContain('geometry');
  });
  it('get_field: täpne nimi võidab osalist; tööd ja kanded kaasas', async () => {
    const r = (await call(A.plainKey, 'get_field', { field: 'Toosi', year: 2026 })).data;
    expect(r.field).toBe('Nr 4 Toosi');
    expect(r.soilType).toBe('Leostunud liivsavi');
    expect(r.works[0].entries[0].articles[0]).toMatchObject({ name: 'Ammooniumnitraat', quantity: 150, unit: 'kg' });
    expect(r.works[0].entries[0].articles[0].unitPrice).toBeUndefined();
    expect(r.restrictions).toEqual({ usableAreaHa: null, computedAt: null, error: null, items: [] });
  });
  it('get_field: finantsjuht näeb hinda', async () => {
    const r = (await call(A.financeKey, 'get_field', { field: '4', year: 2026 })).data;
    expect(r.works[0].entries[0].articles[0]).toMatchObject({ unitPrice: 0.45, cost: 67.5 });
  });
  it('get_field: rent ja maamaks ainult finantsjuhile', async () => {
    const plain = (await call(A.plainKey, 'get_field', { field: '4', year: 2026 })).data.cadastralParcels[0];
    expect(plain).toMatchObject({ code: 'T-KAT-1', owner: 'Jaan Tamm', ownership: 'RENTED' });
    expect('rentFeeEurYear' in plain).toBe(false);
    expect('landTaxEurYear' in plain).toBe(false);
    expect('rentFeeEurHa' in plain).toBe(false);
    const fin = (await call(A.financeKey, 'get_field', { field: '4', year: 2026 })).data.cadastralParcels[0];
    expect(fin).toMatchObject({ rentFeeEurYear: 1200, landTaxEurYear: 80 });
  });
  it('get_field: olematu põld → selge viga', async () => {
    const r = await call(A.plainKey, 'get_field', { field: 'Mets', year: 2026 });
    expect(r.isError).toBe(true);
    expect(r.text).toContain('ei leitud');
  });
  it('ettevõte B ei näe ettevõtte A põlde', async () => {
    expect((await call(B.plainKey, 'list_fields', { year: 2026 })).data.total).toBe(1);
    const r = (await call(B.plainKey, 'list_fields', { year: 2026 })).data;
    expect(r.rows.every((x: { field: string }) => x.field === 'Nr 4 Toosi')).toBe(true);
    // B andmestik on samanimeline, aga eraldi: A kanne ei tohi B vastuses olla
    const g = (await call(B.plainKey, 'get_field', { field: '4', year: 2026 })).data;
    expect(g.works.flatMap((w: any) => w.entries)).toHaveLength(1);
  });
  it('update_field_target_yields: seab ja eemaldab planeeritud saagiootuse, kontrollib duplikaate ja lukus hooaega', async () => {
    const setRes = (await call(A.plainKey, 'update_field_target_yields', {
      year: 2026,
      items: [{ field: 'Toosi', targetYieldTHa: 6.5 }]
    })).data;
    expect(setRes).toEqual({
      year: 2026,
      updated: 1,
      rows: [{
        field: 'Nr 4 Toosi',
        crop: 'Talinisu',
        areaHa: 12.4,
        previousTargetYieldTHa: null,
        targetYieldTHa: 6.5,
        expectedTotalTonnes: 80.6
      }]
    });
    expect((await call(A.plainKey, 'get_field', { field: 'Toosi', year: 2026 })).data.targetYieldTHa).toBe(6.5);
    // Ettevõte B jääb puutumata
    expect((await call(B.plainKey, 'get_field', { field: 'Toosi', year: 2026 })).data.targetYieldTHa).toBeNull();

    // Duplikaat samas päringus lükatakse tagasi
    const dup = await call(A.plainKey, 'update_field_target_yields', {
      year: 2026,
      items: [
        { field: 'Toosi', targetYieldTHa: 7 },
        { field: '4', targetYieldTHa: 7.5 }
      ]
    });
    expect(dup.isError).toBe(true);
    expect(dup.text).toContain('mitu korda');

    // Eemaldamine null-väärtusega
    const cleared = (await call(A.plainKey, 'update_field_target_yields', {
      year: 2026,
      items: [{ field: '4', targetYieldTHa: null }]
    })).data;
    expect(cleared.rows[0]).toMatchObject({
      field: 'Nr 4 Toosi',
      previousTargetYieldTHa: 6.5,
      targetYieldTHa: null,
      expectedTotalTonnes: null
    });
    expect((await call(A.plainKey, 'get_field', { field: 'Toosi', year: 2026 })).data.targetYieldTHa).toBeNull();

    // Lukus hooaeg ei luba muutmist
    await runAsTenant(A.tenantId, async () => {
      await prisma.season.updateMany({ where: { year: 2026 }, data: { isLocked: true } });
    });
    try {
      const locked = await call(A.plainKey, 'update_field_target_yields', {
        year: 2026,
        items: [{ field: 'Toosi', targetYieldTHa: 5 }]
      });
      expect(locked.isError).toBe(true);
      expect(locked.text).toContain('lukus');
    } finally {
      await runAsTenant(A.tenantId, async () => {
        await prisma.season.updateMany({ where: { year: 2026 }, data: { isLocked: false } });
      });
    }
  });
});

describe('tööd ja kanded', () => {
  it('list_field_works: plaan koos plaanitud materjaliga', async () => {
    const r = (await call(A.plainKey, 'list_field_works', { year: 2026 })).data;
    expect(r.rows[0]).toMatchObject({ field: 'Nr 4 Toosi', work: 'Väetamine', status: 'DONE', planned: '01.05.2026' });
    expect(r.rows[0].plannedArticles[0]).toMatchObject({ name: 'Ammooniumnitraat', ratePerHa: 200, unit: 'kg' });
  });
  it('list_work_entries: kuupäevavahemik ja masina filter', async () => {
    const r = (await call(A.plainKey, 'list_work_entries', { from: '01.05.2026', to: '10.05.2026', vehicle: 'Valtra' })).data;
    expect(r.total).toBe(1);
    expect(r.rows[0]).toMatchObject({ date: '10.05.2026', field: 'Nr 4 Toosi', vehicle: 'Valtra T1', equipmentHours: 3.5 });
    expect(r.rows[0].financeStatus).toBeUndefined();
    const none = (await call(A.plainKey, 'list_work_entries', { from: '11.05.2026', to: '31.05.2026' })).data;
    expect(none.total).toBe(0);
  });
  it('list_work_entries: finantsjuht näeb kulu ja staatust', async () => {
    const r = (await call(A.financeKey, 'list_work_entries', { year: 2026 })).data;
    expect(r.rows[0]).toMatchObject({ financeStatus: 'PENDING', totalCost: 67.5, unpricedLines: 0 });
  });
  it('summarize_article_usage: põllu kaupa; raha ainult finantsjuhile', async () => {
    const plain = (await call(A.plainKey, 'summarize_article_usage', { year: 2026, groupBy: 'field' })).data;
    expect(plain.rows[0]).toMatchObject({ article: 'Ammooniumnitraat', group: 'Nr 4 Toosi', quantity: 150, unit: 'kg', areaHa: 12.4 });
    expect(plain.rows[0].cost).toBeUndefined();
    const fin = (await call(A.financeKey, 'summarize_article_usage', { year: 2026, groupBy: 'crop' })).data;
    expect(fin.rows[0]).toMatchObject({ group: 'Talinisu', cost: 67.5 });
  });
  it('vigane kuupäev → selge viga', async () => {
    const r = await call(A.plainKey, 'list_work_entries', { from: '31.02.2026' });
    expect(r.isError).toBe(true);
    expect(r.text).toContain('Vigane kuupäev');
  });
  it('põld + vahemik ilma aastata: ei piira jooksva hooajaga', async () => {
    expect((await call(A.plainKey, 'list_work_entries', { field: '4', from: '01.05.2026', to: '31.05.2026' })).data.total).toBe(1);
    const other = await call(A.plainKey, 'list_work_entries', { field: '4', from: '01.05.2025', to: '31.05.2025' });
    expect(other.isError).toBeFalsy();
    expect(other.data.total).toBe(0);
    const w = (await call(A.plainKey, 'list_field_works', { from: '01.04.2026', to: '31.05.2026' })).data;
    expect(w.rows[0].field).toBe('Nr 4 Toosi');
    expect(w.year).toBeNull();
  });
  it('list_work_entries: tavakasutaja ei näe kulu ega hinda', async () => {
    const r = (await call(A.plainKey, 'list_work_entries', { year: 2026 })).data;
    expect(r.rows[0].totalCost).toBeUndefined();
    expect(r.rows[0].articles[0].unitPrice).toBeUndefined();
  });
});

describe('ladu', () => {
  it('list_stock_levels: kogus kõigile, väärtus ainult finantsjuhile, miinus märgitud', async () => {
    const plain = (await call(A.plainKey, 'list_stock_levels')).data;
    expect(plain.rows[0]).toMatchObject({ warehouse: 'Põhiladu', article: 'Ammooniumnitraat', quantity: -150, unit: 'kg', negative: true });
    expect(plain.rows[0]).toMatchObject({ article: expect.any(String), group: 'CONSUMABLE', category: expect.any(String) });
    expect(plain.rows[0].value).toBeUndefined();
    const fin = (await call(A.financeKey, 'list_stock_levels')).data;
    expect(fin).toHaveProperty('totalValue');
    expect(fin.rows[0]).toHaveProperty('value');
  });
  it('list_stock_movements puudub tavakasutajal, finantsjuht näeb liikumisi', async () => {
    const client = await connect(A.plainKey);
    const { tools } = await client.listTools();
    await client.close();
    expect(tools.some((t) => t.name === 'list_stock_movements')).toBe(false);
    const r = (await call(A.financeKey, 'list_stock_movements', { from: '01.01.2026', to: '31.12.2026' })).data;
    expect(r.rows.map((x: { type: string }) => x.type).sort()).toEqual(['FIELD_WORK', 'RECEIPT']);
    expect(r.rows.find((x: { type: string }) => x.type === 'RECEIPT')).toMatchObject({ quantity: 1000, documentNo: 'ARV-1', cost: 450 });
  });
  it('create_stock_inventory: puudub tavakasutajal; finantsjuht saab korrigeerida laoseisu inventuurikandega', async () => {
    const plainClient = await connect(A.plainKey);
    const plainTools = await plainClient.listTools();
    await plainClient.close();
    expect(plainTools.tools.some((t) => t.name === 'create_stock_inventory')).toBe(false);

    const finClient = await connect(A.financeKey);
    const finTools = await finClient.listTools();
    await finClient.close();
    const invTool = finTools.tools.find((t) => t.name === 'create_stock_inventory');
    expect(invTool?.annotations?.readOnlyHint).toBe(false);

    const bad = await call(A.financeKey, 'create_stock_inventory', { items: [{ article: 'Ammooniumnitraat', actualQty: -5 }] });
    expect(bad.isError).toBe(true);

    const created = (await call(A.financeKey, 'create_stock_inventory', {
      warehouse: 'Põhiladu',
      date: '20.05.2026',
      documentNo: 'INV-MCP-1',
      notes: 'MCP kontroll',
      items: [{ article: 'Ammooniumnitraat', actualQty: 500 }]
    })).data;
    expect(created).toMatchObject({ kind: 'INVENTORY', date: '20.05.2026', warehouse: 'Põhiladu', documentNo: 'INV-MCP-1' });
    expect(created.lines[0]).toMatchObject({ article: 'Ammooniumnitraat', countedQty: 500, diffQty: -350 });

    const levels = (await call(A.plainKey, 'list_stock_levels')).data;
    expect(levels.rows[0]).toMatchObject({ article: 'Ammooniumnitraat', quantity: 500, negative: false });
  });
});

describe('arvele võtmine', () => {
  let R: TestTenant;
  beforeAll(async () => { R = await createTestTenant('r'); });
  afterAll(async () => { await R?.cleanup(); });

  it('create_stock_receipt: eelvaade, ühiku teisendus, uus tarnija, duplikaadi kaitse', async () => {
    const plain = await connect(R.plainKey);
    const { tools } = await plain.listTools();
    await plain.close();
    expect(tools.map((t) => t.name)).not.toContain('create_stock_receipt');

    const args = {
      supplier: 'Testväetis OÜ', documentNo: 'ARV-77', date: '10.04.2026', warehouse: 'Põhiladu',
      lines: [{ article: 'Ammooniumnitraat', quantity: 1.5, unit: 't', amount: 675 }]
    };
    const unknown = await call(R.financeKey, 'create_stock_receipt', args);
    expect(unknown.isError).toBe(true);
    expect(unknown.text).toContain('createSupplier');

    const dry = (await call(R.financeKey, 'create_stock_receipt', { ...args, createSupplier: true, supplierCode: '12345678', dryRun: true })).data;
    expect(dry).toMatchObject({ dryRun: true, warehouse: 'Põhiladu', documentNo: 'ARV-77', totalExVat: 675, supplier: { name: 'Testväetis OÜ', willBeCreated: true } });
    expect(dry.lines[0]).toMatchObject({ article: 'Ammooniumnitraat', quantity: 1500, unit: 'kg', documentQty: '1.5 t', amount: 675, unitPrice: 0.45 });
    // Eelvaade ei salvesta midagi (testandmete algseis jääb puutumata)
    const before = (await call(R.plainKey, 'list_stock_levels')).data;
    expect(before.rows[0].quantity).toBe(-150);

    const saved = (await call(R.financeKey, 'create_stock_receipt', { ...args, createSupplier: true, supplierCode: '12345678' })).data;
    expect(saved.documentId).toBeTruthy();
    expect(saved.supplier).toEqual({ name: 'Testväetis OÜ', created: true });
    const moves = (await call(R.financeKey, 'list_stock_movements')).data;
    expect(moves.rows.find((x: { documentNo?: string }) => x.documentNo === 'ARV-77')).toMatchObject({ type: 'RECEIPT', quantity: 1500, supplier: 'Testväetis OÜ', cost: 675 });

    // Registrikoodi järgi leitakse sama tarnija; sama dokumendi nr teist korda ei lubata
    const dup = await call(R.financeKey, 'create_stock_receipt', { ...args, supplier: '12345678' });
    expect(dup.isError).toBe(true);
    expect(dup.text).toContain('on juba arvele võetud');

    const service = await call(R.financeKey, 'create_stock_receipt', { ...args, documentNo: 'ARV-78', supplier: '12345678', lines: [{ article: 'Ammooniumnitraat', quantity: 2, unit: 'l', amount: 1 }] });
    expect(service.isError).toBe(true);
    expect(service.text).toContain('ei saa teisendada');
  });
});

describe('mahakandmine ja ülekanne', () => {
  let W: TestTenant;
  beforeAll(async () => {
    W = await createTestTenant('wo');
    await runAsTenant(W.tenantId, async () => { await prisma.warehouse.create({ data: { name: 'Rõngu' } }); });
  });
  afterAll(async () => { await W?.cleanup(); });

  it('create_stock_write_off ja create_stock_transfer: eelvaade, FIFO, seis, puudujäägi viga', async () => {
    const plain = await connect(W.plainKey);
    const names = (await plain.listTools()).tools.map((t) => t.name);
    await plain.close();
    expect(names).not.toContain('create_stock_write_off');
    expect(names).not.toContain('create_stock_transfer');

    const other = await call(W.financeKey, 'create_stock_write_off', { reason: 'OTHER', lines: [{ article: 'Ammooniumnitraat', quantity: 1 }] });
    expect(other.isError).toBe(true);

    const wArgs = { reason: 'SPOILED', date: '15.05.2026', lines: [{ article: 'Ammooniumnitraat', quantity: 0.1, unit: 't' }] };
    const dry = (await call(W.financeKey, 'create_stock_write_off', { ...wArgs, dryRun: true })).data;
    expect(dry).toMatchObject({ dryRun: true, warehouse: 'Põhiladu', reasonText: 'riknenud' });
    expect(dry.lines[0]).toMatchObject({ article: 'Ammooniumnitraat', quantity: 100, unit: 'kg', documentQty: '0.1 t' });
    const off = (await call(W.financeKey, 'create_stock_write_off', wArgs)).data;
    expect(off.documentId).toBeTruthy();
    expect(off.lines[0]).toMatchObject({ quantity: 100 });
    expect(off.lines[0].cost).toBeGreaterThan(0);
    const mainQty = async () => (await call(W.plainKey, 'list_stock_levels', { warehouse: 'Põhiladu' })).data.rows[0].quantity as number;
    const before = await mainQty();

    const tooMuch = await call(W.financeKey, 'create_stock_transfer', { toWarehouse: 'Rõngu', date: '16.05.2026', lines: [{ article: 'Ammooniumnitraat', quantity: before + 1000 }] });
    expect(tooMuch.isError).toBe(true);
    expect(tooMuch.text).toContain('saadaval');

    const same = await call(W.financeKey, 'create_stock_transfer', { fromWarehouse: 'Põhiladu', toWarehouse: 'Põhiladu', lines: [{ article: 'Ammooniumnitraat', quantity: 1 }] });
    expect(same.isError).toBe(true);

    const tr = (await call(W.financeKey, 'create_stock_transfer', { toWarehouse: 'Rõngu', date: '16.05.2026', documentNo: 'SL-1', lines: [{ article: 'Ammooniumnitraat', quantity: 200 }] })).data;
    expect(tr).toMatchObject({ kind: 'TRANSFER', fromWarehouse: 'Põhiladu', toWarehouse: 'Rõngu', documentNo: 'SL-1' });

    const levels = (await call(W.plainKey, 'list_stock_levels', { article: 'Ammooniumnitraat' })).data.rows;
    expect(levels.find((r: { warehouse: string }) => r.warehouse === 'Rõngu').quantity).toBe(200);
    expect(levels.find((r: { warehouse: string }) => r.warehouse === 'Põhiladu').quantity).toBe(before - 200);
  });

  it('get/update/delete_stock_document: eelvaade ei salvesta, read asenduvad, puudujääk ja kustutamine', async () => {
    const plain = await connect(W.plainKey);
    const names = (await plain.listTools()).tools.map((t) => t.name);
    await plain.close();
    for (const n of ['get_stock_document', 'update_stock_document', 'delete_stock_document']) expect(names).not.toContain(n);

    const moves = (await call(W.financeKey, 'list_stock_movements')).data.rows as { documentId?: string; type: string; documentNo?: string }[];
    const receiptId = moves.find((m) => m.documentNo === 'ARV-1')!.documentId!;
    const transferId = moves.find((m) => m.documentNo === 'SL-1')!.documentId!;
    const offId = moves.find((m) => m.type === 'WRITE_OFF')!.documentId!;

    const r = (await call(W.financeKey, 'get_stock_document', { documentId: receiptId })).data;
    expect(r).toMatchObject({ kind: 'RECEIPT', documentNo: 'ARV-1', warehouse: 'Põhiladu', attachmentCount: 0 });
    const oldTotal = r.totalExVat as number;

    const dry = (await call(W.financeKey, 'update_stock_document', { documentId: receiptId, documentNo: 'ARV-1B', lines: [{ article: 'Ammooniumnitraat', quantity: r.lines[0].quantity, amount: 999 }], dryRun: true })).data;
    expect(dry).toMatchObject({ dryRun: true, documentNo: 'ARV-1B', totalExVat: 999 });
    expect((await call(W.financeKey, 'get_stock_document', { documentId: receiptId })).data).toMatchObject({ documentNo: 'ARV-1', totalExVat: oldTotal });

    const wrong = await call(W.financeKey, 'update_stock_document', { documentId: receiptId, reason: 'SOLD' });
    expect(wrong.isError).toBe(true);

    const upd = (await call(W.financeKey, 'update_stock_document', { documentId: offId, reason: 'SOLD', documentNo: 'MA-1', lines: [{ article: 'Ammooniumnitraat', quantity: 50 }] })).data;
    expect(upd).toMatchObject({ updated: true, kind: 'WRITE_OFF', reason: 'SOLD', documentNo: 'MA-1' });
    expect(upd.lines).toHaveLength(1);
    expect(upd.lines[0].quantity).toBe(50);

    // Arvele võtmise kustutamine jätaks ülekandele kauba puudu
    const blocked = await call(W.financeKey, 'delete_stock_document', { documentId: receiptId });
    expect(blocked.isError).toBe(true);
    expect(blocked.text).toContain('Kannet ei saa kustutada');

    const del = (await call(W.financeKey, 'delete_stock_document', { documentId: transferId })).data;
    expect(del).toMatchObject({ deleted: true, kind: 'TRANSFER', documentNo: 'SL-1' });
    const gone = await call(W.financeKey, 'get_stock_document', { documentId: transferId });
    expect(gone.isError).toBe(true);
    const levels = (await call(W.plainKey, 'list_stock_levels', { warehouse: 'Rõngu' })).data.rows;
    expect(levels).toHaveLength(0);
  });
});

describe('müügiarved', () => {
  let S: TestTenant;
  let attachmentId = '';
  const invoice = { invoiceNo: 'MA-1', date: '05.08.2026', buyer: 'Kevili', warehouse: 'Põhiladu', lines: [{ article: 'Ammooniumnitraat', quantity: 2, unitPrice: 300, amount: 600 }] };
  beforeAll(async () => {
    S = await createTestTenant('s');
    await runAsTenant(S.tenantId, async () => {
      await prisma.relatedParty.create({ data: { name: 'Kevili', code: '11107675', roles: ['CUSTOMER'] } });
      const att = await prisma.attachment.create({
        data: {
          articleId: S.ids.articleId, kind: 'PDF', fileName: 'arve.pdf', mimeType: 'application/pdf', sizeBytes: 1, storageKey: `test/${S.tenantId}/arve.pdf`,
          pdfText: readFileSync(new URL('../../services/salesInvoicePdf/__fixtures__/kevili-OA-057291.txt', import.meta.url), 'utf8')
        }
      });
      attachmentId = att.id;
    });
  }, 60_000);
  afterAll(async () => { await S?.cleanup(); });

  it('töötaja ei näe müügiarve tööriistu ega saa neid kutsuda', async () => {
    const plain = await connect(S.plainKey);
    const names = (await plain.listTools()).tools.map((t) => t.name);
    await plain.close();
    expect(names.filter((n) => /sales_invoice/.test(n))).toEqual([]);
    const r = await call(S.plainKey, 'save_sales_invoice', invoice);
    expect(r.isError).toBe(true);
  });

  it('save_sales_invoice → list_sales_invoices leiab arve; get_sales_invoice arve numbri järgi', async () => {
    const saved = await call(S.financeKey, 'save_sales_invoice', invoice);
    expect(saved.isError).toBe(false);
    expect(saved.data.invoice).toMatchObject({ invoiceNo: 'MA-1', buyer: 'Kevili', totalNet: 600 });
    const list = (await call(S.financeKey, 'list_sales_invoices', { buyer: 'Kevili', query: 'MA-1' })).data;
    expect(list.total).toBe(1);
    expect(list.rows[0]).toMatchObject({ invoiceNo: 'MA-1', totalNet: 600, articles: ['Ammooniumnitraat'] });
    const got = (await call(S.financeKey, 'get_sales_invoice', { invoiceNo: 'MA-1' })).data;
    expect(got.lines[0]).toMatchObject({ article: 'Ammooniumnitraat', quantity: 2, amount: 600 });
    expect(got.id).toBe(saved.data.invoice.id);
    const dup = await call(S.financeKey, 'save_sales_invoice', invoice);
    expect(dup.isError).toBe(true);
    expect(dup.text).toContain('juba sisestatud');
  });

  it('create_sales_invoice_from_pdf: ilma confirm-ita ei loo arvet, näitab puuduolevat; confirm keeldub puuduva korral', async () => {
    const before = (await call(S.financeKey, 'list_sales_invoices')).data.total;
    const dry = await call(S.financeKey, 'create_sales_invoice_from_pdf', { attachmentId, confirm: false });
    expect(dry.isError).toBe(false);
    expect(dry.data.saved).toBe(false);
    expect(dry.data.proposal.lines.length).toBeGreaterThan(0);
    expect(dry.data.missing.join(' ')).toContain('ladu');
    expect(dry.data.attachmentNote).toContain('jääb');
    expect((await call(S.financeKey, 'list_sales_invoices')).data.total).toBe(before);
    const refused = await call(S.financeKey, 'create_sales_invoice_from_pdf', { attachmentId, confirm: true });
    expect(refused.isError).toBe(true);
    expect(refused.text).toContain('puudu');
    expect((await call(S.financeKey, 'list_sales_invoices')).data.total).toBe(before);
    const plain = await call(S.plainKey, 'create_sales_invoice_from_pdf', { attachmentId, confirm: false });
    expect(plain.isError).toBe(true);
  });
});

describe('saagipartii kirjutamine', () => {
  let H: TestTenant;
  beforeAll(async () => {
    H = await createTestTenant('h');
    await runAsTenant(H.tenantId, async () => {
      await prisma.crop.create({ data: { id: 'test-talinisu-' + H.tenantId, name: 'Talinisu' } });
      await prisma.warehouse.create({ data: { name: 'Kuivati' } });
    });
  });
  afterAll(async () => { await H?.cleanup(); });

  it('partii elutsükkel: loomine, kaalumine, kulu, sulgemise viga ilma punkriteta, kustutamised', async () => {
    const plain = await connect(H.plainKey);
    const { tools } = await plain.listTools();
    await plain.close();
    expect(tools.map((t) => t.name).filter((n) => /harvest_lot/.test(n))).toEqual([]);

    const created = (await call(H.financeKey, 'create_harvest_lot', { name: 'Talinisu 1', crop: 'Talinisu', warehouse: 'Kuivati', year: 2026 })).data;
    expect(created).toMatchObject({ created: true, name: 'Talinisu 1', year: 2026, grain: 'Talinisu', crops: ['Talinisu'], warehouse: 'Kuivati', status: 'OPEN' });
    const dup = await call(H.financeKey, 'create_harvest_lot', { name: 'Talinisu 1', crop: 'Talinisu', warehouse: 'Kuivati', year: 2026 });
    expect(dup.isError).toBe(true);
    const second = await call(H.financeKey, 'create_harvest_lot', { name: 'X', crop: 'Talinisu', warehouse: 'Põhi', year: 2026 });
    expect(second.isError).toBe(true); // kultuuril on hooajas üks partii

    const w = (await call(H.financeKey, 'create_harvest_lot_weighing', { lot: 'Talinisu 1', tonnes: 12.5, date: '05.08.2026', notes: 'Kaalusedel 7' })).data;
    expect(w.weighing).toMatchObject({ date: '05.08.2026', tonnes: 12.5 });
    expect(w.lot.totalWeighedTonnes).toBe(12.5);

    // Põllu märkimine: partiis pole selle põllu koristuskannet
    const noField = await call(H.financeKey, 'set_harvest_lot_fields', { lot: 'Talinisu 1', field: 'Olematu', weighed: true });
    expect(noField.isError).toBe(true);

    const cost = (await call(H.financeKey, 'create_harvest_lot_cost', { lot: 'Talinisu 1', article: 'Ammooniumnitraat', quantity: 10, date: '06.08.2026' })).data;
    expect(cost.cost).toMatchObject({ article: 'Ammooniumnitraat', isService: false, quantity: 10, unit: 'kg' });

    const detail = (await call(H.financeKey, 'get_harvest_lot', { lot: 'Talinisu 1' })).data;
    expect(detail.weighings[0].id).toBe(w.weighing.id);
    expect(detail.costs[0].id).toBe(cost.cost.id);

    // Ilma koristuskanneteta (punkriteta) partiid sulgeda ei saa — viga tuleb rakenduse reeglist
    const close = await call(H.financeKey, 'update_harvest_lot', { lot: 'Talinisu 1', status: 'CLOSE' });
    expect(close.isError).toBe(true);

    const renamed = (await call(H.financeKey, 'update_harvest_lot', { lot: 'Talinisu 1', name: 'Talinisu A', notes: 'Kuivatis' })).data;
    expect(renamed).toMatchObject({ name: 'Talinisu A', notes: 'Kuivatis', status: 'OPEN' });

    expect((await call(H.financeKey, 'delete_harvest_lot_cost', { lot: 'Talinisu A', costId: cost.cost.id })).data.deleted).toBe(true);
    expect((await call(H.financeKey, 'delete_harvest_lot_weighing', { lot: 'Talinisu A', weighingId: w.weighing.id })).data.lot.totalWeighedTonnes).toBe(0);
    const missing = await call(H.financeKey, 'delete_harvest_lot_weighing', { lot: 'Talinisu A', weighingId: 'olematu' });
    expect(missing.isError).toBe(true);
    expect(missing.text).toContain('Kaalumist ei leitud');
    expect((await call(H.financeKey, 'delete_harvest_lot', { lot: 'Talinisu A' })).data).toEqual({ deleted: true, lot: 'Talinisu A (2026)' });
    expect((await call(H.financeKey, 'list_harvest_lots', { year: 2026 })).data.rows).toEqual([]);
  });
});

describe('ilm', () => {
  it('weather_summary ainult WEATHER mooduliga', async () => {
    const client = await connect(A.plainKey);
    const { tools } = await client.listTools();
    await client.close();
    expect(tools.map((t) => t.name)).not.toContain('weather_summary');
  });
  it('WEATHER mooduliga: tööriist on olemas, majandi vaade ja põllu vaade ilma külvikuupäevata', async () => {
    const client = await connect(W.plainKey);
    const { tools } = await client.listTools();
    await client.close();
    expect(tools.map((t) => t.name)).toContain('weather_summary');
    const farm = (await call(W.plainKey, 'weather_summary', {})).data;
    expect(farm.source).toBe('Copernicus Climate Change Service, ERA5-Land');
    expect(Array.isArray(farm.years)).toBe(true);
    expect(farm.months).toBeUndefined();
    const monthly = (await call(W.plainKey, 'weather_summary', { months: true, year: 2025 })).data;
    expect(monthly.monthsYear).toBe(2025);
    expect(monthly.months.map((m: { month: number }) => m.month)).toEqual([4, 5, 6, 7, 8]);
    expect(Object.keys(monthly.months[0]).sort()).toEqual(['gdd', 'month', 'normalGdd', 'normalPrecipMm', 'precipMm']);
    const field = (await call(W.plainKey, 'weather_summary', { field: 'Toosi', year: 2026 })).data;
    expect(field.field).toContain('Toosi');
    expect(field.reason).toBe('NO_SEEDING');
    expect(field.summary).toBeNull();
    expect(field.message).toBe('Hooajal pole külvikuupäeva, ilmakokkuvõtet ei saa arvutada.');
    expect(field.source).toBe('Copernicus Climate Change Service, ERA5-Land');
  });
});

describe('satelliit', () => {
  it('list_satellite_images ja get_field_ndvi ainult SATELLITE mooduliga', async () => {
    const client = await connect(W.plainKey);
    const { tools } = await client.listTools();
    await client.close();
    const names = tools.map((t) => t.name);
    expect(names).not.toContain('list_satellite_images');
    expect(names).not.toContain('get_field_ndvi');
  });
});

describe('koondvaated', () => {
  it('summarize_field_results ainult finantsõigusega; vaikimisi ainult kinnitatud kanded', async () => {
    const plain = await connect(A.plainKey);
    const { tools } = await plain.listTools();
    await plain.close();
    expect(tools.map((t) => t.name)).not.toContain('summarize_field_results');
    const r = (await call(A.financeKey, 'summarize_field_results', { year: 2026 })).data;
    expect(r.year).toBe(2026);
    expect(r.includeUnconfirmed).toBe(false);
    expect(Array.isArray(r.crops)).toBe(true);
    expect(Array.isArray(r.fields)).toBe(true);
    const all = (await call(A.financeKey, 'summarize_field_results', { year: 2026, includeUnconfirmed: true })).data;
    expect(all.includeUnconfirmed).toBe(true);
  });

  it('get_crop_rotation: põllu hooajad ja kõigi põldude tabel', async () => {
    const one = (await call(A.plainKey, 'get_crop_rotation', { field: 'Toosi' })).data;
    expect(one.field).toBe('Nr 4 Toosi');
    expect(one.seasons).toEqual([expect.objectContaining({ year: 2026, crop: 'Talinisu', variety: 'Ada', areaHa: 12.4 })]);
    const all = (await call(A.plainKey, 'get_crop_rotation', { fromYear: 2025, toYear: 2026 })).data;
    expect(all.rows).toContainEqual({ field: 'Nr 4 Toosi', crops: { 2025: null, 2026: 'Talinisu' } });
  });

  it('get_user_guide: peatükid mooduli järgi, tundmatu peatükk annab vea', async () => {
    const noWeather = (await call(B.plainKey, 'get_user_guide', {})).data;
    expect(noWeather.chapters.map((c: { key: string }) => c.key)).not.toContain('guide.weather');
    const withWeather = (await call(W.plainKey, 'get_user_guide', {})).data;
    expect(withWeather.chapters.map((c: { key: string }) => c.key)).toContain('guide.weather');
    const ch = (await call(B.plainKey, 'get_user_guide', { chapter: 'Laoarvestus' })).data;
    expect(ch.key).toBe('guide.stock');
    const bad = await call(B.plainKey, 'get_user_guide', { chapter: 'Ilm' });
    expect(bad.isError).toBe(true);
    expect(bad.text).toContain('eeldab moodulit Ilm');
  });
});

describe('päeva kokkuvõte ja PRIA', () => {
  it('get_daily_summary: kõik plokid, ploki viga ei kaota teisi', async () => {
    const r = await call(A.plainKey, 'get_daily_summary', {});
    expect(r.isError).toBe(false);
    expect(r.data.today).toMatch(/^\d{2}\.\d{2}\.\d{4}$/);
    for (const k of ['warnings', 'weather', 'works', 'yesterday']) expect(r.data).toHaveProperty(k);
    expect(Array.isArray(r.data.works.today ?? [])).toBe(true);
  });
  it('get_pria_overview: olekute arv ja read; vaikimisi ilma saadetuteta', async () => {
    const r = await call(A.plainKey, 'get_pria_overview', { status: 'ALL' });
    expect(r.isError).toBe(false);
    expect(typeof r.data.counts).toBe('object');
    expect(r.data.total).toBe(Object.values(r.data.counts as Record<string, number>).reduce((s, n) => s + n, 0));
    const def = (await call(A.plainKey, 'get_pria_overview', {})).data;
    expect(def.rows.every((x: { status: string }) => x.status !== 'SENT' && x.status !== 'EXCLUDED')).toBe(true);
  });
  it('list_work_entries töötab PRIA olekuga', async () => {
    const r = await call(A.plainKey, 'list_work_entries', {});
    expect(r.isError).toBe(false);
  });
});

describe('tehnika', () => {
  it('list_vehicles: soetusmaksumus ainult finantsjuhile, asukoht ainult telemeetriaga', async () => {
    const plain = (await call(A.plainKey, 'list_vehicles')).data;
    const v = plain.vehicles.find((x: { name: string }) => x.name === 'Valtra T1');
    expect(v).toMatchObject({ regNumber: '123ABC', lastPosition: { lat: 58.1, lng: 25.5 } });
    expect(v.acquisitionCost).toBeUndefined();
    expect(plain.implements[0]).toMatchObject({ name: 'Amazone ZA', workingWidthM: 24 });
    expect((await call(A.financeKey, 'list_vehicles')).data.vehicles[0].acquisitionCost).toBe(150000);
    const noTelemetry = (await call(B.plainKey, 'list_vehicles')).data.vehicles[0];
    expect(noTelemetry.lastPosition).toBeUndefined();
    expect(noTelemetry.lastActive).toBeUndefined();
  });
  it('get_vehicle_activity: kanded; telemeetriata ettevõttel telemetry puudub', async () => {
    const r = (await call(B.plainKey, 'get_vehicle_activity', { vehicle: '123ABC', from: '01.05.2026', to: '31.05.2026' })).data;
    expect(r.entries[0]).toMatchObject({ date: '10.05.2026', field: 'Nr 4 Toosi', equipmentHours: 3.5 });
    expect(r.telemetry).toBeUndefined();
  });
  it('get_vehicle_activity: üle 31 päeva → viga', async () => {
    const r = await call(A.plainKey, 'get_vehicle_activity', { vehicle: 'Valtra', from: '01.01.2026', to: '31.03.2026' });
    expect(r.isError).toBe(true);
  });
});

describe('juhis AI-le', () => {
  const pu = { id: `test-pu-${process.pid}`, username: 'testplatvorm' };
  let saved: { value: string; updatedBy: string | null } | null = null;
  // Live-andmebaasis võib admin olla päris juhise salvestanud: võta koopia ja taasta see lõpus täpselt.
  beforeAll(async () => {
    saved = await authDb().platformSetting.findUnique({ where: { key: MCP_INSTRUCTIONS_KEY }, select: { value: true, updatedBy: true } });
  });
  afterAll(async () => {
    if (saved) {
      await authDb().platformSetting.upsert({
        where: { key: MCP_INSTRUCTIONS_KEY },
        create: { key: MCP_INSTRUCTIONS_KEY, value: saved.value, updatedBy: saved.updatedBy },
        update: { value: saved.value, updatedBy: saved.updatedBy }
      });
    } else {
      await authDb().platformSetting.deleteMany({ where: { key: MCP_INSTRUCTIONS_KEY } });
    }
    await authDb().platformAuditLog.deleteMany({ where: { platformUserId: pu.id } });
  });
  it('salvestatud juhis jõuab kliendini; taastamine annab vaikejuhise', async () => {
    await resetMcpInstructions(pu);
    expect((await getMcpInstructionsAdmin()).isDefault).toBe(true);
    expect((await saveMcpInstructions('Testjuhis: vasta lühidalt.', pu)).ok).toBe(true);
    const client = await connect(A.plainKey);
    expect(client.getInstructions()).toBe('Testjuhis: vasta lühidalt.');
    await client.close();
    expect((await getMcpInstructionsAdmin()).updatedBy).toBe('testplatvorm');
    await resetMcpInstructions(pu);
    const c2 = await connect(A.plainKey);
    expect(c2.getInstructions()).toBe(DEFAULT_MCP_INSTRUCTIONS);
    await c2.close();
    const actions = (await authDb().platformAuditLog.findMany({ where: { platformUserId: pu.id }, select: { action: true } })).map((l) => l.action);
    expect(actions).toContain('MCP_INSTRUCTIONS_UPDATE');
    expect(actions).toContain('MCP_INSTRUCTIONS_RESET');
  });
  it('liiga pikk või tühi juhis lükatakse tagasi', async () => {
    expect((await saveMcpInstructions('x'.repeat(20001), pu)).ok).toBe(false);
    expect((await saveMcpInstructions('   ', pu)).ok).toBe(false);
  });
});

// Viimane: blokeerib selle IP vigaste võtmete jaoks (moodulitasemel piirang)
describe('piirang', () => {
  it('vigased katsed blokeeritakse, kehtiv võti läbib ikka', async () => {
    const bad = () => fetch(`${base}/mcp/trs_vale${Math.random().toString(36).slice(2)}`, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: '{}' });
    const statuses: number[] = [];
    for (let i = 0; i < 11; i++) statuses.push((await bad()).status);
    expect(statuses.slice(0, 5).every((s) => s === 401)).toBe(true);
    expect(statuses[statuses.length - 1]).toBe(429);
    const client = await connect(A.plainKey);
    expect((await client.listTools()).tools.length).toBeGreaterThan(0);
    await client.close();
  });
});

describe('sõitude vahed (MCP)', () => {
  let deviceId = '';
  beforeAll(async () => {
    await runAsTenant(A.tenantId, async () => {
      deviceId = (await prisma.telemetryDevice.create({ data: { imei: `39${String(process.pid).padStart(13, '0')}`.slice(0, 15), model: 'FMC650' } })).id;
      await prisma.deviceAssignment.create({ data: { deviceId, vehicleId: A.ids.vehicleId, startedAt: new Date('2026-10-01T00:00:00Z') } });
      const row = (s: string, e: string) => ({
        deviceId, startedAt: new Date(s), endedAt: new Date(e), status: 'CLOSED' as const,
        startLat: 58, startLng: 26, endLat: 58, endLng: 26, distanceKm: 1, movingMinutes: 10, idleMinutes: 0, pauseCount: 0, pauseMinutes: 0,
        minLat: 58, minLng: 26, maxLat: 58, maxLng: 26, pointCount: 10, computedAt: new Date()
      });
      const t1 = await prisma.vehicleTrip.create({ data: row('2026-10-23T10:00:00Z', '2026-10-23T13:16:00Z') });
      const t2 = await prisma.vehicleTrip.create({ data: row('2026-10-25T11:50:00Z', '2026-10-25T14:00:00Z') });
      const t3 = await prisma.vehicleTrip.create({ data: row('2026-10-26T08:00:00Z', '2026-10-26T09:00:00Z') });
      await prisma.vehicleTripGap.create({ data: {
        deviceId, prevTripId: t1.id, nextTripId: t2.id, startedAt: t1.endedAt, endedAt: t2.startedAt,
        powerLostMinutes: null, silentMinutes: 30, fuelDropPct: null, jumpM: 800, engineHoursGrowth: 1, computedAt: new Date()
      } });
      await prisma.vehicleTripGap.create({ data: {
        deviceId, prevTripId: t2.id, nextTripId: t3.id, startedAt: t2.endedAt, endedAt: t3.startedAt,
        powerLostMinutes: 40, silentMinutes: 10, fuelDropPct: 2, jumpM: 0, engineHoursGrowth: null,
        reviewedAt: new Date('2026-10-27T08:00:00Z'), reviewedBy: 'mari', reviewNote: 'aku vahetus', computedAt: new Date()
      } });
    });
  });
  afterAll(async () => {
    await runAsTenant(A.tenantId, async () => {
      await prisma.vehicleTrip.deleteMany({ where: { deviceId } });
      await prisma.deviceAssignment.deleteMany({ where: { deviceId } });
      await prisma.telemetryDevice.deleteMany({ where: { id: deviceId } });
    });
  });

  it('ainult TELEMETRY mooduliga', async () => {
    const client = await connect(B.plainKey);
    const { tools } = await client.listTools();
    await client.close();
    expect(tools.map((t) => t.name)).not.toContain('list_trip_gaps');
  });

  it('vaikimisi ainult kontrollimata; masin ja märgid', async () => {
    const r = (await call(A.plainKey, 'list_trip_gaps', { from: '01.10.2026', to: '31.10.2026' })).data;
    expect(r.total).toBe(1);
    expect(r.gaps[0]).toMatchObject({
      vehicle: 'Valtra T1', from: '23.10.2026 16:16', to: '25.10.2026 13:50',
      signs: { jumpM: 800, engineHoursGrowth: 1, silentMinutes: 30, powerLostMinutes: null, fuelDropPct: null }, reviewed: false
    });
  });

  it('unreviewedOnly=false annab ka kontrollitud koos selgitusega; masina filter', async () => {
    const r = (await call(A.plainKey, 'list_trip_gaps', { vehicle: 'Valtra', from: '01.10.2026', to: '31.10.2026', unreviewedOnly: false })).data;
    expect(r.total).toBe(2);
    expect(r.gaps[1]).toMatchObject({ reviewed: true, reviewNote: 'aku vahetus', reviewedBy: 'mari' });
  });

  it('list_trips ja list_telemetry_devices ainult TELEMETRY mooduliga', async () => {
    const client = await connect(B.plainKey);
    const { tools } = await client.listTools();
    await client.close();
    expect(tools.map((t) => t.name)).not.toContain('list_trips');
    expect(tools.map((t) => t.name)).not.toContain('list_telemetry_devices');

    const trips = (await call(A.plainKey, 'list_trips', { vehicle: 'Valtra', from: '01.10.2026', to: '31.10.2026' })).data;
    expect(trips.total).toBe(3);
    expect(trips.rows[0]).toMatchObject({ vehicle: 'Valtra T1', distanceKm: 1 });

    const devs = (await call(A.plainKey, 'list_telemetry_devices')).data;
    expect(devs.total).toBeGreaterThanOrEqual(1);
    expect(devs.rows[0]).toMatchObject({ model: 'FMC650' });
    expect(devs.rows[0].assignments[0]).toMatchObject({ vehicle: 'Valtra T1' });
  });
});

describe('registrid ja saagipartiid (MCP)', () => {
  it('list_warehouses, list_articles, list_work_types, list_crops, list_related_parties, list_points_of_interest, list_soil_samples, harvest_lots', async () => {
    const wh = (await call(A.plainKey, 'list_warehouses')).data;
    expect(wh.rows[0]).toMatchObject({ name: 'Põhiladu', isDefault: true });

    const arts = (await call(A.plainKey, 'list_articles', { search: 'Ammoonium' })).data;
    expect(arts.rows[0]).toMatchObject({ name: 'Ammooniumnitraat', group: 'CONSUMABLE', nPct: 34 });
    expect(arts.rows[0].price).toBeUndefined();
    expect(arts.totalStockValue).toBeUndefined();
    expect(arts.rows[0].stockValue).toBeUndefined();
    const artsFin = (await call(A.financeKey, 'list_articles', { search: 'Ammoonium' })).data;
    expect('price' in artsFin.rows[0]).toBe(true);
    expect(typeof artsFin.totalStockValue).toBe('number');
    expect(typeof artsFin.rows[0].stockValue).toBe('number');

    const createdArt = (await call(A.plainKey, 'create_article', {
      name: 'NPK 15-15-15',
      category: 'Väetis',
      unit: 'kg',
      nPct: 15,
      pPct: 15,
      kPct: 15
    })).data;
    expect(createdArt).toMatchObject({ name: 'NPK 15-15-15', group: 'CONSUMABLE', category: 'Väetis', unit: 'kg', nPct: 15, pPct: 15, kPct: 15 });
    const dupArt = await call(A.plainKey, 'create_article', { name: 'NPK 15-15-15', category: 'Väetis', unit: 'kg' });
    expect(dupArt.isError).toBe(true);

    const wts = (await call(A.plainKey, 'list_work_types')).data;
    expect(wts.workTypes[0]).toMatchObject({ name: 'Väetamine', phase: 'CARE' });

    const crops = (await call(A.plainKey, 'list_crops')).data;
    expect(Array.isArray(crops.rows)).toBe(true);

    const parties = (await call(A.plainKey, 'list_related_parties')).data;
    expect(Array.isArray(parties.rows)).toBe(true);

    const pois = (await call(A.plainKey, 'list_points_of_interest')).data;
    expect(Array.isArray(pois.rows)).toBe(true);

    const samples = (await call(A.plainKey, 'list_soil_samples')).data;
    expect(Array.isArray(samples.rows)).toBe(true);

    const lots = (await call(A.financeKey, 'list_harvest_lots')).data;
    expect(Array.isArray(lots.rows)).toBe(true);
  });
});

describe('põllutööde plaanide ja kannete loomine (MCP)', () => {
  it('create_field_work: loob plaani materjalide ja NPK-ga ning vigased sisendid lükatakse tagasi', async () => {
    const badDates = await call(A.plainKey, 'create_field_work', {
      field: 'Toosi', workType: 'Väetamine', year: 2026,
      plannedDateFrom: '20.06.2026', plannedDateTo: '10.06.2026'
    });
    expect(badDates.isError).toBe(true);

    const created = (await call(A.plainKey, 'create_field_work', {
      field: 'Toosi',
      workType: 'Väetamine',
      year: 2026,
      plannedDateFrom: '01.06.2026',
      plannedDateTo: '05.06.2026',
      plannedAreaHa: 12.4,
      method: 'Paisklaotamine',
      notes: 'Teine pealtväetamine',
      plannedArticles: [{ article: 'Ammooniumnitraat', ratePerHa: 200 }]
    })).data;
    expect(created).toMatchObject({
      year: 2026,
      field: 'Nr 4 Toosi',
      work: 'Väetamine',
      phase: 'CARE',
      status: 'PLANNED',
      planned: '01.06.2026 – 05.06.2026',
      plannedAreaHa: 12.4,
      method: 'Paisklaotamine',
      notes: 'Teine pealtväetamine'
    });
    expect(created.id).toBeTruthy();
    expect(created.plannedArticles[0]).toMatchObject({
      name: 'Ammooniumnitraat',
      ratePerHa: 200,
      unit: 'kg',
      nKgHa: 68
    });

    const works = (await call(A.plainKey, 'list_field_works', { year: 2026, field: 'Toosi', status: 'PLANNED' })).data;
    expect(works.rows.some((w: { id: string }) => w.id === created.id)).toBe(true);
  });

  it('plaani skeemis pole plannedHarvest ega harvest; plaani rida ei kopeeri PRIA tekste artiklilt', async () => {
    const client = await connect(A.plainKey);
    const { tools } = await client.listTools();
    await client.close();
    const props = (n: string) => Object.keys((tools.find((t) => t.name === n)!.inputSchema as { properties: object }).properties);
    expect(props('create_field_work')).not.toContain('plannedHarvest');
    expect(props('update_field_work')).not.toContain('plannedHarvest');
    expect(props('create_field_work')).toContain('plannedWorker');
    const plan = (await call(A.plainKey, 'create_field_work', {
      field: 'Toosi', workType: 'Väetamine', year: 2026, plannedAreaHa: 12.4, plannedArticles: [{ article: 'Ammooniumnitraat', ratePerHa: 100 }]
    })).data;
    expect(plan.plannedHarvest).toBeUndefined();
    expect(plan.plannedArticles[0].activeIngredient).toBeUndefined();
    await runAsTenant(A.tenantId, async () => {
      const lines = await prisma.fieldWorkLine.findMany({ where: { fieldWorkId: plan.id } });
      expect(lines).toHaveLength(1);
      expect(lines[0]).toMatchObject({ priaRegister: null, priaKind: null, priaSpec: null, activeIngredient: null, nKgHa: 34 });
    });
    await runAsTenant(A.tenantId, async () => {
      await prisma.fieldWorkLine.create({ data: { fieldWorkId: plan.id, kind: 'HARVEST', label: 'Saak', unit: 't', ratePerHa: 5, sortOrder: 9 } });
    });
    const gf = (await call(A.plainKey, 'get_field', { field: 'Toosi', year: 2026 })).data;
    expect(gf.works.length).toBeGreaterThan(0);
    for (const w of gf.works) expect(w.plannedHarvest).toBeUndefined();
    const listed = (await call(A.plainKey, 'list_field_works', { year: 2026, field: 'Toosi' })).data.rows.find((w: { id: string }) => w.id === plan.id);
    expect(listed.plannedHarvest).toBeUndefined();
  });

  it('create_work_entry: materjali PRIA tekstid jäävad tühjaks, koristusel saagi tüüp vaikeväärtusest', async () => {
    const plan = (await call(A.plainKey, 'create_field_work', { field: 'Toosi', workType: 'Väetamine', year: 2026, plannedAreaHa: 12.4 })).data;
    await call(A.plainKey, 'create_work_entry', { fieldWorkId: plan.id, date: '16.06.2026', areaHa: 10, articles: [{ article: 'Ammooniumnitraat', quantity: 1000 }] });
    await call(A.plainKey, 'create_work_entry', { fieldWorkId: plan.id, date: '17.06.2026', areaHa: 2, harvestTonnes: 8 });
    await runAsTenant(A.tenantId, async () => {
      const lines = await prisma.workEntryLine.findMany({ where: { entry: { fieldWorkId: plan.id } } });
      const mat = lines.find((l) => l.kind === 'MATERIAL')!;
      expect(mat).toMatchObject({ priaRegister: null, priaKind: null, priaSpec: null, activeIngredient: null, nKgHa: 34 });
      const harv = lines.find((l) => l.kind === 'HARVEST')!;
      expect(harv).toMatchObject({ priaKind: 'TERAD', priaSpec: 'POHIKULTUUR' });
    });
  });

  it('create_work_entry: toimeaine väljundis tuleb artiklilt, kuigi rea väli on tühi', async () => {
    const plan = (await call(A.plainKey, 'create_field_work', { field: 'Toosi', workType: 'Väetamine', year: 2026, plannedAreaHa: 12.4 })).data;
    const art = await runAsTenant(A.tenantId, async () => prisma.article.findFirstOrThrow({ where: { name: 'Ammooniumnitraat' } }));
    await runAsTenant(A.tenantId, async () => prisma.article.update({ where: { id: art.id }, data: { activeIngredient: 'glüfosaat' } }));
    try {
      const made = (await call(A.plainKey, 'create_work_entry', { fieldWorkId: plan.id, date: '18.06.2026', areaHa: 5, articles: [{ article: 'Ammooniumnitraat', quantity: 10 }] })).data;
      expect(made.articles[0].activeIngredient).toBe('glüfosaat');
      const gf = (await call(A.plainKey, 'get_field', { field: 'Toosi', year: 2026 })).data;
      const e = gf.works.flatMap((x: { entries: { date: string; articles: { activeIngredient?: string }[] }[] }) => x.entries).find((x: { date: string }) => x.date === '18.06.2026');
      expect(e.articles[0].activeIngredient).toBe('glüfosaat');
    } finally {
      await runAsTenant(A.tenantId, async () => prisma.article.update({ where: { id: art.id }, data: { activeIngredient: art.activeIngredient } }));
    }
  });

  it('create_work_entry: lisab kande planeeritud tööle, uuendab laoseisu ja staatust ning keelab DONE tööle lisamise', async () => {
    const plan = (await call(A.plainKey, 'create_field_work', {
      field: 'Toosi',
      workType: 'Väetamine',
      year: 2026,
      plannedDateFrom: '15.06.2026',
      plannedAreaHa: 12.4
    })).data;

    const beforeStock = (await call(A.plainKey, 'list_stock_levels', { article: 'Ammooniumnitraat' })).data.rows[0].quantity;

    const entry = (await call(A.plainKey, 'create_work_entry', {
      fieldWorkId: plan.id,
      date: '16.06.2026',
      areaHa: 6.2,
      vehicle: 'Valtra',
      implement: 'Amazone',
      equipmentHours: 2,
      method: 'Paisklaotamine',
      notes: 'Esimene pool',
      articles: [{ article: 'Ammooniumnitraat', quantity: 100 }]
    })).data;
    expect(entry).toMatchObject({
      fieldWorkId: plan.id,
      workStatus: 'IN_PROGRESS',
      date: '16.06.2026',
      field: 'Nr 4 Toosi',
      work: 'Väetamine',
      vehicle: 'Valtra T1',
      implement: 'Amazone ZA',
      areaHa: 6.2,
      equipmentHours: 2
    });
    expect(entry.articles[0]).toMatchObject({ name: 'Ammooniumnitraat', quantity: 100, unit: 'kg' });
    expect(entry.articles[0].unitPrice).toBeUndefined();

    const afterStock = (await call(A.plainKey, 'list_stock_levels', { article: 'Ammooniumnitraat' })).data.rows[0].quantity;
    expect(afterStock).toBe(beforeStock - 100);

    const finishEntry = (await call(A.plainKey, 'create_work_entry', {
      fieldWorkId: plan.id,
      date: '17.06.2026',
      areaHa: 6.2,
      finish: true
    })).data;
    expect(finishEntry.workStatus).toBe('DONE');

    const onDone = await call(A.plainKey, 'create_work_entry', {
      fieldWorkId: plan.id,
      date: '18.06.2026',
      areaHa: 1
    });
    expect(onDone.isError).toBe(true);
  });
});
