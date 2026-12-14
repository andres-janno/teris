// src/server/pria/types.ts — PRIA e-põlluraamatu X-tee teenuste JSON (juhend v0.12). Väljanimed PRIA omad.
export type PriaUser = { country: string; personalCode: string }; // country: EST | FIN | LVA | LTU
export type PriaError = { kood: string; kirjeldus: string };

export type PriaRepresented = {
  id: number; nimi: string | null; registrikood: string | null; isikukood: string | null;
  onVaatamiseOigus: boolean; onSisestamiseOigus: boolean; onEsitamineOigus: boolean; onTaielikVolitus: boolean;
};

export type PriaFieldDto = {
  aasta: number; andmevahetuseId: string; massiivXyId: string | null;
  geom: GeoJSON.Geometry | GeoJSON.Feature; // päris PRIA: Feature L-EST97-s, mock: paljas geomeetria
  poldNr: string; poldPindala: number; pollukultuur: string | null; muutmisAeg?: number;
};

/** Lisaomadused töötüübi kaupa; iga väärtus on üks PRIA objekt (päris vastus ee-dev 2026-12-14, mitte massiiv). */
export type PriaExtras = Partial<Record<
  'kulvamine' | 'lupjamine' | 'mullaprooviVotmine' | 'saagikoristus' | 'seire' | 'taimekaitsevahendiKasutamine' | 'vaetamine',
  Record<string, unknown>
>>;

export type PriaActivityDto = {
  poldAndmevahetuseId: string;
  andmevahetuseId: string;
  algus: number; // ms 1970 UTC
  lopp: number;
  pindala: number;
  tegevus: string;
  markused?: string;
  lisaomadused?: PriaExtras;
  olek?: string; // ainult PRIA vastuses
  aasta?: number; // ainult PRIA vastuses
};

export type PriaFailedActivity = PriaActivityDto & { veateated?: PriaError[] };
export type PriaSaveResponse = { success: boolean; veateated?: PriaError[]; salvestatudTegevused?: PriaActivityDto[]; vigasedTegevused?: PriaFailedActivity[] };
export type PriaDeleteResponse = { success: boolean; veateated?: PriaError[]; kustutatudTegevused?: string[]; vigasedTegevused?: { tegevus: string; veateated?: PriaError[] }[] };
export type PriaClassifierItem = { kood: string; nimetus: string; lyhend?: string | null; klassifikaatorKood?: string };

/** PRIA ei võta praegu vastu (VIGA_037, võrgu- või HTTP 5xx viga) — kogu saatmine katkestatakse. */
export class PriaUnavailableError extends Error {
  constructor(message = 'PRIA ei võta praegu vastu, proovi hiljem', options?: { cause?: unknown }) { super(message, options); this.name = 'PriaUnavailableError'; }
}

/** Päring lükati tervikuna tagasi (nt VIGA_001 õigused) — kogu saatmine katkestatakse PRIA teatega. */
export class PriaRequestError extends Error {
  errors: PriaError[];
  constructor(errors: PriaError[]) {
    super(errors.map((e) => `${e.kood}: ${e.kirjeldus}`).join('; ') || 'PRIA lükkas päringu tagasi');
    this.errors = errors;
    this.name = 'PriaRequestError';
  }
}
