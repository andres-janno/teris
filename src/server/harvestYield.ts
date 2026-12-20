// src/server/harvestYield.ts — põllu saagikus partiist: kaalutud põllud („Põld kaalutud“), kannete tonnid ja
// põllu hooaja actualYieldTonsHa. Ainus koht, mis partii järgi saagikust kirjutab. Reeglid: src/services/harvestLotRules.ts.
import type { TxClient } from './db.ts';
import { HarvestLotError, closedLotError, lockLots } from './harvestLotBase.ts';
import { matchCrop } from './fieldWorkRules.ts';
import { grainOf, sameGrain } from '../services/harvestGrain.ts';
import {
  bunkerWeightDeviates, entryHarvestTonnes, externalShare, harvestedArea, splitLot, taggedTonnes, weighedFieldBunkerTonnes, yieldTHa,
  type LotEntryShare, type LotWeighing
} from '../services/harvestLotRules.ts';

const rate3 = (qty: number, area: number) => (qty > 0 && area > 0 ? Math.round((qty / area) * 1000) / 1000 : null);
const round6 = (n: number) => Math.round(n * 1e6) / 1e6;
export const WEIGHED_REMOVED_NOTICE = 'Põllu märge „Põld kaalutud“ eemaldati, sest koristus muutus. Märgi uue koorma põld ja kinnita põld saagipartiis uuesti.';

const LOT_SELECT = {
  id: true, name: true, status: true, bunkerTonnes: true, externalBunkers: true, externalAreaHa: true, externalNotes: true, cropId: true, grainName: true, crop: { select: { name: true } }, articleId: true, season: { select: { year: true } },
  weighings: { select: { id: true, date: true, tonnes: true, fields: { select: { fieldSeasonId: true, bunkers: true } } } },
  weighedFields: { select: { fieldSeasonId: true } },
  entries: {
    select: {
      id: true, date: true, harvestBunkers: true, harvestTonnesManual: true, financeStatus: true, areaHa: true,
      fieldWork: { select: { fieldSeason: { select: { id: true, num: true, areaHa: true, field: { select: { num: true, name: true } } } } } },
      lines: { where: { kind: 'HARVEST' as const }, select: { id: true, quantity: true, confirmedQuantity: true } }
    }
  }
};

async function loadLot(tx: TxClient, id: string) {
  const lot = await tx.harvestLot.findUnique({ where: { id }, select: LOT_SELECT });
  if (!lot) throw Object.assign(new HarvestLotError('Saagipartiid ei leitud'), { http: 404 });
  return lot;
}
type Lot = Awaited<ReturnType<typeof loadLot>>;
type LotEntry = Lot['entries'][number];

const seasonOf = (e: LotEntry) => e.fieldWork.fieldSeason;
const keyOf = (e: LotEntry) => String(seasonOf(e).id);
const shareOf = (e: LotEntry): LotEntryShare => ({ key: keyOf(e), bunkers: e.harvestBunkers, manual: e.harvestTonnesManual, tonnes: e.lines[0]?.quantity ?? 0 });
/** Jaotuse osad: kanded + „Importimata põllud“. */
const sharesOf = (lot: Lot): LotEntryShare[] => [...lot.entries.map(shareOf), ...externalShare(lot.externalBunkers)];
const weighingsOf = (lot: Lot): LotWeighing[] => lot.weighings.map((w) => ({ tonnes: w.tonnes, fields: w.fields.map((f) => ({ key: String(f.fieldSeasonId), bunkers: f.bunkers })) }));
const weighedOf = (lot: Lot) => new Set(lot.weighedFields.map((f) => String(f.fieldSeasonId)));
const fromBunkers = (e: LotEntry) => !e.harvestTonnesManual && (e.harvestBunkers ?? 0) > 0;

