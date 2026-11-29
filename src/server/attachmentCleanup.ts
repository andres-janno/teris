// src/server/attachmentCleanup.ts — öine korrastus: kettal olevad failid, millel pole kirjet, kustutatakse 7 päeva pärast
// (kustutatud manuse fail jääb nii nädalaks alles ja läheb varukoopiasse); pooleli üleslaadimised (.incoming) 1 päeva pärast.
// Loeb ettevõtete kirjeid authDb()-ga (RLS-i mööda), sest käib üle kõigi ettevõtete.
import { readdir, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { authDb } from './db.ts';
import { INCOMING_DIR, attachmentsDir, thumbKeyFor } from './attachmentStorage.ts';

const DAY_MS = 24 * 60 * 60 * 1000;
export const ORPHAN_MIN_AGE_MS = 7 * DAY_MS;
export const INCOMING_MIN_AGE_MS = DAY_MS;

export interface SweepResult { scanned: number; removed: number }

// Käib läbi ainult tavalised failid; sümlinke ega muud ei jälgita.
async function* walk(dir: string): AsyncGenerator<string> {
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) yield* walk(full);
    else if (e.isFile()) yield full;
  }
}

export async function sweepOrphanFiles(now: Date = new Date()): Promise<SweepResult> {
  let root: string;
  let tenantDirs: string[];
  try {
    root = attachmentsDir();
    tenantDirs = (await readdir(root, { withFileTypes: true })).filter((e) => e.isDirectory() && e.name !== INCOMING_DIR).map((e) => e.name);
  } catch (err) {
    console.warn('[attachments] korrastus: manuste kausta ei saa lugeda, jäetakse vahele:', err instanceof Error ? err.message : err);
    return { scanned: 0, removed: 0 };
  }
  let scanned = 0;
  let removed = 0;
  const removeIfOld = async (file: string, minAgeMs: number) => {
    if (!file.startsWith(root + path.sep)) return; // kaitse: ei puutu midagi väljaspool manuste kausta
    scanned += 1;
    const age = now.getTime() - (await stat(file)).mtimeMs;
    if (age < minAgeMs) return;
    await rm(file, { force: true });
    removed += 1;
  };

  for (const tenantId of tenantDirs) {
    const rows = await authDb().attachment.findMany({ where: { tenantId }, select: { storageKey: true, hasThumbnail: true } });
    const known = new Set<string>();
    for (const r of rows) {
      known.add(r.storageKey);
      if (r.hasThumbnail) known.add(thumbKeyFor(r.storageKey));
    }
    for await (const file of walk(path.join(root, tenantId))) {
      const rel = path.relative(root, file).split(path.sep).join('/');
      if (!known.has(rel)) await removeIfOld(file, ORPHAN_MIN_AGE_MS);
    }
  }
  const incoming = path.join(root, INCOMING_DIR);
  const pending = await readdir(incoming, { withFileTypes: true }).catch(() => []);
  for (const e of pending) if (e.isFile()) await removeIfOld(path.join(incoming, e.name), INCOMING_MIN_AGE_MS);
  return { scanned, removed };
}

export function startAttachmentCleanupScheduler(): void {
  if (!process.env.ATTACHMENTS_DIR) {
    console.warn('[attachments] ATTACHMENTS_DIR puudub — orbfailide korrastus ei käivitu');
    return;
  }
  const tick = () => {
    sweepOrphanFiles()
      .then((r) => { if (r.removed > 0) console.log(`[attachments] korrastus: kustutatud ${r.removed} faili (vaadatud ${r.scanned})`); })
      .catch((err) => console.error('attachment cleanup failed:', err));
  };
  setTimeout(tick, 10 * 60 * 1000).unref(); // mitte kohe käivitusel (kiired taaskäivitused)
  setInterval(tick, DAY_MS).unref();
}
