// src/types/fieldWork.ts — põllutööde register (PRIA põlluraamatust lahus)
import type { BadgeTone, BadgeVariant } from './badgeTone.ts';
import type { ArticleGroup, ArticleSystemKind } from '../services/articleRules.ts';

export type WorkPhase = 'PREPARATION' | 'SOWING' | 'CARE' | 'HARVEST';
export type WorkRepeatMode = 'ONCE' | 'UP_TO' | 'INTERVAL';
export type FieldWorkStatus = 'PLANNED' | 'IN_PROGRESS' | 'DONE';
export type FinanceStatus = 'PENDING' | 'CONFIRMED' | 'CHANGED';
export type PriaArticleKind = 'SEED' | 'FERTILIZER' | 'PLANT_PROTECTION' | 'OTHER';
export type WorkEntryLineKind = 'LABOR' | 'MACHINE' | 'IMPLEMENT' | 'FUEL' | 'MATERIAL' | 'HARVEST' | 'OBSERVATION';
export type WorkSource = 'MANUAL' | 'PRIA_IMPORT';

// PRIA e-põlluraamatu atribuudid materjali/saagi real
export interface PriaLineFields { ratePerHa: number | null; priaRegister: string | null; priaKind: string | null; priaSpec: string | null; activeIngredient: string | null; nKgHa: number | null; pKgHa: number | null; kKgHa: number | null }
// Töö plaani rida (plaanitud materjal või saak)
export interface PriaSeedFields { priaSeedCertificate: string | null; priaTreated: boolean | null; priaResown: boolean | null; priaCatchCrop: boolean | null; priaUndersown: boolean | null }

export interface FieldWorkPlanLine extends PriaLineFields, Partial<PriaSeedFields> { id?: string; kind: 'MATERIAL' | 'HARVEST'; articleId: string | null; label: string; unit: string }
export interface WorkEntryObservation { label: string; quantity: number; unit: string; priaRegister: string | null }
export interface WorkEntryHarvest { tonnes: number | null; ratePerHa: number | null; priaKind: string | null; priaSpec: string | null }

export const WORK_PHASES: WorkPhase[] = ['PREPARATION', 'SOWING', 'CARE', 'HARVEST'];

// tone = märgi toon (Badge) ja faasi sildi tekstitoon (`phaseLabelClass` failis ui/variants.ts, kontrast mõlemas teemas).
export const WORK_PHASE_META: Record<WorkPhase, { label: string; tone: BadgeTone }> = {
  PREPARATION: { label: 'Ettevalmistus', tone: 'info' },
  SOWING: { label: 'Külv', tone: 'success' },
  CARE: { label: 'Hooldamine', tone: 'accent' },
  HARVEST: { label: 'Koristus', tone: 'warning' }
};

// Kande finantsoleku märk: kinnitatud on rõhutatud (täisvärv).
export const FINANCE_STATUS_BADGE: Record<FinanceStatus, { tone: BadgeTone; variant: BadgeVariant }> = {
  PENDING: { tone: 'warning', variant: 'soft' },
  CONFIRMED: { tone: 'success', variant: 'solid' },
  CHANGED: { tone: 'info', variant: 'soft' }
};

// Artikli liik
export interface ArticleCategory {
  id: string;
  name: string;
  group: ArticleGroup;
  systemKind: ArticleSystemKind | null;
  sortOrder: number;
  isActive: boolean;
  articleCount?: number;
}
export type ArticleCategoryRef = Pick<ArticleCategory, 'id' | 'name' | 'group' | 'systemKind'>;

export interface WorkType {
  id: string;
  name: string;
  shortName: string | null;
  phase: WorkPhase;
  repeatMode: WorkRepeatMode;
  maxRepeats: number | null;
  intervalDays: number | null;
  usesMaterials: boolean;
  sortOrder: number;
  isActive: boolean;
  priaCode: string | null;
  fieldWorkCount?: number;
}

