// src/server/pria/plan.ts — puhas saatmisplaan ühe kande kohta ja kuvatav staatus (ei salvestata, arvutatakse jooksvalt).
import type { Blocker, PriaPayload } from './buildActivity.ts';
import { activityHash } from './hash.ts';

export type SyncRow = { id: string; workEntryId: string | null; partNo: number; exchangeId: string; status: 'SENDING' | 'SENT' | 'ERROR' | 'PENDING_DELETE' | 'DELETED'; sentHash: string | null; priaFieldExchangeId: string | null; lastErrors: unknown };
export type EntryStatus = 'READY' | 'CHANGED' | 'SENT' | 'ERROR' | 'BLOCKED' | 'PENDING_DELETE' | 'EXCLUDED';
export type PlannedOp = { kind: 'POST' | 'PUT' | 'VERIFY' | 'DELETE'; workEntryId: string | null; partNo: number; syncId: string | null; exchangeId: string; payload?: PriaPayload; hash?: string; fieldExchangeId?: string };
type Built = { parts: PriaPayload[] } | { blockers: Blocker[] };

/** Kas PRIA-s võib see osa olla (siis kustutamine on vajalik). */
export const maybeInPria = (s: SyncRow) => s.status !== 'DELETED' && (s.sentHash !== null || s.status === 'SENDING' || s.status === 'PENDING_DELETE');

export function planEntry(entryId: string, built: Built, excluded: boolean, syncs: SyncRow[], newId: () => string): PlannedOp[] {
  const del = (s: SyncRow): PlannedOp => ({ kind: 'DELETE', workEntryId: entryId, partNo: s.partNo, syncId: s.id, exchangeId: s.exchangeId, fieldExchangeId: s.priaFieldExchangeId ?? undefined });
  const live = syncs.filter(maybeInPria).sort((a, b) => a.partNo - b.partNo);
  if (excluded) return live.map(del);
  if (!('parts' in built)) return [];
  const ops: PlannedOp[] = [];
  built.parts.forEach((payload, partNo) => {
    const s = syncs.find((x) => x.partNo === partNo);
    const hash = activityHash(payload);
    const base = { workEntryId: entryId, partNo, payload, hash, fieldExchangeId: payload.poldAndmevahetuseId };
    if (!s || s.status === 'DELETED') { ops.push({ kind: 'POST', syncId: s?.id ?? null, exchangeId: newId(), ...base }); return; }
    if (s.status === 'SENDING') { ops.push({ kind: 'VERIFY', syncId: s.id, exchangeId: s.exchangeId, ...base }); return; }
    if (s.sentHash !== null && s.priaFieldExchangeId && s.priaFieldExchangeId !== payload.poldAndmevahetuseId) {
      ops.push(del(s), { kind: 'POST', syncId: s.id, exchangeId: newId(), ...base });
      return;
    }
    if (s.sentHash === null) { ops.push({ kind: 'POST', syncId: s.id, exchangeId: s.exchangeId, ...base }); return; }
    if (s.sentHash !== hash || s.status === 'ERROR') ops.push({ kind: 'PUT', syncId: s.id, exchangeId: s.exchangeId, ...base });
  });
  for (const s of live) if (s.partNo >= built.parts.length) ops.push(del(s));
  return ops;
}

export function entryStatus(built: Built, excluded: boolean, syncs: SyncRow[]): EntryStatus {
  const live = syncs.filter(maybeInPria);
  if (excluded) return live.length ? 'PENDING_DELETE' : 'EXCLUDED';
  if (!('parts' in built)) return 'BLOCKED';
  if (syncs.some((s) => s.status === 'ERROR')) return 'ERROR';
  const active = syncs.filter((s) => s.status !== 'DELETED');
  if (!active.length) return 'READY';
  if (planEntry('', built, false, syncs, () => 'x').length) return 'CHANGED';
  return 'SENT';
}
