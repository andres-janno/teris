// src/components/attachments/AttachmentsPanel.tsx — manuste plokk: lisamine (lohistamine, „Pildista“, „Vali fail“), üleslaadimise olek,
// pildid eelvaadetena ja PDF-id ridadena. Olek tuleb useAttachments-ist (kutsuja hoiab, et salvestamata kande failid säiliksid).
import React, { useEffect, useRef, useState } from 'react';
import { AlertCircle, Camera, FileText, FolderOpen, Loader2, MapPin, Paperclip, RotateCw, Trash2, UploadCloud, X } from 'lucide-react';
import { attachmentUrl, type AttachmentDto } from '../../services/attachmentTypes';
import { formatFileSize } from '../../services/attachmentMeta';
import type { FileSource } from '../../services/attachmentFiles';
import type { UploadItem } from '../../lib/attachmentUploads';
import type { AttachmentsController } from './useAttachments';
import { AttachmentViewer } from './AttachmentViewer';
import { alertDialog, confirmDialog } from '../ConfirmDialog';
import { Alert, Badge, Button, Dropzone, ProgressBar, SectionTitle, cn, dropzoneIconClass, dropzoneStateClass, hintTextClass } from '../ui';

const ACCEPT = 'image/jpeg,image/png,image/webp,application/pdf';
const TILE = 'relative aspect-square w-full overflow-hidden rounded-md border border-border bg-muted';

const UploadTile: React.FC<{ item: UploadItem; onRetry: () => void; onDiscard: () => void }> = ({ item, onRetry, onDiscard }) => (
  <div className={cn(TILE, 'flex flex-col items-center justify-center gap-1 p-1 text-center')} title={item.error ?? item.fileName}>
    {item.previewUrl
      ? <img src={item.previewUrl} alt="" className="absolute inset-0 size-full object-cover opacity-60" />
      : <FileText size={22} className="text-muted-foreground" />}
    {item.status === 'processing' && <Loader2 size={18} className="relative animate-spin text-success-text" />}
    {item.status === 'waiting' && <span className="relative text-2xs font-medium text-foreground">Ootab…</span>}
    {item.status === 'uploading' && (
      <div className="relative w-full px-1"><ProgressBar value={item.progress * 100} aria-label={`Üleslaadimine: ${item.fileName}`} /></div>
    )}
    {item.status === 'error' && (
      <div className="relative flex flex-col items-center gap-1">
        <AlertCircle size={18} className="text-danger-solid" />
        <span className="line-clamp-2 text-2xs leading-natural text-danger-solid">{item.error}</span>
        {item.kind && <Button size="xs" variant="ghost" onClick={onRetry}><RotateCw size={12} /><span>Proovi uuesti</span></Button>}
      </div>
    )}
    {item.status !== 'uploading' && (
      <Button variant="ghost" size="icon-xs" className="absolute right-0.5 top-0.5" aria-label="Eemalda" title="Eemalda" onClick={onDiscard}><X size={12} /></Button>
    )}
  </div>
);

