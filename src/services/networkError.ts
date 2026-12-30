// src/services/networkError.ts — ühenduse katkemine eestikeelse veana (brauseri enda tekst on inglise keeles, nt „Failed to fetch“).
export class NetworkError extends Error {
  constructor() {
    super('Internetiühendus katkes või server ei vasta. Kontrolli ühendust ja proovi uuesti.');
    this.name = 'NetworkError';
  }
}

/** fetch, mis annab ühenduse vea korral NetworkError'i. Katkestatud päring (AbortError) jääb muutmata. */
export async function fetchOrNetworkError(input: string, init?: RequestInit): Promise<Response> {
  try {
    return await fetch(input, init);
  } catch (err) {
    if ((err as { name?: unknown } | null)?.name === 'AbortError') throw err;
    throw new NetworkError();
  }
}

/** Ühenduse vea teade koos sellega, mis tegemata jäi; muu vea korral null. */
export const networkErrorText = (err: unknown, what: string): string | null =>
  err instanceof NetworkError ? `${what}. ${err.message}` : null;
