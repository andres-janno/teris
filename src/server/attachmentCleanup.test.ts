// Orbfailide korrastus: kirjega failid ja värsked jäävad, vanad orvud ja vanad pooleli üleslaadimised kustuvad (live-andmebaas, ajutine kaust).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtemp, rm, stat, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { authDb, prisma, runAsTenant } from './db';
import { incomingPath, moveIntoPlace } from './attachmentStorage';
import { sweepOrphanFiles } from './attachmentCleanup';

const T = `test-att-clean-${process.pid}`;
const DAY = 24 * 60 * 60 * 1000;
let dir = '';
const exists = (rel: string) => stat(join(dir, rel)).then(() => true, () => false);

async function place(key: string, ageDays: number) {
  const tmp = await incomingPath();
  await writeFile(tmp, 'x');
  await moveIntoPlace(tmp, key);
  const t = new Date(Date.now() - ageDays * DAY);
  await utimes(join(dir, key), t, t);
}

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'teris-clean-'));
  process.env.ATTACHMENTS_DIR = dir;
  await authDb().tenant.create({ data: { id: T, name: 'Test korrastus' } });
  await runAsTenant(T, async () => {
    const v = await prisma.vehicle.create({ data: { name: 'Traktor', type: 'TRACTOR', model: 'X' } });
    await prisma.attachment.create({ data: { vehicleId: v.id, kind: 'IMAGE', fileName: 'a.jpg', mimeType: 'image/jpeg', sizeBytes: 1, storageKey: `${T}/2026/known.jpg`, hasThumbnail: true } });
  });
});
afterAll(async () => {
  await runAsTenant(T, async () => {
    await prisma.attachment.deleteMany({});
    await prisma.vehicle.deleteMany({});
  }).catch((e) => console.error('Testi puhastus ebaõnnestus', e));
  await authDb().tenant.deleteMany({ where: { id: T } });
  await rm(dir, { recursive: true, force: true });
});

describe('sweepOrphanFiles', () => {
  it('kustutab ainult vanad orvud ja vanad pooleli failid', async () => {
    await place(`${T}/2026/known.jpg`, 30);
    await place(`${T}/2026/known.thumb.jpg`, 30); // eelvaade kuulub kirjele
    await place(`${T}/2026/orphan-old.jpg`, 8);
    await place(`${T}/2026/orphan-new.jpg`, 1);
    await place(`tundmatu-ettevote/2026/x.jpg`, 20); // kirjeta ettevõtte kaust: kõik vanad failid on orvud
    const oldIncoming = await incomingPath();
    await writeFile(oldIncoming, 'x');
    const old = new Date(Date.now() - 2 * DAY);
    await utimes(oldIncoming, old, old);
    const freshIncoming = await incomingPath();
    await writeFile(freshIncoming, 'x');

    const r = await sweepOrphanFiles();
    expect(r.removed).toBe(3);
    expect(await exists(`${T}/2026/known.jpg`)).toBe(true);
    expect(await exists(`${T}/2026/known.thumb.jpg`)).toBe(true);
    expect(await exists(`${T}/2026/orphan-old.jpg`)).toBe(false);
    expect(await exists(`${T}/2026/orphan-new.jpg`)).toBe(true);
    expect(await exists('tundmatu-ettevote/2026/x.jpg')).toBe(false);
    expect(await stat(oldIncoming).then(() => true, () => false)).toBe(false);
    expect(await stat(freshIncoming).then(() => true, () => false)).toBe(true);
  });
  it('puuduv kaust ei ole viga', async () => {
    const saved = process.env.ATTACHMENTS_DIR;
    process.env.ATTACHMENTS_DIR = join(dir, 'puudub');
    try {
      await expect(sweepOrphanFiles()).resolves.toEqual({ scanned: 0, removed: 0 });
    } finally {
      process.env.ATTACHMENTS_DIR = saved;
    }
  });
});
