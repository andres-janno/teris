import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  attachmentsDir, incomingPath, moveIntoPlace, newAttachmentId, removeAttachmentFiles, resolveStoragePath, storageKeyFor, thumbKeyFor
} from './attachmentStorage';

let dir = '';
const saved = process.env.ATTACHMENTS_DIR;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'teris-store-'));
  process.env.ATTACHMENTS_DIR = dir;
});
afterEach(async () => {
  if (saved === undefined) delete process.env.ATTACHMENTS_DIR; else process.env.ATTACHMENTS_DIR = saved;
  await rm(dir, { recursive: true, force: true });
});
const exists = (p: string) => stat(p).then(() => true, () => false);

describe('failihoidla', () => {
  it('attachmentsDir viskab, kui ATTACHMENTS_DIR puudub', () => {
    delete process.env.ATTACHMENTS_DIR;
    expect(() => attachmentsDir()).toThrow('ATTACHMENTS_DIR');
  });
  it('newAttachmentId on 32 hex märki ja unikaalne', () => {
    const a = newAttachmentId();
    expect(a).toMatch(/^[0-9a-f]{32}$/);
    expect(newAttachmentId()).not.toBe(a);
  });
  it('võtmed', () => {
    expect(storageKeyFor('t1', 'abc', 'jpg', 2026)).toBe('t1/2026/abc.jpg');
    expect(thumbKeyFor('t1/2026/abc.jpg')).toBe('t1/2026/abc.thumb.jpg');
    expect(thumbKeyFor('t1/2026/abc.pdf')).toBe('t1/2026/abc.thumb.jpg');
    expect(() => thumbKeyFor('t1/2026/abc')).toThrow('laiend');
  });
  it('resolveStoragePath keelab kaustast väljumise', () => {
    expect(() => resolveStoragePath('../x')).toThrow();
    expect(() => resolveStoragePath('a/../../x')).toThrow();
    expect(() => resolveStoragePath('/etc/passwd')).toThrow();
    expect(resolveStoragePath('t/2026/a.jpg')).toBe(join(dir, 't/2026/a.jpg'));
  });
  it('moveIntoPlace loob kataloogid ja liigutab ajutise faili', async () => {
    const tmp = await incomingPath();
    await writeFile(tmp, 'abc');
    await moveIntoPlace(tmp, 't/2026/a.jpg');
    expect(await readFile(join(dir, 't/2026/a.jpg'), 'utf8')).toBe('abc');
    expect(await exists(tmp)).toBe(false);
  });
  it('removeAttachmentFiles kustutab faili ja eelvaate; puuduv fail pole viga', async () => {
    for (const k of ['t/2026/a.jpg', 't/2026/a.thumb.jpg']) {
      const tmp = await incomingPath();
      await writeFile(tmp, 'x');
      await moveIntoPlace(tmp, k);
    }
    await removeAttachmentFiles('t/2026/a.jpg', true);
    expect(await exists(join(dir, 't/2026/a.jpg'))).toBe(false);
    expect(await exists(join(dir, 't/2026/a.thumb.jpg'))).toBe(false);
    await expect(removeAttachmentFiles('t/2026/puudub.jpg', true)).resolves.toBeUndefined();
  });
});
