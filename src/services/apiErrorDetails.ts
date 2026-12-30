// src/services/apiErrorDetails.ts — serveri veavastus kasutajale loetavaks tekstiks.

// Serveri üldteade sisemise vea korral (apiHandler jt); ei ütle, mis tegemata jäi.
const GENERIC_SERVER_ERROR = 'Serveri viga';

/** Ühenduse katkemise kood vastuse kehas (vt networkError.ts). */
export const NETWORK_ERROR_CODE = 'NETWORK';

/** Kasutajale näidatav veateade: serveri täpne teade või `fallback` (mis ebaõnnestus); serveri vea korral ka soovitus. */
export function errorTextOf(status: number, body: unknown, fallback: string): string {
  const { error, code } = (body ?? {}) as { error?: unknown; code?: unknown };
  if (code === NETWORK_ERROR_CODE) return `${fallback}. Internetiühendus katkes või server ei vasta. Kontrolli ühendust ja proovi uuesti.`;
  if (typeof error === 'string' && error && error !== GENERIC_SERVER_ERROR) return error;
  return status >= 500 ? `${fallback}. Viga on serveris, proovi mõne aja pärast uuesti.` : fallback;
}

/** Vastuse `errors` (nt PRIA veateated { kood, kirjeldus }) → loetavad read. */
export function errorDetailsOf(body: unknown): string[] {
  const list = (body as { errors?: unknown } | null | undefined)?.errors;
  if (!Array.isArray(list)) return [];
  return list.map((x) => {
    if (typeof x === 'string') return x;
    const e = x as { kood?: unknown; kirjeldus?: unknown } | null;
    const text = typeof e?.kirjeldus === 'string' ? e.kirjeldus : '';
    return text && typeof e?.kood === 'string' && e.kood ? `${e.kood}: ${text}` : text;
  }).filter(Boolean);
}
