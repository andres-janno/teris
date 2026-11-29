// src/components/attachments/useAttachments.ts — ühe omaniku manused: laadimine, üleslaadimise järjekord (2 korraga) ja ootel failid
// salvestamata omaniku jaoks (owner == null): failid töödeldakse kohe, aga laetakse üles alles `flushTo(owner)`-iga.
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../../services/api';
import type { AttachmentDto, AttachmentOwnerRef } from '../../services/attachmentTypes';
import { prepareFile, type FileSource, type PreparedUpload } from '../../services/attachmentFiles';
import { failedCount, isIdle, nextWaiting, uploadsReducer, type UploadAction, type UploadItem } from '../../lib/attachmentUploads';
import { notifyAttachmentsChanged } from '../../lib/attachmentEvents';
import { createLimiter } from '../../lib/concurrencyLimit';

const MAX_PARALLEL = 2;
const MAX_PREPARING = 2; // korraga töödeldavad pildid (täismõõdus bitmap on telefonis mälusööja)
let keySeq = 0;

const sameOwner = (a: AttachmentOwnerRef | null, b: AttachmentOwnerRef | null): boolean =>
  !!a && !!b && a.type === b.type && String(a.id) === String(b.id);

const revokePreview = (items: UploadItem[], key: string): void => {
  const url = items.find((i) => i.key === key)?.previewUrl;
  if (url) URL.revokeObjectURL(url);
};

export interface AttachmentsController {
  owner: AttachmentOwnerRef | null;
  saved: AttachmentDto[];
  uploads: UploadItem[];
  loading: boolean;
  loadError: string | null;
  hasUnsent: boolean;
  addFiles: (files: File[], source: FileSource) => void;
  retry: (key: string) => void;
  discard: (key: string) => void;
  removeSaved: (id: string) => Promise<void>;
  updateSaved: (dto: AttachmentDto) => void;
  flushTo: (owner: AttachmentOwnerRef) => Promise<{ failed: number }>;
}

