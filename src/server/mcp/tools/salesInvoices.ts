// src/server/mcp/tools/salesInvoices.ts — müügiarved: nimekiri, detailid, salvestamine ja PDF-ist loomine. Ainult finantsjuhile ja adminile.
import { z } from 'zod';
import { prisma, tenantTransaction } from '../../db.ts';
import type { TxClient } from '../../db.ts';
import { defineTool, canSeeFinance, type McpContext } from '../context.ts';
import { pickOne, fmtDate, limitRows, parseDateInput, ToolInputError } from '../format.ts';
import { SalesInvoiceError, listSalesInvoices, salesInvoiceDto, saveSalesInvoice } from '../../salesInvoices.ts';
import { proposalFromPdfText } from '../../salesInvoicePdf.ts';
import { parseSalesInvoiceInput } from '../../../services/salesInvoiceRules.ts';
import { ownerRefOf } from '../../attachments.ts';
import type { EnrichedProposal, SalesInvoiceDto, SalesInvoiceInput } from '../../../types/salesInvoice.ts';

const canWrite = (ctx: McpContext): boolean => canSeeFinance(ctx) && !ctx.license.readOnly;
const iso = (d: Date) => d.toISOString().slice(0, 10);
const round2 = (n: number) => Math.round(n * 100) / 100;
const SUM_TOLERANCE = 0.01;

async function salesWrite<T>(fn: (tx: TxClient) => Promise<T>): Promise<T> {
  try {
    return await tenantTransaction(fn, { timeout: 60000 });
  } catch (err) {
    if (err instanceof SalesInvoiceError) throw new ToolInputError(err.message);
    throw err;
  }
}

async function pickBuyer(query: string): Promise<string> {
  const rows = await prisma.relatedParty.findMany({ where: { roles: { has: 'CUSTOMER' } }, select: { id: true, name: true, code: true } });
  return pickOne('Ostja', query, rows.map((p) => ({ id: p.id, label: p.name, keys: [p.id, ...(p.code ? [p.code] : [])] }))).id;
}
async function pickWarehouse(query: string): Promise<string> {
  const rows = await prisma.warehouse.findMany({ select: { id: true, name: true } });
  return pickOne('Ladu', query, rows.map((w) => ({ id: w.id, label: w.name, keys: [w.id] }))).id;
}
async function pickArticle(query: string): Promise<string> {
  const rows = await prisma.article.findMany({ select: { id: true, name: true } });
  return pickOne('Artikkel', query, rows.map((x) => ({ id: x.id, label: x.name, keys: [x.id] }))).id;
}

const summary = (d: SalesInvoiceDto) => ({
  id: d.id, invoiceNo: d.invoiceNo, date: fmtDate(new Date(`${d.date}T00:00:00Z`)), dueDate: d.dueDate ? fmtDate(new Date(`${d.dueDate}T00:00:00Z`)) : null,
  buyer: d.buyerName, warehouse: d.warehouseName, creditOf: d.creditOfNo, vatRate: d.vatRate,
  totalNet: d.totalNet, vat: d.vat, totalGross: d.totalGross, costTotal: d.costTotal, marginTotal: d.marginTotal,
  quantities: d.quantities, articles: d.articleNames, linesCount: d.lines.length, notes: d.notes
});
const detail = (d: SalesInvoiceDto) => ({
  ...summary(d), contractNo: d.contractNo, factoringContractNo: d.factoringContractNo,
  lines: d.lines.map((l) => ({
    article: l.articleName, unit: l.unit, description: l.description, buyerCode: l.buyerCode, quantity: l.quantity, unitPrice: l.unitPrice, amount: l.amount,
    waybillNo: l.waybillNo, warehouse: l.warehouseName, fifoCost: l.fifoCost, margin: l.margin
  }))
});

