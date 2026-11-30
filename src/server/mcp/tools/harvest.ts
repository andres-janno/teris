// src/server/mcp/tools/harvest.ts — saagipartiid, kaalumised ja kuivatuskulud.
import { z } from 'zod';
import { prisma, tenantTransaction } from '../../db.ts';
import { defineTool, canSeeFinance, type McpContext } from '../context.ts';
import { pickOne, fieldLabel, fmtDate, fmtDateTime, round2, limitRows, parseDateInput, tallinnYear, ToolInputError } from '../format.ts';
import { HarvestLotError } from '../../harvestLots.ts';
import { saveLot, deleteLot, setLotStatus, addWeighing, deleteWeighing, addCost, deleteCost } from '../../harvestLotOps.ts';

const ci = (s: string) => ({ contains: s, mode: 'insensitive' as const });

export const harvestTools = [
  defineTool({
    name: 'list_harvest_lots',
    title: 'Saagipartiid',
    description: 'Saagipartiid: nimi, hooaeg, kultuur, toodanguartikkel, hoidla, staatus (OPEN/CLOSED), punkrite arv ja arvutatud punkri kaal (t), kaalutud tonnid kokku. Finantsõigusega ka kuivatuskulud kokku (€).',
    when: canSeeFinance, // nagu rakenduses: saagipartiid näeb ainult finantsjuht ja admin
    input: {
      year: z.number().int().min(1990).max(2100).optional().describe('Hooaja aasta'),
      crop: z.string().optional().describe('Kultuur (osaline nimi)'),
      status: z.enum(['OPEN', 'CLOSED']).optional().describe('Partii staatus'),
      limit: z.number().int().min(1).max(1000).optional().describe('Ridade arv (vaikimisi 200)')
    },
    run: async (a, ctx) => {
      const finance = canSeeFinance(ctx);
      const rows = await prisma.harvestLot.findMany({
        where: {
          ...(a.year !== undefined ? { season: { year: a.year } } : {}),
          ...(a.crop ? { crop: { name: ci(a.crop) } } : {}),
          ...(a.status ? { status: a.status } : {})
        },
        orderBy: [{ season: { year: 'desc' } }, { createdAt: 'desc' }],
        include: {
          season: { select: { year: true } },
          crop: { select: { name: true } },
          article: { select: { name: true, unit: true } },
          warehouse: { select: { name: true } },
          entries: { select: { harvestBunkers: true } },
          weighings: { select: { tonnes: true } },
          costs: { select: { quantity: true, unitPrice: true } }
        }
      });
      const out = limitRows(rows, a.limit);
      return {
        total: out.total,
        shown: out.shown,
        rows: out.rows.map((l) => {
          const totalBunkers = l.entries.reduce((s, e) => s + (e.harvestBunkers ?? 0), 0);
          const totalWeighedTonnes = l.weighings.reduce((s, w) => s + w.tonnes, 0);
          const totalCost = l.costs.reduce((s, c) => s + (c.unitPrice !== null ? Number(c.unitPrice) * c.quantity : 0), 0);
          const unpricedCosts = l.costs.filter((c) => c.unitPrice === null).length;
          return {
            name: l.name,
            year: l.season.year,
            crop: l.crop.name,
            article: l.article.name,
            warehouse: l.warehouse.name,
            status: l.status,
            bunkerTonnes: round2(l.bunkerTonnes),
            closedAt: fmtDateTime(l.closedAt),
            entriesCount: l.entries.length,
            totalBunkers: round2(totalBunkers),
            weighingsCount: l.weighings.length,
            totalWeighedTonnes: round2(totalWeighedTonnes),
            costsCount: l.costs.length,
            notes: l.notes,
            ...(finance ? { totalCost: round2(totalCost), unpricedCosts } : {})
          };
        })
      };
    }
  }),
  defineTool({
    name: 'get_harvest_lot',
    title: 'Saagipartii detailid',
    description: 'Ühe saagipartii täisvaade: seotud koristuskanded (põld, kuupäev, punkrid, tonnid), kaalumised ja kuivatuskulud (kaubad ja teenused; hinnad finantsõigusega).',
    when: canSeeFinance, // nagu rakenduses: saagipartiid näeb ainult finantsjuht ja admin
    input: { lot: z.string().min(1).describe('Saagipartii nimi') },
    run: async (a, ctx) => {
      const finance = canSeeFinance(ctx);
      const all = await prisma.harvestLot.findMany({ select: { id: true, name: true } });
      const hit = pickOne('Saagipartii', a.lot, all.map((l) => ({ id: l.id, label: l.name, keys: [l.name] })));
      const l = await prisma.harvestLot.findUniqueOrThrow({
        where: { id: hit.id },
        include: {
          season: { select: { year: true } },
          crop: { select: { name: true } },
          article: { select: { name: true, unit: true } },
          warehouse: { select: { name: true } },
          entries: {
            orderBy: { date: 'asc' },
            include: {
              fieldWork: { select: { fieldSeason: { select: { num: true, field: { select: { num: true, name: true } } } } } },
              lines: { where: { kind: 'HARVEST' }, select: { quantity: true, unit: true } }
            }
          },
          weighings: { orderBy: { date: 'asc' } },
          costs: {
            orderBy: { date: 'asc' },
            include: { article: { select: { name: true, unit: true, category: { select: { group: true } } } } }
          }
        }
      });
      return {
        name: l.name,
        year: l.season.year,
        crop: l.crop.name,
        article: l.article.name,
        warehouse: l.warehouse.name,
        status: l.status,
        bunkerTonnes: round2(l.bunkerTonnes),
        closedAt: fmtDateTime(l.closedAt),
        notes: l.notes,
        entries: l.entries.map((e) => ({
          date: fmtDate(e.date),
          field: fieldLabel({ num: e.fieldWork.fieldSeason.num ?? e.fieldWork.fieldSeason.field.num, name: e.fieldWork.fieldSeason.field.name }),
          areaHa: round2(e.areaHa),
          bunkers: round2(e.harvestBunkers),
          tonnes: round2(e.lines.reduce((s, h) => s + h.quantity, 0)),
          manualTonnes: e.harvestTonnesManual
        })),
        weighings: l.weighings.map((w) => ({ id: w.id, date: fmtDate(w.date), tonnes: round2(w.tonnes), notes: w.notes })),
        costs: l.costs.map((c) => {
          const up = c.unitPrice === null ? null : Number(c.unitPrice);
          return {
            id: c.id,
            date: fmtDate(c.date),
            article: c.article.name,
            group: c.article.category.group,
            quantity: round2(c.quantity),
            unit: c.article.unit,
            notes: c.notes,
            ...(finance ? { unitPrice: round2(up), cost: up === null ? null : round2(up * c.quantity) } : {})
          };
        })
      };
    }
  })
];

