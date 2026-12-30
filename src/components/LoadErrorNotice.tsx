// Teade ekraani allservas: millised andmed jäid taustal laadimata. Ei katkesta tööd; kaob, kui laadimine õnnestub.
import { useEffect, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { RotateCw, X } from 'lucide-react';
import { clearLoadFailures, getLoadFailures, retryLoadFailures, subscribeLoadFailures } from '../services/backgroundLoad';
import { Alert, Button } from './ui';

export function LoadErrorNotice() {
  const failures = useSyncExternalStore(subscribeLoadFailures, getLoadFailures, getLoadFailures);
  const [busy, setBusy] = useState(false);
  const retry = async () => {
    setBusy(true);
    await retryLoadFailures();
    setBusy(false);
  };
  // Eelmise seansi vead ei kandu edasi; ühenduse taastumisel proovitakse ise uuesti
  useEffect(() => {
    const onOnline = () => { void retryLoadFailures(); };
    window.addEventListener('online', onOnline);
    return () => { window.removeEventListener('online', onOnline); clearLoadFailures(); };
  }, []);

  if (!failures.length) return null;
  const labels = [...new Set(failures.map((f) => f.label))].join(', ');
  // Dialoogide (2000) kohal ja kinnituste (5000) all; modaalne dialoog keelab muu lehe klõpsud, siit pointer-events-auto
  return createPortal(
    <div className="pointer-events-auto fixed bottom-4 left-1/2 z-3000 w-[min(640px,calc(100%-32px))] -translate-x-1/2 rounded-sm bg-card shadow-dialog">
      <Alert tone="warning" role="status">
        <span className="min-w-0 flex-1">Laadimata jäi: {labels}. Ekraanil võivad olla vanad või puudulikud andmed.</span>
        <Button type="button" size="sm" className="shrink-0" disabled={busy} onClick={() => void retry()}>
          <RotateCw size={14} /><span>Proovi uuesti</span>
        </Button>
        <Button type="button" variant="ghost" size="icon-sm" className="shrink-0" aria-label="Peida teade" title="Peida teade" onClick={clearLoadFailures}>
          <X size={14} />
        </Button>
      </Alert>
    </div>,
    document.body
  );
}
