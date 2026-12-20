// src/server/mcp/tools/attachments.ts — manused (pildid ja PDF-id): nimekiri ja sisu. Ainult lugemine.
import { readFile } from 'node:fs/promises';
import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { prisma } from '../../db.ts';
import { canSeeFinance, defineTool, ToolContent, type McpContext } from '../context.ts';
import { fieldLabel, fmtDateTime, limitRows, parseDateInput, pickOne, ToolInputError } from '../format.ts';
import { ATTACHMENT_OWNER_TYPES, isGeoPoint, ownerNeedsFinance } from '../../../services/attachmentTypes.ts';
import { OWNER_COLUMN, ownerRefOf, SALES_INVOICE_OWNER_MESSAGE } from '../../attachments.ts';
import { tallinnDayStartIso } from '../../../services/attachmentMeta.ts';
import { OWNER_LABEL_INCLUDE, ownerLabelOf } from '../../attachmentLabels.ts';
import { resolveStoragePath, thumbKeyFor } from '../../attachmentStorage.ts';
import { signUploadToken, uploadUrlFor, UPLOAD_LINK_TTL_MS, NO_UPLOAD_SECRET } from '../uploadLink.ts';
import { secretsKey } from '../../weather/credentials.ts';

export const PDF_CHUNK_CHARS = 20_000;
const MAX_IMAGE_BYTES_FOR_AI = 3_500_000; // base64 on ~4/3 suurem; API piir on 5 MB pildi kohta
const MAX_ROWS_IN_MEMORY = 5000;
const limit = z.number().int().min(1).max(1000).optional().describe('Ridade arv (vaikimisi 200)');