export function useAttachments(owner: AttachmentOwnerRef | null, onCountChange?: (count: number) => void): AttachmentsController {
  const [saved, setSaved] = useState<AttachmentDto[]>([]);
  const [loading, setLoading] = useState(owner !== null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [uploads, setUploads] = useState<UploadItem[]>([]);
  const savedRef = useRef<AttachmentDto[]>([]);
  const uploadsRef = useRef<UploadItem[]>([]);
  const prepared = useRef(new Map<string, PreparedUpload>());
  const running = useRef(0);
  const prepLimit = useRef(createLimiter(MAX_PREPARING));
  const forcedOwner = useRef<AttachmentOwnerRef | null>(null);
  const idleWaiters = useRef<Array<() => void>>([]);
  const pumpRef = useRef<() => void>(() => undefined);
  const ownerRef = useRef(owner);
  ownerRef.current = owner;
  const countCb = useRef(onCountChange);
  countCb.current = onCountChange;
  const ownerKey = owner ? `${owner.type}:${owner.id}` : null;

  const dispatch = useCallback((a: UploadAction) => {
    uploadsRef.current = uploadsReducer(uploadsRef.current, a);
    setUploads(uploadsRef.current);
  }, []);

  const commitSaved = useCallback((next: AttachmentDto[], notify = true) => {
    savedRef.current = next;
    setSaved(next);
    if (notify) {
      countCb.current?.(next.length);
      notifyAttachmentsChanged();
    }
  }, []);

  useEffect(() => {
    if (!owner) {
      commitSaved([], false);
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setLoadError(null);
    api.listAttachments(owner)
      .then((rows) => { if (!cancelled) commitSaved(rows, false); })
      .catch((e) => { if (!cancelled) setLoadError(e instanceof Error ? e.message : 'Manuste laadimine ebaõnnestus'); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [ownerKey, commitSaved]);

  // Komponendi sulgemisel vabastame eelvaate URL-id (pooleli üleslaadimised jätkavad taustal)
  useEffect(() => () => { for (const i of uploadsRef.current) if (i.previewUrl) URL.revokeObjectURL(i.previewUrl); }, []);

  const settleIdle = () => {
    if (running.current === 0 && isIdle(uploadsRef.current)) idleWaiters.current.splice(0).forEach((resolve) => resolve());
  };

  // Käivitab ootel failid, kui omanik on teada (omaniku id või flushTo-ga antud)
  pumpRef.current = () => {
    const target = forcedOwner.current ?? ownerRef.current;
    if (target) {
      for (const item of nextWaiting(uploadsRef.current, running.current, MAX_PARALLEL)) {
        const file = prepared.current.get(item.key);
        if (!file) continue;
        running.current += 1;
        dispatch({ type: 'start', key: item.key });
        api.uploadAttachment(target, file, (progress) => dispatch({ type: 'progress', key: item.key, progress }))
          .then((dto) => {
            // Pärast õnnestunud POST-i ei tohi rida enam veaseisu minna (kordus tekitaks duplikaadi): järgnevad tagasikutsed omaette try-s
            try {
              revokePreview(uploadsRef.current, item.key);
              prepared.current.delete(item.key);
              dispatch({ type: 'remove', key: item.key });
              if (sameOwner(target, ownerRef.current)) commitSaved([...savedRef.current, dto]);
              else notifyAttachmentsChanged();
            } catch (err) {
              console.error('Manuse lisamise järeltööd ebaõnnestusid', err);
              dispatch({ type: 'remove', key: item.key });
            }
          }, (e) => dispatch({ type: 'fail', key: item.key, error: e instanceof Error ? e.message : 'Üleslaadimine ebaõnnestus' }))
          .finally(() => {
            running.current -= 1;
            pumpRef.current();
          });
      }
    }
    settleIdle();
  };

  const addFiles = useCallback((files: File[], source: FileSource) => {
    for (const file of files) {
      const key = `u${++keySeq}`;
      dispatch({ type: 'add', item: { key, fileName: file.name, kind: null, previewUrl: null, status: 'processing', progress: 0, error: null } });
      prepLimit.current(() => prepareFile(file, source))
        .then((p) => {
          if (!uploadsRef.current.some((i) => i.key === key)) return; // vahepeal eemaldatud
          prepared.current.set(key, p);
          dispatch({ type: 'ready', key, kind: p.kind, previewUrl: p.thumb ? URL.createObjectURL(p.thumb) : null });
        })
        .catch((e) => dispatch({ type: 'fail', key, error: e instanceof Error ? e.message : 'Faili töötlemine ebaõnnestus' }))
        .finally(() => pumpRef.current());
    }
  }, [dispatch]);

  const retry = useCallback((key: string) => {
    if (!prepared.current.has(key)) return;
    dispatch({ type: 'retry', key });
    pumpRef.current();
  }, [dispatch]);

  const discard = useCallback((key: string) => {
    revokePreview(uploadsRef.current, key);
    prepared.current.delete(key);
    dispatch({ type: 'remove', key });
    pumpRef.current();
  }, [dispatch]);

  const removeSaved = useCallback(async (id: string) => {
    await api.deleteAttachment(id);
    commitSaved(savedRef.current.filter((a) => a.id !== id));
  }, [commitSaved]);

  const updateSaved = useCallback((dto: AttachmentDto) => {
    commitSaved(savedRef.current.map((a) => (a.id === dto.id ? dto : a)), false);
  }, [commitSaved]);

  const flushTo = useCallback(async (target: AttachmentOwnerRef) => {
    forcedOwner.current = target;
    const done = new Promise<void>((resolve) => idleWaiters.current.push(resolve));
    pumpRef.current();
    await done;
    return { failed: failedCount(uploadsRef.current) };
  }, []);

  return { owner, saved, uploads, loading, loadError, hasUnsent: owner === null && uploads.length > 0, addFiles, retry, discard, removeSaved, updateSaved, flushTo };
}
