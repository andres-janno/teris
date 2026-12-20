// src/server/attachmentsApi.ts — manuste HTTP marsruudid (pildid ja PDF-id).
// Üleslaadimine on multipart (attachmentUpload.ts); fail ja eelvaade serveeritakse ainult sisselogitud kasutajale oma ettevõtte piires.
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { pipeline } from 'node:stream/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { Prisma } from '@prisma/client';
import { DELETE_FORBIDDEN_MESSAGE, canDelete, prisma } from './db.ts';
import { json, parseBody } from './http.ts';
import { sessionUserOf } from './authGate.ts';
import { MAX_PDF_BYTES, MAX_THUMB_BYTES, parseOwnerId, parseOwnerType, type LinkedAttachmentDto, type MapPhotoDto } from '../services/attachmentTypes.ts';
import { tallinnDayStartIso } from '../services/attachmentMeta.ts';
import { resolveStoragePath, thumbKeyFor } from './attachmentStorage.ts';
import { UploadError, discardUpload, parseUpload, type ParsedUpload } from './attachmentUpload.ts';
import {
  ATTACHMENT_INCLUDE, financeMessageFor, OWNER_COLUMN, attachmentDto, canAccessOwnerType, contentDisposition, createAttachment, ownerRefOf, parseAttachmentPatch
} from './attachments.ts';
import { OWNER_LABEL_INCLUDE, ownerLabelOf, stockDocumentLabel } from './attachmentLabels.ts';

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
const MAP_LIMIT = 5000;
const isRealDay = (s: string): boolean => {
  if (!ISO_DAY.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
};
const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

const NOT_FOUND = 'Manust ei leitud';

async function sendFile(res: ServerResponse, row: { storageKey: string; mimeType: string; fileName: string }, thumb: boolean, download: boolean): Promise<void> {
  const key = thumb ? thumbKeyFor(row.storageKey) : row.storageKey;
  let full: string;
  let size: number;
  try {
    full = resolveStoragePath(key);
    size = (await stat(full)).size;
  } catch {
    json(res, { error: 'Faili ei leitud' }, 404);
    return;
  }
  res.statusCode = 200;
  res.setHeader('Content-Type', thumb ? 'image/jpeg' : row.mimeType);
  res.setHeader('Content-Length', size);
  res.setHeader('Content-Disposition', contentDisposition(row.fileName, download ? 'attachment' : 'inline'));
  res.setHeader('Cache-Control', 'private, max-age=86400');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  try {
    await pipeline(createReadStream(full), res);
  } catch {
    // klient katkestas allalaadimise — pole serveri viga
  }
}

export async function handleAttachments(req: IncomingMessage, res: ServerResponse, pathname: string, method: string, url: URL): Promise<boolean> {
  if (pathname !== '/api/attachments' && !pathname.startsWith('/api/attachments/')) return false;
  const user = sessionUserOf(req);
  if (!user) {
    json(res, { error: 'Sisselogimine on vajalik' }, 401);
    return true;
  }
  const viewer = { username: user.username, isAdmin: user.isAdmin };
  const financeOk = canAccessOwnerType(user, 'stockDocument') && canAccessOwnerType(user, 'salesInvoice'); // finantsomanike õigus on ühine (ownerNeedsFinance)

  if (pathname === '/api/attachments' && method === 'POST') {
    let upload: ParsedUpload | null = null;
    try {
      upload = await parseUpload(req, { fileBytes: MAX_PDF_BYTES, thumbBytes: MAX_THUMB_BYTES });
      json(res, await createAttachment(upload, user));
    } catch (e) {
      if (e instanceof UploadError) json(res, { error: e.message }, e.status);
      else throw e;
    } finally {
      await discardUpload(upload);
    }
    return true;
  }

  if (pathname === '/api/attachments' && method === 'GET') {
    const type = parseOwnerType(url.searchParams.get('ownerType'));
    const id = type ? parseOwnerId(type, url.searchParams.get('ownerId')) : null;
    if (!type || id === null) {
      json(res, { error: 'ownerType ja ownerId on kohustuslikud' }, 400);
      return true;
    }
    if (!canAccessOwnerType(user, type)) {
      json(res, { error: financeMessageFor(type) }, 403);
      return true;
    }
    const rows = await prisma.attachment.findMany({ where: { [OWNER_COLUMN[type]]: id }, orderBy: [{ createdAt: 'asc' }], include: ATTACHMENT_INCLUDE });
    json(res, rows.map((r) => attachmentDto(r, viewer)));
    return true;
  }

  // Artikli laokaart: nende laokannete manused, mille ridadel see artikkel on (ainult finantsjuht ja admin)
  if (pathname === '/api/attachments/article-documents' && method === 'GET') {
    const articleId = url.searchParams.get('articleId') ?? '';
    if (!ID_RE.test(articleId)) {
      json(res, { error: 'articleId on kohustuslik' }, 400);
      return true;
    }
    if (!canAccessOwnerType(user, 'stockDocument')) {
      json(res, { error: financeMessageFor('stockDocument') }, 403);
      return true;
    }
    const rows = await prisma.attachment.findMany({
      where: { stockDocument: { lines: { some: { articleId } } } },
      include: { ...ATTACHMENT_INCLUDE, stockDocument: { select: { kind: true, date: true, documentNo: true, supplier: { select: { name: true } } } } },
      orderBy: [{ stockDocument: { date: 'desc' } }, { createdAt: 'asc' }]
    });
    const out: LinkedAttachmentDto[] = rows.map((r) => ({ ...attachmentDto(r, viewer), ownerLabel: r.stockDocument ? stockDocumentLabel(r.stockDocument) : 'Laokanne' }));
    json(res, out);
    return true;
  }

  if (pathname === '/api/attachments/map' && method === 'GET') {
    const from = url.searchParams.get('from') ?? '';
    const to = url.searchParams.get('to') ?? '';
    if (!isRealDay(from) || !isRealDay(to)) {
      json(res, { error: 'from ja to peavad olema kujul aaaa-kk-pp' }, 400);
      return true;
    }
    const range = { gte: new Date(tallinnDayStartIso(from)), lt: new Date(tallinnDayStartIso(to, 1)) };
    const rows = await prisma.attachment.findMany({
      // Artikli ja laokande dokumendid pole põlluga seotud: kaardil neid ei näidata
      where: { kind: 'IMAGE', location: { not: Prisma.DbNull }, articleId: null, stockDocumentId: null, salesInvoiceId: null, OR: [{ takenAt: range }, { takenAt: null, createdAt: range }] },
      include: OWNER_LABEL_INCLUDE,
      orderBy: [{ takenAt: { sort: 'desc', nulls: 'last' } }, { createdAt: 'desc' }],
      take: MAP_LIMIT
    });
    const out: MapPhotoDto[] = rows.flatMap((r) => {
      const loc = r.location as { coordinates?: [number, number] } | null;
      if (!loc?.coordinates) return [];
      const owner = ownerRefOf(r);
      const at = r.takenAt ?? r.createdAt;
      return [{
        id: r.id, ownerType: owner.type, ownerId: owner.id, ownerLabel: ownerLabelOf(r),
        workId: r.workEntry?.fieldWorkId ?? null, year: r.workEntry ? Number(r.workEntry.date.toISOString().slice(0, 4)) : null,
        lng: loc.coordinates[0], lat: loc.coordinates[1], at: at.toISOString(), hasThumbnail: r.hasThumbnail
      }];
    });
    out.sort((a, b) => b.at.localeCompare(a.at));
    json(res, out);
    return true;
  }

  const m = /^\/api\/attachments\/([^/]+)(?:\/(file|thumb))?$/.exec(pathname);
  if (!m || !ID_RE.test(m[1])) {
    json(res, { error: NOT_FOUND }, 404);
    return true;
  }
  const id = m[1];
  const part = m[2] as 'file' | 'thumb' | undefined;

  if (part && method === 'GET') {
    const row = await prisma.attachment.findUnique({ where: { id }, select: { storageKey: true, mimeType: true, fileName: true, hasThumbnail: true, stockDocumentId: true, salesInvoiceId: true } });
    if (!row || (part === 'thumb' && !row.hasThumbnail) || ((row.stockDocumentId || row.salesInvoiceId) && !financeOk)) {
      json(res, { error: NOT_FOUND }, 404);
      return true;
    }
    await sendFile(res, row, part === 'thumb', url.searchParams.get('download') === '1');
    return true;
  }

  if (pathname.startsWith('/api/attachments/') && method === 'PATCH' && !part) {
    const parsed = parseAttachmentPatch(await parseBody(req, 16 * 1024));
    if ('error' in parsed) {
      json(res, { error: parsed.error }, 400);
      return true;
    }
    const found = await prisma.attachment.findUnique({ where: { id }, select: { id: true, stockDocumentId: true, salesInvoiceId: true } });
    if (!found || ((found.stockDocumentId || found.salesInvoiceId) && !financeOk)) {
      json(res, { error: NOT_FOUND }, 404);
      return true;
    }
    const row = await prisma.attachment.update({ where: { id }, data: { description: parsed.description }, include: ATTACHMENT_INCLUDE });
    json(res, attachmentDto(row, viewer));
    return true;
  }

  if (pathname.startsWith('/api/attachments/') && method === 'DELETE' && !part) {
    const row = await prisma.attachment.findUnique({ where: { id }, select: { id: true, createdBy: true, stockDocumentId: true, salesInvoiceId: true } });
    if (!row || ((row.stockDocumentId || row.salesInvoiceId) && !financeOk)) {
      json(res, { error: NOT_FOUND }, 404);
      return true;
    }
    if (!canDelete(viewer, row.createdBy)) {
      json(res, { error: DELETE_FORBIDDEN_MESSAGE }, 403);
      return true;
    }
    await prisma.attachment.delete({ where: { id } });
    json(res, { success: true, id });
    return true;
  }

  json(res, { error: NOT_FOUND }, 404);
  return true;
}