const lineSchema = z.object({
  article: z.string().min(1).describe('Artikli nimi (list_articles)'),
  description: z.string().optional().describe('Rea kirjeldus'),
  buyerCode: z.string().optional().describe('Ostja toote kood arvel'),
  quantity: z.number().optional().describe('Kogus artikli ühikus (tonn jne); jäta ära, kui rida on ainult raha. Kogusega laokaup kantakse laost maha'),
  unitPrice: z.number().optional().describe('Ühikuhind'),
  amount: z.number().describe('Rea summa käibemaksuta'),
  waybillNo: z.string().optional().describe('Kevili saatelehe nr: seob rea selle koormaga (koormat saab müüa kuni selle netokaaluni)'),
  warehouse: z.string().optional().describe('Ladu, kust see rida maha kantakse, kui erineb arve laost')
});

export const salesInvoiceTools = [
  defineTool({
    name: 'list_sales_invoices',
    title: 'Müügiarved',
    description: 'Müügiarved (ainult finantsõigusega): arve nr, kuupäev, ostja, ladu, summad (totalNet käibemaksuta, vat, totalGross), müüdud kogused ühikute kaupa, artiklid, omahind (FIFO) ja kate. costTotal/marginTotal = null tähendab, et mõne laoartikli omahind on hindamata. Filtrid: buyer (ostja nimi või registrikood), article (artikli nimi), from/to (pp.kk.aaaa), query (arve nr või märkus).',
    readOnly: true,
    when: canSeeFinance,
    input: {
      buyer: z.string().optional().describe('Ostja nimi või registrikood'),
      article: z.string().optional().describe('Artikli nimi'),
      from: z.string().optional().describe('Alates kuupäev pp.kk.aaaa'),
      to: z.string().optional().describe('Kuni kuupäev pp.kk.aaaa'),
      query: z.string().optional().describe('Arve nr või märkuse osa'),
      limit: z.number().int().min(1).max(1000).optional().describe('Ridade arv (vaikimisi 200)')
    },
    run: async (a) => {
      const from = parseDateInput(a.from, 'from');
      const to = parseDateInput(a.to, 'to');
      const filter = {
        ...(a.buyer ? { buyerId: await pickBuyer(a.buyer) } : {}),
        ...(a.article ? { articleId: await pickArticle(a.article) } : {}),
        ...(from ? { from: iso(from) } : {}), ...(to ? { to: iso(to) } : {}), ...(a.query ? { q: a.query } : {})
      };
      const rows = await tenantTransaction((tx) => listSalesInvoices(tx, filter));
      const out = limitRows(rows, a.limit);
      return { total: out.total, shown: out.shown, rows: out.rows.map(summary) };
    }
  }),
  defineTool({
    name: 'get_sales_invoice',
    title: 'Müügiarve detailid',
    description: 'Ühe müügiarve täisvaade (ainult finantsõigusega): read (artikkel, kogus, hind, summa, saateleht, ladu), rea omahind (fifoCost) ja kate (margin), arve kokkuvõte. Anna id (list_sales_invoices) või arve number (invoiceNo; kui sama number on mitmel ostjal, lisa buyer).',
    readOnly: true,
    when: canSeeFinance,
    input: {
      id: z.string().optional().describe('Arve id (list_sales_invoices → id)'),
      invoiceNo: z.string().optional().describe('Arve number'),
      buyer: z.string().optional().describe('Ostja, kui sama arve number on mitmel ostjal')
    },
    run: async (a) => {
      if (!a.id && !a.invoiceNo) throw new ToolInputError('Anna arve id või arve number (invoiceNo)');
      const dto = await tenantTransaction(async (tx) => {
        let id = a.id ?? null;
        if (!id) {
          const buyerId = a.buyer ? await pickBuyer(a.buyer) : undefined;
          const hits = await tx.salesInvoice.findMany({ where: { invoiceNo: a.invoiceNo!.trim(), ...(buyerId ? { buyerId } : {}) }, select: { id: true, buyer: { select: { name: true } } } });
          if (hits.length === 0) throw new ToolInputError(`Müügiarvet ${a.invoiceNo} ei leitud`);
          if (hits.length > 1) throw new ToolInputError(`Arve nr ${a.invoiceNo} on mitmel ostjal (${hits.map((h) => h.buyer.name).join('; ')}) — lisa buyer`);
          id = hits[0].id;
        }
        return salesInvoiceDto(tx, id);
      }).catch((err) => { if (err instanceof SalesInvoiceError) throw new ToolInputError(err.message); throw err; });
      return detail(dto);
    }
  }),
  defineTool({
    name: 'save_sales_invoice',
    title: 'Müügiarve salvestamine',
    description: 'Loob müügiarve või (koos id-ga) asendab olemasoleva — read asendatakse täielikult, seega anna kõik read. Nõuab finantsõigust. Kogusega laokaup (nt vili) kantakse arve laost maha, laokanded ehitatakse uuesti; kreeditarve (creditOfInvoiceNo) võtab kauba lattu tagasi ja ainult sellel võivad olla negatiivsed kogused ja summad. Rea waybillNo seob rea Kevili koormaga (koormat ei saa müüa üle netokaalu). Näita enne salvestamist kasutajale arve ja kinnita. Tagastab salvestatud arve (nagu get_sales_invoice). Kuupäevad pp.kk.aaaa.',
    readOnly: false,
    when: canWrite,
    input: {
      id: z.string().optional().describe('Olemasoleva arve id muutmiseks; tühi = uus arve'),
      invoiceNo: z.string().min(1).describe('Arve number'),
      date: z.string().describe('Arve kuupäev pp.kk.aaaa'),
      dueDate: z.string().optional().describe('Maksetähtaeg pp.kk.aaaa'),
      buyer: z.string().min(1).describe('Ostja (nimi või registrikood; peab olema roll CUSTOMER, vt list_related_parties)'),
      warehouse: z.string().min(1).describe('Ladu, kust kogusega read maha kantakse (list_warehouses)'),
      vatRate: z.number().min(0).max(100).optional().describe('Käibemaksu % (vaikimisi 24)'),
      contractNo: z.string().optional().describe('Lepingu nr'),
      factoringContractNo: z.string().optional().describe('Faktooringulepingu nr'),
      creditOfInvoiceNo: z.string().optional().describe('Kreeditarve korral algse arve number'),
      notes: z.string().optional().describe('Märkused'),
      lines: z.array(lineSchema).min(1).max(200).describe('Arve read')
    },
    run: async (a) => {
      const date = parseDateInput(a.date, 'date');
      if (!date) throw new ToolInputError('Arve kuupäev on kohustuslik');
      const dueDate = parseDateInput(a.dueDate, 'dueDate');
      const buyerId = await pickBuyer(a.buyer);
      const warehouseId = await pickWarehouse(a.warehouse);
      let creditOfId: string | null = null;
      if (a.creditOfInvoiceNo) {
        const orig = await prisma.salesInvoice.findMany({ where: { invoiceNo: a.creditOfInvoiceNo.trim(), buyerId }, select: { id: true } });
        if (orig.length !== 1) throw new ToolInputError(`Algset arvet ${a.creditOfInvoiceNo} sellelt ostjalt ei leitud`);
        creditOfId = orig[0].id;
      }
      const lines = [];
      for (const l of a.lines) {
        let grainLoadId: string | null = null;
        if (l.waybillNo) {
          const load = await prisma.grainLoad.findFirst({ where: { waybillNo: l.waybillNo.trim() }, select: { id: true } });
          if (!load) throw new ToolInputError(`Saatelehe ${l.waybillNo} koormat ei leitud`);
          grainLoadId = load.id;
        }
        lines.push({
          articleId: await pickArticle(l.article), description: l.description, buyerCode: l.buyerCode, quantity: l.quantity, unitPrice: l.unitPrice,
          amount: l.amount, grainLoadId, warehouseId: l.warehouse ? await pickWarehouse(l.warehouse) : null
        });
      }
      const parsed = parseSalesInvoiceInput({
        invoiceNo: a.invoiceNo, date: iso(date), dueDate: dueDate ? iso(dueDate) : null, buyerId, warehouseId, vatRate: a.vatRate,
        contractNo: a.contractNo, factoringContractNo: a.factoringContractNo, creditOfId, notes: a.notes, lines
      });
      if (!parsed.ok) throw new ToolInputError(parsed.error);
      const dto = await salesWrite(async (tx) => salesInvoiceDto(tx, await saveSalesInvoice(tx, a.id ?? null, parsed.input)));
      return { saved: true, invoice: detail(dto) };
    }
  }),
  defineTool({
    name: 'create_sales_invoice_from_pdf',
    title: 'Müügiarve PDF-ist',
    description: 'Loeb müügiarve ridade kaupa olemasolevast PDF-manusest (list_attachments → hasText; praegu tuntakse Kevili arve vormi) ja loob selle põhjal müügiarve. Nõuab finantsõigust. Alati tee esmalt confirm = false: tagastab ettepaneku (arve päis, read, summad) ning puuduolevad asjad (missing: ostja, rea artikkel, ladu) ja hoiatused (sh kui ridade summa ei klapi PDF-i summaga — PDF-ist loetud read võivad olla puudulikud, kontrolli enne salvestamist). Näita kasutajale ja salvesta alles tema kinnitusel confirm = true. Puuduva saab täita: buyer (nimi, registrikood või id), warehouse (ladu), lineArticles ([{ line: rea nr 1-st, article: artikli nimi või id }]). confirm = true keeldub, kui midagi on puudu. Manus jääb oma praegusele omanikule (seda ei liigutata ega kopeerita) — ütle seda kasutajale.',
    readOnly: false,
    when: canWrite,
    input: {
      attachmentId: z.string().min(1).describe('PDF-manuse id (list_attachments)'),
      confirm: z.boolean().describe('false = ainult ettepanek ja puuduolevad asjad; true = salvesta arve'),
      buyer: z.string().optional().describe('Ostja, kui PDF-ist ei leitud (nimi, registrikood või id)'),
      warehouse: z.string().optional().describe('Ladu, kui PDF-ist ei selgunud'),
      lineArticles: z.array(z.object({ line: z.number().int().min(1), article: z.string().min(1) })).optional().describe('Artiklid ridadele, mille artiklit ei leitud'),
      acceptSumMismatch: z.boolean().optional().describe('true = salvesta ka siis, kui ridade summa erineb PDF-i summast (kasuta ainult kasutaja kinnitusel)')
    },
    run: async (a) => {
      const att = await prisma.attachment.findUnique({
        where: { id: a.attachmentId },
        select: { fileName: true, kind: true, pdfText: true, soilSampleId: true, workEntryId: true, vehicleId: true, implementId: true, articleId: true, stockDocumentId: true, salesInvoiceId: true }
      });
      if (!att || att.kind !== 'PDF') throw new ToolInputError('PDF-manust ei leitud');
      const parsed = await tenantTransaction((tx) => proposalFromPdfText(tx, att.pdfText));
      if (!parsed.ok) {
        throw new ToolInputError(parsed.reason === 'NO_TEXT' ? 'PDF-ist ei saa teksti lugeda (skannitud?) — sisesta arve käsitsi (save_sales_invoice)' : 'PDF-i arvevormi ei tuntud — sisesta arve käsitsi (save_sales_invoice)');
      }
      const p: EnrichedProposal = parsed.proposal;
      const buyerId = a.buyer ? await pickBuyer(a.buyer) : p.buyerId;
      const warehouseId = a.warehouse ? await pickWarehouse(a.warehouse) : p.warehouseId;
      const articleOverride = new Map<number, string>();
      for (const o of a.lineArticles ?? []) {
        if (o.line > p.lines.length) throw new ToolInputError(`Rida ${o.line} pole (ridu on ${p.lines.length})`);
        articleOverride.set(o.line, await pickArticle(o.article));
      }
      const lines = p.lines.map((l, i) => ({ ...l, articleId: articleOverride.get(i + 1) ?? l.articleId }));

      const missing: string[] = [];
      if (!buyerId) missing.push(`ostja (PDF-i ostja ${p.buyerName ?? ''}${p.buyerRegCode ? ` reg ${p.buyerRegCode}` : ''} pole ostjana registris; anna buyer)`);
      if (!warehouseId) missing.push('ladu (anna warehouse)');
      lines.forEach((l, i) => { if (!l.articleId) missing.push(`rea ${i + 1} artikkel (${l.description}; anna lineArticles)`); });

      const warnings: string[] = [];
      const lineSum = round2(lines.reduce((s, l) => s + l.amount, 0));
      const sumMismatch = Math.abs(lineSum - p.totalNet) > SUM_TOLERANCE;
      if (sumMismatch) warnings.push(`Ridade summa ${lineSum} € ei klapi PDF-i summaga käibemaksuta ${p.totalNet} € (vahe ${round2(lineSum - p.totalNet)} €) — PDF-ist võis mõni rida lugemata jääda. Kontrolli PDF-i.`);
      if (buyerId) {
        const dup = await prisma.salesInvoice.findFirst({ where: { buyerId, invoiceNo: p.invoiceNo }, select: { id: true } });
        if (dup) warnings.push(`Arve ${p.invoiceNo} on selle ostja kohta juba sisestatud (id ${dup.id}); salvestamine ebaõnnestub.`);
      }
      const owner = ownerRefOf(att);
      const attachmentNote = `Manus „${att.fileName}“ jääb oma praegusele omanikule (${owner.type}); seda ei liigutata ega kopeerita arve külge.`;

      if (!a.confirm) {
        return {
          saved: false,
          proposal: {
            invoiceNo: p.invoiceNo, date: fmtDate(new Date(`${p.date}T00:00:00Z`)), dueDate: p.dueDate ? fmtDate(new Date(`${p.dueDate}T00:00:00Z`)) : null,
            buyerName: p.buyerName, buyerRegCode: p.buyerRegCode, buyerId, warehouseId, contractNo: p.contractNo, factoringContractNo: p.factoringContractNo,
            vatRate: p.vatRate, totalNet: p.totalNet, vat: p.vat, totalGross: p.totalGross, linesSum: lineSum,
            lines: lines.map((l, i) => ({ line: i + 1, description: l.description, buyerCode: l.buyerCode, unit: l.unit, quantity: l.quantity, unitPrice: l.unitPrice, amount: l.amount, waybillNo: l.waybillNo, articleId: l.articleId, grainLoadId: l.grainLoadId }))
          },
          missing, warnings, ready: missing.length === 0 && !sumMismatch, attachmentNote
        };
      }

      if (missing.length > 0) throw new ToolInputError(`Arvet ei saa salvestada, puudu: ${missing.join('; ')}`);
      if (sumMismatch && !a.acceptSumMismatch) throw new ToolInputError(`${warnings[0]} Kui kasutaja kinnitab, et see on õige, korda acceptSumMismatch = true.`);
      const input: SalesInvoiceInput = (() => {
        const r = parseSalesInvoiceInput({
          invoiceNo: p.invoiceNo, date: p.date, dueDate: p.dueDate, buyerId, warehouseId, vatRate: p.vatRate, contractNo: p.contractNo, factoringContractNo: p.factoringContractNo,
          notes: null,
          lines: lines.map((l) => ({ articleId: l.articleId, description: l.description, buyerCode: l.buyerCode, quantity: l.quantity, unitPrice: l.unitPrice, amount: l.amount, grainLoadId: l.grainLoadId, warehouseId: l.warehouseId }))
        });
        if (!r.ok) throw new ToolInputError(r.error);
        return r.input;
      })();
      const dto = await salesWrite(async (tx) => salesInvoiceDto(tx, await saveSalesInvoice(tx, null, input)));
      return { saved: true, invoice: detail(dto), warnings, attachmentNote };
    }
  })
];
