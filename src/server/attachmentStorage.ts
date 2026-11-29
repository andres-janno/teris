// src/server/attachmentStorage.ts — manuste failid serveri kettal (ATTACHMENTS_DIR).
// Kettal on fail <tenantId>/<aasta>/<id>.<laiend> (+ <id>.thumb.jpg); kasutaja failinime ketta teel ei kasutata.
import { mkdir, rename, rm } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import path from 'node:path';

export const INCOMING_DIR = '.incoming'; // pooleli üleslaadimised; korrastus kustutab vanad

export function attachmentsDir(): string {
  const dir = process.env.ATTACHMENTS_DIR;
  if (!dir) throw new Error('ATTACHMENTS_DIR puudub (.env)');
  return path.resolve(dir);
}

export const newAttachmentId = (): string => randomBytes(16).toString('hex');

export const storageKeyFor = (tenantId: string, id: string, ext: string, year: number): string => `${tenantId}/${year}/${id}.${ext}`;

export function thumbKeyFor(key: string): string {
  if (!/\.[^./]+$/.test(key)) throw new Error('Faili võtmel puudub laiend'); // muidu kirjutaks eelvaade originaali üle
  return key.replace(/\.[^./]+$/, '.thumb.jpg');
}

/** Võtmest absoluutne tee; kausta-väline tee viskab (kaitse `..` ja absoluutsete teede vastu). */
export function resolveStoragePath(key: string): string {
  const root = attachmentsDir();
  const full = path.resolve(root, key);
  if (!full.startsWith(root + path.sep)) throw new Error('Vigane faili tee');
  return full;
}

/** Uus ajutise faili tee (kaust luuakse). Fail viiakse hiljem `moveIntoPlace`-iga oma kohale. */
export async function incomingPath(): Promise<string> {
  const dir = path.join(attachmentsDir(), INCOMING_DIR);
  await mkdir(dir, { recursive: true });
  return path.join(dir, randomBytes(12).toString('hex'));
}

export async function moveIntoPlace(tmpPath: string, key: string): Promise<void> {
  const target = resolveStoragePath(key);
  await mkdir(path.dirname(target), { recursive: true });
  await rename(tmpPath, target);
}

export async function removeAttachmentFiles(key: string, hasThumbnail: boolean): Promise<void> {
  await rm(resolveStoragePath(key), { force: true });
  if (hasThumbnail) await rm(resolveStoragePath(thumbKeyFor(key)), { force: true });
}
