// Kande PRIA olek: staatus, viimane saatmine, takistused/vead. Uus (salvestamata) kanne ja mitte-PRIA töö (404) → ei näita midagi.
import { useEffect, useState } from 'react';
import { api, ApiError } from '../../services/api';
import { formatDateTimeTallinn } from '../../services/dateFormat';
import type { PriaEntryState } from '../../types/pria';
import { PriaStatusBadge } from './PriaStatusBadge';

export function PriaEntryPanel({ entryId }: { entryId: string | null }) {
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
  if (!entryId) return null;
  if (error) return <p className="text-xs text-muted-foreground">{error.join(' – ')}</p>;
  if (!state) return null;
  const notes = [...state.blockers.map((b) => b.message), ...state.errors];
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
