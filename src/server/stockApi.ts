// src/server/stockApi.ts — laod, laokanded, laoseis ja laokaart (HTTP). Reeglid: stockRules.ts, stock.ts.
// Laoseisu kogust näevad kõik; raha ning ladude ja laokannete muutmine ainult finantsjuhile ja adminile.
import type { IncomingMessage, ServerResponse } from 'http';
import { prisma, tenantTransaction, type TxClient } from './db.ts';
import { json, parseBody } from './http.ts';
import { sessionUserOf } from './authGate.ts';
import { parseStockDocument, stockRequiresFinance, stockCardFinanceFields } from './stockRules.ts';
import { getDefaultWarehouseId, inventoryNotice, loadMovements, saveStockDocument, deleteStockDocument, saveWarehouse, recomputeArticleStock, StockValidationError } from './stock.ts';
import { salesInvoiceLockMessage } from './salesInvoices.ts';
import { fifoReplay, movementCost, sortMovements, stockAtDate } from './stockFifo.ts';
import { workTypeDisplayName } from '../services/workTypeName.ts';
import { convertQty } from '../services/units.ts';
import { plannedRemaining } from './articleUsage.ts';
import { warehouseDeleteBlock } from '../services/deleteGuards.ts';

const FINANCE_FORBIDDEN = 'Laokanded ja laoväärtus on nähtavad ainult finantsjuhile ja adminile';
const canSeeFinance = (req: IncomingMessage) => {
  const u = sessionUserOf(req) as { isAdmin?: boolean; isFinanceManager?: boolean } | null;
  return u?.isAdmin === true || u?.isFinanceManager === true;
};
const text = (v: unknown, max = 500): string | null => {
  const s = String(v ?? '').trim().slice(0, max);
  return s || null;
};
const isoDate = (d: Date | null | undefined) => (d ? d.toISOString().split('T')[0] : null);
const dateOnly = (v: string | null) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? new Date(`${v}T00:00:00Z`) : null);
const money = (d: unknown) => (d === null || d === undefined ? null : Number(d));

const DOC_INCLUDE = {
  warehouse: { select: { name: true } },
  toWarehouse: { select: { name: true } },
  supplier: { select: { name: true } },
  salesInvoice: { select: { id: true, invoiceNo: true } },
  lines: { orderBy: { sortOrder: 'asc' as const }, include: { article: { select: { name: true, unit: true } } } }
};

function documentDto(d: any) {
  const lines = d.lines.map((l: any) => ({
    id: l.id, articleId: l.articleId, articleName: l.article.name, unit: l.article.unit,
    quantity: l.quantity, amount: money(l.amount), fifoCost: money(l.fifoCost), shortageQty: l.shortageQty,
    countedQty: l.countedQty, diffQty: l.diffQty
  }));
  // Inventuuri summa = ülejäägi väärtus − puudujäägi maksumus
  const value = (l: any) => (d.kind === 'RECEIPT' ? l.amount : d.kind === 'INVENTORY' ? (l.amount ?? 0) - (l.fifoCost ?? 0) : l.fifoCost);
  const total = lines.reduce((s: number, l: any) => s + (value(l) ?? 0), 0);
  const unpricedInventory = (l: any) => ((l.diffQty ?? 0) > 0 ? l.amount === null : (l.diffQty ?? 0) < 0 ? l.fifoCost === null : false);
  return {
    id: d.id, kind: d.kind, date: isoDate(d.date),
    warehouseId: d.warehouseId, warehouseName: d.warehouse.name,
    toWarehouseId: d.toWarehouseId, toWarehouseName: d.toWarehouse?.name ?? null,
    supplierId: d.supplierId, supplierName: d.supplier?.name ?? null,
    documentNo: d.documentNo, writeOffReason: d.writeOffReason, notes: d.notes,
    salesInvoiceId: d.salesInvoice?.id ?? null, salesInvoiceNo: d.salesInvoice?.invoiceNo ?? null,
    total: Math.round(total * 100) / 100,
    hasUnpriced: d.kind === 'INVENTORY' ? lines.some(unpricedInventory) : d.kind !== 'RECEIPT' && lines.some((l: any) => l.fifoCost === null),
    hasShortage: d.kind === 'TRANSFER' && lines.some((l: any) => (l.shortageQty ?? 0) > 0),
    lines
  };
}

