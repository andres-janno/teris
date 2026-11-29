// src/components/attachments/MapPhotoViewer.tsx — kaardil klõpsatud pilt: laeb sama omaniku pildid ja avab vaataja (nooled omaniku piltide vahel) + „Ava kirje“.
import React, { useEffect, useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { api } from '../../services/api';
import type { AttachmentDto, MapPhotoDto } from '../../services/attachmentTypes';
import { notifyAttachmentsChanged } from '../../lib/attachmentEvents';
import { alertDialog } from '../ConfirmDialog';
import { Button } from '../ui';
import { AttachmentViewer } from './AttachmentViewer';

export const MapPhotoViewer: React.FC<{ photo: MapPhotoDto; onClose: () => void; onOpenOwner: () => void }> = ({ photo, onClose, onOpenOwner }) => {
  const [items, setItems] = useState<AttachmentDto[] | null>(null);
  useEffect(() => {
    let cancelled = false;
    api.listAttachments({ type: photo.ownerType, id: photo.ownerId })
      .then((rows) => { if (!cancelled) setItems(rows); })
      .catch(async (e) => {
        if (cancelled) return;
        await alertDialog(e instanceof Error ? e.message : 'Piltide laadimine ebaõnnestus');
        onClose();
      });
    return () => { cancelled = true; };
  }, [photo.id]);
  if (!items) return null;
  return (
    <AttachmentViewer
      items={items}
      startId={photo.id}
      onClose={onClose}
      allowShowOnMap={false}
      onUpdated={(dto) => setItems((list) => list && list.map((a) => (a.id === dto.id ? dto : a)))}
      onDelete={async (id) => {
        await api.deleteAttachment(id);
        setItems((list) => list && list.filter((a) => a.id !== id));
        notifyAttachmentsChanged();
      }}
      extraActions={<Button variant="ghost" onClick={onOpenOwner}><ExternalLink size={14} /><span>Ava kirje</span></Button>}
    />
  );
};