export const attachmentTools = [
  defineTool({
    name: 'list_attachments',
    title: 'Manused (pildid ja PDF-id)',
    description: 'Mullaproovide, põllutööde kannete (sh seire), masinate, haakeriistade, artiklite (nt väetise sertifikaat, analüüsi protokoll, tootekaart) ja laokannete (nt tarne saateleht või analüüs; ainult finantsõigusega) külge lisatud pildid ja PDF-id: id, omanik, failinimi, tüüp (image/pdf), kirjeldus, pildistamise aeg, asukoht (lat/lng, kui pildil on) ja hasText (PDF-ist on tekst loetav). Sisu avab get_attachment. Filtrid: ownerType, owner (mullaproovi number/nimi, masina/haakeriista/artikli nimi), article (artikli nimi: artikli enda ja selle artikliga laokannete manused — kasuta, kui on vaja kandel kasutatud materjali dokumente), field (põld), from/to (pp.kk.aaaa; pildi võtmise või lisamise aeg), kind.',
    input: {
      ownerType: z.enum(ATTACHMENT_OWNER_TYPES).optional().describe('Omaniku liik: soilSample, workEntry, vehicle, implement, article, stockDocument, salesInvoice'),
      owner: z.string().optional().describe('Mullaproovi number või nimi, masina, haakeriista või artikli nimi (osaline)'),
      article: z.string().optional().describe('Artikli nimi (osaline või täpne): artikli enda manused ja nende laokannete manused, mille ridadel see artikkel on'),
      field: z.string().optional().describe('Põllu nimi või number (mullaproovid ja kanded sellel põllul)'),
      from: z.string().optional().describe('Alates (pp.kk.aaaa)'),
      to: z.string().optional().describe('Kuni, kaasa arvatud (pp.kk.aaaa)'),
      kind: z.enum(['image', 'pdf']).optional().describe('Ainult pildid või ainult PDF-id'),
      limit
    },
    run: async (a, ctx) => {
      const finance = canSeeFinance(ctx);
      if (a.ownerType && ownerNeedsFinance(a.ownerType) && !finance) throw new ToolInputError(a.ownerType === 'salesInvoice' ? `${SALES_INVOICE_OWNER_MESSAGE} (vaja finantsõigust)` : 'Laokannete manused on nähtavad ainult finantsõigusega');
      const from = parseDateInput(a.from, 'from');
      const to = parseDateInput(a.to, 'to');
      const and: Prisma.AttachmentWhereInput[] = [];
      if (a.kind) and.push({ kind: a.kind === 'pdf' ? 'PDF' : 'IMAGE' });
      if (a.ownerType) and.push({ [OWNER_COLUMN[a.ownerType]]: { not: null } });
      if (!finance) and.push({ stockDocumentId: null, salesInvoiceId: null });
      if (a.article) {
        const articles = await prisma.article.findMany({ select: { id: true, name: true } });
        const hit = pickOne('Artikkel', a.article, articles.map((x) => ({ id: x.id, label: x.name, keys: [x.name] })));
        and.push({ OR: [{ articleId: hit.id }, ...(finance ? [{ stockDocument: { lines: { some: { articleId: hit.id } } } }] : [])] });
      }
      if (from || to) {
        // takenAt on ajahetk: piirid on Tallinna kalendripäeva piirid (poolavatud vahemik)
        const ymd = (d: Date) => d.toISOString().slice(0, 10);
        const range = {
          ...(from ? { gte: new Date(tallinnDayStartIso(ymd(from))) } : {}),
          ...(to ? { lt: new Date(tallinnDayStartIso(ymd(to), 1)) } : {})
        };
        and.push({ OR: [{ takenAt: range }, { takenAt: null, createdAt: range }] });
      }
      let fieldFilter: { id: number; fieldCode: string } | null = null;
      if (a.field) {
        const fields = await prisma.field.findMany({ select: { id: true, num: true, name: true, fieldCode: true } });
        const hit = pickOne('Põld', a.field, fields.map((f) => ({ id: String(f.id), label: fieldLabel(f), keys: [f.num, f.name, f.fieldCode] })));
        fieldFilter = fields.find((f) => String(f.id) === hit.id) ?? null;
      }
      const needle = a.owner?.trim().toLowerCase();
      const where: Prisma.AttachmentWhereInput = and.length ? { AND: and } : {};
      // omaniku nimi ja põld filtreeritakse mälus (silt tuleb seotud kirjetest); muul juhul piirab andmebaas
      const inMemory = !!needle || !!fieldFilter;
      const n = Math.min(Math.max(1, Math.floor(a.limit ?? 200)), 1000);
      const dbTotal = inMemory ? 0 : await prisma.attachment.count({ where });
      const rows = await prisma.attachment.findMany({
        where, include: OWNER_LABEL_INCLUDE, omit: { pdfText: true },
        orderBy: [{ takenAt: { sort: 'desc', nulls: 'last' } }, { createdAt: 'desc' }],
        take: inMemory ? MAX_ROWS_IN_MEMORY : n
      });
      const kept = rows.filter((r) => {
        if (needle && !ownerLabelOf(r).toLowerCase().includes(needle) && !(r.soilSample?.sampleNumber ?? '').toLowerCase().includes(needle)) return false;
        if (fieldFilter) {
          const inSample = r.soilSample?.fieldCode === fieldFilter.fieldCode;
          const inEntry = r.workEntry?.fieldWork.fieldSeason.fieldId === fieldFilter.id;
          if (!inSample && !inEntry) return false;
        }
        return true;
      });
      const out = inMemory ? limitRows(kept, a.limit) : { total: dbTotal, shown: kept.length, rows: kept };
      const withText = new Set(
        (await prisma.attachment.findMany({ where: { id: { in: out.rows.map((r) => r.id) }, AND: [{ pdfText: { not: null } }, { pdfText: { not: '' } }] }, select: { id: true } })).map((r) => r.id)
      );
      return {
        total: out.total,
        shown: out.shown,
        rows: out.rows.map((r) => {
          const loc = isGeoPoint(r.location) ? { lat: r.location.coordinates[1], lng: r.location.coordinates[0] } : null;
          return {
            id: r.id, ownerType: ownerRefOf(r).type, owner: ownerLabelOf(r), fileName: r.fileName, kind: r.kind === 'PDF' ? 'pdf' : 'image',
            description: r.description, takenAt: fmtDateTime(r.takenAt), location: loc, hasText: withText.has(r.id), sizeKb: Math.round(r.sizeBytes / 1024)
          };
        })
      };
    }
  }),
  defineTool({
    name: 'get_attachment',
    title: 'Manuse sisu',
    description: `Avab manuse id järgi (id tuleb list_attachments vastusest). Pilt tuleb pildina. PDF tuleb tekstina osade kaupa (kuni ${PDF_CHUNK_CHARS} märki korraga): vastuses on totalChars ja nextOffset — järgmise osa saamiseks anna see offset'ina. Skannitud PDF-il teksti pole (OCR-i ei tehta).`,
    input: {
      id: z.string().min(1).describe('Manuse id'),
      offset: z.number().int().min(0).optional().describe('PDF-i teksti algus märgi järgi (vaikimisi 0)')
    },
    run: async (a, ctx) => {
      const row = await prisma.attachment.findUnique({ where: { id: a.id } });
      if (!row || ((row.stockDocumentId || row.salesInvoiceId) && !canSeeFinance(ctx))) throw new ToolInputError('Manust ei leitud');
      if (row.kind === 'IMAGE') {
        const tooBig = row.sizeBytes > MAX_IMAGE_BYTES_FOR_AI;
        if (tooBig && !row.hasThumbnail) throw new ToolInputError('Pilt on AI jaoks liiga suur');
        const data = await (async () => readFile(resolveStoragePath(tooBig ? thumbKeyFor(row.storageKey) : row.storageKey)))().catch(() => {
          throw new ToolInputError('Faili ei leitud kettalt');
        });
        const meta = {
          id: row.id, fileName: row.fileName, description: row.description, takenAt: fmtDateTime(row.takenAt),
          ...(tooBig ? { note: 'Originaalpilt on liiga suur; näidatud on eelvaade' } : {})
        };
        return new ToolContent([
          { type: 'text', text: JSON.stringify(meta) },
          { type: 'image', data: data.toString('base64'), mimeType: tooBig ? 'image/jpeg' : row.mimeType }
        ]);
      }
      if (!row.pdfText) throw new ToolInputError('PDF-is pole loetavat teksti (võib olla skannitud pilt); OCR-i ei tehta');
      const offset = a.offset ?? 0;
      const text = row.pdfText.slice(offset, offset + PDF_CHUNK_CHARS);
      const next = offset + text.length;
      return { id: row.id, fileName: row.fileName, totalChars: row.pdfText.length, offset, nextOffset: next < row.pdfText.length ? next : null, text };
    }
  }),
  defineTool({
    name: 'create_attachment_upload_link',
    title: 'Faili lisamise link',
    description: `Loob lühiajalise (${UPLOAD_LINK_TTL_MS / 60000} min) lingi, millega kasutaja lisab faili (PDF kuni 20 MB; JPEG/PNG/WebP pilt kuni 8 MB) ühe kirje külge: kanne (workEntry, id list_work_entries / create_work_entry), laokanne (stockDocument, documentId list_stock_movements / create_stock_receipt / create_stock_inventory; ainult finantsõigusega), müügiarve (salesInvoice, id list_sales_invoices / save_sales_invoice; ainult finantsõigusega), mullaproov (soilSample, id list_soil_samples), masin (vehicle), haakeriist (implement) või artikkel (article) — viimased ka nime järgi (owner). AI ise faili üles laadida ei saa: anna link kasutajale — ta avab selle ja valib faili (võib mitu). Kui klient saab käivitada käske, saab faili saata ka otse: curl -F file=@<fail> -F description=<tekst> <link>. Pärast lisamist näeb faili list_attachments / get_attachment. Pildi EXIF-asukohta ja võtmisaega link ei loe — põllupildid lisa rakenduses.`,
    readOnly: false,
    when: (ctx: McpContext) => !ctx.license.readOnly && !!ctx.keyId,
    input: {
      ownerType: z.enum(ATTACHMENT_OWNER_TYPES).describe('Kirje liik: workEntry, stockDocument, salesInvoice, soilSample, vehicle, implement, article'),
      ownerId: z.string().max(64).optional().describe('Kirje id (kanne, laokanne, müügiarve, mullaproov; masin/haakeriist/artikkel võib olla ka nimega owner)'),
      owner: z.string().max(200).optional().describe('Masina, haakeriista või artikli nimi; mullaproovi number'),
      description: z.string().max(500).optional().describe('Faili kirjeldus (nt "Arve 77, Testväetis OÜ"); kasutaja saab lehel muuta')
    },
    run: async (a, ctx) => {
      if (ownerNeedsFinance(a.ownerType) && !canSeeFinance(ctx)) throw new ToolInputError(a.ownerType === 'salesInvoice' ? 'Müügiarvete manuseid saab lisada ainult finantsõigusega' : 'Laokannete manuseid saab lisada ainult finantsõigusega');
      if (!secretsKey()) throw new ToolInputError(NO_UPLOAD_SECRET);
      const byName = async (rows: { id: string | number; name: string; extra?: string[] }[], kind: string) => {
        if (a.ownerId) {
          const hit = rows.find((r) => String(r.id) === a.ownerId);
          if (!hit) throw new ToolInputError(`${kind} id-ga ${a.ownerId} ei leitud`);
          return hit;
        }
        if (!a.owner) throw new ToolInputError('Anna ownerId või owner');
        const pick = pickOne(kind, a.owner, rows.map((r) => ({ id: String(r.id), label: r.name, keys: [r.name, ...(r.extra ?? [])] })));
        return rows.find((r) => String(r.id) === pick.id)!;
      };
      const none = { soilSample: null, workEntry: null, vehicle: null, implement: null, article: null, stockDocument: null };
      let id: string;
      let label: string;
      switch (a.ownerType) {
        case 'workEntry':
        case 'stockDocument': {
          if (!a.ownerId) throw new ToolInputError(a.ownerType === 'workEntry' ? 'Anna kande id (list_work_entries)' : 'Anna laokande documentId (list_stock_movements)');
          const row = a.ownerType === 'workEntry'
            ? await prisma.workEntry.findUnique({ where: { id: a.ownerId }, select: OWNER_LABEL_INCLUDE.workEntry.select })
            : await prisma.stockDocument.findUnique({ where: { id: a.ownerId }, select: OWNER_LABEL_INCLUDE.stockDocument.select });
          if (!row) throw new ToolInputError(`Kirjet id-ga ${a.ownerId} ei leitud`);
          id = a.ownerId;
          label = ownerLabelOf({ ...none, [a.ownerType]: row } as Parameters<typeof ownerLabelOf>[0]);
          break;
        }
        case 'salesInvoice': {
          if (!a.ownerId) throw new ToolInputError('Anna müügiarve id');
          const row = await prisma.salesInvoice.findUnique({ where: { id: a.ownerId }, select: OWNER_LABEL_INCLUDE.salesInvoice.select });
          if (!row) throw new ToolInputError(`Müügiarvet id-ga ${a.ownerId} ei leitud`);
          id = a.ownerId;
          label = ownerLabelOf({ ...none, salesInvoice: row });
          break;
        }
        case 'soilSample': {
          const rows = await prisma.soilSample.findMany({ select: { id: true, sampleNumber: true, sampleName: true, year: true, fieldCode: true } });
          const hit = await byName(rows.map((r) => ({ id: r.id, name: `${r.sampleName ?? r.sampleNumber} (${r.year})`, extra: [r.sampleNumber] })), 'Mullaproov');
          const r = rows.find((x) => x.id === hit.id)!;
          id = String(r.id);
          label = ownerLabelOf({ ...none, soilSample: r });
          break;
        }
        default: {
          const t = a.ownerType;
          const rows = t === 'vehicle' ? await prisma.vehicle.findMany({ select: { id: true, name: true } })
            : t === 'implement' ? await prisma.implement.findMany({ select: { id: true, name: true } })
            : await prisma.article.findMany({ select: { id: true, name: true } });
          const hit = await byName(rows, t === 'vehicle' ? 'Masin' : t === 'implement' ? 'Haakeriist' : 'Artikkel');
          id = String(hit.id);
          label = ownerLabelOf({ ...none, [t]: { name: hit.name } } as Parameters<typeof ownerLabelOf>[0]);
        }
      }
      const expires = Date.now() + UPLOAD_LINK_TTL_MS;
      const url = uploadUrlFor(signUploadToken({ k: ctx.keyId!, t: a.ownerType, o: id, l: label, e: expires, ...(a.description?.trim() ? { d: a.description.trim() } : {}) }));
      return {
        url, owner: label, expiresAt: fmtDateTime(new Date(expires)),
        message: 'Anna link kasutajale: ta avab selle ja valib faili. Link kehtib tund aega ja lisab faile ainult sellele kirjele.'
      };
    }
  })
];
