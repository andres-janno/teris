// src/server/harvestLotOps.ts — saagipartii muutmised (ühised rakenduse HTTP-le ja AI ühendusele):
// partii loomine/muutmine/kustutamine, sulgemine/avamine, kaalumised ja kuivatuskulud. Kutsuja annab tehingu (tenantTransaction).
// Reeglid: harvestLots.ts (sulgemine, lukk), src/services/harvestLotRules.ts (teenuse hind).
import type { TxClient } from './db.ts';
import { ensureSeasons, isSeasonYear } from './seasons.ts';
import { recomputeArticleStock } from './stock.ts';
import { ensureDefaultServices } from './entryArticles.ts';
import { closeLot, reopenLot, ensureGrainArticle, lotBunkerArticleIds, lockLots, HarvestLotError, closedLotError } from './harvestLots.ts';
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
  const crop = input.cropId ? await tx.crop.findUnique({ where: { id: input.cropId }, select: { id: true, name: true } }) : null;
  if (!crop) throw new HarvestLotError('Kultuuri ei leitud');
  const seasonId = (await ensureSeasons([year], tx)).get(year)!;
  const articleId = await ensureGrainArticle(tx, crop);
  return (await tx.harvestLot.create({ data: { name: input.name, seasonId, cropId: crop.id, articleId, warehouseId: warehouse.id, notes: input.notes } })).id;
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

export async function addWeighing(tx: Tx, lotId: string, w: { date: Date; tonnes: number; notes: string | null }) {
  if (!(w.tonnes > 0)) throw new HarvestLotError('Kaal peab olema suurem kui 0');
  // Lukk enne staatuse lugemist: paralleelne sulgemine ei lase kaalumist läbi
  await lockLots(tx);
  const lot = await tx.harvestLot.findUnique({ where: { id: lotId }, select: { name: true, status: true, articleId: true } });
  if (!lot) throw new HarvestLotError('Saagipartiid ei leitud');
  if (lot.status === 'CLOSED') throw Object.assign(new HarvestLotError(closedLotError(lot.name)), { http: 409 });
  const created = await tx.harvestLotWeighing.create({ data: { lotId, date: w.date, tonnes: w.tonnes, notes: w.notes } });
  await recomputeArticleStock(tx, [lot.articleId]);
  return created;
}

export async function deleteWeighing(tx: Tx, lotId: string, weighingId: string): Promise<void> {
  await lockLots(tx);
  const lot = await tx.harvestLot.findUnique({ where: { id: lotId }, select: { name: true, status: true, articleId: true } });
  if (!lot) throw notFound();
  if (lot.status === 'CLOSED') throw Object.assign(new HarvestLotError(closedLotError(lot.name)), { http: 409 });
  const del = await tx.harvestLotWeighing.deleteMany({ where: { id: weighingId, lotId } });
  if (!del.count) throw notFound('Kaalumist ei leitud');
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
