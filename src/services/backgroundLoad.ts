// src/services/backgroundLoad.ts — taustal laadimiste vead ühes kohas; kasutajale näitab neid LoadErrorNotice.
// Ebaõnnestunud laadimine jääb nimekirja, kuni see õnnestub, vaade suletakse või kasutaja teate peidab.
export interface LoadFailure { label: string; retry: () => unknown }

const failures = new Map<string | symbol, LoadFailure>();
const listeners = new Set<() => void>();
let snapshot: readonly LoadFailure[] = [];

const emit = () => {
  snapshot = [...failures.values()];
  listeners.forEach((l) => l());
};

export const subscribeLoadFailures = (cb: () => void): (() => void) => {
  listeners.add(cb);
  return () => { listeners.delete(cb); };
};
export const getLoadFailures = (): readonly LoadFailure[] => snapshot;

/** Kas viga on ühenduses või serveris. 4xx (õigus, litsents, andmeid pole) on oodatud vastus ja uuesti proovimine ei aita. */
export const isLoadFailure = (err: unknown): boolean => {
  const e = err as { status?: unknown; name?: unknown } | null | undefined;
  if (e?.name === 'AbortError') return false;
  return typeof e?.status !== 'number' || e.status === 0 || e.status >= 500;
};

export const noteLoadFailure = (key: string | symbol, label: string, err: unknown, retry: () => unknown): void => {
  if (!isLoadFailure(err)) return clearLoadFailure(key);
  console.error(`Laadimine ebaõnnestus (${label}):`, err);
  failures.set(key, { label, retry });
  emit();
};
export const clearLoadFailure = (key: string | symbol): void => { if (failures.delete(key)) emit(); };
export const clearLoadFailures = (): void => { if (failures.size) { failures.clear(); emit(); } };

/** Proovib kõiki ebaõnnestunud laadimisi uuesti; õnnestunud eemaldab nimekirjast laadimine ise. */
export const retryLoadFailures = (): Promise<unknown> =>
  Promise.allSettled([...failures.values()].map(async (f) => f.retry()));

/** Rakenduse taseme laadimine. Tagastab andmed või vea korral null; sama võtmega uus katse asendab vana vea. */
export async function trackLoad<T>(key: string, label: string, load: () => Promise<T>, apply: (data: T) => void): Promise<T | null> {
  try {
    const data = await load();
    apply(data);
    clearLoadFailure(key);
    return data;
  } catch (err) {
    noteLoadFailure(key, label, err, () => trackLoad(key, label, load, apply));
    return null;
  }
}

/** Komponendi laadimine useEffect-is. Tagastab puhastusfunktsiooni: hilinenud vastus ignoreeritakse ja viga eemaldatakse teatest. */
export function startLoad<T>(label: string, load: () => Promise<T>, apply: (data: T) => void, onFail?: () => void): () => void {
  const key = Symbol(label);
  let cancelled = false;
  const run = async (): Promise<void> => {
    try {
      const data = await load();
      if (cancelled) return;
      apply(data);
      clearLoadFailure(key);
    } catch (err) {
      if (cancelled) return;
      onFail?.();
      noteLoadFailure(key, label, err, run);
    }
  };
  void run();
  return () => { cancelled = true; clearLoadFailure(key); };
}
