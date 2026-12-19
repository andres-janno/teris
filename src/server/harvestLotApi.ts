// src/server/harvestLotApi.ts — saagipartiid (HTTP): loend, detail, partii loomine/muutmine/kustutamine, sulgemine,
// kaalumised ja kuivatuskulud. Reeglid: harvestLots.ts, src/services/harvestLotRules.ts.
// Ainult finantsjuhile ja adminile (sh raha).
import type { IncomingMessage, ServerResponse } from 'http';
import { prisma, tenantTransaction } from './db.ts';
import { json, parseBody } from './http.ts';
import { sessionUserOf } from './authGate.ts';
import { HarvestLotError, lotCropNames, lotGrain } from './harvestLots.ts';
import { saveLot, setLotExternal, deleteLot, setLotStatus, addWeighing, setWeighingFields, updateWeighing, deleteWeighing, addCost, deleteCost, type WeighingFieldInput } from './harvestLotOps.ts';
import { lotOverview, setFieldWeighed } from './harvestYield.ts';
import { importGrainLoads, moveLoadToStore, parseLoad, previewGrainLoads, MAX_LOADS } from './grainLoads.ts';

const FINANCE_FORBIDDEN = 'Saagipartiid on nähtavad ainult finantsjuhile ja adminile';
const canSeeFinance = (req: IncomingMessage) => {
  const u = sessionUserOf(req) as { isAdmin?: boolean; isFinanceManager?: boolean } | null;
  return u?.isAdmin === true || u?.isFinanceManager === true;
};
const text = (v: unknown, max = 500): string | null => {
  const s = String(v ?? '').trim().slice(0, max);
  return s || null;
};
const isoDate = (d: Date | null | undefined) => (d ? d.toISOString().split('T')[0] : null);
const dateOnly = (v: unknown): Date | null => {
  const m = /^(\d{4}-\d{2}-\d{2})$/.exec(String(v ?? ''));
  if (!m) return null;
  const d = new Date(`${m[1]}T00:00:00Z`);
  // Võimatu kuupäev (nt 2026-02-31) veereb teise kuusse — ringi kontroll
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === m[1] ? d : null;
};
const money = (d: unknown) => (d === null || d === undefined ? null : Number(d));
const round2 = (n: number) => Math.round(n * 100) / 100;
const round6 = (n: number) => Math.round(n * 1e6) / 1e6;
const num = (v: unknown): number | null => {
  if (v === null || v === undefined || v === '') return null;
  const n = typeof v === 'number' ? v : Number(String(v).replace(',', '.'));
  return Number.isFinite(n) ? n : null;
};

/** Kaalumise põllud päringust; vigane rida → null. */
export function parseWeighingFields(v: unknown): WeighingFieldInput[] | null {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v)) return null;
  const out: WeighingFieldInput[] = [];
  for (const f of v) {
    const fieldSeasonId = Number(f?.fieldSeasonId);
    if (!Number.isInteger(fieldSeasonId) || fieldSeasonId <= 0) return null;
    const bunkers = num(f?.bunkers);
    out.push({ fieldSeasonId, bunkers: bunkers && bunkers > 0 ? bunkers : null });
  }
  return out;
}

const WEIGHING_INCLUDE = {
  warehouse: { select: { name: true } },
  load: true,
  fields: { select: { fieldSeasonId: true, bunkers: true, fieldSeason: { select: { num: true, field: { select: { num: true, name: true } } } } } }
};
const weighingDto = (w: any, lot: { warehouseId: string; warehouseName: string }) => ({
  id: w.id, date: isoDate(w.date), tonnes: w.tonnes, notes: w.notes,
  warehouseId: w.warehouseId ?? lot.warehouseId, warehouseName: w.warehouse?.name ?? lot.warehouseName,
  fields: w.fields.map((f: any) => ({ fieldSeasonId: f.fieldSeasonId, fieldName: `${f.fieldSeason.num ?? f.fieldSeason.field.num} ${f.fieldSeason.field.name}`.trim(), bunkers: f.bunkers })),
  load: w.load ? {
    waybillNo: w.load.waybillNo, vehicleNo: w.load.vehicleNo, goodsDetail: w.load.goodsDetail ?? w.load.goods,
    wetTonnes: w.load.wetTonnes, moisturePct: w.load.moisturePct, quality: w.load.quality ?? {}
  } : null
});

