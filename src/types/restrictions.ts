// src/types/restrictions.ts — põllupiirangute tüübid (server ja klient). Liigid = Prisma enum RestrictionKind.
export const RESTRICTION_KINDS = ['WATER_PROTECTION', 'FERTILIZER_PPP_BAN', 'UNPROTECTED_GROUNDWATER', 'KARST', 'DRAINAGE_AREA', 'DITCH'] as const;
export type RestrictionKind = (typeof RESTRICTION_KINDS)[number];

/** Lahutatakse kasutatavast pindalast (ühend). */
export const DEDUCTIBLE_KINDS: readonly RestrictionKind[] = ['WATER_PROTECTION', 'FERTILIZER_PPP_BAN'];

export const RESTRICTION_LABEL: Record<RestrictionKind, string> = {
  WATER_PROTECTION: 'Veekaitsevöönd',
  FERTILIZER_PPP_BAN: 'Väetise ja taimekaitsevahendi keeluala',
  UNPROTECTED_GROUNDWATER: 'Kaitsmata põhjavesi',
  KARST: 'Karstiväli',
  DRAINAGE_AREA: 'Drenaaž',
  DITCH: 'Kraavid'
};

/** Lühinimi kokkuvõtte reale (põllu kaart). */
export const RESTRICTION_SHORT: Record<RestrictionKind, string> = {
  WATER_PROTECTION: 'Veekaitse',
  FERTILIZER_PPP_BAN: 'Keeluala',
  UNPROTECTED_GROUNDWATER: 'Põhjavesi',
  KARST: 'Karst',
  DRAINAGE_AREA: 'Drenaaž',
  DITCH: 'Kraavid'
};

export interface RestrictionSourceInfo {
  name: string | null;   // süsteemi / veekogu / eesvoolu / karstivälja nimi
  code: string | null;   // maaparandussüsteemi kood jms
  widthM: number | null; // vööndi laius
  note: string | null;   // nähtuse seletus (nt „avatud eesvool valgalaga kuni 10 km2“)
}

export interface RestrictionItem {
  kind: RestrictionKind;
  areaHa: number;
  lengthM: number | null;
  sources: RestrictionSourceInfo[];
}

/** Hooaja piirangute kokkuvõte (master-fields vastus, MCP). */
export interface SeasonRestrictions {
  fieldSeasonId: number;
  usableAreaHa: number | null;
  computedAt: string | null; // ISO
  error: string | null;
  errorAt: string | null;    // ISO
  items: RestrictionItem[];
}

/** Ühe hooaja piirangud koos põllu sisse jäävate tükkidega (põllu muutmise aken, kaardi viirutus). */
export interface SeasonRestrictionsDetail {
  summary: SeasonRestrictions;
  geometries: { kind: RestrictionKind; geometry: import('geojson').Geometry }[];
}
