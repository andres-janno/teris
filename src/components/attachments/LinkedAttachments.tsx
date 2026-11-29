// src/components/attachments/LinkedAttachments.tsx — teiste kirjete manused vaatamiseks (nt artikli laokaardil laokannete dokumendid).
// Lisamine käib omaniku enda aknas; siin näidatakse iga faili juures, kust see pärit on.
import React, { useState } from 'react';
import { FileText, Image as ImageIcon, Paperclip } from 'lucide-react';
import { api } from '../../services/api';
import { attachmentUrl, type AttachmentDto, type LinkedAttachmentDto } from '../../services/attachmentTypes';
import { formatFileSize } from '../../services/attachmentMeta';
import { notifyAttachmentsChanged } from '../../lib/attachmentEvents';
import { AttachmentViewer } from './AttachmentViewer';
import { Badge, Button, SectionTitle, hintTextClass } from '../ui';

interface Props {
  items: LinkedAttachmentDto[];
  title: string;
  onChange: (items: LinkedAttachmentDto[]) => void;
}

export const LinkedAttachments: React.FC<Props> = ({ items, title, onChange }) => {
  const [viewId, setViewId] = useState<string | null>(null);
  const open = (a: LinkedAttachmentDto) => {
    if (a.kind === 'IMAGE') setViewId(a.id);
    else window.open(attachmentUrl(a.id, 'file'), '_blank', 'noopener');
  };
  const updated = (dto: AttachmentDto) => onChange(items.map((a) => (a.id === dto.id ? { ...a, ...dto } : a)));
  const removed = async (id: string) => {
    await api.deleteAttachment(id);
    onChange(items.filter((a) => a.id !== id));
    notifyAttachmentsChanged();
  };

  return (
    <section className="flex flex-col gap-2" aria-label={title}>
      <SectionTitle className="flex items-center gap-2">
        <Paperclip size={14} />
        <span>{title}</span>
        {items.length > 0 && <Badge size="sm">{items.length}</Badge>}
      </SectionTitle>
      {items.length === 0 && <span className={hintTextClass}>Laokannetel dokumente pole. Lisa need laokande aknas.</span>}
      {items.map((a) => (
        <div key={a.id} className="flex items-center gap-2 rounded-md border border-border bg-card px-3 py-2">
          {a.kind === 'IMAGE'
            ? <ImageIcon size={18} className="shrink-0 text-muted-foreground" />
            : <FileText size={18} className="shrink-0 text-muted-foreground" />}
          <div className="flex min-w-0 flex-1 flex-col">
            <Button variant="plain" size="inline" className="min-w-0 justify-start truncate text-left text-sm text-foreground hover:underline"
              title={a.kind === 'IMAGE' ? 'Ava pilt' : 'Ava uues aknas'} onClick={() => open(a)}>
              {a.fileName}
            </Button>
            <span className="truncate text-xs text-muted-foreground" title={a.description ?? undefined}>
              {a.ownerLabel}{a.description ? ` · ${a.description}` : ''}
            </span>
          </div>
          <span className="shrink-0 text-xs text-muted-foreground num">{formatFileSize(a.sizeBytes)}</span>
        </div>
      ))}
      {viewId && (
        <AttachmentViewer items={items} startId={viewId} onClose={() => setViewId(null)} onUpdated={updated} onDelete={removed} allowShowOnMap={false} />
      )}
    </section>
  );
};
