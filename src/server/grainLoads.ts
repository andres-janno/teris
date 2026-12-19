// src/server/grainLoads.ts — Kevili koormate import: põllult või kuivatist tulnud (kaalumata) koorem = saagipartii kaalumine,
// oma salvest viidud (juba kaalutud) koorem = laoülekanne (saaki ei suurenda). Kogu import on üks tehing (kutsuja tenantTransaction).
import type { TxClient } from './db.ts';
import { HarvestLotError } from './harvestLotBase.ts';
import { lotCropNames, lotGrain } from './harvestLots.ts';
import { assertWeighingWarehouse, insertWeighing, openLotForWeighing } from './harvestLotOps.ts';
import { recomputeWeighedFields } from './harvestYield.ts';
import { recomputeArticleStock, saveStockDocument, StockValidationError } from './stock.ts';
import { convertQty } from '../services/units.ts';
import { matchesGoods } from '../services/grainLoadParser.ts';
import type { GrainLoadImportResult, GrainLoadImportRow, GrainLoadLotOption, GrainLoadPreview, GrainLoadRow } from '../types/grainLoad.ts';

export const MAX_LOADS = 2000;
const yearOf = (date: string) => Number(date.slice(0, 4));
const day = (date: string) => new Date(`${date}T00:00:00Z`);

const str = (v: unknown, max = 200): string | null => String(v ?? '').trim().slice(0, max) || null;
const numOrNull = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** Koorma andmed päringust; vigane rida → viga saatelehe numbriga. */
export function parseLoad(v: any): GrainLoadRow {
  const waybillNo = str(v?.waybillNo, 80);
  if (!waybillNo) throw new HarvestLotError('Saatelehe number puudub');
  const bad = (what: string) => new HarvestLotError(`Saateleht ${waybillNo}: ${what}`);
  const date = String(v?.date ?? '');
  const d = /^\d{4}-\d{2}-\d{2}$/.test(date) ? day(date) : null;
  if (!d || Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== date) throw bad('kuupäev on vigane');
  const wetTonnes = numOrNull(v?.wetTonnes);
  const netTonnes = numOrNull(v?.netTonnes);
  if (!(wetTonnes && wetTonnes > 0) || !(netTonnes && netTonnes > 0)) throw bad('märg või puhas kaal puudub');
  const goods = str(v?.goods);
  if (!goods) throw bad('kaup puudub');
  const quality: Record<string, number> = {};
  for (const [k, n] of Object.entries(v?.quality ?? {}).slice(0, 50)) if (numOrNull(n) !== null) quality[k.slice(0, 80)] = n as number;
  return {
    date, waybillNo, goods, wetTonnes, netTonnes, quality, terminal: str(v?.terminal) ?? '', vehicleNo: str(v?.vehicleNo, 40), goodsDetail: str(v?.goodsDetail),
    grossTonnes: numOrNull(v?.grossTonnes), tareTonnes: numOrNull(v?.tareTonnes), moisturePct: numOrNull(v?.moisturePct), fromStore: v?.fromStore === true
  };
}

