// Kande PRIA olek: staatus, viimane saatmine, takistused/vead. Uus (salvestamata) kanne ja mitte-PRIA töö (404) → ei näita midagi.
import { useEffect, useState } from 'react';
import { api, ApiError } from '../../services/api';
import { formatDateTimeTallinn } from '../../services/dateFormat';
import type { PriaEntryState, PriaEntryStatus } from '../../types/pria';
import { PriaStatusBadge } from './PriaStatusBadge';
import { PRIA_ENTRY_MESSAGES } from '../../services/priaEntryChecks';
import { AlertTriangle } from 'lucide-react';
import { Badge, Button, Popover, PopoverContent, PopoverTrigger } from '../ui';

/** compact: akna päises — staatus + puuduste nupp, mis avab nimekirja.
 *  formGaps: vormi jooksev kontroll; asendab salvestatud oleku vormist sõltuvad teated (kasutaja näeb kohe, kui puudus on täidetud). */
export function PriaEntryPanel({ entryId, compact = false, formGaps, excluded = false }: { entryId: string | null; compact?: boolean; formGaps?: string[]; excluded?: boolean }) {
  const [state, setState] = useState<PriaEntryState>(null);
  const [error, setError] = useState<string[] | null>(null);
  useEffect(() => {
    setState(null);
    setError(null);
    if (!entryId) return;
    let alive = true;
    api.priaEntryState(entryId)
      .then((s) => { if (alive) setState(s); })
      .catch((e) => { if (alive) setError(e instanceof ApiError && e.details?.length ? [e.message, ...e.details] : [e instanceof Error ? e.message : 'PRIA olek pole saadaval']); });
    return () => { alive = false; };
  }, [entryId]);
  // Uus (salvestamata) kanne: ainult vormi jooksev kontroll
  // Uus (salvestamata) kanne: ainult vormi jooksev kontroll
  // „Ära saada PRIA-sse“ märgitud: puudused pole olulised
  if (compact && excluded) return <div className="flex items-center gap-1.5 text-sm"><span className="text-muted-foreground">PRIA:</span><Badge tone="neutral">Ei saadeta</Badge></div>;
  if (!entryId) return compact && formGaps ? <CompactPria notes={formGaps} status={null} sentAt={null} /> : null;
  if (error) return <p className="text-xs text-muted-foreground">{error.join(' – ')}</p>;
  if (!state) return null;
  const saved = state.blockers.map((b) => b.message);
  const notes = formGaps
    ? [...saved.filter((m) => !PRIA_ENTRY_MESSAGES.has(m)), ...formGaps, ...state.errors]
    : [...saved, ...state.errors];
  if (compact) return <CompactPria notes={notes} status={state.status} sentAt={state.sentAt} />;
  return (
    <div className="flex flex-col gap-1 rounded-md border border-border p-2 text-sm">
      <div className="flex items-center gap-2">
        <span className="text-muted-foreground">PRIA:</span>
        <PriaStatusBadge status={state.status} />
        {state.sentAt && <span className="text-xs text-muted-foreground">saadetud {formatDateTimeTallinn(state.sentAt)}</span>}
      </div>
      {state.status === 'PENDING_DELETE' && <p className="text-xs text-muted-foreground">Kustutatakse PRIA-st järgmisel saatmisel.</p>}
      {notes.length > 0 && <ul className="list-disc pl-5 text-xs text-muted-foreground">{notes.map((n, i) => <li key={`${i}-${n}`}>{n}</li>)}</ul>}
    </div>
  );
}

/** Päise vaade: puudused nupuna; puudusteta roheline OK (või saadetud/muutunud vms olek). */
function CompactPria({ notes, status, sentAt }: { notes: string[]; status: PriaEntryStatus | null; sentAt: string | null }) {
  return (
    <div className="flex items-center gap-1.5 text-sm">
      <span className="text-muted-foreground">PRIA:</span>
      {notes.length > 0
        ? <PriaGapsButton notes={notes} sentAt={sentAt} />
        : !status || status === 'BLOCKED' || status === 'READY'
          ? <Badge tone="success">OK</Badge>
          : <PriaStatusBadge status={status} />}
    </div>
  );
}

/** Puuduste arv nupuna; klõps avab nimekirja. */
function PriaGapsButton({ notes, sentAt }: { notes: string[]; sentAt: string | null }) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button type="button" variant="ghost" size="sm" className="gap-1 text-warning-text" title="PRIA puudused">
          <AlertTriangle size={14} /> {notes.length} {notes.length === 1 ? 'puudus' : 'puudust'}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80">
        <ul className="list-disc pl-4 text-xs leading-natural">{notes.map((n, i) => <li key={`${i}-${n}`}>{n}</li>)}</ul>
        {sentAt && <p className="mt-1.5 text-xs text-muted-foreground">Saadetud {formatDateTimeTallinn(sentAt)}</p>}
      </PopoverContent>
    </Popover>
  );
}
