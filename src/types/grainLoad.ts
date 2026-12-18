// src/types/grainLoad.ts — Kevili koormate import („Lõpetatud koormad“)
export interface GrainLoadRow {
  date: string; // YYYY-MM-DD
  waybillNo: string;
  terminal: string; // nt "Rõngu saakide terminal"
  vehicleNo: string | null;
  goods: string; // nt "00NISU"
  goodsDetail: string | null; // nt "03TOIDUNISU III"
  grossTonnes: number | null;
  tareTonnes: number | null;
  wetTonnes: number; // märg kaal
  netTonnes: number; // puhas kaal (läheb arvesse)
  moisturePct: number | null;
  fromStore: boolean; // faili „Kodulaost“ = Jah
  quality: Record<string, number>; // kvaliteedinäitajad faili veerunimega
}

export interface GrainLoadLotOption {
  id: string;
  name: string;
  year: number;
  closed: boolean;
  storeIds: string[]; // laod, kus partii vilja (kaalutud) praegu on — ainult neist saab „Oma salvest“ viia
  fields: { fieldSeasonId: number; label: string }[];
}

export interface GrainLoadPreview {
  imported: string[]; // juba imporditud saatelehed
  lots: Record<string, GrainLoadLotOption[]>; // saateleht → sobivad partiid (sama ja eelmine aasta, uuem ees)
  warehouseId: string | null; // ladu, kuhu sama terminali koormad viimati imporditi
}

/** Koorem salvestamiseks. FIELD = põllult või kuivatist, kaalumata (kaalumine), STORE = oma salvest, juba kaalutud (laoülekanne). */
export interface GrainLoadImportRow extends GrainLoadRow {
  source: 'FIELD' | 'STORE';
  lotId: string;
  fromWarehouseId: string | null; // ainult STORE: lähteladu
  fields: { fieldSeasonId: number; bunkers: number | null }[]; // ainult FIELD, vabatahtlik
}

export interface GrainLoadImportResult { weighings: number; transfers: number; skipped: number }
