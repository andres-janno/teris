// src/server/pria/paths.ts — PRIA teenuse otspunktid ja vormingud. Juhend nimetab /klassifikaator, /yhik, /tegevus;
// ülejäänud teed kinnitatakse ee-testis (scripts/pria/eetest-check.mts). Muuda ainult siin.
export const PRIA_PATHS = {
  represented: 'esindatavad',
  fields: 'pollud',
  activities: 'tegevus',
  classifier: 'klassifikaator',
  units: 'yhik'
} as const;

const COUNTRY2: Record<string, string> = { EST: 'EE', FIN: 'FI', LVA: 'LV', LTU: 'LT' };
export function countryCode2(c: string): string {
  const v = COUNTRY2[c];
  if (!v) throw new Error(`Tundmatu isikukoodi riik: ${c}`);
  return v;
}

/** Tegevuse algus/lõpp: millisekundid alates 1970 UTC (PRIA vastuse vorming). */
export const toPriaTime = (ms: number): number => ms;
