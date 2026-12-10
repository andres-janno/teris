// src/server/pria/paths.ts — PRIA teenuse otspunktid ja vormingud. Muuda ainult siin.
// Kinnitatud PRIA X-tee teenuste kirjeldusest (getOpenAPI, ee-dev 2026-12-10; koopia docs/pria/openapi/):
// alamsüsteemil toetusteregister on kaks teenust — põldude haldamine ja klassifikaatorid.
export const PRIA_SERVICES = { management: 'poldudeHaldamine', classifiers: 'poldudeKlassifikaatorid' } as const;

export const PRIA_PATHS = {
  represented: `${PRIA_SERVICES.management}/esindatavad`,
  fields: `${PRIA_SERVICES.management}/pold`,
  activities: `${PRIA_SERVICES.management}/tegevus`,
  classifier: `${PRIA_SERVICES.classifiers}/klassifikaator`,
  units: `${PRIA_SERVICES.classifiers}/yhik`
} as const;

const COUNTRY2: Record<string, string> = { EST: 'EE', FIN: 'FI', LVA: 'LV', LTU: 'LT' };
export function countryCode2(c: string): string {
  const v = COUNTRY2[c];
  if (!v) throw new Error(`Tundmatu isikukoodi riik: ${c}`);
  return v;
}

/** Tegevuse algus/lõpp: millisekundid alates 1970 UTC (PRIA vastuse vorming). */
export const toPriaTime = (ms: number): number => ms;
