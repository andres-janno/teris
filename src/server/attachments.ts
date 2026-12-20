// src/server/attachments.ts — manuste andmeloogika: sisendi kontroll, omaniku kontroll, kirje loomine, DTO.
import { Prisma } from '@prisma/client';
import { canDelete, prisma, requireTenantId } from './db.ts';
import {
  FILE_TYPE_MESSAGE, MAX_DESCRIPTION_LENGTH, MAX_IMAGE_BYTES, MAX_PDF_BYTES, cleanDescription, extensionOfMime, isGeoPoint, kindOfMime,
  ownerNeedsFinance, parseOwnerId, parseOwnerType, parseTakenAt, safeFileName, sniffMime,
  type AttachmentDto, type AttachmentKind, type AttachmentMime, type AttachmentOwnerRef, type AttachmentOwnerType, type GeoPoint
} from '../services/attachmentTypes.ts';
import { moveIntoPlace, newAttachmentId, removeAttachmentFiles, storageKeyFor, thumbKeyFor } from './attachmentStorage.ts';
import { extractPdfText } from './pdfText.ts';
import { applyYaraPdfToSoilSamples } from './soilSamplePdf.ts';
import { UploadError, type ParsedUpload } from './attachmentUpload.ts';

export const OWNER_COLUMN = {
  soilSample: 'soilSampleId', workEntry: 'workEntryId', vehicle: 'vehicleId', implement: 'implementId',
  article: 'articleId', stockDocument: 'stockDocumentId', salesInvoice: 'salesInvoiceId'
} as const satisfies Record<AttachmentOwnerType, string>;

export const FINANCE_OWNER_MESSAGE = 'Laokannete manused on nähtavad ainult finantsjuhile ja adminile';
export const SALES_INVOICE_OWNER_MESSAGE = 'Müügiarved on nähtavad ainult finantsjuhile ja adminile';
/** Finantsõiguse puudumise teade omaniku tüübi järgi. */
export const financeMessageFor = (type: AttachmentOwnerType): string => (type === 'salesInvoice' ? SALES_INVOICE_OWNER_MESSAGE : FINANCE_OWNER_MESSAGE);

export const ATTACHMENT_INCLUDE = { createdByUser: { select: { displayName: true, username: true } } } satisfies Prisma.AttachmentInclude;
export type AttachmentRow = Prisma.AttachmentGetPayload<{ include: typeof ATTACHMENT_INCLUDE }>;
type Viewer = { username: string; isAdmin: boolean } | null;

type OwnerColumns = 'soilSampleId' | 'workEntryId' | 'vehicleId' | 'implementId' | 'articleId' | 'stockDocumentId' | 'salesInvoiceId';

export function ownerRefOf(row: Pick<AttachmentRow, OwnerColumns>): AttachmentOwnerRef {
  if (row.soilSampleId !== null) return { type: 'soilSample', id: row.soilSampleId };
  if (row.workEntryId !== null) return { type: 'workEntry', id: row.workEntryId };
  if (row.vehicleId !== null) return { type: 'vehicle', id: row.vehicleId };
  if (row.articleId !== null) return { type: 'article', id: row.articleId };
  if (row.stockDocumentId !== null) return { type: 'stockDocument', id: row.stockDocumentId };
  if (row.salesInvoiceId !== null) return { type: 'salesInvoice', id: row.salesInvoiceId };
  return { type: 'implement', id: row.implementId as string };
}

/** Kas kasutaja tohib selle omaniku manuseid näha ja muuta (laokande manused ainult finantsjuhile ja adminile). */
export function canAccessOwnerType(user: { isAdmin?: boolean; isFinanceManager?: boolean } | null, type: AttachmentOwnerType): boolean {
  return !ownerNeedsFinance(type) || user?.isAdmin === true || user?.isFinanceManager === true;
}

export function attachmentDto(row: AttachmentRow, viewer: Viewer): AttachmentDto {
  const owner = ownerRefOf(row);
  return {
    id: row.id,
    ownerType: owner.type,
    ownerId: owner.id,
    kind: row.kind as AttachmentKind,
    fileName: row.fileName,
    mimeType: row.mimeType as AttachmentMime,
    sizeBytes: row.sizeBytes,
    hasThumbnail: row.hasThumbnail,
    width: row.width,
    height: row.height,
    description: row.description,
    takenAt: row.takenAt ? row.takenAt.toISOString() : null,
    location: isGeoPoint(row.location) ? row.location : null,
    hasText: !!row.pdfText,
    createdAt: row.createdAt.toISOString(),
    createdByName: row.createdByUser ? row.createdByUser.displayName || row.createdByUser.username : row.createdBy,
    canDelete: canDelete(viewer, row.createdBy)
  };
}

/** Omanik peab olema olemas selle ettevõtte piires (tenant-filter + RLS). */
export async function ownerExists(owner: AttachmentOwnerRef): Promise<boolean> {
  const select = { id: true } as const;
  switch (owner.type) {
    case 'soilSample': return !!(await prisma.soilSample.findUnique({ where: { id: owner.id as number }, select }));
    case 'workEntry': return !!(await prisma.workEntry.findUnique({ where: { id: owner.id as string }, select }));
    case 'vehicle': return !!(await prisma.vehicle.findUnique({ where: { id: owner.id as string }, select }));
    case 'implement': return !!(await prisma.implement.findUnique({ where: { id: owner.id as string }, select }));
    case 'article': return !!(await prisma.article.findUnique({ where: { id: owner.id as string }, select }));
    case 'stockDocument': return !!(await prisma.stockDocument.findUnique({ where: { id: owner.id as string }, select }));
    case 'salesInvoice': return !!(await prisma.salesInvoice.findUnique({ where: { id: owner.id as string }, select }));
  }
}