export interface Article {
  id: string;
  name: string;
  categoryId: string;
  category: ArticleCategoryRef;
  unit: string;
  manufacturer: string | null; // tootja
  cropVarietyId: string | null;
  price?: number | null; // teenuse ühiku hind (ainult finantsõigusega)
  cropId?: string | null; // terade kultuur
  defaultWarehouseId?: string | null; // kauba vaikimisi ladu
  isDefaultService?: boolean; // tööaja liigi vaikimisi teenus
  isActive: boolean;
  composition: string | null; // koostisosad
  // PRIA vaikeväärtused plaani/kande reale
  priaRegister?: string | null;
  priaKind?: string | null;
  priaSpec?: string | null; // seemne kategooria
  activeIngredient?: string | null;
  priaPlantProtectionId?: string | null; // PRIA taimekaitsevahendite registri kirje
  priaFertilizerId?: string | null; // PRIA väetiste registri kirje
  priaOffRegister?: boolean; // registriväline toode
  priaRegistryName?: string | null; // registri kirje nimi (ainult väljundis)
  priaRegNo?: string | null; // registri number (ainult väljundis)
  priaRegistryActive?: boolean | null; // kas registri kirje on registris alles (ainult väljundis)
  priaVarietySrid?: number | null; // seemne sordi Eesti sordiregistri ID (ainult väljundis)
  priaVarietyRegistryId?: string | null; // sordiregistri kirje (ainult väljundis; salvestamisel priaVarietyId)
  priaVarietyName?: string | null;
  priaVarietyActive?: boolean | null;
  varietyCropId?: string | null; // sordi kultuur kultuuride registris
  nPct?: number | null; // N, P, K sisaldus %
  pPct?: number | null;
  kPct?: number | null;
  aliases?: string[]; // asendatud materjalide nimed
  notes: string | null;
  usageCount?: number;
  plannedQty?: number | null; // hooaja planeeritud kogus (ainult ?year= päringul)
  usedQty?: number | null; // hooaja kasutatud kogus
  stockQty?: number; // laoseis laoühikus (valitud lao või kõigi ladude summa)
  unpricedQty?: number; // hindamata kogus (ootab arvele võtmist)
  stockIssueCount?: number; // kanderead, mida ei saa laoühikusse teisendada
  stockValue?: number; // laoväärtus € (ainult finantsõigusega)
  pricedQty?: number; // hinnatud partiide kogus, keskmise hinna jagaja (ainult finantsõigusega)
}

// Uue artikli vaikeväärtused
export const NEW_ARTICLE: Partial<Article> = { isActive: true }; // liik ja ühik valitakse alati ise

export interface WorkEntryArticle extends Partial<PriaLineFields>, Partial<PriaSeedFields> {
  articleId: string;
  name: string;
  unit: string;
  quantity: number;
  warehouseId?: string | null; // rea ladu; tühi = kande ladu
}

export interface WorkEntryLine {
  id: string;
  kind: WorkEntryLineKind;
  articleId?: string | null;
  label: string;
  quantity: number;
  unit: string;
  unitPrice: number | null;
  confirmedQuantity: number | null;
}

export interface WorkEntry {
  harvestLotId: string | null;
  harvestLotName: string | null;
  harvestLotStatus: 'OPEN' | 'CLOSED' | null;
  harvestTonnesManual: boolean;
  inventoryNotice?: string | null; // salvestuse vastuses (finants): kanne muudab inventuuri vahet
  id: string;
  fieldWorkId: string;
  date: string; // ISO YYYY-MM-DD
  dateTo: string | null;
  method: string | null;
  source: WorkSource;
  workerId: string | null;
  workerName: string | null;
  areaHa: number | null;
  telemetryAreaHa?: number | null;
  tripId?: string | null; // sõitude registri sõit, millest kanne tehti
  attachmentCount?: number; // manuste arv (ainult lugemiseks)
  occurrenceNo: number | null;
  vehicleId: string | null;
  vehicleName: string | null;
  implementId: string | null;
  implementName: string | null;
  equipmentHours: number | null;
  fuelLiters: number | null;
  laborHours: number | null;
  startTime: string | null;
  endTime: string | null;
  articles: WorkEntryArticle[];
  priaExcluded: boolean; // „Ära saada PRIA-sse“
  priaGrowthStage: string | null; // taimekaitse kasvufaas (PRIA kood)
  priaHighPhosphorus: boolean | null;
  priaPhosphorusContent: number | null;
  priaSoilSampleYear: number | null;
  harvestTonnes: number | null;
  harvestBunkers: number | null; // punkrite arv (PRIA-s pole)
  harvest: WorkEntryHarvest | null;
  observations: WorkEntryObservation[];
  notes: string | null;
  financeStatus: FinanceStatus;
  harvestNotice?: string | null; // salvestamise vastuses: koristuse muudatus mõjutas kaalutud põldu
  // ainult finantsjuhile/adminile:
  financeNotes?: string | null;
  financeConfirmedAt?: string | null;
  lines?: WorkEntryLine[];
  warehouseId?: string | null; // ladu, kust materjalid võetakse; tühi = põhiladu
}

export interface FieldWork {
  id: string;
  fieldSeasonId: number;
  workTypeId: string;
  workTypeName: string;
  priaName: string;
  priaCode: string | null;
  phase: WorkPhase;
  repeatMode: WorkRepeatMode;
  intervalDays: number | null;
  usesMaterials: boolean;
  sortOrder: number;
  plannedText: string | null;
  plannedCount: number;
  plannedDateFrom: string | null;
  plannedDateTo: string | null;
  plannedAreaHa: number | null;
  method: string | null;
  plannedWorkerId: string | null;
  plannedWorkerName: string | null;
  source: WorkSource;
  lines: FieldWorkPlanLine[];
  status: FieldWorkStatus;
  finishedAt: string | null;
  fromTemplate: boolean;
  notes: string | null;
  entries: WorkEntry[];
  carriedOverFromYear?: number | null;
  carriedOverToYear?: number | null;
  seasonYear?: number | null;
  isNextSeasonWinterSowing?: boolean;
}

