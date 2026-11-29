import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Readable } from 'node:stream';
import type { IncomingMessage } from 'node:http';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { discardUpload, parseUpload, UploadError } from './attachmentUpload';
import { multipartBody } from './testMultipart';

let dir = '';
const saved = process.env.ATTACHMENTS_DIR;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'teris-upl-'));
  process.env.ATTACHMENTS_DIR = dir;
});
afterEach(async () => {
  if (saved === undefined) delete process.env.ATTACHMENTS_DIR; else process.env.ATTACHMENTS_DIR = saved;
  await rm(dir, { recursive: true, force: true });
});

const reqOf = (body: Buffer, contentType: string): IncomingMessage =>
  Object.assign(Readable.from([body]), { headers: { 'content-type': contentType }, method: 'POST', url: '/api/attachments' }) as unknown as IncomingMessage;
const incomingFiles = async () => readdir(join(dir, '.incoming')).catch(() => [] as string[]);
const LIMITS = { fileBytes: 1000, thumbBytes: 200 };
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(296, 7)]);

describe('parseUpload', () => {
  it('loeb väljad ja kaks faili kettale, esimesed baidid säilivad', async () => {
    const { body, contentType } = multipartBody(
      { ownerType: 'vehicle', ownerId: 'v1', description: 'Lehetäid ä' },
      [{ name: 'file', filename: 'Pilt ä.jpg', data: JPEG, type: 'image/jpeg' }, { name: 'thumb', filename: 'thumb.jpg', data: JPEG.subarray(0, 100), type: 'image/jpeg' }]
    );
    const u = await parseUpload(reqOf(body, contentType), LIMITS);
    expect(u.fields).toMatchObject({ ownerType: 'vehicle', ownerId: 'v1', description: 'Lehetäid ä' });
    expect(u.file?.size).toBe(300);
    expect(u.file?.fileName).toBe('Pilt ä.jpg'); // UTF-8 failinimi
    expect([...(u.file?.head ?? [])].slice(0, 3)).toEqual([0xff, 0xd8, 0xff]);
    expect(u.thumb?.size).toBe(100);
    expect((await readFile(u.file!.tmpPath)).equals(JPEG)).toBe(true);
    await discardUpload(u);
    expect(await incomingFiles()).toEqual([]);
  });
  it('liiga suur fail → 413 ja ajutisi faile ei jää', async () => {
    const { body, contentType } = multipartBody({}, [{ name: 'file', filename: 'a.pdf', data: Buffer.alloc(1500, 1), type: 'application/pdf' }]);
    await expect(parseUpload(reqOf(body, contentType), LIMITS)).rejects.toMatchObject({ status: 413 });
    expect(await incomingFiles()).toEqual([]);
  });
  it('liiga suur eelvaade → 413', async () => {
    const { body, contentType } = multipartBody({}, [{ name: 'thumb', filename: 't.jpg', data: Buffer.alloc(300, 1), type: 'image/jpeg' }]);
    await expect(parseUpload(reqOf(body, contentType), LIMITS)).rejects.toBeInstanceOf(UploadError);
    expect(await incomingFiles()).toEqual([]);
  });
  it('ei ole multipart → 400', async () => {
    await expect(parseUpload(reqOf(Buffer.from('{}'), 'application/json'), LIMITS)).rejects.toMatchObject({ status: 400 });
  });
  it('tundmatu failiväli jäetakse vahele, ajutist faili ei teki', async () => {
    const { body, contentType } = multipartBody({ ownerType: 'vehicle' }, [{ name: 'muu', filename: 'x.bin', data: Buffer.alloc(10, 1), type: 'application/octet-stream' }]);
    const u = await parseUpload(reqOf(body, contentType), LIMITS);
    expect(u.file).toBeNull();
    expect(await incomingFiles()).toEqual([]);
  });
  it('katkenud üleslaadimine (klient sulgeb keset faili) → viga ja .incoming jääb tühjaks', async () => {
    const { body, contentType } = multipartBody({ ownerType: 'vehicle' }, [{ name: 'file', filename: 'a.jpg', data: JPEG, type: 'image/jpeg' }]);
    const cut = body.subarray(0, body.indexOf(Buffer.from([0xff, 0xd8, 0xff])) + 150); // päis + osa faili baite
    const stream = new Readable({ read() {} });
    const req = Object.assign(stream, { headers: { 'content-type': contentType }, method: 'POST', url: '/api/attachments' }) as unknown as IncomingMessage;
    const p = parseUpload(req, LIMITS);
    stream.push(cut);
    setTimeout(() => stream.destroy(), 50);
    await expect(p).rejects.toBeInstanceOf(UploadError);
    expect(await incomingFiles()).toEqual([]);
  });
});