function ownerData(o: AttachmentOwnerRef): Pick<Prisma.AttachmentUncheckedCreateInput, OwnerColumns> {
  switch (o.type) {
    case 'soilSample': return { soilSampleId: o.id as number };
    case 'workEntry': return { workEntryId: o.id as string };
    case 'vehicle': return { vehicleId: o.id as string };
    case 'implement': return { implementId: o.id as string };
    case 'article': return { articleId: o.id as string };
    case 'stockDocument': return { stockDocumentId: o.id as string };
    case 'salesInvoice': return { salesInvoiceId: o.id as string };
  }
}

export interface UploadFields {
  owner: AttachmentOwnerRef; description: string | null; takenAt: Date | null; location: GeoPoint | null; width: number | null; height: number | null;
}

export function parseUploadFields(f: Record<string, string>): UploadFields | { error: string } {
  const type = parseOwnerType(f.ownerType);
  const id = type ? parseOwnerId(type, f.ownerId) : null;
  if (!type || id === null) return { error: 'Omanik on määramata või vigane' };
  let location: GeoPoint | null = null;
  if (f.location) {
    try {
      const v: unknown = JSON.parse(f.location);
      if (!isGeoPoint(v)) return { error: 'Vigane asukoht' };
      location = v;
    } catch {
      return { error: 'Vigane asukoht' };
    }
  }
  const taken = f.takenAt ? parseTakenAt(f.takenAt) : null;
  if (f.takenAt && !taken) return { error: 'Vigane pildistamise aeg' };
  const dim = (s: string | undefined): number | null => {
    const n = Number(s);
    return s && Number.isInteger(n) && n > 0 && n <= 20000 ? n : null;
  };
  return { owner: { type, id }, description: cleanDescription(f.description), takenAt: taken ? new Date(taken) : null, location, width: dim(f.width), height: dim(f.height) };
}

export function parseAttachmentPatch(body: unknown): { description: string | null } | { error: string } {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { error: 'Vigane päring' };
  const b = body as Record<string, unknown>;
  if (!('description' in b)) return { error: 'Muuta saab ainult kirjeldust' };
  if (b.description !== null && typeof b.description !== 'string') return { error: 'Vigane kirjeldus' };
  if (typeof b.description === 'string' && b.description.trim().length > MAX_DESCRIPTION_LENGTH) return { error: `Kirjeldus on liiga pikk (kuni ${MAX_DESCRIPTION_LENGTH} märki)` };
  return { description: cleanDescription(b.description) };
}

/** Content-Disposition päis: ASCII varunimi + UTF-8 `filename*`. */
export function contentDisposition(fileName: string, disposition: 'inline' | 'attachment'): string {
  const ascii = fileName.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
  return `${disposition}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(fileName).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)}`;
}

/** Valideerib vastuvõetud faili, kirjutab selle kohale ja loob kirje; kirje ebaõnnestumisel kustutab failid. */
export async function createAttachment(
  upload: ParsedUpload, user: { id: string; username: string; isAdmin: boolean; isFinanceManager?: boolean }
): Promise<AttachmentDto> {
  const fields = parseUploadFields(upload.fields);
  if ('error' in fields) throw new UploadError(fields.error);
  if (!canAccessOwnerType(user, fields.owner.type)) throw new UploadError(financeMessageFor(fields.owner.type), 403);
  if (!upload.file) throw new UploadError('Fail puudub');
  if (upload.file.size === 0) throw new UploadError('Fail on tühi');
  const mime = sniffMime(upload.file.head);
  if (!mime) throw new UploadError(FILE_TYPE_MESSAGE, 415);
  const kind = kindOfMime(mime);
  if (upload.file.size > (kind === 'PDF' ? MAX_PDF_BYTES : MAX_IMAGE_BYTES)) {
    throw new UploadError(`Fail on liiga suur (${kind === 'PDF' ? 'PDF kuni 20 MB' : 'pilt kuni 8 MB'})`, 413);
  }
  if (upload.thumb && (kind !== 'IMAGE' || sniffMime(upload.thumb.head) !== 'image/jpeg')) throw new UploadError('Vigane eelvaade');
  if (!(await ownerExists(fields.owner))) throw new UploadError('Kirjet, mille külge fail lisatakse, ei leitud', 404);

  const id = newAttachmentId();
  const key = storageKeyFor(requireTenantId(), id, extensionOfMime(mime), new Date().getFullYear());
  const pdfText = kind === 'PDF' ? await extractPdfText(upload.file.tmpPath) : null;

  try {
    await moveIntoPlace(upload.file.tmpPath, key);
    if (upload.thumb) await moveIntoPlace(upload.thumb.tmpPath, thumbKeyFor(key));
    const row = await prisma.attachment.create({
      data: {
        id, storageKey: key, kind, fileName: safeFileName(upload.file.fileName), mimeType: mime, sizeBytes: upload.file.size,
        hasThumbnail: !!upload.thumb, width: fields.width, height: fields.height, description: fields.description, takenAt: fields.takenAt,
        location: fields.location ? (fields.location as unknown as Prisma.InputJsonValue) : Prisma.DbNull,
        pdfText, createdById: user.id, ...ownerData(fields.owner)
      },
      include: ATTACHMENT_INCLUDE
    });
    // Labori PDF mullaproovil: loe hinnangud kõigile PDF-is olevatele proovidele (viga ei takista üleslaadimist)
    if (fields.owner.type === 'soilSample' && pdfText) {
      await applyYaraPdfToSoilSamples(pdfText).catch((err) => console.error('[soilSamplePdf]', err instanceof Error ? err.message : err));
    }
    return attachmentDto(row, user);
  } catch (e) {
    await removeAttachmentFiles(key, !!upload.thumb);
    throw e;
  }
}
