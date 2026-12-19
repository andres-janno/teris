// src/services/harvestLotRules.ts — saagipartii reeglid (puhtad funktsioonid): punkri kaal sulgemisel,
// kande saagi tonnid, kuivatuskulu osakaalud põldudele, automaatse partii nimi.
import { pickServicePrice } from './articleRules.ts';

/** Partii kanne jaotuse ja sulgemise jaoks. */
export interface LotEntryShare {
  key: string; // jaotuse võti (nt põlluhooaja id); sama võtmega kanded liidetakse
  bunkers: number | null;
  manual: boolean; // tonnid käsitsi lukustatud
  tonnes: number; // saagirea kogus
}

const round6 = (n: number) => Math.round(n * 1e6) / 1e6;

/** „Importimata põllud“: partii punkrid põldudelt, mida Terises veel pole. Osaleb punkri kaalu ja kulude jaotuses, kuid ei ole ühegi põllu oma. */
export const EXTERNAL_KEY = 'external';
export const externalShare = (bunkers: number | null | undefined): LotEntryShare[] =>
  bunkers && bunkers > 0 ? [{ key: EXTERNAL_KEY, bunkers, manual: false, tonnes: 0 }] : [];

/** Punkri kaal: (Σ kaalumised − Σ lukustatud kannete tonnid) / Σ lukustamata kannete punkrid. */
export function computeBunkerTonnes(weighedTonnes: number, entries: LotEntryShare[]): { ok: true; bunkerTonnes: number } | { ok: false; error: string } {
  const lockedTonnes = entries.filter((x) => x.manual).reduce((s, x) => s + x.tonnes, 0);
  const bunkers = entries.filter((x) => !x.manual).reduce((s, x) => s + (x.bunkers ?? 0), 0);
  if (!(bunkers > 0)) return { ok: false, error: 'Partiis pole punkritega kandeid, mille tonne arvutada' };
  const rest = weighedTonnes - lockedTonnes;
  if (rest < 0) return { ok: false, error: 'Kaalutud kogus on väiksem kui käsitsi sisestatud tonnid' };
  return { ok: true, bunkerTonnes: round6(rest / bunkers) };
}

/** Lukustamata kande saagi tonnid: punkrid × punkri kaal; lahtises partiis (punkri kaal puudub) 0 — kaalumata. */
export function entryHarvestTonnes(bunkers: number | null, bunkerTonnes: number | null): number {
  if (bunkerTonnes === null || !(bunkers && bunkers > 0)) return 0;
  return round6(bunkers * bunkerTonnes);
}

/**
 * Partii kulu osakaalud võtme kaupa võrdpunkrite järgi: lukustamata kanne = punkrid;
 * lukustatud kanne = tonnid / punkri kaal (lahtises partiis tema punkrid).
 */
export function lotCostShares(bunkerTonnes: number | null, entries: LotEntryShare[]): Map<string, number> {
  const weights = entries.map((x) => ({
    key: x.key,
    w: Math.max(0, x.manual && bunkerTonnes && bunkerTonnes > 0 ? x.tonnes / bunkerTonnes : x.bunkers ?? 0)
  }));
  const total = weights.reduce((s, x) => s + x.w, 0);
  const out = new Map<string, number>();
  if (!(total > 0)) return out;
  for (const x of weights) out.set(x.key, (out.get(x.key) ?? 0) + x.w / total);
  return out;
}

/** Automaatse partii nimi „‹kultuur› ‹aasta›“; võetud nime korral järjenumber. */
export function defaultLotName(cropName: string, year: number, taken: string[]): string {
  const base = `${cropName} ${year}`;
  const used = new Set(taken);
  if (!used.has(base)) return base;
  for (let i = 2; ; i++) if (!used.has(`${base} ${i}`)) return `${base} ${i}`;
}

/** Kuivatusteenuse ühikuhind: artikli hind, puudumisel sama liigi vaikimisi teenuse hind (ressursi samm jääb vahele). */
export const lotServicePrice = (articlePrice: number | null, defaultPrice: number | null): number | null =>
  pickServicePrice(null, articlePrice, defaultPrice);

// --- Põld kaalumisel („Põld kaalutud“), saagikus ja punkrite mahakandmine ---

/** Kaalumine ja (vabatahtlikult) põllud, mille vili koormas oli. */
export interface LotWeighing {
  tonnes: number;
  fields: { key: string; bunkers: number | null }[];
}

export const NO_BUNKERS_ERROR = 'Partiis pole punkritega kandeid, mille tonne arvutada';
export const NO_WEIGHINGS_ERROR = 'Partiil pole ühtegi kaalumist';
const fmtT = (n: number) => n.toLocaleString('et-EE', { maximumFractionDigits: 3 });
const bunkersOf = (entries: LotEntryShare[]) => entries.filter((x) => !x.manual).reduce((s, x) => s + (x.bunkers ?? 0), 0);
const manualTonnesOf = (entries: LotEntryShare[]) => entries.filter((x) => x.manual).reduce((s, x) => s + x.tonnes, 0);

/** Põldudele märgitud tonnid: ühe põllu koorem tervikuna, mitme põllu koorem punkrite järgi. */
export function taggedTonnes(weighings: LotWeighing[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const w of weighings) {
    const total = w.fields.reduce((s, f) => s + (f.bunkers ?? 0), 0);
    for (const f of w.fields) {
      const share = w.fields.length === 1 ? 1 : total > 0 ? (f.bunkers ?? 0) / total : 0;
      out.set(f.key, round6((out.get(f.key) ?? 0) + w.tonnes * share));
    }
  }
  return out;
}

