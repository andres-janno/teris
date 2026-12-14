// src/server/pria/hash.ts — PRIA-sse minevate väljade stabiilne SHA-256. Sama funktsioon Terise sisu ja PRIA vastuse jaoks:
// arvesse lähevad ainult väljad, mida Teris saadab (PRIA lisatud väljad — olek, bilanss, liik, ajad — ei mõjuta).
import { createHash } from 'crypto';
import { SOWING_VARIETIES_KEY, type PriaPayload } from './buildActivity.ts';
import type { PriaActivityDto } from './types.ts';
import { dayOfMs } from './time.ts';

const TOP = ['poldAndmevahetuseId', 'tegevus', 'pindala', 'algus', 'lopp', 'markused', 'lisaomadused'] as const;
export const SENT_KEYS = new Set<string>([
  'kasvufaas', 'teostaja', 'materjalid', 'materjal', 'klfId', 'tooteNimi', 'kogus', 'kogusKokku', 'yhik', 'yhikKokku',
  'vaetamisviis', 'suurFosforiKogus', 'fosforiSisaldus', 'mullaprooviAasta', 'ained', 'aine', 'osakaal', 'yhikOsakaal',
  SOWING_VARIETIES_KEY, 'sordiRegister', 'klfSortId', 'sordiNimi', 'seemneSertifikaat', 'puhis', 'umberkulv', 'allakulv', 'vahekultuur',
  'kultuuriTyyp', 'saagiTyyp', 'tulemid', 'seireLiik', 'umbroht', 'kahjur', 'taimehaigus', 'syndmus', 'esinemine', 'labor', 'tooTeostaja',
  'vaetamine', 'lupjamine', 'kulvamine', 'saagikoristus', 'seire', 'taimekaitsevahendiKasutamine', 'mullaprooviVotmine'
]);

function canon(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(canon);
  if (v && typeof v === 'object') {
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(v).sort()) {
      const x = (v as Record<string, unknown>)[k];
      // Tühi loend = puuduv (PRIA lisab nt sordile materjalid: [])
      if (SENT_KEYS.has(k) && x !== null && x !== undefined && !(Array.isArray(x) && x.length === 0)) out[k] = canon(x);
    }
    return out;
  }
  return v;
}

/** PRIA täidab registritoote ise (ee-dev 2026-12-14): nime registri järgi, lupjamisel lisab ained (CaO, MgO) ja muud omadused.
 *  Registritootel (klfId) võrreldakse registrinumbrit, mitte nime; lupjamise aineid Teris ei saada, seega neid ei võrrelda. */
function priaDerivedOut(lis: unknown): unknown {
  if (!lis || typeof lis !== 'object') return lis;
  const out: Record<string, unknown> = {};
  for (const [type, v] of Object.entries(lis as Record<string, unknown>)) {
    if (!v || typeof v !== 'object' || Array.isArray(v)) { out[type] = v; continue; }
    const o = { ...(v as Record<string, unknown>) };
    if (type === 'lupjamine') delete o.ained;
    if (Array.isArray(o.materjalid)) o.materjalid = (o.materjalid as Record<string, unknown>[]).map((m) => {
      if (m?.klfId == null) return m;
      const { tooteNimi: _drop, ...rest } = m;
      return rest;
    });
    out[type] = o;
  }
  return out;
}

/** Algus/lõpp päeva täpsusega (Tallinn): Teris saadab 00:00–23:59, PRIA ühepäevasel tegevusel lõpp = 00:00 (ee-dev 2026-12-14). */
const dayKey = (v: unknown) => (typeof v === 'number' ? dayOfMs(v) : typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? dayOfMs(Date.parse(v)) : v);

export function activityHash(a: PriaPayload | PriaActivityDto): string {
  const top: Record<string, unknown> = {};
  for (const k of TOP) { const v = (a as Record<string, unknown>)[k]; if (v !== null && v !== undefined) top[k] = k === 'lisaomadused' ? canon(priaDerivedOut(v)) : k === 'algus' || k === 'lopp' ? dayKey(v) : v; }
  return createHash('sha256').update(JSON.stringify(top)).digest('hex');
}
