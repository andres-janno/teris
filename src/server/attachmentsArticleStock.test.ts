// Artikli ja laokande manused: omaniku kontroll, finantsõigus, artikli laokaardi päring ja MCP artiklifilter
// (live-andmebaas, ajutised ettevõtted, ajutine failikaust).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { Readable, Writable } from 'node:stream';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { authDb, prisma, runAsTenant } from './db';
import { setSessionUserForTest } from './authGate';
import { handleAttachments } from './attachmentsApi';
import { multipartBody } from './testMultipart';
import { buildPdf } from './testPdf';
import { handleMcpRequest } from './mcp/handler';
import { createTestTenant, type TestTenant } from './mcp/testTenant';
import { ownerLabelOf, stockDocumentLabel } from './attachmentLabels';

let server: http.Server;
let base = '';
let dir = '';
let A: TestTenant;
let B: TestTenant;
let docId = '';
let plainUser: Awaited<ReturnType<typeof loadUser>>;
let financeUser: Awaited<ReturnType<typeof loadUser>>;

const loadUser = (id: string) => authDb().user.findUniqueOrThrow({ where: { id } });

class FakeRes extends Writable {
  statusCode = 200;
  headers: Record<string, unknown> = {};
  chunks: Buffer[] = [];
  setHeader(k: string, v: unknown) { this.headers[k.toLowerCase()] = v; }
  getHeader(k: string) { return this.headers[k.toLowerCase()]; }
  _write(chunk: Buffer, _enc: string, cb: () => void) { this.chunks.push(Buffer.from(chunk)); cb(); }
  get text() { return Buffer.concat(this.chunks).toString('utf8'); }
}

async function call(user: typeof plainUser, method: string, path: string, multipart?: ReturnType<typeof multipartBody>) {
  const raw = multipart ? multipart.body : Buffer.alloc(0);
  const req = Object.assign(Readable.from(raw.length ? [raw] : []), {
    method, url: path, headers: { host: 'localhost', 'content-type': multipart?.contentType ?? 'application/json', 'content-length': String(raw.length) }, socket: {}
  }) as unknown as IncomingMessage;
  setSessionUserForTest(req, user as never);
  const res = new FakeRes();
  const url = new URL(path, 'http://localhost');
  const handled = await runAsTenant(user.tenantId!, () => handleAttachments(req, res as unknown as ServerResponse, url.pathname, method, url), user.username);
  if (handled) await new Promise((r) => (res.writableFinished ? r(null) : res.once('finish', () => r(null))));
  return { status: res.statusCode, json: res.text.startsWith('{') || res.text.startsWith('[') ? JSON.parse(res.text) : null };
}
const uploadPdf = (user: typeof plainUser, ownerType: string, ownerId: string, name: string, text: string) =>
  call(user, 'POST', '/api/attachments', multipartBody({ ownerType, ownerId }, [{ name: 'file', filename: name, data: buildPdf(text), type: 'application/pdf' }]));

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

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'teris-artatt-'));
  process.env.ATTACHMENTS_DIR = dir;
  server = http.createServer((req, res) => void handleMcpRequest(req, res));
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  A = await createTestTenant('artatt');
  B = await createTestTenant('artattb');
  plainUser = await loadUser(A.plainUserId);
  financeUser = await loadUser(A.financeUserId);
  docId = await runAsTenant(A.tenantId, async () => (await prisma.stockDocument.findFirstOrThrow({ where: { documentNo: 'ARV-1' } })).id);
}, 60_000);

afterAll(async () => {
  await A?.cleanup();
  await B?.cleanup();
  await new Promise<void>((r) => server.close(() => r()));
  await rm(dir, { recursive: true, force: true });
});

describe('artikli ja laokande manused (HTTP)', () => {
  it('artiklile saab lisada iga kasutaja; laokandele ainult finantsjuht', async () => {
    const art = await uploadPdf(plainUser, 'article', A.ids.articleId, 'sertifikaat.pdf', 'Ammooniumnitraadi sertifikaat N 34%');
    expect(art.status).toBe(200);
    expect(art.json).toMatchObject({ ownerType: 'article', ownerId: A.ids.articleId, kind: 'PDF', hasText: true });
    expect((await uploadPdf(plainUser, 'stockDocument', docId, 'saateleht.pdf', 'x')).status).toBe(403);
    const doc = await uploadPdf(financeUser, 'stockDocument', docId, 'analuus.pdf', 'Tarne analüüs: niiskus 0,5%');
    expect(doc.status).toBe(200);
    expect(doc.json.ownerType).toBe('stockDocument');
  });

  it('laokande manuseid ei näe tavakasutaja: nimekiri 403, fail ja kustutamine 404', async () => {
    expect((await call(plainUser, 'GET', `/api/attachments?ownerType=stockDocument&ownerId=${docId}`)).status).toBe(403);
    const list = await call(financeUser, 'GET', `/api/attachments?ownerType=stockDocument&ownerId=${docId}`);
    expect(list.json).toHaveLength(1);
    const id = list.json[0].id;
    expect((await call(plainUser, 'GET', `/api/attachments/${id}/file`)).status).toBe(404);
    expect((await call(plainUser, 'DELETE', `/api/attachments/${id}`)).status).toBe(404);
    expect((await call(financeUser, 'GET', `/api/attachments/${id}/file`)).status).toBe(200);
  });

  it('artikli laokaart: selle artikliga laokannete manused koos sildiga, ainult finantsjuhile', async () => {
    expect((await call(plainUser, 'GET', `/api/attachments/article-documents?articleId=${A.ids.articleId}`)).status).toBe(403);
    const r = await call(financeUser, 'GET', `/api/attachments/article-documents?articleId=${A.ids.articleId}`);
    expect(r.status).toBe(200);
    expect(r.json).toHaveLength(1);
    expect(r.json[0]).toMatchObject({ fileName: 'analuus.pdf', ownerLabel: 'Arvele võtmine · 01.04.2026 · nr ARV-1' });
    // artikli enda manust siin pole (see on artikli enda plokis)
    expect(r.json.some((a: { fileName: string }) => a.fileName === 'sertifikaat.pdf')).toBe(false);
  });
});

