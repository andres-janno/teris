// src/types/harvestLot.ts — saagipartiid: punkri kaalumine, kuivatuskulud, kandete tonnid
export type HarvestLotStatus = 'OPEN' | 'CLOSED';

export const HARVEST_LOT_STATUS_LABEL: Record<HarvestLotStatus, string> = { OPEN: 'Lahtine', CLOSED: 'Suletud' };

export interface HarvestLotSummary {
  id: string;
  name: string;
  seasonYear: number;
  cropId: string;
  cropName: string; // partii kultuurid komaga (nt „Suvioder, Talioder“)
  cropNames: string[];
  grainName: string; // partii vili (nt „Oder“)
  articleId: string;
  articleName: string;
  warehouseId: string;
  warehouseName: string;
  status: HarvestLotStatus;
  bunkerTonnes: number | null;
  bunkers: number;
  weighedTonnes: number;
  entryCount: number;
  closedAt: string | null;
}

export interface HarvestLotEntry {
  id: string;
  date: string;
  fieldName: string;
  bunkers: number | null;
  manual: boolean;
  tonnes: number | null;
  financeStatus: string | null;
}

export interface HarvestLotWeighing {
  id: string;
  date: string;
  tonnes: number; // puhas kaal
  notes: string | null;
  warehouseId: string;
  warehouseName: string;
  fields: HarvestLotWeighingField[]; // tühi = põld teadmata
  load: {
    waybillNo: string; vehicleNo: string | null; goodsDetail: string | null; wetTonnes: number; moisturePct: number | null; quality: Record<string, number>;
  } | null; // Kevili importist
}

export interface HarvestLotWeighingField { fieldSeasonId: number; fieldName: string; bunkers: number | null }

export interface HarvestLotWeighingInput {
  date: string;
  tonnes: string | number;
  notes: string | null;
  warehouseId: string;
  fields: { fieldSeasonId: number; bunkers: number | null }[];
}

/** „Importimata põllud“: punkrid põldudelt, mida Terises veel pole; osalevad punkri kaalu arvutuses. */
export interface HarvestLotExternal {
  bunkers: number;
  areaHa: number | null;
  notes: string | null;
  known: boolean; // partii suletud
  bunkerTonnes: number | null;
  tonnes: number | null;
  yieldTHa: number | null;
}

/** Põld partiis. Lahtises partiis on märketa põllu kaal ja saagikus sulgemise eelvaade (known = false). */
export interface HarvestLotFieldRow {
  fieldSeasonId: number;
  fieldNum: string;
  fieldName: string;
  areaHa: number;
  bunkers: number;
  manualTonnes: number;
  taggedTonnes: number; // põllule märgitud kaalumised
  weighed: boolean; // „Põld kaalutud“
  known: boolean; // saagikus on selgunud
  bunkerTonnes: number | null;
  tonnes: number | null;
  yieldTHa: number | null;
  deviates: boolean; // punkri kaal erineb teistest üle 25%
}

export interface HarvestLotCost {
  id: string;
  date: string;
  articleId: string;
  articleName: string;
  unit: string;
  isService: boolean;
  quantity: number;
  notes: string | null;
  unitPrice: number | null;
  total: number | null;
}

export interface HarvestLotDetail extends HarvestLotSummary {
  notes: string | null;
  entries: HarvestLotEntry[];
  weighings: HarvestLotWeighing[];
  fields: HarvestLotFieldRow[];
  external: HarvestLotExternal | null; // „Importimata põllud“
  missingFields: string[]; // sama kultuuri põllud koristuskandeta
  lateHarvest: boolean; // pärast viimast koristust pole kaalutud
  closeError: string | null; // miks partiid veel sulgeda ei saa
  averageBunkerTonnes: number | null;
  costs: HarvestLotCost[];
}

export interface HarvestLotInput {
  id?: string;
  name: string;
  year?: number; // ainult loomisel
  cropId?: string; // ainult loomisel
  warehouseId: string;
  notes?: string | null;
}

/** Partii keskmine saagikus: teadaoleva saagiga põldude (ja importimata põldude) saak kokku / nende koristatud pindala. final = kõigi nende põldude saak on selgunud (muidu seni kaalutu järgi). */
export function lotAverageYield(fields: Pick<HarvestLotFieldRow, 'areaHa' | 'tonnes' | 'known'>[], external?: HarvestLotExternal | null): { tHa: number | null; final: boolean } {
  const ext = external?.areaHa ? [{ areaHa: external.areaHa, tonnes: external.tonnes, known: external.known }] : [];
  const rows = [...fields, ...ext].filter((f) => f.tonnes != null && f.areaHa > 0);
  const area = rows.reduce((s, f) => s + f.areaHa, 0);
  return { tHa: area > 0 ? rows.reduce((s, f) => s + (f.tonnes ?? 0), 0) / area : null, final: rows.every((f) => f.known) };
}
