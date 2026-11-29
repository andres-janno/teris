// src/components/attachments/OwnerAttachments.tsx — plokk olemasoleva omaniku jaoks (laeb ja laeb üles kohe).
import React from 'react';
import type { AttachmentOwnerRef } from '../../services/attachmentTypes';
import { useAttachments } from './useAttachments';
import { AttachmentsPanel } from './AttachmentsPanel';

export const OwnerAttachments: React.FC<{ owner: AttachmentOwnerRef; onCountChange?: (count: number) => void; title?: string }> = ({ owner, onCountChange, title }) => {
  const controller = useAttachments(owner, onCountChange);
  return <AttachmentsPanel controller={controller} title={title} />;
};
