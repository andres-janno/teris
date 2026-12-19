// src/server/harvestLotOps.ts — saagipartii muutmised (ühised rakenduse HTTP-le ja AI ühendusele):
// partii loomine/muutmine/kustutamine, sulgemine/avamine, kaalumised ja kuivatuskulud. Kutsuja annab tehingu (tenantTransaction).
// Reeglid: harvestLots.ts (sulgemine, lukk), src/services/harvestLotRules.ts (teenuse hind).
import type { TxClient } from './db.ts';
import { ensureSeasons, isSeasonYear } from './seasons.ts';
import { recomputeArticleStock } from './stock.ts';
import { ensureDefaultServices } from './entryArticles.ts';
import { closeLot, reopenLot, ensureGrainArticle, ensureBunkerArticle, lotBunkerArticleIds, lotGrain, lockLots, HarvestLotError, closedLotError } from './harvestLots.ts';
import { grainOf, sameGrain } from '../services/harvestGrain.ts';
import { recomputeWeighedFields } from './harvestYield.ts';
import { lotServicePrice } from '../services/harvestLotRules.ts';

type Tx = TxClient;
const money = (d: unknown) => (d === null || d === undefined ? null : Number(d));

const notFound = (msg = 'Saagipartiid ei leitud') => Object.assign(new HarvestLotError(msg), { http: 404 });

export type LotInput = { name: string; notes: string | null; warehouseId: string | null; year?: number | null; cropId?: string | null };

/** Uus partii (year + cropId kohustuslikud) või olemasoleva nimi/ladu/märkus. Tagastab partii id. */
export async function saveLot(tx: Tx, editId: string | null, input: LotInput): Promise<string> {
  const warehouse = input.warehouseId ? await tx.warehouse.findUnique({ where: { id: input.warehouseId } }) : null;
  if (!warehouse) throw new HarvestLotError('Ladu ei leitud');
  if (editId) {
    const lot = await tx.harvestLot.findUnique({ where: { id: editId }, select: { id: true, articleId: true, warehouseId: true } });
    if (!lot) throw notFound();
    if (!warehouse.isActive && warehouse.id !== lot.warehouseId) throw new HarvestLotError('Ladu on mitteaktiivne');
    if (warehouse.fieldId && warehouse.id !== lot.warehouseId) throw new HarvestLotError('Partii ladu ei saa olla põllu ladu — vali hoidla (nt Rõngu)');
    await tx.harvestLot.update({ where: { id: editId }, data: { name: input.name, warehouseId: warehouse.id, notes: input.notes } });
    if (lot.warehouseId !== warehouse.id) await recomputeArticleStock(tx, [lot.articleId, ...await lotBunkerArticleIds(tx, [editId])]);
    return editId;
  }
  if (!warehouse.isActive) throw new HarvestLotError('Ladu on mitteaktiivne');
  if (warehouse.fieldId) throw new HarvestLotError('Partii ladu ei saa olla põllu ladu — vali hoidla (nt Rõngu)');
  const year = input.year ?? null;
  if (!isSeasonYear(year)) throw new HarvestLotError('Hooaeg on kohustuslik');
  const found = input.cropId ? await tx.crop.findUnique({ where: { id: input.cropId }, select: { id: true, name: true, harvestGrain: true } }) : null;
  if (!found) throw new HarvestLotError('Kultuuri ei leitud');
  const crop = { id: found.id, name: found.name };
  const grain = grainOf(found);
  const seasonId = (await ensureSeasons([year], tx)).get(year)!;
  // Viljal on hooajal üks partii: kogu kaal jagatakse kõigile selle vilja punkritele
  await lockLots(tx);
  const same = (await tx.harvestLot.findMany({ where: { seasonId }, select: { name: true, grainName: true, crop: { select: { name: true } } } })).find((l) => sameGrain(lotGrain(l), grain));
  if (same) throw Object.assign(new HarvestLotError(`Viljal „${grain}“ on hooajal ${year} juba partii „${same.name}“`), { http: 409 });
  return (await tx.harvestLot.create({
    data: {
      name: input.name, seasonId, cropId: crop.id, grainName: grain, articleId: await ensureGrainArticle(tx, grain, crop),
      bunkerArticleId: await ensureBunkerArticle(tx, grain, crop), warehouseId: warehouse.id, notes: input.notes
    }
  })).id;
}

