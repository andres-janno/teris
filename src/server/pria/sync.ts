// src/server/pria/sync.ts — saatmise täitja: plaan kannete kaupa → DELETE, POST, PUT partiidena; vastus → seis.
// POST-i read salvestatakse enne päringut olekuga SENDING; kadunud vastuse korral kontrollib kordus PRIA-st (VERIFY).
// PRIA kinnine/ühenduse viga katkestab kogu saatmise; juba tehtud partiide tulemused jäävad salvestatuks.
import { prisma } from '../db.ts';
import { Prisma } from '@prisma/client';
import type { PriaTransport } from './transport.ts';
import { PriaRequestError, PriaUnavailableError, type PriaActivityDto, type PriaError, type PriaUser } from './types.ts';
import { loadEntryContexts } from './context.ts';
import { loadClassifierIndex } from './classifiers.ts';
import { buildActivity } from './buildActivity.ts';
import { planEntry, type PlannedOp, type SyncRow } from './plan.ts';

export type SendResult = { added: number; updated: number; deleted: number; failed: number; skipped: number; aborted: string | null; errors: { workEntryId: string | null; message: string }[] };
const BATCH = 50;
const NOT_FOUND = new Set(['VIGA_018', 'VIGA_035']); // kustutatav puudub PRIA-s → loeme kustutatuks
const text = (errs: PriaError[] | undefined) => (errs ?? []).map((e) => e.kirjeldus).join('; ') || 'PRIA ei salvestanud (põhjus teadmata)';
const json = (v: unknown) => v as Prisma.InputJsonValue;

