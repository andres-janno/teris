// src/services/attachmentTypes.ts — manuste ühised tüübid ja reeglid.
// Sõltuvusteta: kasutavad nii brauser kui server (server impordib .ts laiendiga), seega siin pole ühtegi importi.

export const ATTACHMENT_OWNER_TYPES = ['soilSample', 'workEntry', 'vehicle', 'implement', 'article', 'stockDocument', 'salesInvoice'] as const;
export type AttachmentOwnerType = (typeof ATTACHMENT_OWNER_TYPES)[number];
export type AttachmentKind = 'IMAGE' | 'PDF';
export type AttachmentMime = 'image/jpeg' | 'image/png' | 'image/webp' | 'application/pdf';

/** GeoJSON Point, [lng, lat] (sama vorming nagu mullaproovi asukoht). */
export interface GeoPoint { type: 'Point'; coordinates: [number, number] }

export interface AttachmentOwnerRef { type: AttachmentOwnerType; id: number | string }

/** Manus API vastuses. */
export interface AttachmentDto {
  id: string;
  ownerType: AttachmentOwnerType;
  ownerId: number | string;
  kind: AttachmentKind;
  fileName: string;
  mimeType: AttachmentMime;
  sizeBytes: number;
  hasThumbnail: boolean;
  width: number | null;
  height: number | null;
  description: string | null;
  takenAt: string | null; // ISO
  location: GeoPoint | null;
  hasText: boolean; // PDF-ist loeti tekst
  createdAt: string; // ISO
  createdByName: string | null;
  canDelete: boolean; // lisaja või admin
}

/** Omanikud, mille manuseid näeb ainult finantsjuht ja admin (laokanded ja müügiarved on finantsvaade). */
export const FINANCE_OWNER_TYPES: readonly AttachmentOwnerType[] = ['stockDocument', 'salesInvoice'];
export const ownerNeedsFinance = (t: AttachmentOwnerType): boolean => FINANCE_OWNER_TYPES.includes(t);

/** Seotud manus (nt artikli laokaardil laokande manus) koos omaniku sildiga. */
export interface LinkedAttachmentDto extends AttachmentDto { ownerLabel: string }

/** Asukohaga pildi kerge rida kaardi jaoks. */
export interface MapPhotoDto {
  id: string;
  ownerType: AttachmentOwnerType;
  ownerId: number | string;
  ownerLabel: string; // „Seire · Tauli vastas · 12.06.2026“
  workId: string | null; // kande puhul töö id (Põllutööde vaate avamiseks)
  year: number | null; // kande puhul kande aasta
  lat: number;
  lng: number;
  at: string; // ISO: võtmise aeg, puudumisel lisamise aeg
  hasThumbnail: boolean;
}

export const MAX_PDF_BYTES = 20 * 1024 * 1024;
export const MAX_IMAGE_BYTES = 8 * 1024 * 1024; // brauser annab ~0,5 MB; server lubab varu
export const MAX_THUMB_BYTES = 512 * 1024;
export const MAX_DESCRIPTION_LENGTH = 500;
export const IMAGE_LONG_SIDE = 2560;
export const THUMB_LONG_SIDE = 400;
export const IMAGE_JPEG_QUALITY = 0.85;
export const THUMB_JPEG_QUALITY = 0.8;
export const SNIFF_BYTES = 12;
export const FILE_TYPE_MESSAGE = 'Faili tüüp ei sobi: lubatud on JPEG, PNG, WebP ja PDF';

const startsWith = (head: Uint8Array, sig: number[], offset = 0): boolean => sig.every((b, i) => head[offset + i] === b);

/** Faili tegelik tüüp esimeste baitide järgi (nime ega kliendi MIME-tüüpi ei usaldata). */
export function sniffMime(head: Uint8Array): AttachmentMime | null {
  if (startsWith(head, [0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (startsWith(head, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png';
  if (startsWith(head, [0x52, 0x49, 0x46, 0x46]) && startsWith(head, [0x57, 0x45, 0x42, 0x50], 8)) return 'image/webp';
  if (startsWith(head, [0x25, 0x50, 0x44, 0x46, 0x2d])) return 'application/pdf';
  return null;
}

export const kindOfMime = (m: AttachmentMime): AttachmentKind => (m === 'application/pdf' ? 'PDF' : 'IMAGE');

export function extensionOfMime(m: AttachmentMime): 'jpg' | 'png' | 'webp' | 'pdf' {
  switch (m) {
    case 'image/jpeg': return 'jpg';
    case 'image/png': return 'png';
    case 'image/webp': return 'webp';
    default: return 'pdf';
  }
}

export function isGeoPoint(v: unknown): v is GeoPoint {
  if (!v || typeof v !== 'object') return false;
  const p = v as { type?: unknown; coordinates?: unknown };
  if (p.type !== 'Point' || !Array.isArray(p.coordinates) || p.coordinates.length !== 2) return false;
  const [lng, lat] = p.coordinates;
  return typeof lng === 'number' && typeof lat === 'number' && Number.isFinite(lng) && Number.isFinite(lat) && Math.abs(lng) <= 180 && Math.abs(lat) <= 90;
}

export function parseOwnerType(v: unknown): AttachmentOwnerType | null {
  return typeof v === 'string' && (ATTACHMENT_OWNER_TYPES as readonly string[]).includes(v) ? (v as AttachmentOwnerType) : null;
}

/** Mullaproovi id on positiivne täisarv; teistel (cuid, `veh-…`, `imp-…`) turvaline sõne. */
export function parseOwnerId(type: AttachmentOwnerType, raw: unknown): number | string | null {
  if (type === 'soilSample') {
    const n = typeof raw === 'number' ? raw : typeof raw === 'string' && /^\d{1,9}$/.test(raw) ? Number(raw) : NaN;
    return Number.isInteger(n) && n > 0 ? n : null;
  }
  return typeof raw === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(raw) ? raw : null;
}

/** Pildistamise aeg ISO-na (UTC); vigane või enne 1990 → null. */
export function parseTakenAt(v: unknown): string | null {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}T/.test(v)) return null;
  const d = new Date(v);
  if (Number.isNaN(d.getTime()) || d.getUTCFullYear() < 1990 || d.getUTCFullYear() > 2100) return null;
  return d.toISOString();
}

export function cleanDescription(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const s = v.trim().slice(0, MAX_DESCRIPTION_LENGTH).trim();
  return s || null;
}

/** Algne failinimi kuvamiseks ja allalaadimiseks: ilma teeta ja juhtmärkideta, kuni 200 märki. */
export function safeFileName(raw: string, fallback = 'fail'): string {
  const base = raw.split(/[\\/]/).pop() ?? '';
  const clean = base.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 200).trim();
  return clean || fallback;
}

export const attachmentUrl = (id: string, part: 'file' | 'thumb', download = false): string =>
  `/api/attachments/${id}/${part}${download ? '?download=1' : ''}`;
