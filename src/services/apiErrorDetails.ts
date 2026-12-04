// src/services/apiErrorDetails.ts — serveri veavastuse `errors` (nt PRIA veateated { kood, kirjeldus }) → loetavad read.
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
