// Taimekaitse MCP tööriistad: kontroll, kasutusalad, vastuste lisaväli (päris HTTP server, ajutine ettevõte)
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { handleMcpRequest } from '../handler';
import { createTestTenant, type TestTenant } from '../testTenant';
import { seedPpp, cleanupPpp, type PppSeed } from '../../ppp/pppTestData';
import { DEFAULT_MCP_INSTRUCTIONS } from '../instructions';
import { pppResponseField } from './plantProtection';

let server: http.Server;
let base = '';
async function call(key: string, name: string, args: Record<string, unknown> = {}) {
  const client = new Client({ name: 'test', version: '1.0.0' });
  await client.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp/${key}`)));
  try {
    const r = await client.callTool({ name, arguments: args });
    const text = (r.content as { type: string; text: string }[])[0]?.text ?? '';
    return { isError: r.isError === true, text, data: r.isError ? null : JSON.parse(text) };
  } finally { await client.close(); }
}

describe('taimekaitse MCP tööriistad', () => {
  let t: TestTenant; let s: PppSeed;
  beforeAll(async () => {
    server = http.createServer((req, res) => void handleMcpRequest(req, res));
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    t = await createTestTenant('pppm'); s = await seedPpp(t);
  }, 60_000);
  afterAll(async () => {
    if (s) await cleanupPpp(s.regNo);
    await t?.cleanup();
    await new Promise<void>((r) => server.close(() => r()));
  });

  it('check_plant_protection tagastab punased ja kollased teated', async () => {
    const r = await call(t.plainKey, 'check_plant_protection', { field: 'Toosi', year: 2026, date: '2026-06-25', startTime: '10:00', endTime: '11:00', products: [{ article: 'Ammooniumnitraat', ratePerHa: 0.5 }] });
    expect(r.isError).toBe(false);
    expect(r.data.counts.errors).toBeGreaterThanOrEqual(3);
    expect(r.data.date).toBe('25.06.2026');
    expect(r.data.messages.map((m: any) => m.code)).toEqual(expect.arrayContaining(['DOSE_ABOVE_MAX', 'POLLINATOR_TIME', 'WATER_BUFFER']));
  });
  it('artikkel ilma registriseoseta annab selge vea', async () => {
    const r = await call(t.plainKey, 'check_plant_protection', { field: 'Toosi', year: 2026, date: '2026-06-25', products: [{ article: 'zz-tundmatu', ratePerHa: 1 }] });
    expect(r.isError).toBe(true);
    expect(r.text).toMatch(/[Aa]rtikkel/);
  });
  it('get_plant_protection_uses annab kasutusalad', async () => {
    const r = await call(t.plainKey, 'get_plant_protection_uses', { product: s.regNo, crop: 'Kaer' });
    expect(r.data.uses[0]).toMatchObject({ cropLabel: 'Kaer', unit: 'l/ha', phiDays: 35 });
    expect(r.data.authorizationEndsAt).toBe('31.01.2030');
  });
  it('list_work_entries annab taimekaitse teadete arvu', async () => {
    const r = await call(t.plainKey, 'list_work_entries', { year: 2026, includeChecks: true });
    const e2 = r.data.rows.find((x: any) => x.id === s.e2);
    expect(e2.plantProtection.errors + e2.plantProtection.warnings).toBeGreaterThan(0);
    expect(Array.isArray(e2.plantProtection.messages)).toBe(true);
  });
  it('update_field_work vastuses on plantProtectionChecks', async () => {
    const r = await call(t.plainKey, 'update_field_work', { id: s.plan, notes: 'test' });
    expect(r.isError).toBe(false);
    expect(Array.isArray(r.data.plantProtectionChecks)).toBe(true);
  });
  it('pppResponseField ei lase kontrolli veal salvestust ebaõnnestuda', async () => {
    expect(await pppResponseField(async () => { throw new Error('x'); })).toEqual({});
    expect(await pppResponseField(async () => undefined)).toEqual({});
  });
  it('juhis mainib mõlemat tööriista ja plantProtectionChecks', () => {
    for (const n of ['check_plant_protection', 'get_plant_protection_uses', 'plantProtectionChecks']) expect(DEFAULT_MCP_INSTRUCTIONS).toContain(n);
  });
});
