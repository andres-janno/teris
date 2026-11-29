// src/components/attachments/AttachmentViewer.tsx — pildivaataja: suur pilt, nooled/pühkimine sama omaniku piltide vahel,
// muudetav kirjeldus, aeg (Tallinna aeg), lisaja, allalaadimine ja kustutamine.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Download, Image as ImageIcon, MapPin, Trash2 } from 'lucide-react';
import { api } from '../../services/api';
import { attachmentUrl, type AttachmentDto } from '../../services/attachmentTypes';
import { formatFileSize } from '../../services/attachmentMeta';
import { formatDateTimeTallinn } from '../../services/dateFormat';
import { requestShowOnMap } from '../../lib/attachmentEvents';
import { confirmDialog } from '../ConfirmDialog';
import { Alert, Button, Dialog, DialogBody, DialogContent, DialogFooter, DialogHeader, Field, Input } from '../ui';

interface ViewerProps {
  items: AttachmentDto[]; // sama omaniku manused; vaataja näitab ainult pilte
  startId: string;
  onClose: () => void;
  onUpdated: (dto: AttachmentDto) => void;
  onDelete: (id: string) => Promise<void>;
  extraActions?: React.ReactNode;
  allowShowOnMap?: boolean; // „Näita kaardil“ (vaikimisi sees; kaardilt avatud vaatajas välja)
}

export const AttachmentViewer: React.FC<ViewerProps> = ({ items, startId, onClose, onUpdated, onDelete, extraActions, allowShowOnMap = true }) => {
  const images = useMemo(() => items.filter((a) => a.kind === 'IMAGE'), [items]);
  const [currentId, setCurrentId] = useState(startId);
  const index = Math.max(0, images.findIndex((a) => a.id === currentId));
  const current = images[index];
  const [description, setDescription] = useState(current?.description ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const swipeStart = useRef<number | null>(null);

  useEffect(() => {
    setDescription(current?.description ?? '');
    setError(null);
  }, [current?.id, current?.description]);
  useEffect(() => { if (images.length === 0) onClose(); }, [images.length, onClose]); // viimane pilt kustutati

  const go = useCallback((delta: number) => {
    if (images.length < 2) return;
    setCurrentId(images[(index + delta + images.length) % images.length].id);
  }, [images, index]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (e.key === 'ArrowLeft') go(-1);
      else if (e.key === 'ArrowRight') go(1);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [go]);

  if (!current) return null;

  const saveDescription = async () => {
    const next = description.trim() || null;
    if (next === current.description) return;
    setBusy(true);
    setError(null);
    try {
      onUpdated(await api.updateAttachment(current.id, { description: next }));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Kirjelduse salvestamine ebaõnnestus');
    } finally {
      setBusy(false);
    }
  };

  const showOnMap = async () => {
    if (!current.location) return;
    if (!(await confirmDialog('Kaardile minnes sulgub see aken. Salvestamata muudatused lähevad kaotsi. Kas jätkan?', { confirmLabel: 'Näita kaardil' }))) return;
    const [lng, lat] = current.location.coordinates;
    onClose();
    requestShowOnMap({ lat, lng, takenAt: current.takenAt, ownerType: current.ownerType });
  };

  const remove = async () => {
    if (!(await confirmDialog('Kas kustutada see pilt?', { danger: true, confirmLabel: 'Kustuta' }))) return;
    setBusy(true);
    setError(null);
    try {
      await onDelete(current.id);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Kustutamine ebaõnnestus');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent size="xl" dismissible={!busy}>
        <DialogHeader icon={<ImageIcon size={20} />} title={current.fileName} description={`${index + 1} / ${images.length}`} />
        <DialogBody className="flex flex-col gap-3">
          <div
            className="relative flex touch-pan-y items-center justify-center overflow-hidden rounded-md bg-muted"
            onPointerDown={(e) => { swipeStart.current = e.clientX; }}
            onPointerUp={(e) => {
              if (swipeStart.current === null) return;
              const dx = e.clientX - swipeStart.current;
              swipeStart.current = null;
              if (Math.abs(dx) > 50) go(dx < 0 ? 1 : -1);
            }}
          >
            <img src={attachmentUrl(current.id, 'file')} alt={current.description || current.fileName} draggable={false}
              className="max-h-[65vh] w-auto max-w-full object-contain" />
            {images.length > 1 && (
              <>
                <Button variant="ghost" size="icon-sm" className="absolute left-2 top-1/2 -translate-y-1/2 bg-card/80" aria-label="Eelmine pilt" onClick={() => go(-1)}>
                  <ChevronLeft size={18} />
                </Button>
                <Button variant="ghost" size="icon-sm" className="absolute right-2 top-1/2 -translate-y-1/2 bg-card/80" aria-label="Järgmine pilt" onClick={() => go(1)}>
                  <ChevronRight size={18} />
                </Button>
              </>
            )}
          </div>
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
            <span>Võetud: {current.takenAt ? formatDateTimeTallinn(current.takenAt) : '–'}</span>
            <span>Lisas: {current.createdByName ?? '–'} · {formatDateTimeTallinn(current.createdAt)}</span>
            <span className="num">{formatFileSize(current.sizeBytes)}{current.width && current.height ? ` · ${current.width}×${current.height}` : ''}</span>
          </div>
          <Field label="Kirjeldus" htmlFor="att-desc">
            <Input id="att-desc" value={description} maxLength={500} disabled={busy} placeholder="Mida pildil on?"
              onChange={(e) => setDescription(e.target.value)} onBlur={() => void saveDescription()}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); } }} />
          </Field>
          {error && <Alert tone="error">{error}</Alert>}
        </DialogBody>
        <DialogFooter>
          {extraActions}
          {allowShowOnMap && current.location && (
            <Button variant="ghost" onClick={() => void showOnMap()}><MapPin size={14} /><span>Näita kaardil</span></Button>
          )}
          <Button asChild variant="ghost">
            <a href={attachmentUrl(current.id, 'file', true)} download={current.fileName}><Download size={14} /><span>Laadi alla</span></a>
          </Button>
          {current.canDelete && (
            <Button variant="danger-ghost" aria-label="Kustuta manus" onClick={() => void remove()} disabled={busy}><Trash2 size={14} /><span>Kustuta</span></Button>
          )}
          <Button variant="primary" onClick={onClose}>Sulge</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