/** Artikli lõpetamata tööde allesjäänud plaanitud kulu laokaardi jaoks (uuemad eespool). */
async function loadPlannedUse(tx: TxClient, articleId: string, stockUnit: string) {
  const lines = await tx.fieldWorkLine.findMany({
    where: { kind: 'MATERIAL', articleId, fieldWork: { status: { not: 'DONE' } } },
    select: {
      id: true, ratePerHa: true, unit: true,
      fieldWork: {
        select: {
          id: true, status: true, plannedDateFrom: true, plannedText: true, plannedAreaHa: true,
          workType: { select: { name: true, shortName: true } },
          fieldSeason: { select: { year: true, areaHa: true, field: { select: { num: true, name: true } } } },
          entries: { select: { lines: { where: { articleId, kind: 'MATERIAL' }, select: { quantity: true, unit: true } } } }
        }
      }
    }
  });
  const out = lines.flatMap((l) => {
    const w = l.fieldWork;
    const areaHa = w.plannedAreaHa ?? w.fieldSeason.areaHa;
    const use = plannedRemaining({
      status: w.status, ratePerHa: l.ratePerHa, unit: l.unit, areaHa,
      usedOnWork: w.entries.flatMap((e) => e.lines)
    }, stockUnit, convertQty);
    if (!use) return [];
    return [{
      ref: `plan:${l.id}`, fieldWorkId: w.id, status: w.status, year: w.fieldSeason.year,
      date: isoDate(w.plannedDateFrom), plannedText: w.plannedText,
      fieldName: `${w.fieldSeason.field.num} ${w.fieldSeason.field.name}`.trim(), workTypeName: workTypeDisplayName(w.workType),
      areaHa, ratePerHa: l.ratePerHa, planUnit: l.unit, planQty: use.planQty, quantity: use.quantity
    }];
  });
  // Uuemad eespool nagu liikumistel; kuupäevata plaan aasta järgi (aasta lõpus)
  const key = (r: { date: string | null; year: number }) => r.date ?? `${r.year}-12-31`;
  return out.sort((a, b) => key(b).localeCompare(key(a)));
}

