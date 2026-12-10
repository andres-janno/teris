// src/server/pria/normalize.ts — PRIA valikute salvestamine koodina. Väärtus võib tulla koodina (vormid) või PRIA nimena
// (AI ühendus, PRIA põlluraamatu import); mõlemad salvestatakse PRIA klassifikaatori koodina. Tundmatu väärtus jääb
// muutmata (saatmisel näitab buildActivity selle kohta takistuse).
import type { ClassifierIndex } from './classifiers.ts';

/** Artikli ja materjalirea „PRIA materjali liik“ (sordiregister, väetise/lubiaine materjal, taimekaitse materjal). */
export const PRIA_REGISTER_GROUPS = ['SORDIREGISTER', 'VAETAMISE_MATERJAL', 'LUPJAMISE_MATERJAL', 'TKV_MATERJAL'] as const;
/** Kande/töö viis: väetamisviis või mullaproovi labor. */
export const PRIA_METHOD_GROUPS = ['VAETAMISVIIS', 'LABOR'] as const;

const clean = (v: string | null | undefined) => (v == null ? null : v.trim() || null);

export function priaCode(idx: ClassifierIndex, groups: readonly string[], v: string | null | undefined): string | null {
  const t = clean(v);
  return t == null ? null : idx.codeIn(groups, t) ?? t;
}

export const priaMethodCode = (idx: ClassifierIndex, method: string | null | undefined) => priaCode(idx, PRIA_METHOD_GROUPS, method);

/** Artikli PRIA väljad: materjali liik ja seemne sertifikaat. */
export function normalizeArticlePria<T extends { priaRegister?: string | null; priaSpec?: string | null }>(idx: ClassifierIndex, a: T): T {
  return {
    ...a,
    ...('priaRegister' in a ? { priaRegister: priaCode(idx, PRIA_REGISTER_GROUPS, a.priaRegister) } : {}),
    ...('priaSpec' in a ? { priaSpec: priaCode(idx, ['SERTIFIKAAT'], a.priaSpec) } : {})
  };
}

type LineLike = { kind: string; priaRegister?: string | null; priaKind?: string | null; priaSpec?: string | null };

/** Kande- või plaanirea PRIA väljad rea liigi järgi (materjali vabatekstilised liik/täpsustus jäävad puutumata). */
export function normalizeLinePria<T extends LineLike>(idx: ClassifierIndex, l: T): T {
  switch (l.kind) {
    case 'MATERIAL': // priaSpec: seemnel sertifikaat (muul materjalil vaba tekst, jääb muutmata)
      return { ...l, priaRegister: priaCode(idx, PRIA_REGISTER_GROUPS, l.priaRegister), priaSpec: priaCode(idx, ['SERTIFIKAAT'], l.priaSpec) };
    case 'OBSERVATION':
      return { ...l, priaRegister: priaCode(idx, ['SEIRE_LIIK'], l.priaRegister) };
    case 'HARVEST':
      return { ...l, priaKind: priaCode(idx, ['SAAGI_TYYP'], l.priaKind), priaSpec: priaCode(idx, ['KULTUURI_TYYP'], l.priaSpec) };
    default:
      return l;
  }
}
