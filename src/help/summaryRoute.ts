// src/help/summaryRoute.ts — hommikuse kokkuvõtte sügavlink on URL-i hash `#summary` (e-kirja link): sama mehhanism mis
// juhendil (guideRoute.ts) — ajalugu ja tagasi-nupp töötavad brauseri `hashchange`/`popstate` kaudu.
import { useSyncExternalStore } from 'react';

const REFRESH = 'teris:summary-route';

export const isSummaryHash = (raw: string): boolean => /^#?summary$/.test(raw.trim());

const subscribe = (cb: () => void) => {
  window.addEventListener('hashchange', cb);
  window.addEventListener('popstate', cb);
  window.addEventListener(REFRESH, cb);
  return () => {
    window.removeEventListener('hashchange', cb);
    window.removeEventListener('popstate', cb);
    window.removeEventListener(REFRESH, cb);
  };
};

/** Kas kokkuvõte on URL-i järgi avatud */
export function useSummaryRoute(): boolean {
  return useSyncExternalStore(subscribe, () => isSummaryHash(window.location.hash), () => false);
}

/** Avab kokkuvõtte (uus ajaloo kirje: tagasi-nupp viib eelmisesse kohta). */
export function openSummary(): void {
  if (isSummaryHash(window.location.hash)) {
    window.dispatchEvent(new Event(REFRESH));
    return;
  }
  window.location.hash = '#summary';
}

/** Sulgeb kokkuvõtte: hash kaob URL-ist (uus ajaloo kirje; tagasi-nupp avab kokkuvõtte uuesti). */
export function closeSummary(): void {
  window.history.pushState(null, '', window.location.pathname + window.location.search);
  window.dispatchEvent(new Event(REFRESH));
}
