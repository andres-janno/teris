// src/server/mcp/tools/harvest.ts — saagipartiid, kaalumised ja kuivatuskulud.
import { z } from 'zod';
import { prisma, tenantTransaction } from '../../db.ts';
import { defineTool, canSeeFinance, type McpContext } from '../context.ts';
import { pickOne, fieldLabel, fmtDate, fmtDateTime, round2, limitRows, parseDateInput, tallinnYear, ToolInputError } from '../format.ts';
import { HarvestLotError, lotCropNames, lotGrain } from '../../harvestLots.ts';
import { previewGrainMerge, applyGrainMerge } from '../../harvestGrainMerge.ts';
import { moveLoadToStore } from '../../grainLoads.ts';
import { lotOverview, setFieldWeighed } from '../../harvestYield.ts';
import { lotAverageYield } from '../../../types/harvestLot.ts';
import { saveLot, setLotExternal, deleteLot, setLotStatus, addWeighing, setWeighingFields, deleteWeighing, addCost, deleteCost } from '../../harvestLotOps.ts';

const ci = (s: string) => ({ contains: s, mode: 'insensitive' as const });

export const harvestTools = [
  defineTool({
    name: 'list_harvest_lots',
    title: 'Saagipartiid',
    description: 'Saagipartiid: nimi, hooaeg, vili (grain) ja selle kultuurid (crops), toodanguartikkel, hoidla, staatus (OPEN/CLOSED), punkrite arv ja arvutatud punkri kaal (t), kaalutud tonnid kokku. averageYieldTHa = partii keskmine saagikus t/ha (teadaoleva saagiga põldude saak kokku / nende koristatud pindala); averageYieldFinal = false tähendab, et osa põldude saak on alles prognoos seni kaalutud koormatest. Finantsõigusega ka kuivatuskulud kokku (€).',
    when: canSeeFinance, // nagu rakenduses: saagipartiid näeb ainult finantsjuht ja admin
    input: {
      year: z.number().int().min(1990).max(2100).optional().describe('Hooaja aasta'),
      crop: z.string().optional().describe('Kultuur või vili (osaline nimi)'),
      status: z.enum(['OPEN', 'CLOSED']).optional().describe('Partii staatus'),
      limit: z.number().int().min(1).max(1000).optional().describe('Ridade arv (vaikimisi 200)')
    },
    run: async (a, ctx) => {
      const finance = canSeeFinance(ctx);
      const rows = await prisma.harvestLot.findMany({
        where: {
          ...(a.year !== undefined ? { season: { year: a.year } } : {}),
          ...(a.crop ? { OR: [{ crop: { name: ci(a.crop) } }, { grainName: ci(a.crop) }] } : {}),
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
      const crops = await prisma.crop.findMany({ select: { name: true, harvestGrain: true } });
      const avg = new Map<string, ReturnType<typeof lotAverageYield>>();
      for (const l of out.rows) { const ov = await tenantTransaction((tx) => lotOverview(tx, l.id)); avg.set(l.id, lotAverageYield(ov.fields, ov.external)); }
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
            grain: lotGrain(l),
            crops: lotCropNames(l, crops),
            article: l.article.name,
            warehouse: l.warehouse.name,
            status: l.status,
            bunkerTonnes: round2(l.bunkerTonnes),
            closedAt: fmtDateTime(l.closedAt),
            entriesCount: l.entries.length,
            totalBunkers: round2(totalBunkers),
            weighingsCount: l.weighings.length,
            totalWeighedTonnes: round2(totalWeighedTonnes),
            averageYieldTHa: round2(avg.get(l.id)?.tHa ?? null),
            averageYieldFinal: avg.get(l.id)?.final ?? false,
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
    description: 'Ühe saagipartii täisvaade: põllud (fields: punkrid, põllule märgitud kaal, saak, t/ha; known = false on alles prognoos seni kaalutud koormatest), koristuskanded, kaalumised (ladu, põllud, Kevili koorma andmed: saateleht, märg kaal, niiskus, kvaliteet), kuivatuskulud, partii keskmine saagikus (averageYieldTHa; averageYieldFinal = false → osa põldude saak alles prognoos), importimata põllud (externalFields: punkrid ja pindala põldudelt, mida Terises veel pole; osalevad punkri kaalu arvutuses), koristuskandeta põllud (missingFields) ja põhjus, miks partiid veel sulgeda ei saa (closeError).',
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
          weighings: {
            orderBy: { date: 'asc' },
            include: {
              warehouse: { select: { name: true } }, load: true,
              fields: { select: { bunkers: true, fieldSeason: { select: { num: true, field: { select: { num: true, name: true } } } } } }
            }
          },
          costs: {
            orderBy: { date: 'asc' },
            include: { article: { select: { name: true, unit: true, category: { select: { group: true } } } } }
          }
        }
      });
      const o = await tenantTransaction((tx) => lotOverview(tx, l.id));
      const crops = await prisma.crop.findMany({ select: { name: true, harvestGrain: true } });
      return {
        name: l.name,
        year: l.season.year,
        grain: lotGrain(l),
        crops: lotCropNames(l, crops),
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
        fields: o.fields.map((f) => ({
          field: fieldLabel({ num: f.fieldNum, name: f.fieldName }), harvestedHa: round2(f.areaHa), bunkers: round2(f.bunkers), taggedTonnes: round2(f.taggedTonnes),
          weighed: f.weighed, known: f.known, bunkerTonnes: round2(f.bunkerTonnes), tonnes: round2(f.tonnes), yieldTHa: round2(f.yieldTHa),
          ...(f.deviates ? { warning: 'Punkri kaal erineb teistest põldudest üle 25% — kontrolli, kas kõik koormad on põlluga märgitud' } : {})
        })),
        averageYieldTHa: round2(lotAverageYield(o.fields, o.external).tHa), averageYieldFinal: lotAverageYield(o.fields, o.external).final,
        externalFields: o.external ? {
          bunkers: round2(o.external.bunkers), areaHa: round2(o.external.areaHa), notes: o.external.notes, known: o.external.known,
          bunkerTonnes: round2(o.external.bunkerTonnes), tonnes: round2(o.external.tonnes), yieldTHa: round2(o.external.yieldTHa)
        } : null,
        missingFields: o.missingFields, lateHarvest: o.lateHarvest, closeError: l.status === 'OPEN' ? o.closeError : null,
        weighings: l.weighings.map((w) => ({
          id: w.id, date: fmtDate(w.date), tonnes: round2(w.tonnes), warehouse: w.warehouse?.name ?? l.warehouse.name, notes: w.notes,
          fields: w.fields.map((f) => ({ field: fieldLabel({ num: f.fieldSeason.num ?? f.fieldSeason.field.num, name: f.fieldSeason.field.name }), bunkers: round2(f.bunkers) })),
          ...(w.load ? { load: { waybillNo: w.load.waybillNo, vehicleNo: w.load.vehicleNo, goods: w.load.goodsDetail ?? w.load.goods, wetTonnes: round2(w.load.wetTonnes), moisturePct: round2(w.load.moisturePct), quality: w.load.quality } } : {})
        })),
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
const weighingFieldsInput = z.array(z.object({
  field: z.string().min(1).describe('Põllu number või nimi (get_harvest_lot → fields[].field)'),
  bunkers: z.number().positive().optional().describe('Selle põllu punkrite arv koormas (kohustuslik, kui põlde on mitu)')
})).max(50);
/** Partii põllud numbri või nime järgi */
async function resolveLotField(lotId: string, name: string): Promise<{ id: number; label: string }> {
  const { fields } = await tenantTransaction((tx) => lotOverview(tx, lotId));
  const hit = pickOne('Partii põld', name, fields.map((f) => ({ id: String(f.fieldSeasonId), label: fieldLabel({ num: f.fieldNum, name: f.fieldName }) ?? f.fieldName, keys: [f.fieldNum, f.fieldName] })));
  return { id: Number(hit.id), label: hit.label };
}
async function resolveWeighingFields(lotId: string, fields: z.infer<typeof weighingFieldsInput> | undefined) {
  const out: { fieldSeasonId: number; bunkers: number | null }[] = [];
  for (const f of fields ?? []) out.push({ fieldSeasonId: (await resolveLotField(lotId, f.field)).id, bunkers: f.bunkers ?? null });
  return out;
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
  const crops = await prisma.crop.findMany({ select: { name: true, harvestGrain: true } });
  return {
    name: l.name, year: l.season.year, grain: lotGrain(l), crops: lotCropNames(l, crops), warehouse: l.warehouse.name, status: l.status,
    totalBunkers: round2(l.entries.filter((e) => !e.harvestTonnesManual).reduce((s, e) => s + (e.harvestBunkers ?? 0), 0)),
    totalWeighedTonnes: round2(l.weighings.reduce((s, w) => s + w.tonnes, 0)),
    bunkerTonnes: round2(l.bunkerTonnes), closedAt: fmtDateTime(l.closedAt), notes: l.notes
  };
}

export const harvestWriteTools = [
  defineTool({
    name: 'set_crop_harvest_grain',
    title: 'Määra kultuuri saagipartii vili',
    description: 'Määrab kultuurile saagipartii vilja (nt talioder ja suvioder → „Oder“): sama viljaga kultuuridel on hooajal üks saagipartii, üks punkri kaal ja üks laoartikkel. grain = null tähendab kultuuri ennast. Sama hooaja lahtised partiid liidetakse (koristuskanded, kaalumised, kulud); suletud jäävad eraldi. Kasuta enne dryRun = true, näita kasutajale liidetavad partiid (merges) ja salvesta kinnituse järel. Nõuab finantsõigust.',
    readOnly: false,
    when: canWriteLots,
    input: {
      crop: z.string().min(1).describe('Kultuur (list_crops)'),
      grain: z.string().max(80).nullable().describe('Vili, nt "Oder"; null = kultuur ise'),
      dryRun: z.boolean().optional().describe('true = ainult eelvaade, midagi ei muudeta')
    },
    run: async (a) => {
      const crops = await prisma.crop.findMany({ select: { id: true, name: true } });
      const crop = pickOne('Kultuur', a.crop, crops.map((c) => ({ id: c.id, label: c.name, keys: [c.name] })));
      const grain = a.grain?.trim() || null;
      const r = await lotWrite(() => tenantTransaction((tx) => (a.dryRun ? previewGrainMerge(tx, crop.id, grain) : applyGrainMerge(tx, crop.id, grain))));
      const saved = a.dryRun ? null : await prisma.crop.findUniqueOrThrow({ where: { id: crop.id }, select: { harvestGrain: true } });
      return { crop: crop.label, grain: saved ? saved.harvestGrain ?? crop.label : grain ?? crop.label, saved: !a.dryRun, ...r };
    }
  }),
  defineTool({
    name: 'create_harvest_lot',
    title: 'Loo saagipartii',
    description: 'Loob saagipartii: nimi, hooaeg, kultuur ja vaikimisi hoidla (ladu; mitte põllu ladu). Kultuuril on hooajas üks partii ja see tekib koristuskande lisamisel ise, seega on käsitsi loomist harva vaja. Toodanguartikkel luuakse/leitakse kultuuri järgi. Nõuab finantsõigust ja aktiivset litsentsi.',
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
    description: 'Muudab partii nime, hoidlat või märkust ning sulgeb (status: "CLOSE") või avab uuesti ("REOPEN"). Sulge siis, kui kultuur on koristatud ja kogu saak kaalutud: sulgemine jagab kaalu punkritele (märkega „Põld kaalutud“ põllud saavad oma koormad, teised ülejäänud kaalu keskmise), arvutab põldude saagikuse ja kannab punkrid partii laost tonnideks; selleks peavad kaalumised olemas olema. Suletud partiile ei saa kaalumisi lisada ega kustutada. Enne sulgemist kontrolli get_harvest_lot-iga punkreid ja kaalumisi ning kinnita kasutajaga. Nõuab finantsõigust.',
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
    name: 'set_harvest_lot_external_fields',
    title: 'Saagipartii importimata põllud',
    description: 'Seab lahtisele saagipartiile rea „Importimata põllud“: punkrid ja koristatud pindala põldudelt, mida Terises veel pole (nt operaatori PRIA põldude või põllutööde fail on importimata), kuid mille vili on kaalumistes (Kevili koormad) sees. Need punkrid lähevad punkri kaalu ja kuivatuskulu jaotusse, nii et olemasolevad põllud saavad õige saagikuse; kaardile, pindaladesse ja PRIA-sse need ei lähe. bunkers = 0 või null eemaldab rea (tee seda, kui päris põllud ja koristuskanded on imporditud). Väärtused asendavad senised (mitte ei liida). Nõuab finantsõigust.',
    readOnly: false,
    when: canWriteLots,
    input: {
      ...lotInput,
      bunkers: z.number().min(0).nullable().describe('Punkrite arv importimata põldudelt kokku; 0/null eemaldab'),
      areaHa: z.number().positive().optional().describe('Importimata põldude koristatud pindala (ha); kohustuslik, kui bunkers > 0'),
      notes: z.string().max(500).optional().describe('Märkus, nt operaator ja põllud')
    },
    run: async (a) => {
      const lot = await resolveLot(a.lot, a.year);
      await lotWrite(() => tenantTransaction((tx) => setLotExternal(tx, lot.id, { bunkers: a.bunkers, areaHa: a.areaHa ?? null, notes: a.notes?.trim() || null })));
      const o = await tenantTransaction((tx) => lotOverview(tx, lot.id));
      const avg = lotAverageYield(o.fields, o.external);
      return {
        ...(await lotState(lot.id)), externalFields: o.external, averageBunkerTonnes: round2(o.averageBunkerTonnes),
        averageYieldTHa: round2(avg.tHa), averageYieldFinal: avg.final,
        fields: o.fields.map((f) => ({ field: fieldLabel({ num: f.fieldNum, name: f.fieldName }), bunkers: round2(f.bunkers), tonnes: round2(f.tonnes), yieldTHa: round2(f.yieldTHa), known: f.known }))
      };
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
    description: 'Lisab lahtisele saagipartiile kaalumise: põllult või kuivatist tulnud vilja puhas kaal pärast kuivatamist, ladu ja soovi korral põllud, kust vili tuli. Oma salvest mujale viidud vili on laoülekanne (create_stock_transfer), mitte kaalumine: muidu läheks saak topelt. Kevili koormad imporditakse rakenduses failist. Nõuab finantsõigust.',
    readOnly: false,
    when: canWriteLots,
    input: {
      ...lotInput,
      tonnes: z.number().positive().describe('Puhas kaal tonnides (pärast kuivatamist)'),
      warehouse: z.string().optional().describe('Ladu, kuhu vili läks (vaikimisi partii ladu)'),
      fields: weighingFieldsInput.optional().describe('Põllud, kust vili tuli; jäta ära, kui pole teada'),
      date: z.string().optional().describe('Kaalumise kuupäev pp.kk.aaaa (vaikimisi täna)'),
      notes: z.string().max(1000).optional().describe('Märkus (nt kaalusedeli nr, niiskus)')
    },
    run: async (a) => {
      const lot = await resolveLot(a.lot, a.year);
      const date = parseDateInput(a.date, 'date') ?? tallinnToday();
      const warehouseId = a.warehouse ? await resolveWarehouse(a.warehouse) : null;
      const fields = await resolveWeighingFields(lot.id, a.fields);
      const w = await lotWrite(() => tenantTransaction((tx) => addWeighing(tx, lot.id, { date, tonnes: a.tonnes, notes: a.notes?.trim() || null, warehouseId, fields })));
      return { weighing: { id: w.id, date: fmtDate(w.date), tonnes: round2(w.tonnes), notes: w.notes }, lot: await lotState(lot.id) };
    }
  }),
  defineTool({
    name: 'set_harvest_lot_fields',
    title: 'Märgi koorma põllud või põld kaalutuks',
    description: 'Märgib lahtises saagipartiis kaalumisele põllud (weighingId + fields; tühi loend eemaldab) või põllu kaalutuks (field + weighed). „Põld kaalutud“ tähendab, et põllu kõik koormad on põlluga märgitud: siis arvutatakse selle põllu saagikus kohe ainult tema koormatest. Küsi kasutajalt kinnitust, et põllu kõik koormad on kirjas. Nõuab finantsõigust.',
    readOnly: false,
    when: canWriteLots,
    input: {
      ...lotInput,
      weighingId: z.string().optional().describe('Kaalumise id (get_harvest_lot → weighings[].id)'),
      fields: weighingFieldsInput.optional().describe('Kaalumise põllud (asendab senised)'),
      field: z.string().optional().describe('Põld, mille märget „Põld kaalutud“ muuta'),
      weighed: z.boolean().optional().describe('true = põld kaalutud, false = eemalda märge')
    },
    run: async (a) => {
      const byWeighing = !!a.weighingId && !!a.fields;
      const byField = !!a.field && a.weighed !== undefined;
      if (!byWeighing && !byField) throw new ToolInputError('Anna weighingId ja fields või field ja weighed');
      const lot = await resolveLot(a.lot, a.year);
      const fields = byWeighing ? await resolveWeighingFields(lot.id, a.fields) : [];
      const field = byField ? await resolveLotField(lot.id, a.field!) : null;
      const o = await lotWrite(() => tenantTransaction(async (tx) => {
        if (byWeighing) await setWeighingFields(tx, lot.id, a.weighingId!, fields);
        if (field) await setFieldWeighed(tx, lot.id, field.id, a.weighed!);
        return lotOverview(tx, lot.id);
      }));
      return {
        lot: lot.label,
        fields: o.fields.map((f) => ({ field: fieldLabel({ num: f.fieldNum, name: f.fieldName }), bunkers: round2(f.bunkers), taggedTonnes: round2(f.taggedTonnes), weighed: f.weighed, known: f.known, yieldTHa: round2(f.yieldTHa) }))
      };
    }
  }),
  defineTool({
    name: 'move_harvest_lot_weighing_to_store',
    title: 'Kevili koorem salvest',
    description: 'Märgib lahtise saagipartii Kevili koorma salvest viiduks: koorem oli varasema saagi vili (nt eelmise aasta vili salvest), mitte selle partii saak. Kaalumine eemaldatakse partiist (ei lähe punkri kaalu ega saagikuse arvestusse) ja asemele tuleb laoülekanne salvest (fromWarehouse) Kevili lattu. Ainult Kevili koormaga kaalumine. Kinnita enne kasutajaga (näita saatelehte, kuupäeva, tonne ja salve). Nõuab finantsõigust.',
    readOnly: false,
    when: canWriteLots,
    input: {
      ...lotInput,
      weighingId: z.string().min(1).describe('Kaalumise id (get_harvest_lot → weighings[].id)'),
      fromWarehouse: z.string().min(1).describe('Ladu/salv, kus vili enne seisis (list_warehouses)')
    },
    run: async (a) => {
      const lot = await resolveLot(a.lot, a.year);
      const fromId = await resolveWarehouse(a.fromWarehouse);
      await lotWrite(() => tenantTransaction((tx) => moveLoadToStore(tx, lot.id, a.weighingId, fromId)));
      return { moved: true, ...(await lotState(lot.id)) };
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