const LOADS_BODY_BYTES = 4 * 1024 * 1024; // 2000 koormat kvaliteedinäitajatega

const SUMMARY_INCLUDE = {
  season: { select: { year: true } },
  crop: { select: { name: true } },
  article: { select: { name: true } },
  warehouse: { select: { name: true } },
  weighings: { select: { tonnes: true } },
  entries: { select: { harvestBunkers: true, harvestTonnesManual: true } }
};

type CropGrain = { name: string; harvestGrain: string | null };
const loadCropGrains = (db: any): Promise<CropGrain[]> => db.crop.findMany({ select: { name: true, harvestGrain: true } });

function summaryDto(l: any, crops: CropGrain[]) {
  const cropNames = lotCropNames(l, crops);
  return {
    id: l.id, name: l.name, seasonYear: l.season.year, cropId: l.cropId, cropName: cropNames.join(', '), cropNames, grainName: lotGrain(l),
    articleId: l.articleId, articleName: l.article.name, warehouseId: l.warehouseId, warehouseName: l.warehouse.name,
    status: l.status,
    bunkerTonnes: l.bunkerTonnes,
    bunkers: l.entries.filter((e: any) => !e.harvestTonnesManual).reduce((s: number, e: any) => s + (e.harvestBunkers ?? 0), 0),
    weighedTonnes: round6(l.weighings.reduce((s: number, w: any) => s + w.tonnes, 0)),
    entryCount: l.entries.length,
    closedAt: l.closedAt ? l.closedAt.toISOString() : null
  };
}

async function loadSummary(tx: any, id: string) {
  const l = await tx.harvestLot.findUnique({ where: { id }, include: SUMMARY_INCLUDE });
  return l ? summaryDto(l, await loadCropGrains(tx)) : null;
}

