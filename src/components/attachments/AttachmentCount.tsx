// src/components/attachments/AttachmentCount.tsx — kirjaklambri märk manuste arvuga (registrite ridadel); 0 → ei näita midagi.
import React from 'react';
import { Paperclip } from 'lucide-react';
import { Badge } from '../ui';

export const AttachmentCount: React.FC<{ count: number; className?: string }> = ({ count, className }) =>
  count > 0 ? (
    <Badge className={className} title={`Manuseid: ${count}`}>
      <Paperclip size={11} />
      <span className="num">{count}</span>
    </Badge>
  ) : null;