export const AttachmentsPanel: React.FC<{ controller: AttachmentsController; title?: string }> = ({ controller, title = 'Manused' }) => {
  const { saved, uploads, loading, loadError } = controller;
  const pickRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [viewId, setViewId] = useState<string | null>(null);
  const [isTouch, setIsTouch] = useState(false);
  useEffect(() => {
    try { setIsTouch(window.matchMedia('(pointer: coarse)').matches); } catch { setIsTouch(false); }
  }, []);

  const images = saved.filter((a) => a.kind === 'IMAGE');
  const pdfs = saved.filter((a) => a.kind === 'PDF');
  const total = saved.length + uploads.length;

  const pick = (e: React.ChangeEvent<HTMLInputElement>, source: FileSource) => {
    const list = e.target.files ? Array.from(e.target.files) : [];
    e.target.value = ''; // sama faili saab uuesti valida
    if (list.length) controller.addFiles(list, source);
  };
  const removeSaved = async (a: AttachmentDto) => {
    if (!(await confirmDialog(`Kas kustutada „${a.fileName}“?`, { danger: true, confirmLabel: 'Kustuta' }))) return;
    try {
      await controller.removeSaved(a.id);
    } catch (e) {
      await alertDialog(e instanceof Error ? e.message : 'Kustutamine ebaõnnestus');
    }
  };

  return (
    <section className="flex flex-col gap-2" aria-label={title}>
      <SectionTitle className="flex items-center gap-2">
        <Paperclip size={14} />
        <span>{title}</span>
        {total > 0 && <Badge size="sm">{total}</Badge>}
      </SectionTitle>

      <input type="file" ref={pickRef} hidden multiple accept={ACCEPT} onChange={(e) => pick(e, 'picker')} />
      <input type="file" ref={cameraRef} hidden accept="image/*" capture="environment" onChange={(e) => pick(e, 'camera')} />

      {isTouch ? (
        <div className="flex gap-2">
          <Button variant="primary" size="sm" className="flex-1" onClick={() => cameraRef.current?.click()}>
            <Camera size={14} /><span>Pildista</span>
          </Button>
          <Button variant="ghost" size="sm" className="flex-1" onClick={() => pickRef.current?.click()}>
            <FolderOpen size={14} /><span>Vali fail</span>
          </Button>
        </div>
      ) : (
        <Dropzone
          dragging={dragging}
          className="py-4"
          onClick={() => pickRef.current?.click()}
          onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => { e.preventDefault(); setDragging(false); const list = Array.from(e.dataTransfer.files); if (list.length) controller.addFiles(list, 'picker'); }}
        >
          <div className={dropzoneStateClass}>
            <UploadCloud size={28} className={dropzoneIconClass} />
            <span className="text-sm text-foreground">Lohista failid siia või vajuta valimiseks</span>
            <span className={hintTextClass}>Pildid (JPEG, PNG, WebP) ja PDF kuni 20 MB</span>
          </div>
        </Dropzone>
      )}

      {loading && <span className={hintTextClass}>Laen manuseid…</span>}
      {loadError && <Alert tone="error">{loadError}</Alert>}

      {(images.length > 0 || uploads.length > 0) && (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(88px,1fr))] gap-2">
          {images.map((a) => (
            <Button key={a.id} variant="plain" size="inline" className={TILE} title={a.description || a.fileName} onClick={() => setViewId(a.id)}>
              <img src={attachmentUrl(a.id, a.hasThumbnail ? 'thumb' : 'file')} alt={a.description || a.fileName} loading="lazy" className="size-full object-cover" />
              {a.location && <MapPin size={12} className="absolute bottom-1 left-1 text-white drop-shadow" />}
            </Button>
          ))}
          {uploads.map((u) => (
            <UploadTile key={u.key} item={u} onRetry={() => controller.retry(u.key)} onDiscard={() => controller.discard(u.key)} />
          ))}
        </div>
      )}

      {pdfs.map((a) => (
        <div key={a.id} className="flex items-center gap-2 rounded-md border border-border bg-card px-3 py-2">
          <FileText size={18} className="shrink-0 text-muted-foreground" />
          <Button variant="plain" size="inline" className="min-w-0 flex-1 justify-start truncate text-left text-sm text-foreground hover:underline"
            title="Ava uues aknas" onClick={() => window.open(attachmentUrl(a.id, 'file'), '_blank', 'noopener')}>
            {a.fileName}
          </Button>
          <span className="shrink-0 text-xs text-muted-foreground num" title={a.hasText ? undefined : 'PDF-ist ei saanud teksti lugeda (skannitud?): AI ei näe selle sisu'}>
            {formatFileSize(a.sizeBytes)}{a.hasText ? '' : ' · tekstita'}
          </span>
          {a.canDelete && (
            <Button variant="danger-ghost" size="icon-sm" aria-label="Kustuta manus" title="Kustuta" onClick={() => void removeSaved(a)}><Trash2 size={14} /></Button>
          )}
        </div>
      ))}

      {viewId && (
        <AttachmentViewer
          items={saved}
          startId={viewId}
          onClose={() => setViewId(null)}
          onUpdated={controller.updateSaved}
          onDelete={controller.removeSaved}
        />
      )}
    </section>
  );
};
