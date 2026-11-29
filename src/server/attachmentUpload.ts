// src/server/attachmentUpload.ts — multipart/form-data vastuvõtt (busboy). Failid voogedastatakse kettale (.incoming),
// mälus hoitakse ainult esimesed baidid signatuuri kontrolliks; liiga suur fail katkestab vastuvõtu ja ajutised failid kustuvad.
import Busboy from 'busboy';
import { createWriteStream } from 'node:fs';
import { rm } from 'node:fs/promises';
import { pipeline } from 'node:stream/promises';
import { Transform, type Readable } from 'node:stream';
import type { IncomingMessage } from 'node:http';
import { SNIFF_BYTES } from '../services/attachmentTypes.ts';
import { incomingPath } from './attachmentStorage.ts';

export class UploadError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.name = 'UploadError';
    this.status = status;
  }
}

export interface IncomingFile { tmpPath: string; size: number; head: Buffer; fileName: string }
export interface ParsedUpload { fields: Record<string, string>; file: IncomingFile | null; thumb: IncomingFile | null }

type Capture = { size: number; head: Buffer };

/** Loeb baite, jäädvustab esimesed SNIFF_BYTES ja katkestab, kui piir ületatakse. */
function limitedSink(max: number, tooLarge: string, capture: Capture): Transform {
  return new Transform({
    transform(chunk: Buffer, _enc, cb) {
      if (capture.head.length < SNIFF_BYTES) capture.head = Buffer.concat([capture.head, chunk.subarray(0, SNIFF_BYTES - capture.head.length)]);
      capture.size += chunk.length;
      if (capture.size > max) return cb(new UploadError(tooLarge, 413));
      cb(null, chunk);
    }
  });
}

export function parseUpload(req: IncomingMessage, limits: { fileBytes: number; thumbBytes: number }): Promise<ParsedUpload> {
  return new Promise<ParsedUpload>((resolve, reject) => {
    let bb: ReturnType<typeof Busboy>;
    try {
      bb = Busboy({
        headers: req.headers,
        defParamCharset: 'utf8', // vaikimisi latin1 rikuks täpitähed failinimes
        limits: { files: 2, fields: 12, fieldSize: 8 * 1024, parts: 16 }
      });
    } catch {
      req.resume();
      return reject(new UploadError('Vigane üleslaadimise päring'));
    }
    const fields: Record<string, string> = {};
    const files: Partial<Record<'file' | 'thumb', IncomingFile>> = {};
    const pending: Promise<void>[] = [];
    const live = new Set<Readable>(); // pooleli failivoogud — vea korral hävitame, et pipeline lõpeks ja ajutine fail kustuks
    let drained = 0;
    let failure: UploadError | null = null;
    let settled = false;

    const settle = async () => {
      if (settled) return;
      settled = true;
      await Promise.allSettled(pending);
      if (failure) {
        await discardUpload({ fields, file: files.file ?? null, thumb: files.thumb ?? null });
        reject(failure);
      } else {
        resolve({ fields, file: files.file ?? null, thumb: files.thumb ?? null });
      }
    };
    // Esimene viga lõpetab vastuvõtu kohe; ülejäänud keha loetakse ära (ühendus jääb kasutatavaks, klient saab vastuse)
    const fail = (e: UploadError) => {
      failure ??= e;
      req.unpipe(bb);
      for (const s of live) s.destroy();
      bb.destroy();
      // Ülejäänud keha loetakse ära piiratud mahus; liiga suure ülejäägi korral katkestame ühenduse
      req.on('data', (chunk: Buffer) => {
        drained += chunk.length;
        if (drained > limits.fileBytes + limits.thumbBytes) req.destroy();
      });
      req.resume();
      void settle();
    };

    bb.on('field', (name, value) => { fields[name] = value; });
    bb.on('file', (name, stream, info) => {
      if (name !== 'file' && name !== 'thumb') { stream.resume(); return; }
      if (failure) { stream.resume(); return; }
      live.add(stream);
      stream.once('close', () => live.delete(stream));
      const isMain = name === 'file';
      const max = isMain ? limits.fileBytes : limits.thumbBytes;
      pending.push((async () => {
        const tmpPath = await incomingPath();
        const cap: Capture = { size: 0, head: Buffer.alloc(0) };
        try {
          await pipeline(stream, limitedSink(max, isMain ? 'Fail on liiga suur' : 'Eelvaade on liiga suur', cap), createWriteStream(tmpPath));
        } catch (e) {
          await rm(tmpPath, { force: true });
          fail(e instanceof UploadError ? e : new UploadError('Faili vastuvõtt ebaõnnestus', 500));
          return;
        }
        if (files[name]) {
          await rm(tmpPath, { force: true });
          fail(new UploadError('Sama väli on korduvalt'));
          return;
        }
        files[name] = { tmpPath, size: cap.size, head: cap.head, fileName: info.filename ?? '' };
      })());
    });
    bb.on('error', () => fail(new UploadError('Vigane üleslaadimise päring')));
    bb.on('close', () => { void settle(); });
    req.on('error', () => fail(new UploadError('Üleslaadimine katkes')));
    req.on('close', () => { if (!req.readableEnded) fail(new UploadError('Üleslaadimine katkes')); });
    req.pipe(bb);
  });
}

/** Kustutab ajutised failid, mis on veel .incoming kaustas (õnnestunud kirje puhul on need juba liigutatud). */
export async function discardUpload(u: ParsedUpload | null): Promise<void> {
  if (!u) return;
  await Promise.all([u.file, u.thumb].map((f) => (f ? rm(f.tmpPath, { force: true }) : undefined)));
}
