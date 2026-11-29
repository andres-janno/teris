// src/lib/attachmentUploads.ts — manuste üleslaadimise järjekorra olek (puhas, testitav). Failid ise (Blob-id) hoiab hook; siin on ainult nähtav olek.
import type { AttachmentKind } from '../services/attachmentTypes';

export type UploadStatus = 'processing' | 'waiting' | 'uploading' | 'error';

export interface UploadItem {
  key: string;
  fileName: string;
  kind: AttachmentKind | null; // teada alles pärast töötlemist
  previewUrl: string | null; // pildi eelvaate objekti-URL
  status: UploadStatus;
  progress: number; // 0..1
  error: string | null;
}

export type UploadAction =
  | { type: 'add'; item: UploadItem }
  | { type: 'ready'; key: string; kind: AttachmentKind; previewUrl: string | null }
  | { type: 'start'; key: string }
  | { type: 'progress'; key: string; progress: number }
  | { type: 'fail'; key: string; error: string }
  | { type: 'retry'; key: string }
  | { type: 'remove'; key: string };

const patch = (items: UploadItem[], key: string, p: Partial<UploadItem>): UploadItem[] => items.map((i) => (i.key === key ? { ...i, ...p } : i));

export function uploadsReducer(items: UploadItem[], a: UploadAction): UploadItem[] {
  switch (a.type) {
    case 'add': return [...items, a.item];
    case 'ready': return patch(items, a.key, { status: 'waiting', kind: a.kind, previewUrl: a.previewUrl, progress: 0, error: null });
    case 'start': return patch(items, a.key, { status: 'uploading', progress: 0, error: null });
    case 'progress': return patch(items, a.key, { progress: Math.max(0, Math.min(1, a.progress)) });
    case 'fail': return patch(items, a.key, { status: 'error', error: a.error });
    case 'retry': return patch(items, a.key, { status: 'waiting', progress: 0, error: null });
    case 'remove': return items.filter((i) => i.key !== a.key);
  }
}

/** Järgmised ootel failid, kui paralleelselt töötab `running` ja piir on `maxParallel`. */
export function nextWaiting(items: UploadItem[], running: number, maxParallel: number): UploadItem[] {
  return items.filter((i) => i.status === 'waiting').slice(0, Math.max(0, maxParallel - running));
}

/** Tühi olek: midagi pole töötlemisel, ootel ega üleslaadimisel (ebaõnnestunud read jäävad nähtavale). */
export const isIdle = (items: UploadItem[]): boolean => items.every((i) => i.status === 'error');
export const failedCount = (items: UploadItem[]): number => items.filter((i) => i.status === 'error').length;