export async function handleStock(req: IncomingMessage, res: ServerResponse, pathname: string, method: string, url: URL): Promise<boolean> {
  if (!pathname.startsWith('/api/warehouses') && !pathname.startsWith('/api/stock/')) return false;
  const finance = canSeeFinance(req);
  const idOf = (prefix: string) => decodeURIComponent(pathname.slice(prefix.length));
  if (!finance && stockRequiresFinance(pathname, method)) {
    json(res, { error: FINANCE_FORBIDDEN }, 403);
    return true;
  }

  // --- Laod ---
  if (pathname === '/api/warehouses' && method === 'GET') {
    await tenantTransaction((tx) => getDefaultWarehouseId(tx));
    const rows = await prisma.warehouse.findMany({ orderBy: [{ isDefault: 'desc' }, { name: 'asc' }], include: { poi: { select: { name: true } } } });
    json(res, rows.map((w) => ({ id: w.id, name: w.name, isDefault: w.isDefault, isActive: w.isActive, fieldId: w.fieldId, poiId: w.poiId, poiName: w.poi?.name ?? null, notes: w.notes })));
    return true;
  }
  if (pathname === '/api/warehouses' && method === 'POST') {
    const b = await parseBody(req);
    const id = text(b?.id, 64);
    const name = text(b?.name, 120);
    if (!name) {
      json(res, { error: 'Lao nimi on kohustuslik' }, 400);
      return true;
    }
    try {
      const saved = await tenantTransaction((tx) => saveWarehouse(tx, id, {
        name, isDefault: b?.isDefault === true, isActive: b?.isActive !== false, poiId: text(b?.poiId, 64), notes: text(b?.notes, 1000)
      }));
      json(res, saved);
    } catch (err: any) {
      if (err instanceof StockValidationError) json(res, { error: err.message }, 400);
      else if (err?.code === 'P2002') json(res, { error: 'Sama nime või huvipunktiga ladu on juba olemas' }, 409);
      else throw err;
    }
    return true;
  }
  if (pathname.startsWith('/api/warehouses/') && method === 'DELETE') {
    const id = idOf('/api/warehouses/');
    const w = await prisma.warehouse.findUnique({ where: { id } });
    if (!w) {
      json(res, { error: 'Ladu ei leitud' }, 404);
      return true;
    }
    const [docs, entries, lots, invoices] = await Promise.all([
      prisma.stockDocument.count({ where: { OR: [{ warehouseId: id }, { toWarehouseId: id }] } }),
      prisma.workEntry.count({ where: { OR: [{ warehouseId: id }, { lines: { some: { warehouseId: id } } }] } }),
      prisma.harvestLot.count({ where: { OR: [{ warehouseId: id }, { weighings: { some: { warehouseId: id } } }] } }),
      prisma.salesInvoice.count({ where: { OR: [{ warehouseId: id }, { lines: { some: { warehouseId: id } } }] } })
    ]);
    if (w.fieldId) {
      json(res, { error: 'Põllu ladu tekib koristusest ja seda ei kustutata. Märgi see vajadusel mitteaktiivseks.' }, 409);
      return true;
    }
    const block = warehouseDeleteBlock(w.isDefault, { docs, entries, lots, invoices });
    if (block) {
      json(res, { error: block }, 409);
      return true;
    }
    // Kütus kirjutatakse maha artikli vaikimisi laost: pärast kustutamist arvuta need artiklid ümber
    await tenantTransaction(async (tx) => {
      const articles = await tx.article.findMany({ where: { defaultWarehouseId: id }, select: { id: true } });
      await tx.warehouse.delete({ where: { id } });
      await recomputeArticleStock(tx, articles.map((a) => a.id));
    });
    json(res, { success: true, id });
    return true;
  }

  // --- Laoseis (kogus) kõigile ---
  if (pathname === '/api/stock/levels' && method === 'GET') {
    const warehouseId = text(url.searchParams.get('warehouseId'), 64);
    const rows = await prisma.articleStock.findMany({ where: warehouseId ? { warehouseId } : {}, select: { articleId: true, qty: true } });
    const sum = new Map<string, number>();
    for (const r of rows) sum.set(r.articleId, Math.round(((sum.get(r.articleId) ?? 0) + r.qty) * 1e6) / 1e6);
    json(res, [...sum].map(([articleId, qty]) => ({ articleId, qty })));
    return true;
  }

  // --- Inventuuri eelvaade (finants): lao kaubad arvestusliku seisuga kuupäeva lõpus ---
  if (pathname === '/api/stock/inventory-preview' && method === 'GET') {
    const warehouseId = text(url.searchParams.get('warehouseId'), 64);
    const date = text(url.searchParams.get('date'), 10);
    const documentId = text(url.searchParams.get('documentId'), 64);
    if (!warehouseId || !date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      json(res, { error: 'Vali ladu ja kuupäev' }, 400);
      return true;
    }
    const rows = await tenantTransaction(async (tx) => {
      const goods = await tx.article.findMany({ where: { category: { group: { not: 'SERVICE' } } }, select: { id: true, name: true, unit: true } });
      // Muudetava inventuuri enda read ei loe arvestuslikku seisu; selle artiklid on alati nimekirjas
      const own = documentId ? await tx.stockDocumentLine.findMany({ where: { documentId }, select: { id: true, articleId: true } }) : [];
      const exclude = new Set(own.map((l) => `doc:${l.id}`));
      const ownArticles = new Set(own.map((l) => l.articleId));
      const byId = new Map(goods.map((a) => [a.id, a]));
      const out: { articleId: string; articleName: string; unit: string; bookQty: number; unitPrice: number | null }[] = [];
      for (const mm of await loadMovements(tx, goods.map((a) => a.id))) {
        const s = stockAtDate(mm.movements, warehouseId, date, exclude);
        if (!s.touched && s.qty === 0 && !ownArticles.has(mm.articleId)) continue;
        const a = byId.get(mm.articleId)!;
        out.push({ articleId: a.id, articleName: a.name, unit: a.unit, bookQty: s.qty, unitPrice: s.surplusUnitCost });
      }
      return out.sort((x, y) => x.articleName.localeCompare(y.articleName, 'et'));
    }, { timeout: 60000 });
    json(res, rows);
    return true;
  }

  // --- Laokaart ---
  const mv = /^\/api\/stock\/articles\/([^/]+)\/movements$/.exec(pathname);
  if (mv && method === 'GET') {
    const articleId = decodeURIComponent(mv[1]);
    const warehouseId = text(url.searchParams.get('warehouseId'), 64);
    const result = await tenantTransaction(async (tx) => {
      const [mm] = await loadMovements(tx, [articleId]);
      if (!mm) return null;
      const { outs, counts } = fifoReplay(mm.movements);
      const docIds = mm.docLines.map((l) => l.id);
      const entryIds = [...mm.entryLines.map((l) => l.id), ...mm.issueEntryLineIds];
      const weighIds = mm.movements.filter((m) => m.ref.startsWith('weigh:')).map((m) => m.ref.slice(6));
      const lotCostIds = mm.lotCostLines.map((l) => l.id);
      const refIds = (type: string) => mm.movements.filter((m) => m.ref.startsWith(`${type}:`)).map((m) => m.ref.split(':')[1]);
      // Punkrid: koristus põllu lattu ja partii sulgemine
      const [harvestRows, closedLots] = await Promise.all([
        tx.workEntry.findMany({
          where: { id: { in: refIds('harvest') } },
          select: { id: true, areaHa: true, harvestLot: { select: { id: true, name: true, status: true } }, fieldWork: { select: { fieldSeason: { select: { field: { select: { num: true, name: true } } } } } } }
        }),
        tx.harvestLot.findMany({ where: { id: { in: refIds('lotclose') } }, select: { id: true, name: true } })
      ]);
      const harvestById = new Map(harvestRows.map((e) => [e.id, e]));
      const closedLotById = new Map(closedLots.map((l) => [l.id, l]));
      const [docLines, entryLines, whs, weighRows, lotCostRows] = await Promise.all([
        tx.stockDocumentLine.findMany({ where: { id: { in: docIds } }, include: { document: { include: { supplier: { select: { name: true } } } } } }),
        tx.workEntryLine.findMany({
          where: { id: { in: entryIds } },
          include: { entry: { select: { id: true, date: true, areaHa: true, warehouseId: true, fieldWork: { select: { workType: { select: { name: true, shortName: true } }, fieldSeason: { select: { field: { select: { num: true, name: true } } } } } } } } }
        }),
        tx.warehouse.findMany({ select: { id: true, name: true } }),
        tx.harvestLotWeighing.findMany({ where: { id: { in: weighIds } }, select: { id: true, lot: { select: { id: true, name: true } } } }),
        tx.harvestLotCost.findMany({ where: { id: { in: lotCostIds } }, select: { id: true, lot: { select: { id: true, name: true } } } })
      ]);
      const weighById = new Map(weighRows.map((l) => [l.id, l]));
      const lotCostById = new Map(lotCostRows.map((l) => [l.id, l]));
      const whName = new Map(whs.map((w) => [w.id, w.name]));
      const docById = new Map(docLines.map((l) => [l.id, l]));
      const entryById = new Map(entryLines.map((l) => [l.id, l]));
      let balance = 0;
      const rows: any[] = [];
      for (const m of sortMovements(mm.movements)) {
        const touches = !warehouseId || m.warehouseId === warehouseId || m.toWarehouseId === warehouseId;
        if (!touches) continue;
        let delta = 0;
        if (m.kind === 'IN') delta = m.quantity;
        else if (m.kind === 'OUT') delta = -m.quantity;
        else if (m.kind === 'COUNT') delta = counts.get(m.ref)?.diffQty ?? 0;
        else if (warehouseId) delta = m.warehouseId === warehouseId ? -m.quantity : m.quantity;
        balance = Math.round((balance + delta) * 1e6) / 1e6;
        const o = outs.get(m.ref);
        const [type, lineId] = m.ref.split(':');
        const base = { ref: m.ref, date: m.date, kind: m.kind, quantity: m.kind === 'COUNT' ? Math.abs(delta) : m.quantity, delta, balance,
          warehouseName: whName.get(m.warehouseId) ?? '', toWarehouseName: m.toWarehouseId ? whName.get(m.toWarehouseId) ?? '' : null,
          ...(m.kind === 'COUNT' ? { countedQty: m.quantity } : {}) };
        // Inventuur: ülejäägi väärtus, puudujäägi FIFO maksumus, vahe 0 → 0
        const countCost = delta > 0 ? counts.get(m.ref)?.amount ?? null : delta < 0 ? movementCost('OUT', o) : 0;
        const cost = m.kind === 'IN' ? (m.amount ?? null) : m.kind === 'COUNT' ? countCost : movementCost(m.kind, o);
        if (type === 'doc') {
          const l = docById.get(lineId)!;
          // Tarnija ja dokumendi nr on ostuinfo — ainult finantsõigusega
          const moneyPart = stockCardFinanceFields(finance, { cost, documentNo: l.document.documentNo, supplierName: l.document.supplier?.name ?? null });
          rows.push({ ...base, ...moneyPart, source: 'DOCUMENT', documentId: l.documentId, documentKind: l.document.kind,
            writeOffReason: l.document.writeOffReason, shortageQty: l.shortageQty,
            // Ülekanne: lähtelaos füüsiliselt puudunud kogus; ülejäänud shortageQty on olemas, kuid hindamata
            ...(m.kind === 'TRANSFER' ? { missingQty: o?.missingQty ?? 0 } : {}) });
        } else if (type === 'weigh' || type === 'lotcost') {
          const l = type === 'weigh' ? weighById.get(lineId)! : lotCostById.get(lineId)!;
          rows.push({ ...base, ...stockCardFinanceFields(finance, { cost }), source: 'HARVEST_LOT', lotId: l.lot.id, lotName: l.lot.name, lotMovement: type === 'weigh' ? 'WEIGHING' : 'COST' });
        } else if (type === 'harvest') {
          const e = harvestById.get(lineId)!;
          rows.push({ ...base, ...stockCardFinanceFields(finance, { cost }), source: 'HARVEST_LOT', lotId: e.harvestLot!.id, lotName: e.harvestLot!.name, lotMovement: 'HARVEST',
            fieldName: `${e.fieldWork.fieldSeason.field.num} ${e.fieldWork.fieldSeason.field.name}`.trim(), areaHa: e.areaHa, awaitsWeighing: e.harvestLot!.status === 'OPEN' });
        } else if (type === 'lotclose') {
          const l = closedLotById.get(lineId)!;
          rows.push({ ...base, ...stockCardFinanceFields(finance, { cost }), source: 'HARVEST_LOT', lotId: l.id, lotName: l.name, lotMovement: 'CLOSE' });
        } else {
          const l = entryById.get(lineId)!;
          const areaHa = l.entry.areaHa ?? null;
          const ratePerHa = l.ratePerHa ?? (areaHa && areaHa > 0 ? Math.round((l.quantity / areaHa) * 1000) / 1000 : null);
          rows.push({ ...base, ...stockCardFinanceFields(finance, { cost }), source: 'FIELD_WORK', entryId: l.entry.id,
            fieldName: `${l.entry.fieldWork.fieldSeason.field.num} ${l.entry.fieldWork.fieldSeason.field.name}`.trim(),
            workTypeName: workTypeDisplayName(l.entry.fieldWork.workType),
            entryUnit: l.unit, ratePerHa, areaHa });
        }
      }
      // Teisendamatud kanderead (arvestusest väljas) näidatakse eraldi
      const issues = mm.issueEntryLineIds.map((id) => {
        const l = entryById.get(id)!;
        return { entryId: l.entry.id, date: isoDate(l.entry.date), quantity: l.quantity, unit: l.unit,
          fieldName: `${l.entry.fieldWork.fieldSeason.field.num} ${l.entry.fieldWork.fieldSeason.field.name}`.trim(),
          workTypeName: workTypeDisplayName(l.entry.fieldWork.workType) };
      });
      // Plaanitud kulu: lõpetamata tööde materjaliread (laoseisu ei muuda). Plaanil ladu pole — kanne võtab artikli
      // vaikimisi laost (puudumisel põhilaost), seega laofiltriga näidatakse plaane ainult selle lao valikul.
      const article = await tx.article.findUnique({ where: { id: articleId }, select: { defaultWarehouseId: true } });
      const planWarehouseId = article?.defaultWarehouseId ?? await getDefaultWarehouseId(tx);
      const planned = !warehouseId || warehouseId === planWarehouseId ? await loadPlannedUse(tx, articleId, mm.unit) : [];
      return { unit: mm.unit, movements: rows.reverse(), issues, planned };
    });
    if (!result) json(res, { error: 'Artiklit ei leitud' }, 404);
    else json(res, result);
    return true;
  }

  // --- Laokanded (finants; õigus kontrollitud ülal) ---
  if (pathname === '/api/stock/documents' && method === 'GET') {
    const kind = (['RECEIPT', 'WRITE_OFF', 'TRANSFER', 'INVENTORY'] as const).find((k) => k === url.searchParams.get('kind'));
    const warehouseId = text(url.searchParams.get('warehouseId'), 64);
    const supplierId = text(url.searchParams.get('supplierId'), 64);
    const from = dateOnly(url.searchParams.get('from'));
    const to = dateOnly(url.searchParams.get('to'));
    const rows = await prisma.stockDocument.findMany({
      where: {
        ...(kind ? { kind } : {}),
        ...(warehouseId ? { OR: [{ warehouseId }, { toWarehouseId: warehouseId }] } : {}),
        ...(supplierId ? { supplierId } : {}),
        ...(from || to ? { date: { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } } : {})
      },
      orderBy: [{ date: 'desc' }, { createdAt: 'desc' }],
      include: DOC_INCLUDE
    });
    json(res, rows.map(documentDto));
    return true;
  }
  if (pathname.startsWith('/api/stock/documents/') && method === 'GET') {
    const d = await prisma.stockDocument.findUnique({ where: { id: idOf('/api/stock/documents/') }, include: DOC_INCLUDE });
    if (!d) json(res, { error: 'Laokannet ei leitud' }, 404);
    else json(res, documentDto(d));
    return true;
  }
  if ((pathname === '/api/stock/documents' && method === 'POST') || (pathname.startsWith('/api/stock/documents/') && method === 'PUT')) {
    const id = method === 'PUT' ? idOf('/api/stock/documents/') : null;
    if (id) {
      const locked = await salesInvoiceLockMessage(prisma, id);
      if (locked) {
        json(res, { error: locked }, 409);
        return true;
      }
    }
    const parsed = parseStockDocument(await parseBody(req));
    if (!parsed.ok) {
      json(res, { error: parsed.error }, 400);
      return true;
    }
    try {
      const old = id ? await prisma.stockDocument.findUnique({ where: { id }, select: { date: true, warehouseId: true, toWarehouseId: true, lines: { select: { articleId: true } } } }) : null;
      const savedId = await tenantTransaction((tx) => saveStockDocument(tx, id, parsed.doc), { timeout: 60000 });
      // Liikumine enne inventuuri samas laos muudab selle vahet (vana ja uus kuupäev, ladu ja artiklid)
      const whIds = [...new Set([parsed.doc.warehouseId, parsed.doc.toWarehouseId, old?.warehouseId, old?.toWarehouseId].filter((x): x is string => !!x))];
      const articleIds = [...new Set([...parsed.doc.lines.map((l) => l.articleId), ...(old?.lines.map((l) => l.articleId) ?? [])])];
      const fromDate = old && old.date < parsed.doc.date ? old.date : parsed.doc.date;
      // Hoiatuse viga ei tohi juba salvestatud kannet 500-ks muuta
      const notice = await tenantTransaction((tx) => inventoryNotice(tx, articleIds.flatMap((articleId) => whIds.map((warehouseId) => ({ articleId, warehouseId }))), fromDate, savedId))
        .catch((err) => { console.error('Inventuuri hoiatuse arvutus ebaõnnestus', err); return null; });
      const d = await prisma.stockDocument.findUniqueOrThrow({ where: { id: savedId }, include: DOC_INCLUDE });
      json(res, { ...documentDto(d), inventoryNotice: notice });
    } catch (err) {
      if (err instanceof StockValidationError) json(res, { error: err.message }, 400);
      else throw err;
    }
    return true;
  }
  if (pathname.startsWith('/api/stock/documents/') && method === 'DELETE') {
    const id = idOf('/api/stock/documents/');
    const locked = await salesInvoiceLockMessage(prisma, id);
    if (locked) {
      json(res, { error: locked }, 409);
      return true;
    }
    try {
      await tenantTransaction((tx) => deleteStockDocument(tx, id), { timeout: 60000 });
      json(res, { success: true, id });
    } catch (err) {
      if (err instanceof StockValidationError) json(res, { error: `Kannet ei saa kustutada: ${err.message}` }, 400);
      else throw err;
    }
    return true;
  }
  return false;
}