// Töö plaani sisend (lisamine ja muutmine); `lines` asendab plaaniread tervikuna
export interface FieldWorkPlanInput {
  plannedText?: string | null; plannedDateFrom?: string | null; plannedDateTo?: string | null; plannedAreaHa?: number | null;
  method?: string | null; plannedWorkerId?: string | null; notes?: string | null; lines?: FieldWorkPlanLine[];
}

export interface TelemetrySuggestion {
  id: string; // = tripId
  tripId: string; // sõitude registri sõit
  vehicleId: string | null;
  vehicleName: string | null;
  implementId: string | null;
  implementName: string | null;
  workerId: string | null;
  workerName: string | null;
  startTime: string; // süüde sisse (sõidu algus)
  endTime: string; // süüde välja (sõidu lõpp)
  fieldStartTime: string; // põllu piiridesse jõudmine
  fieldEndTime: string; // põllu piiridest lahkumine
  durationHours: number; // põllu piirides süüde sees oldud aeg
  workedAreaHa: number | null; // tühi = haakeriista laius puudub
  fuelLiters: number | null; // põllu kütus + osa teekütusest
  pointCount: number;
  linked: boolean; // muudetav kanne on juba selle sõiduga seotud
  route?: TripRoute; // sõidu teekond (algus, läbitud kohad, lõpp)
}

// Telemeetria sõidu teekond (server: src/server/tripRoute.ts)
export interface TripPlaceRef {
  id: string; // põllu puhul põllu hooaja id
  kind: 'FIELD' | 'POI';
  label: string;
}
export interface TripStop {
  time: string; // ISO
  lat: number;
  lng: number;
  place: TripPlaceRef | null;
  near?: { id: string; kind: 'FIELD' | 'POI'; label: string; distanceM: number }; // lähim koht, kui place on null
}
export interface TripVisit {
  place: TripPlaceRef;
  arrive: string; // ISO
  leave: string; // ISO
}
export interface TripRoute {
  start: TripStop;
  end: TripStop;
  visits: TripVisit[];
}

// Kande sisestus (töötaja: ainult kogused)
export interface WorkEntryInput {
  fieldWorkId: string;
  date: string;
  dateTo?: string | null;
  method?: string | null;
  workerId: string | null;
  areaHa: number | null;
  telemetryAreaHa?: number | null;
  tripId?: string | null; // null = seos eemaldatakse
  occurrenceNo?: number | null;
  vehicleId: string | null;
  implementId: string | null;
  equipmentHours: number | null;
  fuelLiters: number | null;
  laborHours: number | null;
  startTime?: string | null;
  endTime?: string | null;
  articles: { articleId: string; quantity: number; ratePerHa?: number | null; pria?: Partial<PriaLineFields & PriaSeedFields>; warehouseId?: string | null }[];
  priaExcluded?: boolean;
  priaGrowthStage?: string | null;
  priaHighPhosphorus?: boolean | null;
  priaPhosphorusContent?: number | null;
  priaSoilSampleYear?: number | null;
  harvestTonnes: number | null;
  harvestBunkers?: number | null;
  harvestLotId?: string | null;
  harvestTonnesManual?: boolean;
  harvest?: WorkEntryHarvest | null;
  observations?: WorkEntryObservation[];
  notes: string | null;
  finish: boolean;
  warehouseId?: string | null; // ladu, kust materjalid võetakse; tühi = põhiladu
}

export interface FinanceEntry extends WorkEntry {
  workTypeName: string;
  fieldSeasonId: number;
  year: number;
  crop: string;
  fieldAreaHa: number;
  fieldNum: string | null;
  fieldName: string;
  lines: WorkEntryLine[];
}

export interface FieldResult {
  fieldSeasonId: number;
  fieldId: number;
  fieldNum: string | null;
  fieldName: string;
  crop: string;
  cropColor: string;
  areaHa: number;
  entriesTotal: number;
  entriesConfirmed: number;
  labor: number;
  equipment: number;
  fuel: number;
  articles: number;
  drying: number;
  dryingLots: { name: string; amount: number }[];
  costTotal: number;
  revenue: number;
  profit: number;
}

export const FINANCE_STATUS_LABEL: Record<FinanceStatus, string> = { PENDING: 'Ootab finantsi', CONFIRMED: 'Finants kinnitatud', CHANGED: 'Muudetud – kinnita uuesti' };

export interface FieldSeasonWorks {
  fieldSeasonId: number | null;
  areaHa: number;
  targetYieldTonsHa: number | null;
  actualYieldTonsHa: number | null;
  yieldFromLot: boolean; // saagikus tuleb saagipartii kaalumisest
  yieldFromEntries: boolean; // saagikus tuleb koristuskannete tonnidest
  harvestDuplicate: boolean; // koristus kaks korda kirjas (partiis ja partiiväline kanne)
  works: FieldWork[];
}