/** Lukustamata kande saagi tonnid punkri kaalu järgi (null = kaalumata, 0 t); kinnitatud kanne, mille kogus muutub → CHANGED. */
async function writeEntryTonnes(tx: TxClient, e: LotEntry, bunkerTonnes: number | null): Promise<void> {
  const line = e.lines[0];
  if (e.harvestTonnesManual || !line) return;
  const qty = entryHarvestTonnes(e.harvestBunkers, bunkerTonnes);
  await tx.workEntryLine.update({ where: { id: line.id }, data: { quantity: qty, ratePerHa: rate3(qty, e.areaHa ?? seasonOf(e).areaHa) } });
  if (e.financeStatus === 'CONFIRMED' && line.confirmedQuantity !== qty) await tx.workEntry.update({ where: { id: e.id }, data: { financeStatus: 'CHANGED' } });
}

/** Põllu tonnid ja koristatud pindala partiis. */
const fieldTotals = (entries: LotEntry[]) => ({
  tonnes: round6(entries.reduce((s, e) => s + (e.lines[0]?.quantity ?? 0), 0)),
  areaHa: harvestedArea(entries.map((e) => e.areaHa), seasonOf(entries[0]).areaHa)
});

/**
 * Põldude tegelik saagikus partii järgi: suletud partiis ja kaalutud põllul t/ha, muidu tühi („Selgub pärast kaalumist“).
 * Ainult põllud, millel on partiis punkritega kanne; only piirab põlde.
 */
export async function refreshFieldYields(tx: TxClient, lotId: string, only?: number[]): Promise<void> {
  const lot = await loadLot(tx, lotId);
  const weighed = weighedOf(lot);
  for (const key of new Set(lot.entries.filter(fromBunkers).map(keyOf))) {
    if (only && !only.includes(Number(key))) continue;
    const t = fieldTotals(lot.entries.filter((e) => keyOf(e) === key));
    const known = lot.status === 'CLOSED' || weighed.has(key);
    await tx.fieldSeason.update({ where: { id: Number(key) }, data: { actualYieldTonsHa: known ? yieldTHa(t.tonnes, t.areaHa) : null } });
  }
}

/** Partii kaalu jaotus kannetele sulgemisel; tagastab partii punkri kaalu. */
export async function applyLotSplit(tx: TxClient, lotId: string): Promise<number> {
  const lot = await loadLot(tx, lotId);
  const r = splitLot(weighingsOf(lot), sharesOf(lot), weighedOf(lot));
  if (!r.ok) throw new HarvestLotError(r.error);
  for (const e of lot.entries) await writeEntryTonnes(tx, e, r.fieldBunkerTonnes.get(keyOf(e)) ?? r.bunkerTonnes);
  return r.bunkerTonnes;
}

async function unmarkField(tx: TxClient, lot: Lot, fieldSeasonId: number): Promise<boolean> {
  const del = await tx.harvestLotField.deleteMany({ where: { lotId: lot.id, fieldSeasonId } });
  if (!del.count) return false;
  for (const e of lot.entries.filter((x) => seasonOf(x).id === fieldSeasonId)) await writeEntryTonnes(tx, e, null);
  return true;
}

/** Kaalutud põldude tonnid ja saagikus pärast kaalumiste muutust; koormata jäänud põllult võetakse märge maha. */
export async function recomputeWeighedFields(tx: TxClient, lotId: string): Promise<void> {
  const lot = await loadLot(tx, lotId);
  if (!lot.weighedFields.length) return;
  const tagged = taggedTonnes(weighingsOf(lot));
  for (const f of lot.weighedFields) {
    const key = String(f.fieldSeasonId);
    const entries = lot.entries.filter((e) => keyOf(e) === key);
    if (!tagged.has(key) || !entries.some(fromBunkers)) {
      await unmarkField(tx, lot, f.fieldSeasonId);
      continue;
    }
    const r = weighedFieldBunkerTonnes(tagged.get(key)!, entries.map(shareOf));
    if (!r.ok) throw new HarvestLotError(r.error);
    for (const e of entries) await writeEntryTonnes(tx, e, r.bunkerTonnes);
  }
  await refreshFieldYields(tx, lotId, lot.weighedFields.map((f) => f.fieldSeasonId));
}