// --- Kirjutamine (finantsõigusega, nagu rakenduses) ---
const canWriteLots = (ctx: McpContext): boolean => canSeeFinance(ctx) && !ctx.license.readOnly;
const lotInput = { lot: z.string().min(1).describe('Saagipartii nimi'), year: z.number().int().min(1990).max(2100).optional().describe('Hooaeg, kui sama nimi on mitmel aastal') };
const tallinnToday = (): Date => new Date(`${new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Tallinn' }).format(new Date())}T00:00:00Z`);

async function resolveLot(name: string, year?: number) {
  const rows = await prisma.harvestLot.findMany({ where: year ? { season: { year } } : {}, select: { id: true, name: true, season: { select: { year: true } } } });
  const hit = pickOne('Saagipartii', name, rows.map((l) => ({ id: l.id, label: `${l.name} (${l.season.year})`, keys: [l.name] })));
  return { id: hit.id, label: hit.label };
}
async function resolveWarehouse(name: string): Promise<string> {
  const rows = await prisma.warehouse.findMany({ select: { id: true, name: true } });
  return pickOne('Ladu', name, rows.map((w) => ({ id: w.id, label: w.name, keys: [w.name] }))).id;
}
/** HarvestLotError → AI-le loetav viga; muu viga edasi */
async function lotWrite<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err: any) {
    if (err instanceof HarvestLotError) throw new ToolInputError(err.message);
    if (err?.code === 'P2002') throw new ToolInputError('Sama nimega partii on juba olemas');
    throw err;
  }
}
async function lotState(id: string) {
  const l = await prisma.harvestLot.findUniqueOrThrow({
    where: { id },
    include: { season: { select: { year: true } }, crop: { select: { name: true } }, warehouse: { select: { name: true } }, weighings: { select: { tonnes: true } }, entries: { select: { harvestBunkers: true, harvestTonnesManual: true } } }
  });
  return {
    name: l.name, year: l.season.year, crop: l.crop.name, warehouse: l.warehouse.name, status: l.status,
    totalBunkers: round2(l.entries.filter((e) => !e.harvestTonnesManual).reduce((s, e) => s + (e.harvestBunkers ?? 0), 0)),
    totalWeighedTonnes: round2(l.weighings.reduce((s, w) => s + w.tonnes, 0)),
    bunkerTonnes: round2(l.bunkerTonnes), closedAt: fmtDateTime(l.closedAt), notes: l.notes
  };
}

