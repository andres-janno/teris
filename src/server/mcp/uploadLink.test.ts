// AI ühenduse üleslaadimislink: token, tööriist create_attachment_upload_link ja /upload/<token> (live-andmebaas,
// ajutised ettevõtted, ajutine failikaust).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { authDb, prisma, runAsTenant } from '../db';
import { multipartBody } from '../testMultipart';
import { buildPdf } from '../testPdf';
import { handleMcpRequest } from './handler';
import { handleUploadRequest, isUploadPath, signUploadToken, verifyUploadToken } from './uploadLink';
import { createTestTenant, type TestTenant } from './testTenant';

const TEST_SECRET = 'a'.repeat(64);
let server: http.Server;
let base = '';
let dir = '';
let A: TestTenant;
let prevSecret: string | undefined;

async function mcp(key: string, name: string, args: Record<string, unknown> = {}) {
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

/** Tööriista link → sama tee kohalikus testserveris */
const local = (url: string) => `${base}${new URL(url).pathname}`;

async function post(url: string, fields: Record<string, string>, file: { filename: string; data: Buffer; type: string }) {
  const m = multipartBody(fields, [{ name: 'file', ...file }]);
  const r = await fetch(url, { method: 'POST', headers: { 'content-type': m.contentType }, body: new Uint8Array(m.body) });
  return { status: r.status, json: await r.json() };
}

beforeAll(async () => {
  prevSecret = process.env.SECRETS_KEY;
  process.env.SECRETS_KEY = TEST_SECRET;
  dir = await mkdtemp(join(tmpdir(), 'teris-upload-'));
  process.env.ATTACHMENTS_DIR = dir;
  server = http.createServer((req, res) => {
    const pathname = new URL(req.url ?? '/', 'http://localhost').pathname;
    void (isUploadPath(pathname) ? handleUploadRequest(req, res) : handleMcpRequest(req, res));
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  A = await createTestTenant('upload');
}, 60_000);

afterAll(async () => {
  await A?.cleanup();
  await new Promise<void>((r) => server.close(() => r()));
  await rm(dir, { recursive: true, force: true });
  if (prevSecret === undefined) delete process.env.SECRETS_KEY;
  else process.env.SECRETS_KEY = prevSecret;
});

describe('üleslaadimise token', () => {
  it('allkiri kehtib, rikutud ja aegunud token ei kehti', () => {
    const p = { k: 'key1', t: 'vehicle' as const, o: 'v1', l: 'Masin · X', e: Date.now() + 60_000 };
    const token = signUploadToken(p);
    expect(verifyUploadToken(token)).toEqual(p);
    const [body, sig] = token.split('.');
    const forged = Buffer.from(JSON.stringify({ ...p, o: 'v2' })).toString('base64url');
    expect(verifyUploadToken(`${forged}.${sig}`)).toBeNull();
    expect(verifyUploadToken(`${body}.${sig.slice(0, -2)}xx`)).toBeNull();
    expect(verifyUploadToken(signUploadToken({ ...p, e: Date.now() - 1 }))).toBeNull();
  });
});

describe('create_attachment_upload_link + /upload', () => {
  it('link lisab faili ainult tokenis olevale kirjele; tühistatud võtmega link ei tööta', async () => {
    const link = await mcp(A.plainKey, 'create_attachment_upload_link', { ownerType: 'vehicle', owner: 'Valtra', description: 'Hoolduse arve' });
    expect(link.isError).toBe(false);
    expect(link.data.owner).toBe('Masin · Valtra T1');
    const url = local(link.data.url);

    const page = await fetch(url);
    expect(page.status).toBe(200);
    const html = await page.text();
    expect(html).toContain('Masin · Valtra T1');
    expect(html).toContain('value="Hoolduse arve"');
    expect(page.headers.get('referrer-policy')).toBe('no-referrer');

    // Vormi omaniku väljad ei loe: fail läheb ikka tokenis olevale masinale
    const up = await post(url, { ownerType: 'article', ownerId: A.ids.articleId }, { filename: 'arve.pdf', data: buildPdf('Hooldus 450 eur'), type: 'application/pdf' });
    expect(up.status).toBe(200);
    expect(up.json).toMatchObject({ ok: true, fileName: 'arve.pdf', owner: 'Masin · Valtra T1' });
    const rows = await runAsTenant(A.tenantId, async () => await prisma.attachment.findMany({ select: { vehicleId: true, articleId: true, description: true, kind: true } }));
    expect(rows).toEqual([{ vehicleId: A.ids.vehicleId, articleId: null, description: 'Hoolduse arve', kind: 'PDF' }]);

    const list = await mcp(A.plainKey, 'list_attachments', { ownerType: 'vehicle' });
    expect(list.data.rows[0]).toMatchObject({ fileName: 'arve.pdf', owner: 'Masin · Valtra T1' });

    const bad = await post(url, {}, { filename: 'x.txt', data: Buffer.from('tekst'), type: 'text/plain' });
    expect(bad.status).toBe(415);

    const [body, sig] = new URL(url).pathname.slice('/upload/'.length).split('.');
    expect((await fetch(`${base}/upload/${body}.${sig.slice(0, -2)}xx`)).status).toBe(410);

    await authDb().apiKey.updateMany({ where: { userId: A.plainUserId }, data: { revokedAt: new Date() } });
    expect((await fetch(url)).status).toBe(410);
  });

  it('laokande link ainult finantsõigusega; kanne id järgi', async () => {
    const docId = await runAsTenant(A.tenantId, async () => (await prisma.stockDocument.findFirstOrThrow({ where: { documentNo: 'ARV-1' } })).id);
    const denied = await mcp(A.financeKey, 'create_attachment_upload_link', { ownerType: 'stockDocument' });
    expect(denied.isError).toBe(true);
    const ok = await mcp(A.financeKey, 'create_attachment_upload_link', { ownerType: 'stockDocument', ownerId: docId });
    expect(ok.data.owner).toContain('ARV-1');
    const missing = await mcp(A.financeKey, 'create_attachment_upload_link', { ownerType: 'workEntry', ownerId: 'olematu' });
    expect(missing.isError).toBe(true);
    expect(missing.text).toContain('ei leitud');
  });
});