/** „Põld kaalutud“ märkimine või eemaldamine lahtises partiis. */
export async function setFieldWeighed(tx: TxClient, lotId: string, fieldSeasonId: number, on: boolean): Promise<void> {
  await lockLots(tx);
  const lot = await loadLot(tx, lotId);
  if (lot.status === 'CLOSED') throw Object.assign(new HarvestLotError(closedLotError(lot.name)), { http: 409 });
  if (!on) {
    await unmarkField(tx, lot, fieldSeasonId);
    await refreshFieldYields(tx, lotId, [fieldSeasonId]);
    return;
  }
  if (!lot.entries.some((e) => seasonOf(e).id === fieldSeasonId && fromBunkers(e))) throw new HarvestLotError('Põllul pole selles partiis punkritega koristuskannet');
  if (!lot.weighings.some((w) => w.fields.some((f) => f.fieldSeasonId === fieldSeasonId))) throw new HarvestLotError('Põllule pole märgitud ühtegi kaalumist');
  if (!lot.weighedFields.some((f) => f.fieldSeasonId === fieldSeasonId)) await tx.harvestLotField.create({ data: { lotId, fieldSeasonId } });
  await recomputeWeighedFields(tx, lotId);
}

/**
 * Pärast koristuskande salvestust või kustutamist (samas tehingus): muutunud koristus võtab põllult märke
 * „Põld kaalutud“ ja saagikus arvutatakse uuesti. Tagastab teate, kui märge eemaldati.
 */
export async function afterEntryHarvest(tx: TxClient, input: { lotIds: (string | null | undefined)[]; fieldSeasonId: number; changed: boolean; hadBunkers: boolean }): Promise<string | null> {
  let notice: string | null = null;
  let still = false;
  for (const lotId of new Set(input.lotIds.filter((x): x is string => !!x))) {
    const lot = await loadLot(tx, lotId);
    if (input.changed && await unmarkField(tx, lot, input.fieldSeasonId)) notice = WEIGHED_REMOVED_NOTICE;
    await refreshFieldYields(tx, lotId, [input.fieldSeasonId]);
    still ||= lot.entries.some((e) => seasonOf(e).id === input.fieldSeasonId && fromBunkers(e));
  }
  // Viimane punkritega kanne kadus: partiist arvutatud saagikus enam ei kehti (alles jäänud kannetest arvutatakse uuesti)
  if (input.hadBunkers && !still) await tx.fieldSeason.update({ where: { id: input.fieldSeasonId }, data: { actualYieldTonsHa: null } });
  await refreshEntryYields(tx, [input.fieldSeasonId]);
  return notice;
}

/** Põllu hooajad, mille tegelik saak tuleb partiist (punkritega kanne partiis) — käsitsi ja impordiga seda ei muudeta. */
export async function lotYieldSeasonIds(db: Pick<TxClient, 'workEntry'>, fieldSeason: object = {}): Promise<Set<number>> {
  const rows = await db.workEntry.findMany({
    where: { harvestLotId: { not: null }, harvestTonnesManual: false, harvestBunkers: { gt: 0 }, fieldWork: { fieldSeason } },
    select: { fieldWork: { select: { fieldSeasonId: true } } }
  });
  return new Set(rows.map((r) => r.fieldWork.fieldSeasonId));
}

type EntryYieldDb = Pick<TxClient, 'workEntry'>;

/** Koristuskanded (saagireaga) põllu hooaegade kaupa. */
async function harvestEntryRows(db: EntryYieldDb, fieldSeason: object) {
  return db.workEntry.findMany({
    where: { fieldWork: { fieldSeason }, lines: { some: { kind: 'HARVEST' } } },
    select: {
      areaHa: true, harvestLotId: true,
      fieldWork: { select: { fieldSeasonId: true, fieldSeason: { select: { areaHa: true } } } },
      lines: { where: { kind: 'HARVEST' }, select: { quantity: true } }
    }
  });
}

/**
 * Põllu hooaja koristatud tonnid, samadest kannetest mis saagikus: kui põllul on saagipartii kandeid,
 * loetakse ainult neid (partiita vanad kanded jäävad välja nagu saagikuse arvutuses), muidu kõik koristuskanded.
 */
