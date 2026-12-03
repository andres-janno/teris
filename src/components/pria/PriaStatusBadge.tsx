// src/components/pria/PriaStatusBadge.tsx — PRIA saatmise staatuse märk.
import { Badge } from '../ui';
import { PRIA_STATUS_META } from './priaStatus';
import type { PriaEntryStatus } from '../../types/pria';

export function PriaStatusBadge({ status }: { status: PriaEntryStatus }) {
  const m = PRIA_STATUS_META[status];
  return <Badge tone={m.tone}>{m.label}</Badge>;
}