export interface LotExternalInput { bunkers: number | null; areaHa: number | null; notes: string | null }

/**
 * „Importimata põllud“ lahtises partiis: punkrid ja pindala põldudelt, mida Terises veel pole (nt operaatori PRIA fail puudub).
 * Punkrid lähevad punkri kaalu arvutusse, et olemasolevad põllud saaksid õige saagikuse. bunkers tühi või 0 eemaldab rea.
 */
export async function setLotExternal(tx: Tx, lotId: string, input: LotExternalInput): Promise<void> {
  await lockLots(tx);
  const lot = await tx.harvestLot.findUnique({ where: { id: lotId }, select: { name: true, status: true } });
  if (!lot) throw notFound();
  if (lot.status === 'CLOSED') throw Object.assign(new HarvestLotError(closedLotError(lot.name)), { http: 409 });
  const b = input.bunkers;
  if (b !== null && !(b >= 0)) throw new HarvestLotError('Punkrite arv ei saa olla negatiivne');
  if (!b) {
    await tx.harvestLot.update({ where: { id: lotId }, data: { externalBunkers: null, externalAreaHa: null, externalNotes: null } });
    return;
  }
  if (!(input.areaHa !== null && input.areaHa > 0)) throw new HarvestLotError('Sisesta importimata põldude pindala (ha)');
  await tx.harvestLot.update({ where: { id: lotId }, data: { externalBunkers: b, externalAreaHa: input.areaHa, externalNotes: input.notes } });
}

/** Kustutab kandeta partii. */
export async function deleteLot(tx: Tx, id: string): Promise<void> {
  await lockLots(tx);
  const lot = await tx.harvestLot.findUnique({ where: { id }, select: { articleId: true, _count: { select: { entries: true } }, costs: { select: { articleId: true } } } });
  if (!lot) throw notFound();
  if (lot._count.entries > 0) throw Object.assign(new HarvestLotError('Partiil on kandeid — kustuta või tõsta kanded enne'), { http: 409 });
  await tx.harvestLot.delete({ where: { id } });
  await recomputeArticleStock(tx, [lot.articleId, ...lot.costs.map((c) => c.articleId)]);
}

/** Sulgemine teisendab partii punkrid tonnideks (mahakandmine partii laost), avamine võtab selle tagasi. */
export async function setLotStatus(tx: Tx, id: string, action: 'close' | 'reopen'): Promise<void> {
  if (action === 'reopen') await lockLots(tx);
  await (action === 'close' ? closeLot(tx, id) : reopenLot(tx, id));
  await recomputeArticleStock(tx, await lotBunkerArticleIds(tx, [id]));
}

export interface WeighingInput {
  date: Date;
  tonnes: number;
  notes: string | null;
  warehouseId?: string | null; // kus kaaluti; puudumisel partii ladu
  fields?: WeighingFieldInput[]; // mis põldude vili see oli (vabatahtlik)
}
export interface WeighingFieldInput { fieldSeasonId: number; bunkers: number | null }

/** Lahtine partii kaalumise muutmiseks (lukk enne staatuse lugemist: paralleelne sulgemine ei lase muudatust läbi). */
export async function openLotForWeighing(tx: Tx, lotId: string) {
  await lockLots(tx);
  const lot = await tx.harvestLot.findUnique({ where: { id: lotId }, select: { id: true, name: true, status: true, articleId: true, warehouseId: true } });
  if (!lot) throw notFound();
  if (lot.status === 'CLOSED') throw Object.assign(new HarvestLotError(closedLotError(lot.name)), { http: 409 });
  return lot;
}