export async function harvestedTonnesBySeason(db: EntryYieldDb, fieldSeason: object = {}): Promise<Map<number, number>> {
  const rows = await harvestEntryRows(db, fieldSeason);
  const withLot = new Set(rows.filter((r) => r.harvestLotId).map((r) => r.fieldWork.fieldSeasonId));
  const out = new Map<number, number>();
  for (const r of rows) {
    const id = r.fieldWork.fieldSeasonId;
    if (withLot.has(id) && !r.harvestLotId) continue;
    out.set(id, round6((out.get(id) ?? 0) + r.lines.reduce((t, l) => t + l.quantity, 0)));
  }
  return out;
}

// Lukus hooaja saagikust kannetest ei arvutata (jääb, nagu oli)
const unlocked = (fieldSeason: object) => ({ AND: [fieldSeason, { NOT: { season: { isLocked: true } } }] });

/** Põllu hooajad, mille tegelik saak tuleb koristuskannete tonnidest (koristuskanne on, partiist saagikust pole, hooaeg lahti). */
export async function entryYieldSeasonIds(db: EntryYieldDb, fieldSeason: object = {}): Promise<Set<number>> {
  const [lot, rows] = await Promise.all([lotYieldSeasonIds(db, fieldSeason), harvestEntryRows(db, unlocked(fieldSeason))]);
  return new Set(rows.map((r) => r.fieldWork.fieldSeasonId).filter((id) => !lot.has(id)));
}

/** Põllu hooajad, mille tegelikku saaki käsitsi ega impordiga ei muudeta (partiist või koristuskannetest). */
export async function lockedYieldSeasonIds(db: EntryYieldDb, fieldSeason: object = {}): Promise<Set<number>> {
  const [lot, entries] = await Promise.all([lotYieldSeasonIds(db, fieldSeason), entryYieldSeasonIds(db, fieldSeason)]);
  return new Set([...lot, ...entries]);
}


/**
 * Tegelik saak koristuskannetest: põllul, mille saagikus ei tule partiist, = kannete tonnid / koristatud pindala.
 * Koristuskandeta põldu ei puudutata (käsitsi saagikus); clearEmpty tühjendab selle (viimane koristuskanne kustutati).
 */
export async function refreshEntryYields(tx: Pick<TxClient, 'workEntry' | 'fieldSeason'>, fieldSeasonIds: number[], clearEmpty = false): Promise<void> {
  const ids = [...new Set(fieldSeasonIds)];
  if (!ids.length) return;
  const where = { id: { in: ids } };
  const [lot, rows, locked] = await Promise.all([
    lotYieldSeasonIds(tx, where), harvestEntryRows(tx, where),
    tx.fieldSeason.findMany({ where: { ...where, season: { isLocked: true } }, select: { id: true } })
  ]);
  const lockedIds = new Set(locked.map((x) => x.id));
  for (const id of ids) {
    if (lot.has(id) || lockedIds.has(id)) continue;
    const rs = rows.filter((r) => r.fieldWork.fieldSeasonId === id);
    if (!rs.length) {
      if (clearEmpty) await tx.fieldSeason.update({ where: { id }, data: { actualYieldTonsHa: null } });
      continue;
    }
    const tonnes = round6(rs.reduce((s, r) => s + r.lines.reduce((t, l) => t + l.quantity, 0), 0));
    const areaHa = harvestedArea(rs.map((r) => r.areaHa), rs[0].fieldWork.fieldSeason.areaHa);
    const y = yieldTHa(tonnes, areaHa);
    // 2 kohta: kannete tonnid on enamasti normist (t/ha × ha), kolmas koht oleks ümardusmüra
    await tx.fieldSeason.update({ where: { id }, data: { actualYieldTonsHa: y === null ? null : Math.round(y * 100) / 100 } });
  }
}