/** Juba imporditud saatelehed, iga koorma sobivad partiid (sama aasta; salvest viimiseks ka eelmine) ja vaikimisi ladu. */
export async function previewGrainLoads(tx: TxClient, loads: GrainLoadRow[]): Promise<GrainLoadPreview> {
  const years = [...new Set(loads.flatMap((l) => [yearOf(l.date), yearOf(l.date) - 1]))];
  const crops = await tx.crop.findMany({ select: { name: true, harvestGrain: true } });
  const [known, lots, lastLoad] = await Promise.all([
    tx.grainLoad.findMany({ where: { waybillNo: { in: loads.map((l) => l.waybillNo) } }, select: { waybillNo: true } }),
    tx.harvestLot.findMany({
      where: { season: { year: { in: years } } },
      orderBy: [{ season: { year: 'desc' } }, { createdAt: 'desc' }],
      select: {
        id: true, name: true, status: true, grainName: true, season: { select: { year: true } }, crop: { select: { name: true } },
        article: { select: { stock: { where: { qty: { gt: 0 } }, select: { warehouseId: true } } } },
        entries: { select: { fieldWork: { select: { fieldSeason: { select: { id: true, num: true, field: { select: { num: true, name: true } } } } } } } }
      }
    }),
    tx.grainLoad.findFirst({
      where: { terminal: { in: [...new Set(loads.map((l) => l.terminal))] } }, orderBy: { createdAt: 'desc' },
      select: { weighing: { select: { warehouseId: true } }, stockDocument: { select: { toWarehouseId: true } } }
    })
  ]);
  const options = lots.map((l) => {
    const fields = new Map<number, string>();
    for (const e of l.entries) {
      const s = e.fieldWork.fieldSeason;
      fields.set(s.id, `${s.num ?? s.field.num} ${s.field.name}`.trim());
    }
    const option: GrainLoadLotOption = {
      id: l.id, name: l.name, year: l.season.year, closed: l.status === 'CLOSED', storeIds: l.article.stock.map((s) => s.warehouseId),
      fields: [...fields].map(([fieldSeasonId, label]) => ({ fieldSeasonId, label })).sort((a, b) => a.label.localeCompare(b.label, 'et', { numeric: true }))
    };
    return { option, names: [lotGrain(l), ...lotCropNames(l, crops)] };
  });
  return {
    imported: known.map((k) => k.waybillNo),
    warehouseId: lastLoad?.weighing?.warehouseId ?? lastLoad?.stockDocument?.toWarehouseId ?? null,
    lots: Object.fromEntries(loads.map((l) => [
      l.waybillNo,
      options.filter((o) => o.names.some((n) => matchesGoods(l.goods, n)) && [yearOf(l.date), yearOf(l.date) - 1].includes(o.option.year)).map((o) => o.option)
    ]))
  };
}

async function assertStore(tx: TxClient, fromId: string | null, toId: string): Promise<string> {
  if (!fromId) throw new HarvestLotError('vali salv, kust koorem viidi');
  if (fromId === toId) throw new HarvestLotError('salv ja Kevili ladu ei saa olla sama');
  await assertWeighingWarehouse(tx, fromId);
  return fromId;
}

/** Impordib koormad; juba imporditud saatelehed jäävad vahele. Mis tahes viga lükkab tagasi kogu impordi. */
export async function importGrainLoads(tx: TxClient, warehouseId: string, rows: GrainLoadImportRow[]): Promise<GrainLoadImportResult> {
  await assertWeighingWarehouse(tx, warehouseId);
  if (new Set(rows.map((r) => r.waybillNo)).size !== rows.length) throw new HarvestLotError('Sama saateleht on failis mitu korda');
  const known = new Set((await tx.grainLoad.findMany({ where: { waybillNo: { in: rows.map((r) => r.waybillNo) } }, select: { waybillNo: true } })).map((k) => k.waybillNo));
  const fresh = rows.filter((r) => !known.has(r.waybillNo));
  const crops = await tx.crop.findMany({ select: { name: true, harvestGrain: true } });
  const lots = new Map((await tx.harvestLot.findMany({
    where: { id: { in: [...new Set(fresh.map((r) => r.lotId))] } },
    select: { id: true, name: true, grainName: true, articleId: true, warehouseId: true, season: { select: { year: true } }, crop: { select: { name: true } }, article: { select: { name: true, unit: true } } }
  })).map((l) => [l.id, l]));

  const loadData = (r: GrainLoadImportRow) => ({
    waybillNo: r.waybillNo, date: day(r.date), terminal: r.terminal, vehicleNo: r.vehicleNo, goods: r.goods, goodsDetail: r.goodsDetail,
    grossTonnes: r.grossTonnes, tareTonnes: r.tareTonnes, wetTonnes: r.wetTonnes, netTonnes: r.netTonnes, moisturePct: r.moisturePct, quality: r.quality
  });
  /** Vea ette saatelehe number, et kasutaja teaks, millist rida parandada */
  const row = async (r: GrainLoadImportRow, fn: (lot: NonNullable<ReturnType<typeof lots.get>>) => Promise<void>) => {
    try {
      const lot = lots.get(r.lotId);
      if (!lot) throw new HarvestLotError('vali saagipartii');
      if (![lotGrain(lot), ...lotCropNames(lot, crops)].some((n) => matchesGoods(r.goods, n))) throw new HarvestLotError(`partii „${lot.name}“ vili ei sobi kaubaga ${r.goods}`);
      const years = r.source === 'STORE' ? [yearOf(r.date), yearOf(r.date) - 1] : [yearOf(r.date)];
      if (!years.includes(lot.season.year)) throw new HarvestLotError(`partii „${lot.name}“ on teise aasta oma`);
      await fn(lot);
    } catch (err) {
      if (err instanceof HarvestLotError || err instanceof StockValidationError) {
        throw Object.assign(new HarvestLotError(`Saateleht ${r.waybillNo}: ${err.message}`), { http: (err as HarvestLotError).http });
      }
      throw err;
    }
  };

  // Enne kaalumised (tonnid arvele), siis ülekanded
  const field = fresh.filter((r) => r.source === 'FIELD');
  const store = fresh.filter((r) => r.source === 'STORE');
  const touched = new Set<string>();
  for (const r of field) {
    await row(r, async (lot) => {
      if (!touched.has(lot.id)) await openLotForWeighing(tx, lot.id);
      touched.add(lot.id);
      const w = await insertWeighing(tx, lot, { date: day(r.date), tonnes: r.netTonnes, notes: null, warehouseId, fields: r.fields });
      await tx.grainLoad.create({ data: { ...loadData(r), weighingId: w.id } });
    });
  }
  for (const id of touched) await recomputeWeighedFields(tx, id);
  await recomputeArticleStock(tx, [...new Set([...touched].map((id) => lots.get(id)!.articleId))]);

  for (const r of store) {
    await row(r, async (lot) => {
      const fromId = await assertStore(tx, r.fromWarehouseId, warehouseId);
      const quantity = convertQty(r.netTonnes, 't', lot.article.unit);
      if (quantity === null) throw new HarvestLotError(`artikli „${lot.article.name}“ ühikut (${lot.article.unit}) ei saa tonnidest arvutada`);
      const documentId = await saveStockDocument(tx, null, {
        kind: 'TRANSFER', date: day(r.date), warehouseId: fromId, toWarehouseId: warehouseId, supplierId: null, documentNo: r.waybillNo,
        writeOffReason: null, notes: null, lines: [{ articleId: lot.articleId, quantity, amount: null }]
      });
      await tx.grainLoad.create({ data: { ...loadData(r), stockDocumentId: documentId } });
    });
  }
  return { weighings: field.length, transfers: store.length, skipped: rows.length - fresh.length };
}

