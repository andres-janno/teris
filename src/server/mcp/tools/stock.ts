// src/server/mcp/tools/stock.ts — laoseis (kogus kõigile, raha finantsõigusega) ja laoliikumised (ainult finantsõigusega).
import { z } from 'zod';
import { prisma, tenantTransaction } from '../../db.ts';
import { convertQty } from '../../../services/units.ts';
import { workTypeDisplayName } from '../../../services/workTypeName.ts';
import { saveStockDocument, StockValidationError } from '../../stock.ts';
import { defineTool, canSeeFinance, type McpContext } from '../context.ts';
import { pickOne, parseDateInput, dayAfter, fieldLabel, fmtDate, round2, limitRows, ToolInputError } from '../format.ts';

const canWriteStock = (ctx: McpContext): boolean => canSeeFinance(ctx) && !ctx.license.readOnly;
const tallinnTodayUtc = (): Date => {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Tallinn' }).format(new Date()).split('-');
  return new Date(Date.UTC(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2])));
};

async function resolveWarehouseId(query: string | undefined): Promise<string | undefined> {
  if (!query) return undefined;
  const rows = await prisma.warehouse.findMany({ select: { id: true, name: true } });
  return pickOne('Ladu', query, rows.map((w) => ({ id: w.id, label: w.name, keys: [w.name] }))).id;
}

const ci = (s: string) => ({ contains: s, mode: 'insensitive' as const });
const money = (x: unknown) => (x === null || x === undefined ? null : round2(Number(x)));

type StockArticle = { id: string; name: string; unit: string };
type MoveLineArg = { article: string; quantity: number; unit?: string };

async function pickWarehouse(query: string | undefined, label: string): Promise<{ id: string; name: string; isActive: boolean; fieldId: number | null }> {
  const rows = await prisma.warehouse.findMany({ select: { id: true, name: true, isActive: true, fieldId: true, isDefault: true } });
  if (!query) {
    const def = rows.find((w) => w.isDefault);
    if (!def) throw new ToolInputError('Põhiladu ei leitud');
    return def;
  }
  const hit = pickOne(label, query, rows.map((w) => ({ id: w.id, label: w.name, keys: [w.name] })));
  return rows.find((w) => w.id === hit.id)!;
}

/** Väljamineku read (mahakandmine, ülekanne): artikkel registrist, kogus laoühikusse; eelvaatesse praegune seis lähtelaos. */
async function outgoingLines(items: MoveLineArg[], warehouseId: string) {
  const allArticles = await prisma.article.findMany({ select: { id: true, name: true, unit: true, category: { select: { group: true } } } });
  const candidates = allArticles.map((r) => ({ id: r.id, label: r.name, keys: [r.name] }));
  const byId = new Map(allArticles.map((r) => [r.id, r]));
  const lines: { articleId: string; quantity: number; amount: null; countedQty: null }[] = [];
  const arts: StockArticle[] = [];
  const docQty: (string | undefined)[] = [];
  for (const l of items) {
    const art = byId.get(pickOne('Artikkel', l.article, candidates).id)!;
    if (art.category.group === 'SERVICE') throw new ToolInputError(`"${art.name}" on teenus — teenusel laoseisu pole`);
    const unit = l.unit?.trim() || art.unit;
    const qty = convertQty(l.quantity, unit, art.unit);
    if (qty === null) throw new ToolInputError(`"${art.name}": ühikut ${unit} ei saa teisendada artikli laoühikusse ${art.unit}`);
    if (!(qty > 0)) throw new ToolInputError(`"${art.name}": kogus peab olema suurem kui 0`);
    lines.push({ articleId: art.id, quantity: qty, amount: null, countedQty: null });
    arts.push(art);
    docQty.push(unit !== art.unit ? `${l.quantity} ${unit}` : undefined);
  }
  const stock = await prisma.articleStock.findMany({ where: { warehouseId, articleId: { in: lines.map((l) => l.articleId) } }, select: { articleId: true, qty: true } });
  const stockQty = new Map(stock.map((r) => [r.articleId, r.qty]));
  const preview = lines.map((l, i) => ({
    article: arts[i].name, quantity: round2(l.quantity), unit: arts[i].unit,
    ...(docQty[i] ? { documentQty: docQty[i] } : {}),
    stockNow: round2(stockQty.get(l.articleId) ?? 0)
  }));
  return { lines, preview };
}

