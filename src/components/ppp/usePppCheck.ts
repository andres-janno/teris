// src/components/ppp/usePppCheck.ts — kontrollib taimekaitset (viivitusega 500 ms), kui päring muutub
import { useEffect, useState } from 'react';
import { api } from '../../services/api';
import type { PppCheckRequest, PppCheckResult } from '../../types/ppp';

export type PppCheckState = { loading: boolean; error: string | null; result: PppCheckResult | null; retry: () => void };

/** request = null → kontrolli ei tehta (nt materjalirida puudub). Sõltuvus on päringu JSON, seega ainult sisu muutus käivitab uue kontrolli. */
export function usePppCheck(request: PppCheckRequest | null): PppCheckState {
  const [state, setState] = useState<{ loading: boolean; error: string | null; result: PppCheckResult | null }>({ loading: false, error: null, result: null });
  const [tick, setTick] = useState(0);
  const key = request ? JSON.stringify(request) : '';
  useEffect(() => {
    if (!key) { setState({ loading: false, error: null, result: null }); return; }
    let cancelled = false;
    setState((s) => ({ ...s, loading: true, error: null }));
    const timer = setTimeout(() => {
      api.pppCheck(JSON.parse(key) as PppCheckRequest)
        .then((result) => { if (!cancelled) setState({ loading: false, error: null, result }); })
        .catch((e: Error) => { if (!cancelled) setState((s) => ({ ...s, loading: false, error: e.message || 'Kontroll ebaõnnestus' })); });
    }, 500);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [key, tick]);
  return { ...state, retry: () => setTick((t) => t + 1) };
}