describe('artikli ja laokande manused (MCP)', () => {
  it('article-filter annab artikli ja tarne dokumendid; tavakasutaja ainult artikli omad', async () => {
    const fin = (await mcp(A.financeKey, 'list_attachments', { article: 'ammooniumnitraat' })).data;
    expect(fin.rows.map((r: { fileName: string }) => r.fileName).sort()).toEqual(['analuus.pdf', 'sertifikaat.pdf']);
    expect(fin.rows.find((r: { fileName: string }) => r.fileName === 'sertifikaat.pdf')).toMatchObject({ ownerType: 'article', owner: 'Artikkel · Ammooniumnitraat', hasText: true });
    const plain = (await mcp(A.plainKey, 'list_attachments', { article: 'Ammooniumnitraat' })).data;
    expect(plain.rows.map((r: { fileName: string }) => r.fileName)).toEqual(['sertifikaat.pdf']);
    expect((await mcp(A.plainKey, 'list_attachments')).data.total).toBe(1);
    expect((await mcp(A.plainKey, 'list_attachments', { ownerType: 'stockDocument' })).isError).toBe(true);
    expect((await mcp(A.plainKey, 'list_attachments', { article: 'olematu' })).isError).toBe(true);
    expect((await mcp(B.financeKey, 'list_attachments', { ownerType: 'article' })).data.total).toBe(0);
  });

  it('get_attachment loeb sertifikaadi teksti; laokande manus tavakasutajale „ei leitud“', async () => {
    const rows = (await mcp(A.financeKey, 'list_attachments', { article: 'Ammooniumnitraat' })).data.rows as { id: string; fileName: string }[];
    const cert = rows.find((r) => r.fileName === 'sertifikaat.pdf')!;
    const doc = rows.find((r) => r.fileName === 'analuus.pdf')!;
    expect((await mcp(A.plainKey, 'get_attachment', { id: cert.id })).data.text).toContain('N 34%');
    expect((await mcp(A.plainKey, 'get_attachment', { id: doc.id })).text).toBe('Manust ei leitud');
    expect((await mcp(A.financeKey, 'get_attachment', { id: doc.id })).data.text).toContain('niiskus');
  });

  it('artiklite nimekirjas ja kande materjalireal on artikli dokumentide arv', async () => {
    const articles = (await mcp(A.plainKey, 'list_articles')).data.rows;
    expect(articles.find((r: { name: string }) => r.name === 'Ammooniumnitraat').attachmentCount).toBe(1);
    const entries = (await mcp(A.plainKey, 'list_work_entries', { year: 2026 })).data.rows;
    const line = entries.flatMap((e: { articles: { name: string; articleAttachmentCount?: number }[] }) => e.articles).find((l: { name: string }) => l.name === 'Ammooniumnitraat');
    expect(line.articleAttachmentCount).toBe(1);
  });
});

describe('omaniku silt', () => {
  it('artikkel ja laokanne', () => {
    const empty = { soilSample: null, workEntry: null, vehicle: null, implement: null, article: null, stockDocument: null };
    expect(ownerLabelOf({ ...empty, article: { name: 'Sopimetsa II lubiväetis' } } as never)).toBe('Artikkel · Sopimetsa II lubiväetis');
    expect(stockDocumentLabel({ kind: 'RECEIPT', date: new Date('2026-05-12T00:00:00Z'), documentNo: '123', supplier: { name: 'OSAÜHING MOREEN' } }))
      .toBe('Arvele võtmine · 12.05.2026 · OSAÜHING MOREEN · nr 123');
    expect(stockDocumentLabel({ kind: 'WRITE_OFF', date: new Date('2026-05-12T00:00:00Z'), documentNo: null, supplier: null })).toBe('Mahakandmine · 12.05.2026');
  });
});

describe('omaniku kontroll', () => {
  it('manusel ei saa olla korraga artikkel ja laokanne', async () => {
    await expect(runAsTenant(A.tenantId, () => prisma.attachment.create({
      data: { articleId: A.ids.articleId, stockDocumentId: docId, kind: 'PDF', fileName: 'x.pdf', mimeType: 'application/pdf', sizeBytes: 1, storageKey: `${A.tenantId}/2026/kaks.pdf` }
    }))).rejects.toThrow();
  });
});