/** Salvestatud väljamineku kande read koos FIFO kuluga (finantsõigus on kirjutamiseks nagunii nõutud). */
async function savedOutgoing(documentId: string) {
  const saved = await prisma.stockDocument.findUniqueOrThrow({
    where: { id: documentId },
    include: { lines: { orderBy: { sortOrder: 'asc' }, include: { article: { select: { name: true, unit: true } } } } }
  });
  return saved.lines.map((l) => ({ article: l.article.name, quantity: round2(l.quantity), unit: l.article.unit, cost: money(l.fifoCost), ...(l.shortageQty ? { shortageQty: round2(l.shortageQty) } : {}) }));
}

const moveLinesInput = z.array(z.object({
  article: z.string().min(1).describe('Artikli nimi registris'),
  quantity: z.number().positive().describe('Kogus'),
  unit: z.string().max(20).optional().describe('Koguse ühik (vaikimisi artikli laoühik); massiühikud teisendatakse')
})).min(1).max(200);

const WRITE_OFF_REASONS = { SPOILED: 'riknenud', SOLD: 'müük', OTHER: 'muu' } as const;

export const stockTools = [
  defineTool({
    name: 'list_stock_levels',
    title: 'Laoseis',
    description: 'Kaupade laoseis lao ja artikli kaupa (laoühikus). group = grupp (CONSUMABLE kulumaterjal, PRODUCE toodang, OTHER_GOODS muu kaup), category = kategooria. negative = laoseis on miinuses (kanded on kulutanud rohkem kui arvele võetud). Finantsõigusega ka väärtus (FIFO) ja keskmine hind.',
    input: { warehouse: z.string().optional().describe('Lao nimi'), article: z.string().optional().describe('Artikli nimi (tõstutundetu)') },
    run: async (a, ctx) => {
      const finance = canSeeFinance(ctx);
      const warehouseId = await resolveWarehouseId(a.warehouse);
      const rows = await prisma.articleStock.findMany({
        where: { ...(warehouseId ? { warehouseId } : {}), ...(a.article ? { article: { name: ci(a.article) } } : {}), OR: [{ qty: { not: 0 } }, { unpricedQty: { not: 0 } }] },
        include: { article: { select: { name: true, unit: true, category: { select: { name: true, group: true } } } }, warehouse: { select: { name: true } } }
      });
      rows.sort((p, q) => p.warehouse.name.localeCompare(q.warehouse.name, 'et') || p.article.name.localeCompare(q.article.name, 'et'));
      return {
        total: rows.length, shown: rows.length,
        ...(finance ? { totalValue: round2(rows.reduce((s, r) => s + Number(r.value), 0)) } : {}),
        rows: rows.map((r) => ({
          warehouse: r.warehouse.name, article: r.article.name, group: r.article.category.group, category: r.article.category.name, quantity: round2(r.qty), unit: r.article.unit, negative: r.qty < 0,
          ...(finance ? { value: round2(Number(r.value)), avgPrice: r.pricedQty > 0 ? round2(Number(r.value) / r.pricedQty) : null, unpricedQty: round2(r.unpricedQty) } : {})
        }))
      };
    }
  }),
  defineTool({
    name: 'list_stock_movements',
    title: 'Laoliikumised',
    description: 'Laoliikumised: arvele võtmine (RECEIPT), mahakandmine (WRITE_OFF), ülekanne (TRANSFER), inventuur (INVENTORY: quantity = vahe, + juurde / − maha; counted = tegelik seis) põllutöö kande kulu (FIELD_WORK), saagipartii kaalumine (HARVEST_WEIGHING: quantity artikli ühikus, lot = partii, hinnata), ja partii kuivatuskulu kaubast (HARVEST_LOT_COST), koos tarnija, dokumendi nr ja maksumusega. Uuemad eespool.',
    when: canSeeFinance,
    input: {
      warehouse: z.string().optional().describe('Lao nimi'),
      article: z.string().optional().describe('Materjal (osaline nimi)'),
      from: z.string().optional().describe('Alates (pp.kk.aaaa)'),
      to: z.string().optional().describe('Kuni, kaasa arvatud (pp.kk.aaaa)'),
      limit: z.number().int().min(1).max(1000).optional()
    },
    run: async (a) => {
      const f = parseDateInput(a.from, 'from');
      const t = parseDateInput(a.to, 'to');
      if (f && t && f > t) throw new ToolInputError('Algus on hilisem kui lõpp');
      const date = f || t ? { ...(f ? { gte: f } : {}), ...(t ? { lt: dayAfter(t) } : {}) } : undefined;
      const warehouseId = await resolveWarehouseId(a.warehouse);
      const defaultWh = await prisma.warehouse.findFirst({ where: { isDefault: true }, select: { id: true, name: true } });
      const [docLines, entryLines, weighings, lotCosts] = await Promise.all([
        prisma.stockDocumentLine.findMany({
          where: {
            ...(a.article ? { article: { name: ci(a.article) } } : {}),
            document: { ...(date ? { date } : {}), ...(warehouseId ? { OR: [{ warehouseId }, { toWarehouseId: warehouseId }] } : {}) }
          },
          include: {
            article: { select: { name: true, unit: true } },
            document: { include: { warehouse: { select: { name: true } }, toWarehouse: { select: { name: true } }, supplier: { select: { name: true } } } }
          }
        }),
        prisma.workEntryLine.findMany({
          where: {
            kind: { in: ['MATERIAL', 'FUEL'] }, articleId: { not: null },
            ...(a.article ? { label: ci(a.article) } : {}),
            entry: {
              ...(date ? { date } : {}),
              ...(warehouseId ? (warehouseId === defaultWh?.id ? { OR: [{ warehouseId }, { warehouseId: null }] } : { warehouseId }) : {})
            }
          },
          include: {
            entry: {
              select: {
                date: true, warehouse: { select: { name: true } },
                fieldWork: { select: { workType: { select: { name: true, shortName: true } }, fieldSeason: { select: { field: { select: { num: true, name: true } } } } } }
              }
            }
          }
        }),
        prisma.harvestLotWeighing.findMany({
          where: {
            ...(date ? { date } : {}),
            lot: { ...(warehouseId ? { warehouseId } : {}), ...(a.article ? { article: { name: ci(a.article) } } : {}) }
          },
          include: { lot: { select: { name: true, warehouse: { select: { name: true } }, article: { select: { name: true, unit: true } } } } }
        }),
        prisma.harvestLotCost.findMany({
          where: {
            article: { category: { group: { not: 'SERVICE' } }, ...(a.article ? { name: ci(a.article) } : {}) },
            ...(date ? { date } : {}),
            // Kulu läheb artikli vaikimisi laost, puudumisel partii laost
            ...(warehouseId ? { OR: [{ article: { defaultWarehouseId: warehouseId } }, { article: { defaultWarehouseId: null }, lot: { warehouseId } }] } : {})
          },
          include: { article: { select: { name: true, unit: true, defaultWarehouse: { select: { name: true } } } }, lot: { select: { name: true, warehouse: { select: { name: true } } } } }
        })
      ]);
      type Row = { sortDate: Date; documentId?: string; date: string | null; type: string; warehouse: string; toWarehouse?: string | null; article: string; quantity: number | null; counted?: number | null; shortageQty?: number | null; unit: string; supplier?: string | null; documentNo?: string | null; reason?: string | null; notes?: string | null; field?: string; work?: string; lot?: string; cost: number | null };
      const rows: Row[] = [
        ...docLines.map((l) => ({
          sortDate: l.document.date, documentId: l.document.id, date: fmtDate(l.document.date), type: l.document.kind, warehouse: l.document.warehouse.name, toWarehouse: l.document.toWarehouse?.name ?? null,
          article: l.article.name,
          quantity: l.document.kind === 'INVENTORY' ? round2(l.diffQty ?? 0) : round2(l.quantity),
          ...(l.document.kind === 'INVENTORY' ? { counted: round2(l.countedQty ?? 0) } : {}),
          ...(l.shortageQty ? { shortageQty: round2(l.shortageQty) } : {}),
          unit: l.article.unit, supplier: l.document.supplier?.name ?? null, documentNo: l.document.documentNo,
          reason: l.document.writeOffReason, notes: l.document.notes,
          cost: money(l.document.kind === 'RECEIPT' ? l.amount : l.document.kind === 'INVENTORY' && (l.diffQty ?? 0) > 0 ? l.amount : l.document.kind === 'INVENTORY' && (l.diffQty ?? 0) === 0 ? 0 : l.fifoCost)
        })),
        ...entryLines.map((l) => ({
          sortDate: l.entry.date, date: fmtDate(l.entry.date), type: 'FIELD_WORK', warehouse: l.entry.warehouse?.name ?? defaultWh?.name ?? '',
          article: l.label, quantity: round2(l.quantity), unit: l.unit,
          field: fieldLabel(l.entry.fieldWork.fieldSeason.field), work: workTypeDisplayName(l.entry.fieldWork.workType),
          cost: l.unitPrice === null ? null : round2(Number(l.unitPrice) * l.quantity)
        })),
        ...weighings.flatMap((w) => {
          const qty = convertQty(w.tonnes, 't', w.lot.article.unit);
          // Teisendamatu kaalumine ei ole laoarvestuses: ära näita 0-ga
          if (qty === null) return [];
          return [{
            sortDate: w.date, date: fmtDate(w.date), type: 'HARVEST_WEIGHING', warehouse: w.lot.warehouse.name,
            article: w.lot.article.name, quantity: Math.round(qty * 1e6) / 1e6, unit: w.lot.article.unit,
            lot: w.lot.name, notes: w.notes, cost: null
          }];
        }),
        ...lotCosts.map((c) => ({
          sortDate: c.date, date: fmtDate(c.date), type: 'HARVEST_LOT_COST', warehouse: c.article.defaultWarehouse?.name ?? c.lot.warehouse.name,
          article: c.article.name, quantity: round2(c.quantity), unit: c.article.unit,
          lot: c.lot.name, notes: c.notes, cost: c.unitPrice === null ? null : round2(Number(c.unitPrice) * c.quantity)
        }))
      ];
      rows.sort((p, q) => q.sortDate.getTime() - p.sortDate.getTime());
      const out = limitRows(rows, a.limit);
      return { total: out.total, shown: out.shown, rows: out.rows.map(({ sortDate: _s, ...r }) => r) };
    }
  }),
  defineTool({
    name: 'list_warehouses',
    title: 'Laod',
    description: 'Kõik laod: nimi, kas põhiladu (isDefault), aktiivsus, seotud huvipunkt või põld (põllu ladu koristatud punkritele), märkused.',
    input: { includeInactive: z.boolean().optional().describe('Kaasa ka mitteaktiivsed laod (vaikimisi false)') },
    run: async (a) => {
      const rows = await prisma.warehouse.findMany({
        where: a.includeInactive ? {} : { isActive: true },
        orderBy: [{ isDefault: 'desc' }, { name: 'asc' }],
        include: { poi: { select: { name: true } }, field: { select: { num: true, name: true } } }
      });
      return {
        total: rows.length,
        rows: rows.map((w) => ({
          name: w.name, isDefault: w.isDefault, isActive: w.isActive,
          poi: w.poi?.name ?? null, field: w.field ? fieldLabel(w.field) : null, notes: w.notes
        }))
      };
    }
  }),
  defineTool({
    name: 'create_stock_inventory',
    title: 'Loo inventuurikanne (laoseisu korrigeerimine)',
    description: 'Korrigeerib artiklite laoseisu, luues inventuurikande (INVENTORY) etteantud tegelike koguste järgi. Arvutab vahe (diffQty) ja uuendab laoseisu. Nõuab finantsõigust ja aktiivset litsentsi.',
    readOnly: false,
    when: canWriteStock,
    input: {
      warehouse: z.string().optional().describe('Lao nimi (tühi = põhiladu)'),
      date: z.string().optional().describe('Inventuuri kuupäev (pp.kk.aaaa või aaaa-kk-pp; vaikimisi täna)'),
      documentNo: z.string().max(80).optional().describe('Dokumendi number'),
      notes: z.string().max(2000).optional().describe('Märkus'),
      items: z.array(z.object({
        article: z.string().min(1).describe('Artikli nimi'),
        actualQty: z.number().min(0).describe('Tegelik praegune laoseis laoühikus (0 = kogu seis maha)')
      })).min(1).max(200).describe('Artiklid ja nende tegelikud laoseisud')
    },
    run: async (a) => {
      const warehouseId = a.warehouse
        ? (await resolveWarehouseId(a.warehouse))!
        : (await prisma.warehouse.findFirst({ where: { isDefault: true }, select: { id: true } }))?.id;
      if (!warehouseId) throw new ToolInputError('Põhiladu ei leitud');

      const date = parseDateInput(a.date, 'date') ?? tallinnTodayUtc();
      const allArticles = await prisma.article.findMany({
        select: { id: true, name: true, unit: true, category: { select: { group: true } } }
      });
      const candidates = allArticles.map((r) => ({ id: r.id, label: r.name, keys: [r.name] }));
      const byId = new Map(allArticles.map((r) => [r.id, r]));

      const lines: { articleId: string; quantity: number; amount: number | null; countedQty: number }[] = [];
      const seen = new Set<string>();
      for (const item of a.items) {
        const hit = pickOne('Artikkel', item.article, candidates);
        const art = byId.get(hit.id)!;
        if (art.category.group === 'SERVICE') throw new ToolInputError(`Teenusel "${art.name}" ei ole laoseisu`);
        if (seen.has(art.id)) throw new ToolInputError(`Artikkel "${art.name}" on inventuuris mitu korda`);
        seen.add(art.id);
        lines.push({ articleId: art.id, quantity: 0, amount: null, countedQty: item.actualQty });
      }

      let savedId: string;
      try {
        savedId = await tenantTransaction((tx) => saveStockDocument(tx, null, {
          kind: 'INVENTORY',
          date,
          warehouseId,
          toWarehouseId: null,
          supplierId: null,
          documentNo: a.documentNo?.trim() || null,
          writeOffReason: null,
          notes: a.notes?.trim() || null,
          lines
        }), { timeout: 60000 });
      } catch (err) {
        if (err instanceof StockValidationError) throw new ToolInputError(err.message);
        throw err;
      }

      const saved = await prisma.stockDocument.findUniqueOrThrow({
        where: { id: savedId },
        include: {
          warehouse: { select: { name: true } },
          lines: { orderBy: { sortOrder: 'asc' }, include: { article: { select: { name: true, unit: true } } } }
        }
      });
      return {
        documentId: saved.id,
        kind: saved.kind,
        date: fmtDate(saved.date),
        warehouse: saved.warehouse.name,
        documentNo: saved.documentNo,
        notes: saved.notes,
        lines: saved.lines.map((l) => {
          const diff = l.diffQty ?? 0;
          return {
            article: l.article.name,
            unit: l.article.unit,
            countedQty: round2(l.countedQty),
            diffQty: round2(diff),
            cost: money(diff > 0 ? l.amount : diff === 0 ? 0 : l.fifoCost)
          };
        })
      };
    }
  }),
  defineTool({
    name: 'create_stock_receipt',
    title: 'Loo arvele võtmise laokanne (nt arve või saatelehe põhjal)',
    description: 'Võtab kaubad lattu arvele (RECEIPT), nt tarnija arve või saatelehe põhjal: tarnija, dokumendi nr, kuupäev, ladu ja read (artikkel, kogus, rea summa KÄIBEMAKSUTA). Kogus teisendatakse artikli laoühikusse, kui unit on antud (nt t → kg); summa jääb samaks. Artikkel peab registris olemas olema (puudumisel loo see enne create_article-ga). Tarnija leitakse nime, registrikoodi või KMKR järgi; uue saab lisada createSupplier = true. Sama tarnija sama dokumendi nr teist korda ei lubata. Kasuta enne dryRun = true, näita kasutajale read ja summad ning salvesta alles pärast kinnitust. Nõuab finantsõigust ja aktiivset litsentsi.',
    readOnly: false,
    when: canWriteStock,
    input: {
      supplier: z.string().max(200).optional().describe('Tarnija nimi, registrikood või KMKR number'),
      createSupplier: z.boolean().optional().describe('Lisa tarnija seotud isikute registrisse, kui teda ei leita (nimi = supplier)'),
      supplierCode: z.string().max(40).optional().describe('Uue tarnija registrikood (createSupplier)'),
      supplierVatNumber: z.string().max(40).optional().describe('Uue tarnija KMKR number (createSupplier)'),
      documentNo: z.string().max(80).optional().describe('Arve või saatelehe number'),
      date: z.string().optional().describe('Kauba saabumise / dokumendi kuupäev (pp.kk.aaaa; vaikimisi täna)'),
      warehouse: z.string().optional().describe('Lao nimi (tühi = põhiladu)'),
      notes: z.string().max(2000).optional().describe('Märkus'),
      lines: z.array(z.object({
        article: z.string().min(1).describe('Artikli nimi registris'),
        quantity: z.number().positive().describe('Kogus'),
        unit: z.string().max(20).optional().describe('Koguse ühik dokumendil (vaikimisi artikli laoühik); massiühikud teisendatakse'),
        amount: z.number().min(0).optional().describe('Rea summa käibemaksuta (€)'),
        unitPrice: z.number().min(0).optional().describe('Ühikuhind käibemaksuta (€) dokumendi ühiku kohta — kui rea summat pole')
      })).min(1).max(200).describe('Kauba read'),
      dryRun: z.boolean().optional().describe('Ainult eelvaade: kontrolli ja arvuta, ära salvesta')
    },
    run: async (a) => {
      const warehouse = a.warehouse
        ? await prisma.warehouse.findMany({ select: { id: true, name: true } }).then((rows) => {
            const hit = pickOne('Ladu', a.warehouse!, rows.map((w) => ({ id: w.id, label: w.name, keys: [w.name] })));
            return { id: hit.id, name: hit.label };
          })
        : await prisma.warehouse.findFirst({ where: { isDefault: true }, select: { id: true, name: true } });
      if (!warehouse) throw new ToolInputError('Põhiladu ei leitud');
      const date = parseDateInput(a.date, 'date') ?? tallinnTodayUtc();

      // Tarnija: registrikood / KMKR täpselt, muidu nimi
      type Supplier = { id: string | null; name: string; isNew: boolean; addRole: boolean };
      let supplier: Supplier | null = null;
      if (a.supplier?.trim()) {
        const q = a.supplier.trim();
        const norm = (s: string | null) => (s ?? '').replace(/\s+/g, '').toUpperCase();
        const parties = await prisma.relatedParty.findMany({ select: { id: true, name: true, code: true, vatNumber: true, roles: true } });
        const byCode = parties.filter((p) => norm(q) && (norm(p.code) === norm(q) || norm(p.vatNumber) === norm(q)));
        let found = byCode.length === 1 ? byCode[0] : undefined;
        if (!found) {
          try {
            const hit = pickOne('Tarnija', q, parties.map((p) => ({ id: p.id, label: p.name, keys: [p.name, ...(p.code ? [p.code] : []), ...(p.vatNumber ? [p.vatNumber] : [])] })));
            found = parties.find((p) => p.id === hit.id);
          } catch (err) {
            if (!(err instanceof ToolInputError) || !/ei leitud/.test(err.message)) throw err;
            if (!a.createSupplier) throw new ToolInputError(`${err.message} — vaata list_related_parties või lisa uus tarnija createSupplier = true (koos supplierCode / supplierVatNumber)`);
          }
        }
        supplier = found
          ? { id: found.id, name: found.name, isNew: false, addRole: !found.roles.includes('SUPPLIER') }
          : { id: null, name: q, isNew: true, addRole: false };
      }

      // Duplikaat: sama tarnija (või tarnijata) sama dokumendi nr
      const documentNo = a.documentNo?.trim() || null;
      if (documentNo && !supplier?.isNew) {
        const dup = await prisma.stockDocument.findFirst({
          where: { kind: 'RECEIPT', documentNo: { equals: documentNo, mode: 'insensitive' }, supplierId: supplier?.id ?? null },
          select: { date: true, warehouse: { select: { name: true } } }
        });
        if (dup) throw new ToolInputError(`Dokument nr ${documentNo}${supplier ? ` (${supplier.name})` : ''} on juba arvele võetud ${fmtDate(dup.date)} lattu ${dup.warehouse.name}`);
      }

      const allArticles = await prisma.article.findMany({ select: { id: true, name: true, unit: true, category: { select: { group: true } } } });
      const candidates = allArticles.map((r) => ({ id: r.id, label: r.name, keys: [r.name] }));
      const byId = new Map(allArticles.map((r) => [r.id, r]));
      const lines: { articleId: string; quantity: number; amount: number; countedQty: null }[] = [];
      const preview: { article: string; quantity: number | null; unit: string; documentQty?: string; amount: number | null; unitPrice: number | null }[] = [];
      for (const l of a.lines) {
        const art = byId.get(pickOne('Artikkel', l.article, candidates).id)!;
        if (art.category.group === 'SERVICE') throw new ToolInputError(`"${art.name}" on teenus — teenust lattu ei võeta`);
        const unit = l.unit?.trim() || art.unit;
        const qty = convertQty(l.quantity, unit, art.unit);
        if (qty === null) throw new ToolInputError(`"${art.name}": ühikut ${unit} ei saa teisendada artikli laoühikusse ${art.unit}`);
        if (l.amount === undefined && l.unitPrice === undefined) throw new ToolInputError(`"${art.name}": anna rea summa (amount) või ühikuhind (unitPrice) käibemaksuta`);
        const amount = Math.round((l.amount ?? l.quantity * l.unitPrice!) * 100) / 100;
        lines.push({ articleId: art.id, quantity: qty, amount, countedQty: null });
        preview.push({
          article: art.name, quantity: round2(qty), unit: art.unit,
          ...(unit !== art.unit ? { documentQty: `${l.quantity} ${unit}` } : {}),
          amount: round2(amount), unitPrice: qty > 0 ? Math.round((amount / qty) * 10000) / 10000 : null
        });
      }
      const summary = {
        date: fmtDate(date), warehouse: warehouse.name,
        supplier: supplier ? { name: supplier.name, ...(supplier.isNew ? { willBeCreated: true } : {}), ...(supplier.addRole ? { supplierRoleAdded: true } : {}) } : null,
        documentNo, notes: a.notes?.trim() || null,
        lines: preview, totalExVat: round2(lines.reduce((s, l) => s + l.amount, 0))
      };
      if (a.dryRun) return { dryRun: true, ...summary, message: 'Eelvaade — midagi ei salvestatud. Kinnita kasutajaga ja kutsu uuesti ilma dryRun-ita.' };

      let documentId: string;
      try {
        documentId = await tenantTransaction(async (tx) => {
          let supplierId = supplier?.id ?? null;
          if (supplier?.isNew) {
            supplierId = (await tx.relatedParty.create({ data: {
              name: supplier.name, type: 'LEGAL_ENTITY', roles: ['SUPPLIER'],
              code: a.supplierCode?.trim() || null, vatNumber: a.supplierVatNumber?.trim() || null
            }, select: { id: true } })).id;
          } else if (supplier?.addRole) {
            await tx.relatedParty.update({ where: { id: supplier.id! }, data: { roles: { push: 'SUPPLIER' } } });
          }
          return saveStockDocument(tx, null, {
            kind: 'RECEIPT', date, warehouseId: warehouse.id, toWarehouseId: null, supplierId,
            documentNo, writeOffReason: null, notes: a.notes?.trim() || null, lines
          });
        }, { timeout: 60000 });
      } catch (err) {
        if (err instanceof StockValidationError) throw new ToolInputError(err.message);
        throw err;
      }
      return { documentId, ...summary, ...(summary.supplier?.willBeCreated ? { supplier: { name: supplier!.name, created: true } } : {}) };
    }
  }),
  defineTool({
    name: 'create_stock_write_off',
    title: 'Loo mahakandmise laokanne',
    description: 'Kannab kaubad laost maha (WRITE_OFF): põhjus SPOILED (riknenud), SOLD (müük) või OTHER (muu — täpsusta märkuses). Read: artikkel ja kogus (unit-iga teisendatakse laoühikusse, nt t → kg). Väärtus arvutatakse FIFO järgi. Laoseis võib minna miinusesse (nagu rakenduses) — eelvaates on stockNow = praegune seis laos. Laoseisu parandamiseks loenduse järgi kasuta create_stock_inventory, mitte mahakandmist. Kasuta enne dryRun = true ja salvesta alles kasutaja kinnituse järel. Nõuab finantsõigust ja aktiivset litsentsi.',
    readOnly: false,
    when: canWriteStock,
    input: {
      reason: z.enum(['SPOILED', 'SOLD', 'OTHER']).describe('Põhjus: SPOILED riknenud, SOLD müük, OTHER muu'),
      warehouse: z.string().optional().describe('Lao nimi (tühi = põhiladu)'),
      date: z.string().optional().describe('Kuupäev (pp.kk.aaaa; vaikimisi täna)'),
      documentNo: z.string().max(80).optional().describe('Dokumendi number (nt müügiarve)'),
      notes: z.string().max(2000).optional().describe('Märkus (OTHER puhul kohustuslik selgitus)'),
      lines: moveLinesInput.describe('Mahakantavad read'),
      dryRun: z.boolean().optional().describe('Ainult eelvaade: kontrolli, ära salvesta')
    },
    run: async (a) => {
      const notes = a.notes?.trim() || null;
      if (a.reason === 'OTHER' && !notes) throw new ToolInputError('Põhjusel OTHER (muu) lisa märkusesse selgitus');
      const warehouse = await pickWarehouse(a.warehouse, 'Ladu');
      const date = parseDateInput(a.date, 'date') ?? tallinnTodayUtc();
      const { lines, preview } = await outgoingLines(a.lines, warehouse.id);
      const summary = { kind: 'WRITE_OFF', reason: a.reason, reasonText: WRITE_OFF_REASONS[a.reason], date: fmtDate(date), warehouse: warehouse.name, documentNo: a.documentNo?.trim() || null, notes };
      if (a.dryRun) {
        const negative = preview.filter((p) => p.stockNow! - p.quantity! < 0).map((p) => p.article);
        return { dryRun: true, ...summary, lines: preview, ...(negative.length ? { warning: `Laoseis läheb miinusesse: ${negative.join(', ')}` } : {}), message: 'Eelvaade — midagi ei salvestatud. Kinnita kasutajaga ja kutsu uuesti ilma dryRun-ita.' };
      }
      let documentId: string;
      try {
        documentId = await tenantTransaction((tx) => saveStockDocument(tx, null, {
          kind: 'WRITE_OFF', date, warehouseId: warehouse.id, toWarehouseId: null, supplierId: null,
          documentNo: summary.documentNo, writeOffReason: a.reason, notes, lines
        }), { timeout: 60000 });
      } catch (err) {
        if (err instanceof StockValidationError) throw new ToolInputError(err.message);
        throw err;
      }
      return { documentId, ...summary, lines: await savedOutgoing(documentId) };
    }
  }),
  defineTool({
    name: 'create_stock_transfer',
    title: 'Loo ülekande laokanne (ladude vahel)',
    description: 'Kannab kaubad ühest laost teise (TRANSFER), nt põllu laost kuivatisse või põhilaost teise hoidlasse. Read: artikkel ja kogus (unit-iga teisendatakse laoühikusse). Väärtus liigub FIFO järgi kaasa. Erinevalt mahakandmisest ei saa üle kanda rohkem, kui lähtelaos sel kuupäeval on — siis tuleb viga koos saadaoleva kogusega. Kasuta enne dryRun = true (stockNow = praegune seis lähtelaos) ja salvesta alles kasutaja kinnituse järel. Nõuab finantsõigust ja aktiivset litsentsi.',
    readOnly: false,
    when: canWriteStock,
    input: {
      fromWarehouse: z.string().optional().describe('Lähteladu (tühi = põhiladu)'),
      toWarehouse: z.string().min(1).describe('Sihtladu'),
      date: z.string().optional().describe('Kuupäev (pp.kk.aaaa; vaikimisi täna)'),
      documentNo: z.string().max(80).optional().describe('Dokumendi number (nt saateleht)'),
      notes: z.string().max(2000).optional().describe('Märkus'),
      lines: moveLinesInput.describe('Ülekantavad read'),
      dryRun: z.boolean().optional().describe('Ainult eelvaade: kontrolli, ära salvesta')
    },
    run: async (a) => {
      const from = await pickWarehouse(a.fromWarehouse, 'Lähteladu');
      const to = await pickWarehouse(a.toWarehouse, 'Sihtladu');
      if (from.id === to.id) throw new ToolInputError('Lähte- ja sihtladu peavad erinema');
      if (!to.isActive) throw new ToolInputError(`Sihtladu „${to.name}“ ei ole aktiivne`);
      const date = parseDateInput(a.date, 'date') ?? tallinnTodayUtc();
      const { lines, preview } = await outgoingLines(a.lines, from.id);
      const summary = { kind: 'TRANSFER', date: fmtDate(date), fromWarehouse: from.name, toWarehouse: to.name, documentNo: a.documentNo?.trim() || null, notes: a.notes?.trim() || null };
      if (a.dryRun) {
        const short = preview.filter((p) => p.stockNow! < p.quantity!).map((p) => `${p.article} (laos ${p.stockNow} ${p.unit})`);
        return { dryRun: true, ...summary, lines: preview, ...(short.length ? { warning: `Lähtelaos pole praegu piisavalt: ${short.join(', ')} — salvestamine võib ebaõnnestuda` } : {}), message: 'Eelvaade — midagi ei salvestatud. Kinnita kasutajaga ja kutsu uuesti ilma dryRun-ita.' };
      }
      let documentId: string;
      try {
        documentId = await tenantTransaction((tx) => saveStockDocument(tx, null, {
          kind: 'TRANSFER', date, warehouseId: from.id, toWarehouseId: to.id, supplierId: null,
          documentNo: summary.documentNo, writeOffReason: null, notes: summary.notes, lines
        }), { timeout: 60000 });
      } catch (err) {
        if (err instanceof StockValidationError) throw new ToolInputError(err.message);
        throw err;
      }
      return { documentId, ...summary, lines: await savedOutgoing(documentId) };
    }
  })
];