/** Kaalumise ladu: olemas, aktiivne ja mitte põllu ladu. */
export async function assertWeighingWarehouse(tx: Tx, warehouseId: string): Promise<void> {
  const w = await tx.warehouse.findUnique({ where: { id: warehouseId }, select: { name: true, isActive: true, fieldId: true } });
  if (!w) throw new HarvestLotError('Ladu ei leitud');
  if (!w.isActive) throw new HarvestLotError(`Ladu „${w.name}“ on mitteaktiivne`);
  if (w.fieldId) throw new HarvestLotError('Kaalumise ladu ei saa olla põllu ladu — vali Kevili või oma salv');
}

/** Kaalumise põllud: igaüks selle partii koristuskandega, üks kord, mitme põllu korral punkritega. */
async function assertWeighingFields(tx: Tx, lotId: string, fields: WeighingFieldInput[]): Promise<void> {
  if (!fields.length) return;
  const ids = fields.map((f) => f.fieldSeasonId);
  if (new Set(ids).size !== ids.length) throw new HarvestLotError('Sama põld on koormal mitu korda');
  if (fields.length > 1 && fields.some((f) => !(f.bunkers && f.bunkers > 0))) throw new HarvestLotError('Mitme põllu koormal sisesta iga põllu punkrid');
  const known = await tx.fieldSeason.count({ where: { id: { in: ids }, fieldWorks: { some: { entries: { some: { harvestLotId: lotId } } } } } });
  if (known !== ids.length) throw new HarvestLotError('Põllul pole selles partiis koristuskannet');
}

/** Kaalumise rida ilma ümberarvutuseta (import lisab mitu korraga); kutsuja kontrollib partii ja lao. */
export async function insertWeighing(tx: Tx, lot: { id: string; warehouseId: string }, w: WeighingInput) {
  if (!(w.tonnes > 0)) throw new HarvestLotError('Kaal peab olema suurem kui 0');
  const fields = w.fields ?? [];
  await assertWeighingFields(tx, lot.id, fields);
  return tx.harvestLotWeighing.create({
    data: {
      lotId: lot.id, date: w.date, tonnes: w.tonnes, notes: w.notes, warehouseId: w.warehouseId ?? lot.warehouseId,
      fields: { create: fields.map((f) => ({ fieldSeasonId: f.fieldSeasonId, bunkers: f.bunkers })) }
    }
  });
}

export async function addWeighing(tx: Tx, lotId: string, w: WeighingInput) {
  const lot = await openLotForWeighing(tx, lotId);
  if (w.warehouseId) await assertWeighingWarehouse(tx, w.warehouseId);
  const created = await insertWeighing(tx, lot, w);
  await recomputeWeighedFields(tx, lotId);
  await recomputeArticleStock(tx, [lot.articleId]);
  return created;
}

/** Kaalumise põldude muutmine (asendab kõik põllud; tühi = põld teadmata). */
export async function setWeighingFields(tx: Tx, lotId: string, weighingId: string, fields: WeighingFieldInput[]): Promise<void> {
  await openLotForWeighing(tx, lotId);
  if (!(await tx.harvestLotWeighing.count({ where: { id: weighingId, lotId } }))) throw notFound('Kaalumist ei leitud');
  await assertWeighingFields(tx, lotId, fields);
  await tx.harvestLotWeighingField.deleteMany({ where: { weighingId } });
  if (fields.length) await tx.harvestLotWeighingField.createMany({ data: fields.map((f) => ({ weighingId, fieldSeasonId: f.fieldSeasonId, bunkers: f.bunkers })) });
  await recomputeWeighedFields(tx, lotId);
}