/** Kaalutud põllu punkri kaal tema enda koormatest (käsitsi tonnidega kanded lahutatakse). */
export function weighedFieldBunkerTonnes(tonnes: number, fieldEntries: LotEntryShare[]): { ok: true; bunkerTonnes: number } | { ok: false; error: string } {
  const bunkers = bunkersOf(fieldEntries);
  if (!(bunkers > 0)) return { ok: false, error: 'Põllul pole punkritega koristuskannet' };
  const rest = round6(tonnes - manualTonnesOf(fieldEntries));
  if (rest < 0) return { ok: false, error: 'Põllu koormate kaal on väiksem kui käsitsi sisestatud tonnid' };
  return { ok: true, bunkerTonnes: round6(rest / bunkers) };
}

/**
 * Partii kaalu jaotus: kaalutud põllud saavad oma koormad, ülejäänud põllud ülejäänud kaalu punkrite keskmisena.
 * bunkerTonnes = ülejäänud põldude punkri kaal; kui kõik põllud on kaalutud, partii keskmine (kulude jaotuseks).
 */
export function splitLot(weighings: LotWeighing[], entries: LotEntryShare[], weighed: ReadonlySet<string>):
  { ok: true; bunkerTonnes: number; fieldBunkerTonnes: Map<string, number> } | { ok: false; error: string } {
  if (!(bunkersOf(entries) > 0)) return { ok: false, error: NO_BUNKERS_ERROR };
  if (!weighings.length) return { ok: false, error: NO_WEIGHINGS_ERROR };
  const total = weighings.reduce((s, w) => s + w.tonnes, 0);
  const tagged = taggedTonnes(weighings);
  const fieldBunkerTonnes = new Map<string, number>();
  let used = 0;
  for (const key of weighed) {
    const r = weighedFieldBunkerTonnes(tagged.get(key) ?? 0, entries.filter((e) => e.key === key));
    if (!r.ok) return r;
    fieldBunkerTonnes.set(key, r.bunkerTonnes);
    used += tagged.get(key) ?? 0;
  }
  const pool = entries.filter((e) => !weighed.has(e.key));
  const poolTonnes = round6(total - used);
  if (bunkersOf(pool) > 0) {
    const r = computeBunkerTonnes(poolTonnes, pool);
    if (weighed.size && r.ok && !(r.bunkerTonnes > 0)) return { ok: false, error: 'Kogu kaalutud kogus on kaalutud põldude oma, teistele põldudele kaalu ei jää — lisa puuduvad kaalumised või paranda koormate põlde' };
    return r.ok ? { ok: true, bunkerTonnes: r.bunkerTonnes, fieldBunkerTonnes } : r;
  }
  const rest = round6(poolTonnes - manualTonnesOf(pool));
  if (rest < -0.01) return { ok: false, error: 'Kaalutud kogus on väiksem kui käsitsi sisestatud tonnid' };
  if (rest > 0.01) return { ok: false, error: `Kõik põllud on kaalutud, aga ${fmtT(rest)} t on põlluta — märgi koormale põld või eemalda mõnelt põllult märge` };
  return { ok: true, bunkerTonnes: round6((total - manualTonnesOf(entries)) / bunkersOf(entries)), fieldBunkerTonnes };
}

/** Koristatud pindala: kannete summa, kuid mitte üle põllu hooaja pindala; puuduva pindala korral põllu pindala. */
export function harvestedArea(entryAreas: (number | null)[], seasonAreaHa: number): number {
  if (!entryAreas.length || entryAreas.some((a) => !(a && a > 0))) return seasonAreaHa;
  const sum = round6(entryAreas.reduce<number>((s, a) => s + a!, 0));
  return seasonAreaHa > 0 ? Math.min(sum, seasonAreaHa) : sum;
}

/** Saagikus t/ha (3 kohta); saagita või pindalata null. */
export const yieldTHa = (tonnes: number, areaHa: number): number | null =>
  tonnes > 0 && areaHa > 0 ? Math.round((tonnes / areaHa) * 1000) / 1000 : null;

/** Kaalutud põllu punkri kaal erineb teiste keskmisest üle 25% — mõni koorem on tõenäoliselt valesti märgitud. */
export const bunkerWeightDeviates = (fieldBunkerTonnes: number, averageBunkerTonnes: number): boolean =>
  averageBunkerTonnes > 0 && Math.abs(fieldBunkerTonnes / averageBunkerTonnes - 1) > 0.25;

/**
 * Kust partii punkrid sulgemisel maha kanda: iga põllu punkrid alustavad põllu laost ja liiguvad punkrite
 * ülekannetega (ajalises järjekorras) edasi. Summa on alati partii punkrite arv.
 */
export function allocateBunkerWriteOff(
  fields: { warehouseId: string; qty: number }[], transfers: { fromId: string; toId: string; qty: number }[]
): { warehouseId: string; qty: number }[] {
  const at = new Map<string, number>();
  for (const f of fields) at.set(f.warehouseId, round6((at.get(f.warehouseId) ?? 0) + f.qty));
  for (const t of transfers) {
    const move = Math.min(at.get(t.fromId) ?? 0, t.qty);
    if (!(move > 0)) continue;
    at.set(t.fromId, round6(at.get(t.fromId)! - move));
    at.set(t.toId, round6((at.get(t.toId) ?? 0) + move));
  }
  return [...at].filter(([, qty]) => qty > 0).map(([warehouseId, qty]) => ({ warehouseId, qty }));
}