export async function sendToPria(o: { year: number; entryIds: string[]; syncIds: string[]; user: PriaUser; userId: string; clientId: number; transport: PriaTransport }): Promise<SendResult> {
  const { year, transport, user } = o;
  if (!(await prisma.priaYearState.findFirst({ where: { year } }))) throw Object.assign(new Error('Too enne PRIA andmed (hooaja esimene saatmine)'), { status: 409 });
  const result: SendResult = { added: 0, updated: 0, deleted: 0, failed: 0, skipped: 0, aborted: null, errors: [] };

  const cls = await loadClassifierIndex();
  const ctxs = o.entryIds.length ? await loadEntryContexts(year, o.entryIds) : [];
  const syncs = (await prisma.priaActivitySync.findMany({ where: { OR: [{ workEntryId: { in: o.entryIds } }, { id: { in: o.syncIds }, workEntryId: null }] } })) as SyncRow[];

  // 1. Plaan
  const ops: PlannedOp[] = [];
  for (const c of ctxs) {
    const built = buildActivity(c.input, cls);
    if ('blockers' in built && !c.priaExcluded) result.skipped++;
    ops.push(...planEntry(c.entryId, built, c.priaExcluded, syncs.filter((s) => s.workEntryId === c.entryId), crypto.randomUUID.bind(crypto)));
  }
  for (const s of syncs.filter((x) => x.workEntryId === null && x.status === 'PENDING_DELETE'))
    ops.push({ kind: 'DELETE', workEntryId: null, partNo: s.partNo, syncId: s.id, exchangeId: s.exchangeId, fieldExchangeId: s.priaFieldExchangeId ?? undefined });

  try {
    // 2. VERIFY → PUT (PRIA-s olemas) või POST sama ID-ga
    // Kontroll käib kogu aasta kohta (mitte ainult uue põllu kohta): kadunud POST võis minna enne põllu vahetust teise põllu alla.
    const verify = ops.filter((x) => x.kind === 'VERIFY');
    const verifiedPut = new Set<PlannedOp>(); // PUT-id, mille rea sentHash on null (PRIA-s olemasolu tuvastati GET-iga)
    if (verify.length) {
      const inPria = new Set((await transport.activities(user, o.clientId, year)).map((a) => a.andmevahetuseId));
      for (const v of verify) {
        v.kind = inPria.has(v.exchangeId) ? 'PUT' : 'POST';
        if (v.kind === 'PUT') verifiedPut.add(v);
      }
    }

    // 3. DELETE
    const dels = ops.filter((x) => x.kind === 'DELETE');
    for (let i = 0; i < dels.length; i += BATCH) {
      const chunk = dels.slice(i, i + BATCH);
      const r = await transport.deleteActivities(user, o.clientId, year, chunk.map((d) => d.exchangeId));
      if (r.success === false && !r.kustutatudTegevused?.length && !r.vigasedTegevused?.length) throw new PriaRequestError(r.veateated ?? []);
      const done = new Set(r.kustutatudTegevused ?? []);
      for (const d of chunk) {
        const failed = r.vigasedTegevused?.find((v) => v.tegevus === d.exchangeId);
        const gone = done.has(d.exchangeId) || (failed && failed.veateated?.some((e) => NOT_FOUND.has(e.kood)));
        // Põllu vahetuse DELETE-ile järgneb sama rea POST: rida jääb alles ja saab POST-is uue ID
        const replaced = ops.some((x) => x.kind === 'POST' && x.syncId === d.syncId);
        if (gone) {
          result.deleted++;
          if (!replaced) await prisma.priaActivitySync.update({ where: { id: d.syncId! }, data: { status: 'DELETED', sentHash: null, lastErrors: Prisma.DbNull, sentAt: new Date(), sentById: o.userId } });
        } else {
          result.failed++;
          result.errors.push({ workEntryId: d.workEntryId, message: text(failed?.veateated ?? r.veateated) });
          await prisma.priaActivitySync.update({ where: { id: d.syncId! }, data: { status: 'ERROR', lastErrors: json(failed?.veateated ?? r.veateated ?? []) } });
          if (replaced) ops.splice(ops.findIndex((x) => x.kind === 'POST' && x.syncId === d.syncId), 1); // vana jäi PRIA-sse → uut ei lisa
        }
      }
    }

    // 4. POST ja PUT
    for (const method of ['POST', 'PUT'] as const) {
      const list = ops.filter((x) => x.kind === method);
      for (let i = 0; i < list.length; i += BATCH) {
        const chunk = list.slice(i, i + BATCH);
        if (method === 'POST') for (const p of chunk) await markSending(p, year);
        const acts: PriaActivityDto[] = chunk.map((p) => ({ ...p.payload!, andmevahetuseId: p.exchangeId }));
        const r = await transport.saveActivities(user, method, o.clientId, year, acts);
        if (r.success === false && !r.salvestatudTegevused?.length && !r.vigasedTegevused?.length) throw new PriaRequestError(r.veateated ?? []);
        for (const p of chunk) {
          const saved = r.salvestatudTegevused?.find((s) => s.andmevahetuseId === p.exchangeId);
          const failed = r.vigasedTegevused?.find((s) => s.andmevahetuseId === p.exchangeId);
          const where = { workEntryId_partNo: { workEntryId: p.workEntryId!, partNo: p.partNo } };
          if (saved) {
            method === 'POST' ? result.added++ : result.updated++;
            await prisma.priaActivitySync.update({ where, data: { status: 'SENT', sentHash: p.hash, sentPayload: json(p.payload), sentAt: new Date(), sentById: o.userId,
              priaFieldExchangeId: p.fieldExchangeId, year, lastResponse: json(saved), lastErrors: Prisma.DbNull } });
          } else {
            result.failed++;
            const errs = failed?.veateated ?? r.veateated ?? [{ kood: 'TERIS', kirjeldus: 'PRIA ei tagastanud selle tegevuse tulemust' }];
            result.errors.push({ workEntryId: p.workEntryId, message: text(errs) });
            // Kontrolli järel PUT-i viga: PRIA-s on tegevus olemas, aga sentHash on null → ERROR+null annaks järgmisel korral POST-i (duplikaat). Jääme SENDING-isse (→ uuesti VERIFY → PUT).
            const status = verifiedPut.has(p) ? 'SENDING' : 'ERROR';
            await prisma.priaActivitySync.update({ where, data: { status, lastErrors: json(errs), lastResponse: failed ? json(failed) : undefined } });
          }
        }
      }
    }
  } catch (e) {
    if (e instanceof PriaUnavailableError || e instanceof PriaRequestError) { result.aborted = e.message; return result; }
    throw e;
  }
  return result;
}

/** POST-i rida enne päringut: uus või olemasolev (ERROR/DELETED/põllu vahetus) → SENDING uue ID-ga. sentHash jääb nulli, kuni PRIA kinnitab. */
async function markSending(p: PlannedOp, year: number) {
  const data = { exchangeId: p.exchangeId, year, priaFieldExchangeId: p.fieldExchangeId, status: 'SENDING' as const, sentHash: null, lastErrors: Prisma.DbNull };
  if (p.syncId) await prisma.priaActivitySync.update({ where: { id: p.syncId }, data });
  else await prisma.priaActivitySync.create({ data: { workEntryId: p.workEntryId, partNo: p.partNo, ...data } });
}
