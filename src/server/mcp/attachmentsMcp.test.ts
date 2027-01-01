// list_attachments / get_attachment päris MCP otspunkti ja SDK kliendiga (live-andmebaas, ajutised ettevõtted, ajutine failikaust).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { handleMcpRequest } from './handler';
import { createTestTenant, type TestTenant } from './testTenant';
import { prisma, runAsTenant } from '../db';
import { moveIntoPlace, incomingPath } from '../attachmentStorage';
import { PDF_CHUNK_CHARS } from './tools/attachments';

let server: http.Server;
let base = '';
let dir = '';
let A: TestTenant;
let B: TestTenant;
let imageId = '';
let pdfId = '';
let scanId = '';
let sampleId = 0;
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(500, 3)]);
const LONG_TEXT = 'mullaanaluus '.repeat(2500); // 32 500 märki

async function raw(key: string, name: string, args: Record<string, unknown> = {}) {
  const client = new Client({ name: 'test', version: '1.0.0' });
  await client.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp/${key}`)));
  try {
    const r = await client.callTool({ name, arguments: args });
    return { isError: r.isError === true, content: r.content as { type: string; text?: string; data?: string; mimeType?: string }[] };
  } finally {
    await client.close();
  }
}
const json = async (key: string, name: string, args: Record<string, unknown> = {}) => {
  const r = await raw(key, name, args);
  return { isError: r.isError, text: r.content[0]?.text ?? '', data: r.isError ? null : JSON.parse(r.content[0]?.text ?? 'null') };
};

async function put(key: string, data: Buffer) {
  const tmp = await incomingPath();
  await writeFile(tmp, data);
  await moveIntoPlace(tmp, key);
}

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'teris-mcpatt-'));
  process.env.ATTACHMENTS_DIR = dir;
  server = http.createServer((req, res) => void handleMcpRequest(req, res));
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  A = await createTestTenant('att');
  B = await createTestTenant('attb');
  await runAsTenant(A.tenantId, async () => {
    sampleId = (await prisma.soilSample.create({ data: { sampleNumber: 'ATT-1', fieldCode: 'T-4', year: 2026 } })).id;
    const mk = (k: string, extra: object) => prisma.attachment.create({
      data: { vehicleId: A.ids.vehicleId, kind: 'IMAGE', fileName: `${k}.jpg`, mimeType: 'image/jpeg', sizeBytes: JPEG.length, storageKey: `${A.tenantId}/2026/${k}.jpg`, ...extra }
    });
    const img = await mk('lehetaid', { description: 'Lehetäid', takenAt: new Date('2026-06-12T11:05:33Z'), location: { type: 'Point', coordinates: [25.9, 58.1] } });
    imageId = img.id;
    await put(img.storageKey, JPEG);
    const pdf = await prisma.attachment.create({ data: { soilSampleId: sampleId, kind: 'PDF', fileName: 'analuus.pdf', mimeType: 'application/pdf', sizeBytes: 10, storageKey: `${A.tenantId}/2026/analuus.pdf`, pdfText: LONG_TEXT } });
    pdfId = pdf.id;
    const scan = await prisma.attachment.create({ data: { soilSampleId: sampleId, kind: 'PDF', fileName: 'skann.pdf', mimeType: 'application/pdf', sizeBytes: 10, storageKey: `${A.tenantId}/2026/skann.pdf`, pdfText: null } });
    scanId = scan.id;
  });
}, 60_000);

afterAll(async () => {
  await runAsTenant(A.tenantId, async () => {
    await prisma.attachment.deleteMany({});
    await prisma.soilSample.deleteMany({});
  }).catch((e) => console.error('Testi puhastus ebaõnnestus', e));
  await A?.cleanup();
  await B?.cleanup();
  await new Promise<void>((r) => server.close(() => r()));
  await rm(dir, { recursive: true, force: true });
});

describe('list_attachments', () => {
  it('annab read omaniku sildi, tüübi ja asukohaga; filtrid töötavad', async () => {
    const all = (await json(A.plainKey, 'list_attachments')).data;
    expect(all.total).toBe(3);
    const img = all.rows.find((r: { id: string }) => r.id === imageId);
    expect(img).toMatchObject({ ownerType: 'vehicle', owner: 'Masin · Valtra T1', kind: 'image', description: 'Lehetäid', takenAt: '12.06.2026 14:05', location: { lat: 58.1, lng: 25.9 }, hasText: false });
    const pdf = all.rows.find((r: { id: string }) => r.id === pdfId);
    expect(pdf).toMatchObject({ ownerType: 'soilSample', kind: 'pdf', hasText: true });
    expect((await json(A.plainKey, 'list_attachments', { kind: 'pdf' })).data.total).toBe(2);
    expect((await json(A.plainKey, 'list_attachments', { ownerType: 'vehicle' })).data.total).toBe(1);
    expect((await json(A.plainKey, 'list_attachments', { owner: 'valtra' })).data.total).toBe(1);
    expect((await json(A.plainKey, 'list_attachments', { owner: 'ATT-1' })).data.total).toBe(2);
    expect((await json(A.plainKey, 'list_attachments', { from: '01.01.2099' })).data.total).toBe(0);
    expect((await json(A.plainKey, 'list_attachments', { from: 'eile' })).isError).toBe(true);
  });
  it('teise ettevõtte võti ei näe midagi', async () => {
    expect((await json(B.plainKey, 'list_attachments')).data.total).toBe(0);
  });
});

describe('get_attachment', () => {
  it('pilt tuleb MCP pildisisuna', async () => {
    const r = await raw(A.plainKey, 'get_attachment', { id: imageId });
    expect(r.isError).toBe(false);
    const image = r.content.find((c) => c.type === 'image')!;
    expect(image.mimeType).toBe('image/jpeg');
    expect(Buffer.from(image.data!, 'base64').equals(JPEG)).toBe(true);
    expect(JSON.parse(r.content.find((c) => c.type === 'text')!.text!)).toMatchObject({ id: imageId, fileName: 'lehetaid.jpg', description: 'Lehetäid' });
  });
  it('PDF tekst tuleb osade kaupa', async () => {
    const first = (await json(A.plainKey, 'get_attachment', { id: pdfId })).data;
    expect(first).toMatchObject({ totalChars: LONG_TEXT.length, offset: 0, nextOffset: PDF_CHUNK_CHARS });
    expect(first.text).toHaveLength(PDF_CHUNK_CHARS);
    const second = (await json(A.plainKey, 'get_attachment', { id: pdfId, offset: first.nextOffset })).data;
    expect(second.nextOffset).toBeNull();
    expect(first.text + second.text).toBe(LONG_TEXT);
  });
  it('skannitud PDF → selge teade; tundmatu ja teise ettevõtte id → viga', async () => {
    const scan = await json(A.plainKey, 'get_attachment', { id: scanId });
    expect(scan.isError).toBe(true);
    expect(scan.text).toContain('PDF-is pole loetavat teksti');
    expect((await json(A.plainKey, 'get_attachment', { id: 'olematu' })).text).toBe('Manust ei leitud');
    expect((await json(B.plainKey, 'get_attachment', { id: imageId })).text).toBe('Manust ei leitud');
  });
});

describe('attachmentCount', () => {
  it('masinate, mullaproovide ja kannete vastustes', async () => {
    const vehicles = (await json(A.plainKey, 'list_vehicles')).data.vehicles;
    expect(vehicles.find((v: { name: string }) => v.name === 'Valtra T1').attachmentCount).toBe(1);
    expect(vehicles.length).toBeGreaterThan(0);
    const implementRow = (await json(A.plainKey, 'list_vehicles')).data.implements[0];
    expect(implementRow.attachmentCount).toBe(0);
    const samples = (await json(A.plainKey, 'list_soil_samples')).data.rows;
    expect(samples.find((s: { sampleNumber: string }) => s.sampleNumber === 'ATT-1').attachmentCount).toBe(2);
  });
  it('kande vastuses', async () => {
    await runAsTenant(A.tenantId, async () => {
      const fieldWorkId = (await prisma.fieldWork.findFirstOrThrow()).id;
      const entry = await prisma.workEntry.create({ data: { fieldWorkId, date: new Date(), notes: 'manuste test' } });
      await prisma.attachment.create({
        data: { workEntryId: entry.id, kind: 'IMAGE', fileName: 'kanne.jpg', mimeType: 'image/jpeg', sizeBytes: 10, storageKey: `${A.tenantId}/2026/kanne.jpg` }
      });
    });
    const rows = (await json(A.plainKey, 'list_work_entries', { year: 2026 })).data.rows; // testi hooaeg on 2026
    expect(rows.find((r: { notes: string }) => r.notes === 'manuste test').attachmentCount).toBe(1);
  });
});

describe('suured pildid ja Tallinna päevapiirid', () => {
  it('üle 3,5 MB pilt tuleb eelvaatena; eelvaate puudumisel viga', async () => {
    const THUMB = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(100, 7)]);
    const big = await runAsTenant(A.tenantId, async () => {
      const mk = (k: string, extra: object) => prisma.attachment.create({
        data: { vehicleId: A.ids.vehicleId, kind: 'IMAGE', fileName: `${k}.jpg`, mimeType: 'image/jpeg', sizeBytes: 3_600_000, storageKey: `${A.tenantId}/2026/${k}.jpg`, ...extra }
      });
      return { withThumb: await mk('suur', { hasThumbnail: true }), noThumb: await mk('suur2', {}) };
    });
    await put(`${A.tenantId}/2026/suur.thumb.jpg`, THUMB);
    const r = await raw(A.plainKey, 'get_attachment', { id: big.withThumb.id });
    const image = r.content.find((c) => c.type === 'image')!;
    expect(Buffer.from(image.data!, 'base64').equals(THUMB)).toBe(true);
    expect((await json(A.plainKey, 'get_attachment', { id: big.noThumb.id })).text).toBe('Pilt on AI jaoks liiga suur');
  });
  it('from/to on Tallinna päeva piirid', async () => {
    await runAsTenant(A.tenantId, async () => {
      await prisma.attachment.create({
        data: { vehicleId: A.ids.vehicleId, kind: 'IMAGE', fileName: 'ohtu.jpg', mimeType: 'image/jpeg', sizeBytes: 10, storageKey: `${A.tenantId}/2026/ohtu.jpg`, description: 'öö', takenAt: new Date('2026-06-11T21:30:00Z') } // 12.06 00:30 Tallinna aja järgi
      });
    });
    const has = async (args: Record<string, unknown>) => (await json(A.plainKey, 'list_attachments', args)).data.rows.some((r: { description: string }) => r.description === 'öö');
    expect(await has({ from: '12.06.2026', to: '12.06.2026' })).toBe(true);
    expect(await has({ from: '12.06.2026' })).toBe(true);
    expect(await has({ to: '11.06.2026' })).toBe(false);
  });
});