export async function handleHarvestLots(req: IncomingMessage, res: ServerResponse, pathname: string, method: string, url: URL): Promise<boolean> {
  if (pathname !== '/api/harvest-lots' && !pathname.startsWith('/api/harvest-lots/')) return false;

  const finance = canSeeFinance(req);
  if (!finance) {
    json(res, { error: FINANCE_FORBIDDEN }, 403);
    return true;
  }
  let parts: string[];
  try {
    parts = pathname.split('/').slice(3).map(decodeURIComponent); // [id, 'weighings', wid] jne
  } catch {
    json(res, { error: 'Vigane aadress' }, 400);
    return true;
  }
  const [id, sub, subId] = parts;
  const fail = (error: string, status = 400) => { json(res, { error }, status); return true; };

  try {
    // --- Kevili koormate import ---
    if (id === 'loads' && (!sub || sub === 'preview') && !subId && method === 'POST') {
      const b = await parseBody(req, LOADS_BODY_BYTES);
      if (!Array.isArray(b?.rows) || !b.rows.length) return fail('Koormaid pole');
      if (b.rows.length > MAX_LOADS) return fail(`Korraga saab importida kuni ${MAX_LOADS} koormat`);
      const loads = b.rows.map(parseLoad);
      if (sub === 'preview') {
        json(res, await tenantTransaction((tx) => previewGrainLoads(tx, loads)));
        return true;
      }
      const warehouseId = text(b?.warehouseId, 64);
      if (!warehouseId) return fail('Vali Kevili ladu');
      const rows = b.rows.map((r: any, i: number) => {
        const fields = r?.source === 'STORE' ? [] : parseWeighingFields(r?.fields);
        if (!fields || (r?.source !== 'FIELD' && r?.source !== 'STORE')) throw new HarvestLotError(`Saateleht ${loads[i].waybillNo}: vigane põld või päritolu`);
        return { ...loads[i], source: r.source, lotId: text(r.lotId, 64) ?? '', fromWarehouseId: text(r.fromWarehouseId, 64), fields };
      });
      json(res, await tenantTransaction((tx) => importGrainLoads(tx, warehouseId, rows), { timeout: 120000 }));
      return true;
    }

    // --- Loend ---
    if (!id && method === 'GET') {
      const yearRaw = url.searchParams.get('year');
      const year = yearRaw ? Number(yearRaw) : null;
      if (year !== null && !Number.isInteger(year)) return fail('Vigane hooaeg');
      const rows = await prisma.harvestLot.findMany({
        where: year ? { season: { year } } : {},
        orderBy: [{ status: 'asc' }, { createdAt: 'desc' }],
        include: SUMMARY_INCLUDE
      });
      const crops = await loadCropGrains(prisma);
      json(res, rows.map((r) => summaryDto(r, crops)));
      return true;
    }

    // --- Loomine / muutmine ---
    if (!id && method === 'POST') {
      const b = await parseBody(req);
      const editId = text(b?.id, 64);
      const name = text(b?.name, 120);
      if (!name) return fail('Partii nimi on kohustuslik');
      const saved = await tenantTransaction(async (tx) => {
        const lotId = await saveLot(tx, editId, { name, notes: text(b?.notes, 1000), warehouseId: text(b?.warehouseId, 64), year: num(b?.year), cropId: text(b?.cropId, 64) });
        return loadSummary(tx, lotId);
      });
      json(res, saved);
      return true;
    }

    // --- Detail ---
    if (id && !sub && method === 'GET') {
      const l = await prisma.harvestLot.findUnique({
        where: { id },
        include: {
          ...SUMMARY_INCLUDE,
          entries: {
            orderBy: { date: 'asc' },
            select: {
              id: true, date: true, harvestBunkers: true, harvestTonnesManual: true, financeStatus: true,
              fieldWork: { select: { fieldSeason: { select: { field: { select: { name: true } } } } } },
              lines: { where: { kind: 'HARVEST' }, select: { quantity: true } }
            }
          },
          weighings: { orderBy: [{ date: 'asc' }, { createdAt: 'asc' }], include: WEIGHING_INCLUDE },
          costs: { orderBy: { date: 'asc' }, include: { article: { select: { name: true, unit: true, category: { select: { group: true } } } } } }
        }
      });
      if (!l) return fail('Saagipartiid ei leitud', 404);
      const overview = await tenantTransaction((tx) => lotOverview(tx, id));
      json(res, {
        ...summaryDto({ ...l, entries: l.entries.map((e) => ({ harvestBunkers: e.harvestBunkers, harvestTonnesManual: e.harvestTonnesManual })) }, await loadCropGrains(prisma)),
        notes: l.notes,
        entries: l.entries.map((e) => ({
          id: e.id, date: isoDate(e.date), fieldName: e.fieldWork.fieldSeason.field.name, bunkers: e.harvestBunkers,
          manual: e.harvestTonnesManual, tonnes: e.lines[0]?.quantity ?? 0, financeStatus: e.financeStatus
        })),
        ...overview,
        weighings: l.weighings.map((w) => weighingDto(w, { warehouseId: l.warehouseId, warehouseName: l.warehouse.name })),
        costs: l.costs.map((c) => {
          const unitPrice = money(c.unitPrice);
          return {
            id: c.id, date: isoDate(c.date), articleId: c.articleId, articleName: c.article.name, unit: c.article.unit,
            isService: c.article.category.group === 'SERVICE', quantity: c.quantity, notes: c.notes,
            unitPrice, total: unitPrice === null ? null : round2(c.quantity * unitPrice)
          };
        })
      });
      return true;
    }

    // --- Kustutamine ---
    if (id && !sub && method === 'DELETE') {
      await tenantTransaction((tx) => deleteLot(tx, id));
      json(res, { success: true, id });
      return true;
    }

    // --- Sulge / ava ---
    if (id && (sub === 'close' || sub === 'reopen') && !subId && method === 'POST') {
      const out = await tenantTransaction(async (tx) => {
        await setLotStatus(tx, id, sub);
        return loadSummary(tx, id);
      });
      json(res, out);
      return true;
    }

    // --- Kaalumised ---
    if (id && sub === 'weighings' && !subId && method === 'POST') {
      const b = await parseBody(req);
      const tonnes = num(b?.tonnes);
      if (tonnes === null || !(tonnes > 0)) return fail('Kaal peab olema suurem kui 0');
      const date = dateOnly(b?.date);
      if (!date) return fail('Kuupäev on kohustuslik');
      const fields = parseWeighingFields(b?.fields);
      if (!fields) return fail('Vigane põld');
      const w = await tenantTransaction((tx) => addWeighing(tx, id, { date, tonnes, notes: text(b?.notes, 1000), warehouseId: text(b?.warehouseId, 64), fields }));
      json(res, { id: w.id, date: isoDate(w.date), tonnes: w.tonnes, notes: w.notes });
      return true;
    }
    if (id && sub === 'weighings' && subId && !parts[3] && method === 'PUT') {
      const b = await parseBody(req);
      const tonnes = num(b?.tonnes);
      if (tonnes === null || !(tonnes > 0)) return fail('Kaal peab olema suurem kui 0');
      const date = dateOnly(b?.date);
      if (!date) return fail('Kuupäev on kohustuslik');
      const fields = parseWeighingFields(b?.fields);
      if (!fields) return fail('Vigane põld');
      await tenantTransaction((tx) => updateWeighing(tx, id, subId, { date, tonnes, notes: text(b?.notes, 1000), warehouseId: text(b?.warehouseId, 64), fields }));
      json(res, { success: true, id: subId });
      return true;
    }
    if (id && sub === 'weighings' && subId && parts[3] === 'fields' && method === 'PUT') {
      const fields = parseWeighingFields((await parseBody(req))?.fields);
      if (!fields) return fail('Vigane põld');
      await tenantTransaction((tx) => setWeighingFields(tx, id, subId, fields));
      json(res, { success: true, id: subId });
      return true;
    }

    // --- „Põld kaalutud“ ---
    if (id && sub === 'fields' && subId && parts[3] === 'weighed' && (method === 'POST' || method === 'DELETE')) {
      const fieldSeasonId = Number(subId);
      if (!Number.isInteger(fieldSeasonId) || fieldSeasonId <= 0) return fail('Vigane põld');
      await tenantTransaction((tx) => setFieldWeighed(tx, id, fieldSeasonId, method === 'POST'));
      json(res, { success: true });
      return true;
    }
    if (id && sub === 'weighings' && subId && parts[3] === 'to-store' && method === 'POST') {
      const b = await parseBody(req);
      await tenantTransaction((tx) => moveLoadToStore(tx, id, subId, text(b?.fromWarehouseId, 64)));
      json(res, { success: true });
      return true;
    }
    if (id && sub === 'external' && !subId && method === 'PUT') {
      const b = await parseBody(req);
      await tenantTransaction((tx) => setLotExternal(tx, id, { bunkers: num(b?.bunkers), areaHa: num(b?.areaHa), notes: text(b?.notes, 500) }));
      json(res, { success: true });
      return true;
    }
    if (id && sub === 'weighings' && subId && !parts[3] && method === 'DELETE') {
      await tenantTransaction((tx) => deleteWeighing(tx, id, subId));
      json(res, { success: true, id: subId });
      return true;
    }

    // --- Kuivatuskulud ---
    if (id && sub === 'costs' && !subId && method === 'POST') {
      const b = await parseBody(req);
      const quantity = num(b?.quantity);
      if (quantity === null || !(quantity > 0)) return fail('Kogus peab olema suurem kui 0');
      const date = dateOnly(b?.date);
      if (!date) return fail('Kuupäev on kohustuslik');
      const c = await tenantTransaction((tx) => addCost(tx, id, { date, articleId: text(b?.articleId, 64), quantity, notes: text(b?.notes, 1000) }));
      const up = money(c.fresh.unitPrice);
      json(res, {
        id: c.fresh.id, date: isoDate(c.fresh.date), articleId: c.article.id, articleName: c.article.name, unit: c.article.unit,
        isService: c.isService, quantity: c.fresh.quantity, notes: c.fresh.notes, unitPrice: up, total: up === null ? null : round2(c.fresh.quantity * up)
      });
      return true;
    }
    if (id && sub === 'costs' && subId && method === 'DELETE') {
      await tenantTransaction((tx) => deleteCost(tx, id, subId));
      json(res, { success: true, id: subId });
      return true;
    }
  } catch (err: any) {
    if (err instanceof HarvestLotError) return fail(err.message, err.http ?? 400);
    if (err?.code === 'P2002' && id === 'loads') return fail('Mõni saateleht imporditi vahepeal juba ära — vali fail uuesti', 409);
    if (err?.code === 'P2002') return fail('Sama nimega partii on juba olemas', 409);
    throw err;
  }
  json(res, { error: 'Tundmatu saagipartii päring' }, 404);
  return true;
}