export const harvestWriteTools = [
  defineTool({
    name: 'create_harvest_lot',
    title: 'Loo saagipartii',
    description: 'Loob saagipartii (koristatud vili, mis läheb ühte hoidlasse): nimi, hooaeg, kultuur ja hoidla (ladu; mitte põllu ladu). Toodanguartikkel luuakse/leitakse kultuuri järgi. Koristuskanded seotakse partiiga kande lisamisel. Nõuab finantsõigust ja aktiivset litsentsi.',
    readOnly: false,
    when: canWriteLots,
    input: {
      name: z.string().min(1).max(120).describe('Partii nimi (unikaalne)'),
      crop: z.string().min(1).describe('Kultuur (list_crops)'),
      warehouse: z.string().min(1).describe('Hoidla / ladu (list_warehouses), nt kuivati või Rõngu'),
      year: z.number().int().min(1990).max(2100).optional().describe('Hooaeg (vaikimisi jooksev)'),
      notes: z.string().max(1000).optional().describe('Märkus')
    },
    run: async (a) => {
      const crops = await prisma.crop.findMany({ select: { id: true, name: true } });
      const cropId = pickOne('Kultuur', a.crop, crops.map((c) => ({ id: c.id, label: c.name, keys: [c.name] }))).id;
      const warehouseId = await resolveWarehouse(a.warehouse);
      const id = await lotWrite(() => tenantTransaction((tx) => saveLot(tx, null, { name: a.name.trim(), notes: a.notes?.trim() || null, warehouseId, year: a.year ?? tallinnYear(), cropId })));
      return { created: true, ...(await lotState(id)) };
    }
  }),
  defineTool({
    name: 'update_harvest_lot',
    title: 'Muuda, sulge või ava saagipartii',
    description: 'Muudab partii nime, hoidlat või märkust ning sulgeb (status: "CLOSE") või avab uuesti ("REOPEN"). Sulgemine arvutab punkri kaalu (kaalutud tonnid / punkrite arv), jagab tonnid koristuskannetele ja kannab punkrid partii laost tonnideks; selleks peavad kaalumised olemas olema. Suletud partiile ei saa kaalumisi lisada ega kustutada. Enne sulgemist kontrolli get_harvest_lot-iga punkreid ja kaalumisi ning kinnita kasutajaga. Nõuab finantsõigust.',
    readOnly: false,
    when: canWriteLots,
    input: {
      ...lotInput,
      name: z.string().min(1).max(120).optional().describe('Uus nimi'),
      warehouse: z.string().optional().describe('Uus hoidla'),
      notes: z.string().max(1000).nullable().optional().describe('Märkus (null tühjendab)'),
      status: z.enum(['CLOSE', 'REOPEN']).optional().describe('CLOSE = sulge partii, REOPEN = ava suletud partii')
    },
    run: async (a) => {
      const lot = await resolveLot(a.lot, a.year);
      const cur = await prisma.harvestLot.findUniqueOrThrow({ where: { id: lot.id }, select: { name: true, warehouseId: true, notes: true } });
      const edit = a.name !== undefined || a.warehouse !== undefined || a.notes !== undefined;
      if (!edit && !a.status) throw new ToolInputError('Midagi pole muuta: anna name, warehouse, notes või status');
      const warehouseId = a.warehouse ? await resolveWarehouse(a.warehouse) : cur.warehouseId;
      await lotWrite(() => tenantTransaction(async (tx) => {
        // Avamine enne muutmist, sulgemine pärast (nagu rakenduses: muudatused käivad lahtisel partiil)
        if (a.status === 'REOPEN') await setLotStatus(tx, lot.id, 'reopen');
        if (edit) await saveLot(tx, lot.id, { name: a.name?.trim() ?? cur.name, warehouseId, notes: a.notes === undefined ? cur.notes : a.notes?.trim() || null });
        if (a.status === 'CLOSE') await setLotStatus(tx, lot.id, 'close');
      }, { timeout: 60000 }));
      return await lotState(lot.id);
    }
  }),
  defineTool({
    name: 'delete_harvest_lot',
    title: 'Kustuta saagipartii',
    description: 'Kustutab saagipartii koos kaalumiste ja kuludega. Ainult kandeta partii (kanded tuleb enne teise partiisse tõsta või kustutada). Kinnita enne kasutajaga. Nõuab finantsõigust.',
    readOnly: false,
    destructive: true,
    when: canWriteLots,
    input: lotInput,
    run: async (a) => {
      const lot = await resolveLot(a.lot, a.year);
      await lotWrite(() => tenantTransaction((tx) => deleteLot(tx, lot.id)));
      return { deleted: true, lot: lot.label };
    }
  }),
  defineTool({
    name: 'create_harvest_lot_weighing',
    title: 'Lisa partii kaalumine',
    description: 'Lisab lahtisele saagipartiile kaalumise (tegelik kaalutud kogus tonnides, nt kuivati või vastuvõtu kaalusedel). Kaalumised määravad sulgemisel punkri kaalu. Nõuab finantsõigust.',
    readOnly: false,
    when: canWriteLots,
    input: {
      ...lotInput,
      tonnes: z.number().positive().describe('Kaalutud kogus tonnides'),
      date: z.string().optional().describe('Kaalumise kuupäev pp.kk.aaaa (vaikimisi täna)'),
      notes: z.string().max(1000).optional().describe('Märkus (nt kaalusedeli nr, niiskus)')
    },
    run: async (a) => {
      const lot = await resolveLot(a.lot, a.year);
      const date = parseDateInput(a.date, 'date') ?? tallinnToday();
      const w = await lotWrite(() => tenantTransaction((tx) => addWeighing(tx, lot.id, { date, tonnes: a.tonnes, notes: a.notes?.trim() || null })));
      return { weighing: { id: w.id, date: fmtDate(w.date), tonnes: round2(w.tonnes), notes: w.notes }, lot: await lotState(lot.id) };
    }
  }),
  defineTool({
    name: 'delete_harvest_lot_weighing',
    title: 'Kustuta partii kaalumine',
    description: 'Kustutab lahtise saagipartii kaalumise (id get_harvest_lot-ist). Kinnita enne kasutajaga. Nõuab finantsõigust.',
    readOnly: false,
    destructive: true,
    when: canWriteLots,
    input: { ...lotInput, weighingId: z.string().min(1).describe('Kaalumise id (get_harvest_lot → weighings[].id)') },
    run: async (a) => {
      const lot = await resolveLot(a.lot, a.year);
      await lotWrite(() => tenantTransaction((tx) => deleteWeighing(tx, lot.id, a.weighingId)));
      return { deleted: true, lot: await lotState(lot.id) };
    }
  }),
  defineTool({
    name: 'create_harvest_lot_cost',
    title: 'Lisa partii kuivatuskulu',
    description: 'Lisab saagipartiile kuivatuse kulu: kaup (nt kuivatuse gaas või kütus — võetakse laost FIFO hinnaga) või teenus (nt kuivatamise tööaeg — hind artiklist või vaikimisi teenusest). Kogus artikli ühikus. Kulu jagatakse põldudele punkrite järgi (summarize_field_results). Nõuab finantsõigust.',
    readOnly: false,
    when: canWriteLots,
    input: {
      ...lotInput,
      article: z.string().min(1).describe('Artikkel (kaup või teenus, list_articles)'),
      quantity: z.number().positive().describe('Kogus artikli ühikus'),
      date: z.string().optional().describe('Kuupäev pp.kk.aaaa (vaikimisi täna)'),
      notes: z.string().max(1000).optional().describe('Märkus')
    },
    run: async (a) => {
      const lot = await resolveLot(a.lot, a.year);
      const arts = await prisma.article.findMany({ select: { id: true, name: true } });
      const articleId = pickOne('Artikkel', a.article, arts.map((r) => ({ id: r.id, label: r.name, keys: [r.name] }))).id;
      const date = parseDateInput(a.date, 'date') ?? tallinnToday();
      const c = await lotWrite(() => tenantTransaction((tx) => addCost(tx, lot.id, { date, articleId, quantity: a.quantity, notes: a.notes?.trim() || null })));
      const up = c.fresh.unitPrice === null ? null : Number(c.fresh.unitPrice);
      return {
        cost: {
          id: c.fresh.id, date: fmtDate(c.fresh.date), article: c.article.name, isService: c.isService, quantity: round2(c.fresh.quantity), unit: c.article.unit,
          unitPrice: round2(up), total: up === null ? null : round2(up * c.fresh.quantity),
          ...(c.isService && up === null ? { warning: 'Teenusel pole hinda — kulu on 0 €, kuni artiklile hind määratakse.' } : {}),
          ...(!c.isService ? { note: 'Kauba hind tuleb laost FIFO järgi (vt get_harvest_lot).' } : {})
        },
        lot: lot.label
      };
    }
  }),
  defineTool({
    name: 'delete_harvest_lot_cost',
    title: 'Kustuta partii kuivatuskulu',
    description: 'Kustutab saagipartii kulu rea (id get_harvest_lot-ist); kauba puhul taastub laoseis. Kinnita enne kasutajaga. Nõuab finantsõigust.',
    readOnly: false,
    destructive: true,
    when: canWriteLots,
    input: { ...lotInput, costId: z.string().min(1).describe('Kulu id (get_harvest_lot → costs[].id)') },
    run: async (a) => {
      const lot = await resolveLot(a.lot, a.year);
      await lotWrite(() => tenantTransaction((tx) => deleteCost(tx, lot.id, a.costId)));
      return { deleted: true, lot: lot.label };
    }
  })
];