/**
 * Kevili koorma kaalumine → salvest viidud koorem: koorem oli tegelikult varasema saagi vili (nt eelmise aasta salvest),
 * mitte selle partii saak. Kaalumine kustutatakse ja asemele tuleb laoülekanne salvest Kevili lattu (saaki ei suurenda).
 */
export async function moveLoadToStore(tx: TxClient, lotId: string, weighingId: string, fromWarehouseId: string | null): Promise<void> {
  const lot = await openLotForWeighing(tx, lotId);
  const w = await tx.harvestLotWeighing.findFirst({
    where: { id: weighingId, lotId },
    select: { id: true, date: true, warehouseId: true, load: { select: { id: true, waybillNo: true, netTonnes: true } } }
  });
  if (!w) throw Object.assign(new HarvestLotError('Kaalumist ei leitud'), { http: 404 });
  if (!w.load) throw new HarvestLotError('Salvest viiduks saab märkida ainult Kevili koorma');
  const toId = w.warehouseId ?? lot.warehouseId;
  const fromId = await assertStore(tx, fromWarehouseId, toId);
  const article = await tx.article.findUniqueOrThrow({ where: { id: lot.articleId }, select: { name: true, unit: true } });
  const quantity = convertQty(w.load.netTonnes, 't', article.unit);
  if (quantity === null) throw new HarvestLotError(`artikli „${article.name}“ ühikut (${article.unit}) ei saa tonnidest arvutada`);
  // Koorem kustuks koos kaalumisega (cascade): enne lahti siduda
  await tx.grainLoad.update({ where: { id: w.load.id }, data: { weighingId: null } });
  await tx.harvestLotWeighing.delete({ where: { id: w.id } });
  try {
    const documentId = await saveStockDocument(tx, null, {
      kind: 'TRANSFER', date: w.date, warehouseId: fromId, toWarehouseId: toId, supplierId: null, documentNo: w.load.waybillNo,
      writeOffReason: null, notes: null, lines: [{ articleId: lot.articleId, quantity, amount: null }]
    });
    await tx.grainLoad.update({ where: { id: w.load.id }, data: { stockDocumentId: documentId } });
  } catch (err) {
    if (err instanceof StockValidationError) throw new HarvestLotError(err.message);
    throw err;
  }
  await recomputeWeighedFields(tx, lotId);
  await recomputeArticleStock(tx, [lot.articleId]);
}