/** Oma salve kaalumise muutmine (kuupäev, kaal, ladu, märkus, põllud). Kevili koormal muudetakse ainult põlde. */
export async function updateWeighing(tx: Tx, lotId: string, weighingId: string, w: WeighingInput): Promise<void> {
  const lot = await openLotForWeighing(tx, lotId);
  const cur = await tx.harvestLotWeighing.findFirst({ where: { id: weighingId, lotId }, select: { id: true, load: { select: { id: true } } } });
  if (!cur) throw notFound('Kaalumist ei leitud');
  if (cur.load) throw new HarvestLotError('Kevili koormal saab muuta ainult põldu');
  if (!(w.tonnes > 0)) throw new HarvestLotError('Kaal peab olema suurem kui 0');
  if (w.warehouseId) await assertWeighingWarehouse(tx, w.warehouseId);
  const fields = w.fields ?? [];
  await assertWeighingFields(tx, lotId, fields);
  await tx.harvestLotWeighing.update({
    where: { id: weighingId },
    data: { date: w.date, tonnes: w.tonnes, notes: w.notes, warehouseId: w.warehouseId ?? lot.warehouseId }
  });
  await tx.harvestLotWeighingField.deleteMany({ where: { weighingId } });
  if (fields.length) await tx.harvestLotWeighingField.createMany({ data: fields.map((f) => ({ weighingId, fieldSeasonId: f.fieldSeasonId, bunkers: f.bunkers })) });
  await recomputeWeighedFields(tx, lotId);
  await recomputeArticleStock(tx, [lot.articleId]);
}

export async function deleteWeighing(tx: Tx, lotId: string, weighingId: string): Promise<void> {
  const lot = await openLotForWeighing(tx, lotId);
  const del = await tx.harvestLotWeighing.deleteMany({ where: { id: weighingId, lotId } });
  if (!del.count) throw notFound('Kaalumist ei leitud');
  await recomputeWeighedFields(tx, lotId);
  await recomputeArticleStock(tx, [lot.articleId]);
}

/** Kuivatuskulu: kaup (laost FIFO) või teenus (hind artiklist või vaikimisi teenusest). */
export async function addCost(tx: Tx, lotId: string, c: { date: Date; articleId: string | null; quantity: number; notes: string | null }) {
  if (!(c.quantity > 0)) throw new HarvestLotError('Kogus peab olema suurem kui 0');
  await lockLots(tx);
  const lot = await tx.harvestLot.findUnique({ where: { id: lotId }, select: { id: true } });
  if (!lot) throw new HarvestLotError('Saagipartiid ei leitud');
  const article = c.articleId
    ? await tx.article.findUnique({ where: { id: c.articleId }, select: { id: true, price: true, unit: true, name: true, category: { select: { group: true, systemKind: true } } } })
    : null;
  if (!article) throw new HarvestLotError('Materjali ei leitud');
  const isService = article.category.group === 'SERVICE';
  let unitPrice: number | null = null;
  if (isService) {
    const defaults = await ensureDefaultServices(tx);
    const kind = article.category.systemKind;
    unitPrice = lotServicePrice(money(article.price), kind ? defaults.get(kind as any)?.price ?? null : null);
  }
  const created = await tx.harvestLotCost.create({ data: { lotId, date: c.date, articleId: article.id, quantity: c.quantity, unitPrice, notes: c.notes } });
  if (!isService) await recomputeArticleStock(tx, [article.id]);
  const fresh = await tx.harvestLotCost.findUniqueOrThrow({ where: { id: created.id } });
  return { fresh, article, isService };
}

export async function deleteCost(tx: Tx, lotId: string, costId: string): Promise<void> {
  await lockLots(tx);
  const cost = await tx.harvestLotCost.findFirst({ where: { id: costId, lotId }, select: { id: true, articleId: true } });
  if (!cost) throw notFound('Kulu ei leitud');
  await tx.harvestLotCost.delete({ where: { id: cost.id } });
  await recomputeArticleStock(tx, [cost.articleId]);
}
