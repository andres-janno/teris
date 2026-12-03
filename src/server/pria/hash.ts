// src/server/pria/hash.ts — PRIA-sse minevate väljade stabiilne SHA-256. Sama funktsioon Terise sisu ja PRIA vastuse jaoks:
// arvesse lähevad ainult väljad, mida Teris saadab (PRIA lisatud väljad — olek, bilanss, liik, ajad — ei mõjuta).
import { createHash } from 'crypto';
import { SOWING_VARIETIES_KEY, type PriaPayload } from './buildActivity.ts';
import type { PriaActivityDto } from './types.ts';

const TOP = ['poldAndmevahetuseId', 'tegevus', 'pindala', 'algus', 'lopp', 'markused', 'lisaomadused'] as const;
export const SENT_KEYS = new Set<string>([
  'kasvufaas', 'teostaja', 'materjalid', 'materjal', 'klfId', 'tooteNimi', 'kogus', 'kogusKokku', 'yhik', 'yhikKokku',
  'vaetamisviis', 'suurFosforiKogus', 'fosforiSisaldus', 'mullaprooviAasta', 'ained', 'aine',
  SOWING_VARIETIES_KEY, 'sordiRegister', 'klfSortId', 'sordiNimi', 'seemneSertifikaat', 'puhis', 'umberkulv', 'allakulv', 'vahekultuur', 'kogusKokkuYhik',
  'kultuuriTyyp', 'saagityyp', 'tulemid', 'seireLiik', 'umbroht', 'kahjur', 'taimeHaigus', 'syndmus', 'esinemine', 'labor', 'tooTeostaja',
  'vaetamine', 'lupjamine', 'kulvamine', 'saagikoristus', 'seire', 'taimekaitsevahendiKasutamine', 'mullaprooviVotmine'
]);

function canon(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(canon);
  if (v && typeof v === 'object') {
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(v).sort()) {
      const x = (v as Record<string, unknown>)[k];
      if (SENT_KEYS.has(k) && x !== null && x !== undefined) out[k] = canon(x);
    }
    return out;
  }
  return v;
}

export function activityHash(a: PriaPayload | PriaActivityDto): string {
  const top: Record<string, unknown> = {};
  for (const k of TOP) { const v = (a as Record<string, unknown>)[k]; if (v !== null && v !== undefined) top[k] = k === 'lisaomadused' ? canon(v) : v; }
  return createHash('sha256').update(JSON.stringify(top)).digest('hex');
}