/** Partii põldude tabel ja sulgemise eelvaade (mis tuleks, kui partii kohe sulgeda). */
export async function lotOverview(tx: TxClient, lotId: string) {
  const lot = await loadLot(tx, lotId);
  const weighed = weighedOf(lot);
  const tagged = taggedTonnes(weighingsOf(lot));
  const split = splitLot(weighingsOf(lot), sharesOf(lot), weighed);
  const keys = [...new Set(lot.entries.map(keyOf))];
  const fields = keys.map((key) => {
    const entries = lot.entries.filter((e) => keyOf(e) === key);
    const s = seasonOf(entries[0]);
    const manualTonnes = round6(entries.filter((e) => e.harvestTonnesManual).reduce((sum, e) => sum + (e.lines[0]?.quantity ?? 0), 0));
    const bunkers = round6(entries.filter(fromBunkers).reduce((sum, e) => sum + e.harvestBunkers!, 0));
    const areaHa = harvestedArea(entries.map((e) => e.areaHa), s.areaHa);
    const own = weighed.has(key) ? weighedFieldBunkerTonnes(tagged.get(key) ?? 0, entries.map(shareOf)) : null;
    // Punkri kaal: kaalutud põllul oma koormatest, muidu partii keskmine (lahtises partiis eelvaade)
    const bunkerTonnes = !bunkers ? null : own ? (own.ok ? own.bunkerTonnes : null) : split.ok ? split.bunkerTonnes : null;
    const tonnes = bunkers && bunkerTonnes === null ? null : round6(manualTonnes + bunkers * (bunkerTonnes ?? 0));
    return {
      fieldSeasonId: s.id, fieldNum: s.num ?? s.field.num, fieldName: s.field.name, areaHa, bunkers, manualTonnes,
      taggedTonnes: tagged.get(key) ?? 0, weighed: weighed.has(key), known: !bunkers || lot.status === 'CLOSED' || weighed.has(key),
      bunkerTonnes, tonnes, yieldTHa: tonnes === null ? null : yieldTHa(tonnes, areaHa),
      deviates: !!own && own.ok && split.ok && bunkerWeightDeviates(own.bunkerTonnes, split.bunkerTonnes)
    };
  }).sort((a, b) => a.fieldNum.localeCompare(b.fieldNum, 'et', { numeric: true }));

  // Sama vilja kultuuride põllud, kus koristuskannet veel pole
  const crops = await tx.crop.findMany({ select: { id: true, name: true, harvestGrain: true } });
  const grain = lot.grainName || lot.crop.name;
  const seasons = await tx.fieldSeason.findMany({
    where: { year: lot.season.year },
    select: {
      num: true, crop: true, cropId: true, field: { select: { num: true, name: true } },
      fieldWorks: { where: { entries: { some: { lines: { some: { kind: 'HARVEST' } } } } }, select: { id: true }, take: 1 }
    }
  });
  const missingFields = seasons
    .filter((s) => {
      if (s.fieldWorks.length) return false;
      const c = (s.cropId ? crops.find((x) => x.id === s.cropId) : undefined) ?? matchCrop(s.crop, crops);
      return !!c && sameGrain(grainOf(c), grain);
    })
    .map((s) => `${s.num ?? s.field.num} ${s.field.name}`.trim())
    .sort((a, b) => a.localeCompare(b, 'et', { numeric: true }));

  const last = (dates: Date[]) => dates.reduce((m, d) => Math.max(m, d.getTime()), 0);
  const lateHarvest = lot.entries.length > 0 && last(lot.weighings.map((w) => w.date)) < last(lot.entries.map((e) => e.date));
  // Importimata põllud: punkri kaal nagu kaalumata põldudel (suletud partiis partii punkri kaal)
  const extBunkers = lot.externalBunkers ?? 0;
  const extBunkerTonnes = lot.status === 'CLOSED' ? lot.bunkerTonnes : split.ok ? split.bunkerTonnes : null;
  const extTonnes = extBunkers > 0 && extBunkerTonnes !== null ? round6(extBunkers * extBunkerTonnes) : null;
  const external = extBunkers > 0 ? {
    bunkers: extBunkers, areaHa: lot.externalAreaHa, notes: lot.externalNotes, known: lot.status === 'CLOSED',
    bunkerTonnes: extBunkerTonnes, tonnes: extTonnes, yieldTHa: extTonnes !== null && lot.externalAreaHa ? yieldTHa(extTonnes, lot.externalAreaHa) : null
  } : null;
  return { fields, external, missingFields, lateHarvest, closeError: split.ok ? null : split.error, averageBunkerTonnes: split.ok ? split.bunkerTonnes : null };
}
