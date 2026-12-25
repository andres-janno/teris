// src/server/fieldWorks.ts — põllutööde register: tööd, materjalid, hooaja tööd, kanded, finantsid.
// Põllutööd on PRIA e-põlluraamatu allikas: töö = plaan, kanne = tegelik; PRIA import loob/seob töid.
import type { IncomingMessage, ServerResponse } from 'http';
import { prisma, tenantTransaction, canDelete, DELETE_FORBIDDEN_MESSAGE } from './db.ts';
import { getTelemetrySuggestionsForField, entryTripError } from './tripSuggestions.ts';
import type { Prisma } from '@prisma/client';
import { json, parseBody } from './http.ts';
import { sessionUserOf } from './authGate.ts';
import {
  buildEntryLines,
  confirmBlockReason,
  isUndeterminedCrop,
  isWinterSeason,
  mergeLines,
  summarizeLines,
  type FinanceStatus,
  type StoredLine
} from './fieldWorkRules.ts';
import { articleSeasonTotals } from './articleUsage.ts';
import { getDefaultWarehouseId, inventoryNotice, entryStockTouches, recomputeArticleStock, articleStockSummary, resolveEntryWarehouseId, validateLineWarehouses, StockValidationError } from './stock.ts';
import { articleStockFields } from './stockRules.ts';
import { convertQty } from '../services/units.ts';
import { finishFieldWork, reopenFieldWork, npkKgHa } from './fieldWorkPlan.ts';
import { harvestTypeDefaults } from './harvestDefaults.ts';
import { soilPhosphorusDefault } from './soilPhosphorus.ts';
import { lotCostShares, externalShare, EXTERNAL_KEY } from '../services/harvestLotRules.ts';
import { applyEntryHarvest, assertEntryLotOpen, lotBunkerArticleIds, HarvestLotError } from './harvestLots.ts';
import { afterEntryHarvest, entryYieldSeasonIds, lotYieldSeasonIds, refreshEntryYields } from './harvestYield.ts';
import { syncFieldWorkStatus } from './fieldWorkStatus.ts';
import { changeArticleUnit, lotUnitBlocked, LOT_UNIT_ERROR } from './articleUnitChange.ts';
import { articleFieldRules, sanitizeArticleFields, SERVICE_TIME_KINDS } from '../services/articleRules.ts';
import { planSeedVariety, applySeedVariety } from './articleVariety.ts';
import { articleLineError, loadEntryArticles, ensureDefaultServices } from './entryArticles.ts';
import { type PriaAttrs, nameKey } from '../services/pria.ts';
import { loadClassifierIndex } from './pria/classifiers.ts';
import { normalizeArticlePria, normalizeLinePria, priaMethodCode } from './pria/normalize.ts';
import { workTypeDisplayName } from '../services/workTypeName.ts';
import { decideMonitoring } from '../services/quickMonitoring.ts';
import { boardWorkDate, isExactAutumnText } from '../services/fieldWorksBoardColumns.ts';

const PHASES = ['PREPARATION', 'SOWING', 'CARE', 'HARVEST'] as const;
const MAX_BODY_BYTES = 256 * 1024;

const text = (v: unknown, max = 500): string | null => {
  const s = String(v ?? '').trim().slice(0, max);
  return s || null;
};
const num = (v: unknown): number | null => {
  if (v === null || v === undefined || v === '') return null;
  const n = typeof v === 'number' ? v : Number(String(v).replace(',', '.'));
  return Number.isFinite(n) ? n : null;
};
const int = (v: unknown): number | null => {
  const n = num(v);
  return n === null ? null : Math.round(n);
};
const oneOf = <T extends string>(v: unknown, list: readonly T[]): T | null =>
  list.includes(String(v) as T) ? (String(v) as T) : null;
const dateOnly = (v: unknown): Date | null => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(v ?? ''));
  return m ? new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))) : null;
};
const isoDate = (d: Date | null | undefined) => (d ? d.toISOString().split('T')[0] : null);
const decimalToNumber = (d: unknown): number | null => (d === null || d === undefined ? null : Number(d));

const bool = (v: unknown): boolean | null => (typeof v === 'boolean' ? v : null);
/** Artikli PRIA registri viited sisendist. Võtmed puuduvad (AI ühendus jt) → jäävad muutmata; liigiga sobimatu → tühjendatud.
 *  Tagastab veateksti, kui registrikirjet pole. */
async function priaRegistryFields(b: any, rules: { plantProtection: boolean; fertilizer: boolean }) {
  const out: { priaPlantProtectionId?: string | null; priaFertilizerId?: string | null; priaOffRegister?: boolean } = {};
  const off = 'priaOffRegister' in (b ?? {}) ? b.priaOffRegister === true : null;
  const tkvId = 'priaPlantProtectionId' in (b ?? {}) ? text(b.priaPlantProtectionId, 64) : undefined;
  const fertId = 'priaFertilizerId' in (b ?? {}) ? text(b.priaFertilizerId, 64) : undefined;
  if (!rules.plantProtection && !rules.fertilizer) return { priaPlantProtectionId: null, priaFertilizerId: null, priaOffRegister: false };
  if (off !== null) out.priaOffRegister = off;
  // Registriväline toode ei viita registrile
  if (off === true) return { ...out, priaPlantProtectionId: null, priaFertilizerId: null };
  if (rules.plantProtection) {
    out.priaFertilizerId = null;
    if (tkvId !== undefined) {
      if (tkvId && !(await prisma.priaPlantProtectionProduct.findUnique({ where: { id: tkvId }, select: { id: true } }))) return 'Taimekaitsevahendi registrikirjet ei leitud';
      out.priaPlantProtectionId = tkvId;
    }
  } else {
    out.priaPlantProtectionId = null;
    if (fertId !== undefined) {
      if (fertId && !(await prisma.priaFertilizer.findUnique({ where: { id: fertId }, select: { id: true } }))) return 'Väetise registrikirjet ei leitud';
      out.priaFertilizerId = fertId;
    }
  }
  return out;
}

type SeedAttrs = { priaSeedCertificate: string | null; priaTreated: boolean | null; priaResown: boolean | null; priaCatchCrop: boolean | null; priaUndersown: boolean | null } | null;
/** Külvirea PRIA väljad; null = klient ei saatnud (siis võetakse PUT-is üle sama artikli vanalt realt). */
const seedAttrsIn = (p: any): SeedAttrs => p && ['priaSeedCertificate', 'priaTreated', 'priaResown', 'priaCatchCrop', 'priaUndersown'].some((k) => k in p)
  ? { priaSeedCertificate: text(p.priaSeedCertificate, 20), priaTreated: bool(p.priaTreated), priaResown: bool(p.priaResown), priaCatchCrop: bool(p.priaCatchCrop), priaUndersown: bool(p.priaUndersown) }
  : null;

// Finantse näevad finantsjuht ja admin.
// Kustutada saab ainult kirje looja või admin. Tagastab true, kui keelduv vastus on saadetud.
const deleteDenied = (req: IncomingMessage, res: ServerResponse, createdBy: string | null): boolean => {
  if (canDelete(sessionUserOf(req), createdBy)) return false;
  json(res, { error: DELETE_FORBIDDEN_MESSAGE }, 403);
  return true;
};

// Massilisel eemaldamisel peavad kõik eemaldatavad tööd olema kasutaja enda loodud (admin võib kõiki)
const bulkDeleteDenied = async (req: IncomingMessage, res: ServerResponse, where: Prisma.FieldWorkWhereInput): Promise<boolean> => {
  const user = sessionUserOf(req);
  if (user?.isAdmin) return false;
  const others = await prisma.fieldWork.count({
    where: { AND: [where, { OR: [{ createdBy: null }, { createdBy: { not: user?.username ?? '' } }] }] }
  });
  if (others === 0) return false;
  json(res, { error: `${DELETE_FORBIDDEN_MESSAGE} Eemaldatavate seas on ${others} teise kasutaja loodud tööd.` }, 403);
  return true;
};

const canSeeFinance = (req: IncomingMessage) => {
  const u = sessionUserOf(req) as { isAdmin?: boolean; isFinanceManager?: boolean } | null;
  return u?.isAdmin === true || u?.isFinanceManager === true;
};
const FINANCE_FORBIDDEN = 'Finantsandmed on nähtavad ainult finantsjuhile ja adminile';

// ---------------------------------------------------------------------------
// Kanded
// ---------------------------------------------------------------------------

async function resolveEntryInput(body: any, fieldSeasonId: number | null) {
  const workerId = text(body?.workerId, 64);
  const vehicleId = text(body?.vehicleId, 64);
  const implementId = text(body?.implementId, 64);
  const [worker, vehicle, implement] = await Promise.all([
    workerId ? prisma.relatedParty.findUnique({ where: { id: workerId }, select: { id: true, name: true } }) : null,
    vehicleId ? prisma.vehicle.findUnique({ where: { id: vehicleId }, select: { id: true, name: true } }) : null,
    implementId ? prisma.implement.findUnique({ where: { id: implementId }, select: { id: true, name: true } }) : null
  ]);
  const articlesIn: { articleId?: unknown; quantity?: unknown; ratePerHa?: unknown; pria?: any; warehouseId?: unknown }[] = Array.isArray(body?.articles) ? body.articles : [];
  const articleIds = articlesIn.map((m) => String(m.articleId ?? '')).filter(Boolean);
  const articleRows = articleIds.length
    ? await prisma.article.findMany({ where: { id: { in: articleIds } }, select: { id: true, name: true, unit: true, nPct: true, pPct: true, kPct: true } })
    : [];
  const byId = new Map(articleRows.map((m) => [m.id, m]));
  const articleError = await articleLineError(articleRows.map((m) => ({ kind: 'MATERIAL' as const, articleId: m.id })));
  const articles = articlesIn
    .map((m) => {
      const row = byId.get(String(m.articleId ?? ''));
      const quantity = num(m.quantity);
      const ratePerHa = num(m.ratePerHa);
      // Materjalirea PRIA tekstiväljad tulevad artiklilt (ei salvestata reale); NPK kg/ha arvutatakse artikli sisaldusest
      const pria: PriaAttrs = { priaRegister: null, priaKind: null, priaSpec: null, activeIngredient: null, ...npkKgHa(row ?? { nPct: null, pPct: null, kPct: null }, ratePerHa, row?.unit ?? '') };
      return row && quantity !== null
        ? { id: row.id, name: row.name, unit: row.unit, quantity, ratePerHa, pria, seed: seedAttrsIn(m.pria), warehouseId: text(m.warehouseId, 64) }
        : null;
    })
    .filter((m): m is { id: string; name: string; unit: string; quantity: number; ratePerHa: number | null; pria: PriaAttrs; seed: SeedAttrs; warehouseId: string | null } => m !== null);

  const equipmentHours = num(body?.equipmentHours);
  const fuelLiters = num(body?.fuelLiters);
  const laborHours = num(body?.laborHours);
  const startTime = text(body?.startTime, 10);
  const endTime = text(body?.endTime, 10);
  const harvestTonnes = num(body?.harvestTonnes);
  const h = body?.harvest;
  const harvestBunkers = num(body?.harvestBunkers);
  let harvest = h || harvestBunkers !== null
    ? { tonnes: num(h?.tonnes), ratePerHa: num(h?.ratePerHa), priaKind: text(h?.priaKind, 80), priaSpec: text(h?.priaSpec, 80), withBunkers: harvestBunkers !== null }
    : null;
  // Tühi saagi või kultuuri tüüp täidetakse hooaja vaikeväärtusega; täidetud jääb
  if (harvest && fieldSeasonId !== null && (!harvest.priaKind || !harvest.priaSpec)) {
    const def = await harvestTypeDefaults(fieldSeasonId);
    harvest = { ...harvest, priaKind: harvest.priaKind || def.priaKind, priaSpec: harvest.priaSpec || def.priaSpec };
  }
  const observations = (Array.isArray(body?.observations) ? body.observations : [])
    .map((o: any) => ({ label: text(o?.label, 200) ?? '', quantity: num(o?.quantity) ?? 0, unit: text(o?.unit, 40) ?? '', priaRegister: text(o?.priaRegister, 80) }))
    .filter((o: { label: string }) => o.label);
  // Tööaja ridade teenused ja pakutud hinnad, kande kütuseartikkel
  const entryArticles = await tenantTransaction((tx) => loadEntryArticles(tx, { workerId: worker?.id ?? null, vehicleId: vehicle?.id ?? null, implementId: implement?.id ?? null }));
  const cls = await loadClassifierIndex();
  const drafts = buildEntryLines({
    ...entryArticles,
    laborHours,
    workerName: worker ? `Tööaeg · ${worker.name}` : null,
    vehicle,
    implement,
    equipmentHours,
    fuelLiters,
    articles,
    harvestTonnes,
    harvest,
    observations
  }).map((l) => normalizeLinePria(cls, l));
  return {
    data: {
      date: dateOnly(body?.date),
      // Kandel on üks kuupäev; vahemik (dateTo) tuleb ainult PRIA impordist ja jääb kande muutmisel alles
      method: priaMethodCode(cls, text(body?.method, 80)),
      harvestBunkers,
      workerId: worker?.id ?? null,
      areaHa: num(body?.areaHa),
      telemetryAreaHa: num(body?.telemetryAreaHa),
      vehicleId: vehicle?.id ?? null,
      implementId: implement?.id ?? null,
      equipmentHours,
      fuelLiters,
      laborHours,
      startTime,
      endTime,
      notes: text(body?.notes, 2000),
      // PRIA väljad salvestuvad ainult kui võti on kehas (AI ühenduse ja teiste klientide salvestused ei kustuta neid)
      ...('priaExcluded' in (body ?? {}) ? { priaExcluded: body.priaExcluded === true } : {}),
      ...('priaGrowthStage' in (body ?? {}) ? { priaGrowthStage: text(body.priaGrowthStage, 40) } : {}),
      ...('priaHighPhosphorus' in (body ?? {}) ? { priaHighPhosphorus: typeof body.priaHighPhosphorus === 'boolean' ? body.priaHighPhosphorus : null } : {}),
      ...('priaPhosphorusContent' in (body ?? {}) ? { priaPhosphorusContent: num(body.priaPhosphorusContent) } : {}),
      ...('priaSoilSampleYear' in (body ?? {}) ? { priaSoilSampleYear: int(body.priaSoilSampleYear) } : {})
    },
    drafts,
    articleError,
    harvestLotId: text(body?.harvestLotId, 64),
    // Puuduv väärtus pole „false“: vorm ei saada seda; lahendatakse POST/PUT-is
    harvestTonnesManualIn: typeof body?.harvestTonnesManual === 'boolean' ? (body.harvestTonnesManual as boolean) : null,
    // Ladu lahendatakse tehingus (resolveEntryWarehouseId): valimata → põhiladu, mitteaktiivne ainult senisena
    warehouseId: text(body?.warehouseId, 64),
    // Sõitude registri sõit: võti puudub → muutmisel jääb senine; null → seos eemaldatakse
    tripId: body?.tripId === undefined ? undefined : text(body.tripId, 64)
  };
}

export const ENTRY_INCLUDE = {
  worker: { select: { name: true } },
  vehicle: { select: { name: true } },
  implement: { select: { name: true } },
  harvestLot: { select: { name: true, status: true } },
  lines: { orderBy: { sortOrder: 'asc' as const } },
  _count: { select: { attachments: true } }
};

// Laoarvestusega kanderead: kulumaterjal ja kütus
const articleIdsOf = (lines: { kind?: string; articleId: string | null }[]) =>
  lines.filter((l) => ['MATERIAL', 'FUEL'].includes(l.kind ?? 'MATERIAL') && l.articleId).map((l) => l.articleId as string);

export function entryDto(e: any, withFinance: boolean) {
  const lines = (e.lines ?? []) as any[];
  return {
    id: e.id,
    fieldWorkId: e.fieldWorkId,
    date: isoDate(e.date),
    dateTo: isoDate(e.dateTo),
    method: e.method ?? null,
    source: e.source,
    workerId: e.workerId,
    workerName: e.worker?.name ?? null,
    areaHa: e.areaHa,
    telemetryAreaHa: e.telemetryAreaHa ?? null,
    occurrenceNo: e.occurrenceNo,
    vehicleId: e.vehicleId,
    vehicleName: e.vehicle?.name ?? null,
    implementId: e.implementId,
    implementName: e.implement?.name ?? null,
    warehouseId: e.warehouseId ?? null,
    tripId: e.tripId ?? null,
    attachmentCount: e._count?.attachments ?? 0,
    equipmentHours: e.equipmentHours,
    fuelLiters: e.fuelLiters,
    laborHours: e.laborHours,
    startTime: e.startTime ?? null,
    endTime: e.endTime ?? null,
    articles: lines.filter((l) => l.kind === 'MATERIAL').map((l) => ({
      articleId: l.articleId, name: l.label, unit: l.unit, quantity: l.quantity, ratePerHa: l.ratePerHa,
      priaRegister: l.priaRegister, priaKind: l.priaKind, priaSpec: l.priaSpec, activeIngredient: l.activeIngredient,
      nKgHa: l.nKgHa, pKgHa: l.pKgHa, kKgHa: l.kKgHa, warehouseId: l.warehouseId ?? null,
      priaSeedCertificate: l.priaSeedCertificate ?? null, priaTreated: l.priaTreated ?? null, priaResown: l.priaResown ?? null, priaCatchCrop: l.priaCatchCrop ?? null, priaUndersown: l.priaUndersown ?? null
    })),
    priaExcluded: e.priaExcluded ?? false,
    priaGrowthStage: e.priaGrowthStage ?? null,
    priaHighPhosphorus: e.priaHighPhosphorus ?? null,
    priaPhosphorusContent: e.priaPhosphorusContent ?? null,
    priaSoilSampleYear: e.priaSoilSampleYear ?? null,
    // Koguseta saagirida (ainult saagi/kultuuri tüüp) → kogus puudub
    harvestTonnes: lines.find((l) => l.kind === 'HARVEST')?.quantity || null,
    harvestBunkers: e.harvestBunkers ?? null,
    harvestLotId: e.harvestLotId ?? null,
    harvestLotName: e.harvestLot?.name ?? null,
    harvestLotStatus: e.harvestLot?.status ?? null,
    harvestTonnesManual: e.harvestTonnesManual ?? false,
    harvest: (() => { const l = lines.find((x) => x.kind === 'HARVEST'); return l ? { tonnes: l.quantity || null, ratePerHa: l.ratePerHa, priaKind: l.priaKind, priaSpec: l.priaSpec } : null; })(),
    observations: lines.filter((l) => l.kind === 'OBSERVATION').map((l) => ({ label: l.label, quantity: l.quantity, unit: l.unit, priaRegister: l.priaRegister })),
    notes: e.notes,
    financeStatus: e.financeStatus,
    ...(withFinance
      ? {
          financeNotes: e.financeNotes,
          financeConfirmedAt: e.financeConfirmedAt?.toISOString() ?? null,
          lines: lines.filter((l) => l.kind !== 'OBSERVATION').map((l) => ({
            id: l.id,
            kind: l.kind,
            articleId: l.articleId,
            label: l.label,
            quantity: l.quantity,
            unit: l.unit,
            unitPrice: decimalToNumber(l.unitPrice),
            confirmedQuantity: l.confirmedQuantity
          }))
        }
      : {})
  };
}

// Töö plaani sisend (POST ja PATCH). Read asendatakse tervikuna, kui `lines` on kehas.
async function planInput(b: any) {
  const data: Record<string, unknown> = {};
  if ('plannedText' in b) data.plannedText = text(b.plannedText, 80);
  if ('plannedDateFrom' in b) data.plannedDateFrom = dateOnly(b.plannedDateFrom);
  if ('plannedDateTo' in b) data.plannedDateTo = dateOnly(b.plannedDateTo);
  if ('plannedAreaHa' in b) data.plannedAreaHa = num(b.plannedAreaHa);
  if ('method' in b) data.method = priaMethodCode(await loadClassifierIndex(), text(b.method, 80));
  if ('plannedWorkerId' in b) data.plannedWorkerId = text(b.plannedWorkerId, 64);
  if ('notes' in b) data.notes = text(b.notes, 2000);
  // Plaanis on ainult materjaliread (koristuse tüübid on kandel); PRIA tekstid tulevad artiklilt, salvestatakse ainult NPK kg/ha
  const linesIn: any[] | null = Array.isArray(b?.lines) ? b.lines.filter((l: any) => l?.kind !== 'HARVEST') : null;
  const articleIds = [...new Set((linesIn ?? []).map((l) => text(l?.articleId, 64)).filter((x): x is string => !!x))];
  const articleRows = articleIds.length ? await prisma.article.findMany({ where: { id: { in: articleIds } }, select: { id: true, nPct: true, pPct: true, kPct: true } }) : [];
  const articleById = new Map(articleRows.map((a) => [a.id, a]));
  const lines = linesIn
    ? linesIn.map((l: any, i: number) => {
        const articleId = text(l?.articleId, 64);
        const art = articleId ? articleById.get(articleId) : undefined;
        const unit = text(l?.unit, 20) ?? '';
        const ratePerHa = num(l?.ratePerHa);
        return {
          kind: 'MATERIAL' as const,
          articleId,
          label: text(l?.label, 200) ?? '',
          unit,
          ratePerHa,
          priaRegister: null, priaKind: null, priaSpec: null, activeIngredient: null,
          ...(art ? npkKgHa(art, ratePerHa, unit) : { nKgHa: null, pKgHa: null, kKgHa: null }),
          sortOrder: i
        };
      }).filter((l: { label: string }) => l.label)
    : null;
  const articleError = lines ? await articleLineError(lines) : null;
  return { data, lines, articleError };
}

const FIELD_WORK_INCLUDE = {
  workType: true,
  plannedWorker: { select: { name: true } },
  lines: { orderBy: { sortOrder: 'asc' as const } },
  entries: { orderBy: { date: 'desc' as const }, include: ENTRY_INCLUDE }
};

export function fieldWorkDto(w: any, withFinance: boolean) {
  return {
    id: w.id,
    fieldSeasonId: w.fieldSeasonId,
    workTypeId: w.workTypeId,
    workTypeName: workTypeDisplayName(w.workType),
    priaName: w.workType.name,
    priaCode: w.workType.priaCode ?? null,
    phase: w.phase,
    repeatMode: 'ONCE' as const,
    intervalDays: null,
    usesMaterials: w.workType.usesMaterials,
    sortOrder: w.sortOrder,
    plannedText: w.plannedText,
    plannedCount: 1,
    plannedDateFrom: isoDate(w.plannedDateFrom),
    plannedDateTo: isoDate(w.plannedDateTo),
    plannedAreaHa: w.plannedAreaHa ?? null,
    method: w.method ?? null,
    plannedWorkerId: w.plannedWorkerId ?? null,
    plannedWorkerName: w.plannedWorker?.name ?? null,
    source: w.source,
    lines: (w.lines ?? []).map(({ fieldWorkId: _f, tenantId: _t, sortOrder: _s, ...l }: any) => l),
    status: w.status,
    finishedAt: isoDate(w.finishedAt),
    fromTemplate: w.fromTemplate,
    notes: w.notes,
    entries: (w.entries ?? []).map((e: any) => entryDto(e, withFinance))
  };
}

const toStored = (l: any): StoredLine => ({
  kind: l.kind,
  vehicleId: l.vehicleId,
  implementId: l.implementId,
  articleId: l.articleId,
  label: l.label,
  quantity: l.quantity,
  unit: l.unit,
  sortOrder: l.sortOrder,
  ratePerHa: l.ratePerHa ?? null,
  priaRegister: l.priaRegister ?? null,
  priaKind: l.priaKind ?? null,
  priaSpec: l.priaSpec ?? null,
  activeIngredient: l.activeIngredient ?? null,
  nKgHa: l.nKgHa ?? null,
  pKgHa: l.pKgHa ?? null,
  kKgHa: l.kKgHa ?? null,
  warehouseId: l.warehouseId ?? null,
  unitPrice: decimalToNumber(l.unitPrice),
  confirmedQuantity: l.confirmedQuantity
});

// ---------------------------------------------------------------------------
// Päringute käsitleja
// ---------------------------------------------------------------------------

const QUICK_MONITORING_LOCK = 7101; // pg_advisory_xact_lock esimene võti (kiirseire)
const DONE_WORK_ERROR = 'Töö on lõpetatud. Muutmiseks ava töö uuesti.';

export async function handleFieldWorks(req: IncomingMessage, res: ServerResponse, pathname: string, method: string, url: URL): Promise<boolean> {
  const idOf = (prefix: string) => decodeURIComponent(pathname.slice(prefix.length));
  const user = sessionUserOf(req);
  const userId = user?.id ?? null;

  // --- Tööde register ---
  if (pathname === '/api/work-types' && method === 'GET') {
    const rows = await prisma.workType.findMany({
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      include: { _count: { select: { fieldWorks: true } } }
    });
    json(res, rows.map(({ _count, createdAt, updatedAt, ...w }) => ({ ...w, fieldWorkCount: _count.fieldWorks })));
    return true;
  }
  if (pathname === '/api/work-types' && method === 'POST') {
    const b = await parseBody(req, MAX_BODY_BYTES);
    const name = text(b?.name, 120);
    const phase = oneOf(b?.phase, PHASES);
    if (!name || !phase) {
      json(res, { error: 'Töö nimi ja faas on kohustuslikud' }, 400);
      return true;
    }
    const data = {
      name,
      shortName: text(b?.shortName, 60) || null,
      phase,
      // iga töö on üks kord; sama tegevust võib põllul olla mitu tööd
      repeatMode: 'ONCE' as const,
      maxRepeats: null,
      intervalDays: null,
      // priaCode jääb muutmisel samaks (kehast seda ei võeta)
      usesMaterials: b?.usesMaterials === true,
      sortOrder: int(b?.sortOrder) ?? 0,
      isActive: b?.isActive !== false
    };
    try {
      const id = text(b?.id, 64);
      const saved = id ? await prisma.workType.update({ where: { id }, data }) : await prisma.workType.create({ data });
      json(res, saved);
    } catch (err: any) {
      if (err?.code === 'P2002') json(res, { error: 'Sellise nimega töö on juba olemas' }, 409);
      else throw err;
    }
    return true;
  }
  if (pathname.startsWith('/api/work-types/') && method === 'DELETE') {
    const id = idOf('/api/work-types/');
    const w = await prisma.workType.findUnique({ where: { id }, include: { _count: { select: { fieldWorks: true } } } });
    if (!w) {
      json(res, { error: 'Tööd ei leitud' }, 404);
      return true;
    }
    if (deleteDenied(req, res, w.createdBy)) return true;
    if (w._count.fieldWorks) {
      json(res, { error: `Töö on kasutusel ${w._count.fieldWorks} põllul. Eemalda need seosed või märgi töö mitteaktiivseks.` }, 409);
      return true;
    }
    // Mallid on eemaldatud funktsioon; vanad mallirida (Restrict FK) ei tohi tööliigi kustutamist takistada
    await tenantTransaction(async (tx) => {
      await tx.workTemplateItem.deleteMany({ where: { workTypeId: id } });
      await tx.workType.delete({ where: { id } });
    });
    json(res, { success: true, id });
    return true;
  }

  // --- Kulumaterjalid ---
  if (pathname === '/api/articles' && method === 'GET') {
    const warehouseId = text(url.searchParams.get('warehouseId'), 64);
    const stock = await tenantTransaction(async (tx) => {
      await ensureDefaultServices(tx);
      return articleStockSummary(tx, warehouseId);
    });
    const finance = canSeeFinance(req);
    const rows = await prisma.article.findMany({
      orderBy: [{ category: { sortOrder: 'asc' } }, { name: 'asc' }],
      include: {
        _count: { select: { entryLines: true } }, category: { select: { id: true, name: true, group: true, systemKind: true } },
        priaPlantProtection: { select: { name: true, regNo: true, activeInRegister: true } }, priaFertilizer: { select: { name: true, regNo: true, activeInRegister: true } },
        cropVariety: { select: { cropId: true, priaVariety: { select: { id: true, srid: true, name: true, activeInRegister: true } } } }
      }
    });
    const year = int(url.searchParams.get('year'));
    let totals: ReturnType<typeof articleSeasonTotals> | null = null;
    if (year) {
      // Hooaja kogused: plaaniread (kõik hooaja tööd, ka tehtud) ja kanderead
      const [planRows, entryRows] = await Promise.all([
        prisma.fieldWorkLine.findMany({
          where: { kind: 'MATERIAL', articleId: { not: null }, fieldWork: { fieldSeason: { year } } },
          select: { articleId: true, ratePerHa: true, fieldWork: { select: { plannedAreaHa: true, fieldSeason: { select: { areaHa: true } } } } }
        }),
        prisma.workEntryLine.findMany({
          where: { kind: { in: ['MATERIAL', 'FUEL'] }, articleId: { not: null }, entry: { fieldWork: { fieldSeason: { year } } } },
          select: { articleId: true, quantity: true }
        })
      ]);
      totals = articleSeasonTotals(
        planRows.map((l) => ({ articleId: l.articleId, ratePerHa: l.ratePerHa, areaHa: l.fieldWork.plannedAreaHa ?? l.fieldWork.fieldSeason.areaHa })),
        entryRows
      );
    }
    json(
      res,
      rows.map(({ _count, createdAt, updatedAt, priaPlantProtection, priaFertilizer, cropVariety, ...m }) => ({
        ...m,
        priaRegistryName: priaPlantProtection?.name ?? priaFertilizer?.name ?? null,
        priaRegNo: priaPlantProtection?.regNo ?? priaFertilizer?.regNo ?? null,
        priaRegistryActive: priaPlantProtection?.activeInRegister ?? priaFertilizer?.activeInRegister ?? null,
        priaVarietySrid: cropVariety?.priaVariety?.srid ?? null,
        priaVarietyRegistryId: cropVariety?.priaVariety?.id ?? null,
        priaVarietyName: cropVariety?.priaVariety?.name ?? null,
        priaVarietyActive: cropVariety?.priaVariety?.activeInRegister ?? null,
        varietyCropId: cropVariety?.cropId ?? null,
        // teenuse hinda näeb ainult finantsõigusega
        price: m.price === null ? null : (finance ? Number(m.price) : null),
        // valitud hooaja korral kannete arv selle hooaja kohta, muidu kõik kanded
        usageCount: totals ? (totals.get(m.id)?.entryCount ?? 0) : _count.entryLines,
        ...(totals ? { plannedQty: totals.get(m.id)?.plannedQty ?? 0, usedQty: totals.get(m.id)?.usedQty ?? 0 } : {}),
        ...articleStockFields(finance, stock.get(m.id)),
        stockIssueCount: m.stockIssueCount
      }))
    );
    return true;
  }
  if (pathname === '/api/articles' && method === 'POST') {
    const b = await parseBody(req, MAX_BODY_BYTES);
    const name = text(b?.name, 160);
    const categoryId = text(b?.categoryId, 64);
    const unit = text(b?.unit, 16);
    const category = categoryId ? await prisma.articleCategory.findUnique({ where: { id: categoryId }, select: { group: true, systemKind: true } }) : null;
    if (!name || !category || !unit) {
      json(res, { error: 'Artikli nimi, kategooria ja ühik on kohustuslikud' }, 400);
      return true;
    }
    const finance = canSeeFinance(req);
    const priceIn = finance ? num(b?.price) : null;
    // Hind on Decimal(12,4): lõplik, mitte negatiivne ja alla 10^8
    if (priceIn !== null && !(Number.isFinite(priceIn) && priceIn >= 0 && priceIn < 100000000)) {
      json(res, { error: 'Hind peab olema 0 või suurem' }, 400);
      return true;
    }
    const rules = articleFieldRules(category.group, category.systemKind);
    const optional = sanitizeArticleFields({
      price: priceIn, cropId: text(b?.cropId, 64), defaultWarehouseId: text(b?.defaultWarehouseId, 64),
      cropVarietyId: text(b?.cropVarietyId, 64), priaRegister: text(b?.priaRegister, 120), priaKind: text(b?.priaKind, 120),
      priaSpec: text(b?.priaSpec, 20), activeIngredient: text(b?.activeIngredient, 500), nPct: num(b?.nPct), pPct: num(b?.pPct), kPct: num(b?.kPct)
    }, rules);
    Object.assign(optional, normalizeArticlePria(await loadClassifierIndex(), { priaRegister: optional.priaRegister, priaSpec: optional.priaSpec }));
    // PRIA registri viide: ainult taimekaitse (TKV register) ja väetise (väetiste register) artiklil; sobimatu liik tühjendab
    const registryIn = await priaRegistryFields(b, rules);
    if (typeof registryIn === 'string') {
      json(res, { error: registryIn }, 400);
      return true;
    }
    // Seemne sort PRIA Eesti sordiregistrist (seotakse/lisatakse kultuuride registri sort)
    const varietyPlan = await planSeedVariety(b, rules.seed);
    if (typeof varietyPlan === 'string') {
      json(res, { error: varietyPlan }, 400);
      return true;
    }
    const data = { name, categoryId: categoryId!, unit, manufacturer: text(b?.manufacturer, 160), isActive: b?.isActive !== false,
      composition: text(b?.composition, 4000), notes: text(b?.notes, 4000), isDefaultService: false, ...optional, ...registryIn };
    // aliases muutub ainult asendamisel
    const id = text(b?.id, 64);
    const old = id ? await prisma.article.findUnique({ where: { id }, select: { unit: true, name: true, defaultWarehouseId: true, isDefaultService: true, categoryId: true, isActive: true, aliases: true, category: { select: { group: true } } } }) : null;
    if (id && !old) {
      json(res, { error: 'Artiklit ei leitud' }, 404);
      return true;
    }
    // Tööaja liigi vaikimisi teenus: liigi kohta üks; märge liigub ainult teise teenuse märkimisega
    const timeService = category.group === 'SERVICE' && !!category.systemKind && SERVICE_TIME_KINDS.includes(category.systemKind as any);
    if (old?.isDefaultService && (old.categoryId !== categoryId || data.isActive === false)) {
      json(res, { error: 'Vaikimisi teenust ei saa teise kategooriasse viia ega mitteaktiivseks muuta' }, 400);
      return true;
    }
    const isDefaultService: boolean = timeService && (old?.isDefaultService === true || b?.isDefaultService === true);
    data.isDefaultService = isDefaultService;
    // Ilma finantsõiguseta muutmisel jääb teenuse vana hind alles (kaubal hinda pole, see tühjendatakse)
    if (id && !finance && rules.price) delete (data as Partial<typeof data>).price;
    // Kuivatuskulu ridadega artiklit ei saa teenuse ja kauba vahel viia (rea hind ja laokäive sõltuvad liigist)
    if (old && (old.category.group === 'SERVICE') !== (category.group === 'SERVICE')) {
      const lotCosts = await prisma.harvestLotCost.count({ where: { articleId: id! } });
      if (lotCosts > 0) {
        json(res, { error: `Artiklil on ${lotCosts} kuivatuskulu rida — kategooriat ei saa muuta` }, 409);
        return true;
      }
    }
    // Teenuse üle laoarvestust ei peeta: laokannetega kaupa ei saa teenuseks muuta
    if (old && old.category.group !== 'SERVICE' && category.group === 'SERVICE') {
      const [docLines, entryLines, planLines] = await Promise.all([
        prisma.stockDocumentLine.count({ where: { articleId: id! } }),
        prisma.workEntryLine.count({ where: { articleId: id!, kind: { in: ['MATERIAL', 'FUEL'] } } }),
        prisma.fieldWorkLine.count({ where: { articleId: id!, kind: 'MATERIAL' } })
      ]);
      if (docLines > 0) {
        json(res, { error: 'Artiklil on laokandeid, seda ei saa teenuseks muuta' }, 409);
        return true;
      }
      if (entryLines + planLines > 0) {
        json(res, { error: 'Artikkel on kasutusel kulumaterjalina, seda ei saa teenuseks muuta' }, 409);
        return true;
      }
    }
    // Tööaja ridadel kasutatavat teenust ei saa kaubaks muuta
    if (old && old.category.group === 'SERVICE' && category.group !== 'SERVICE'
      && (await prisma.workEntryLine.count({ where: { articleId: id!, kind: { in: ['LABOR', 'MACHINE', 'IMPLEMENT'] } } })) > 0) {
      json(res, { error: 'Teenus on kasutusel tööaja ridadel, seda ei saa kaubaks muuta' }, 409);
      return true;
    }
    const unitChanged = !!old && old.unit.trim().toLowerCase() !== unit.trim().toLowerCase();
    // Teisendustegur (1 vana ühik = tegur uut ühikut): kasutaja antud või kaaluühikute korral automaatne
    const unitFactor = unitChanged ? (num(b?.unitFactor) ?? convertQty(1, old!.unit, unit)) : null;
    if (unitChanged && lotUnitBlocked(await prisma.harvestLot.count({ where: { articleId: id! } }), unit)) {
      json(res, { error: LOT_UNIT_ERROR }, 409);
      return true;
    }
    if (unitChanged && !(unitFactor && unitFactor > 0)) {
      const docLines = await prisma.stockDocumentLine.count({ where: { articleId: id! } });
      const goodsLotCosts = await prisma.harvestLotCost.count({ where: { articleId: id!, article: { category: { group: { not: 'SERVICE' } } } } });
      if (docLines || goodsLotCosts) {
        const what = [docLines ? `${docLines} laokande rida` : null, goodsLotCosts ? `${goodsLotCosts} kuivatuskulu rida` : null].filter(Boolean).join(' ja ');
        json(res, { error: `Artiklil on ${what}. Sisesta teisendustegur: mitu ${unit} on üks ${old!.unit}.`, needsFactor: true }, 409);
        return true;
      }
      const lines = await prisma.workEntryLine.findMany({ where: { articleId: id!, kind: { in: ['MATERIAL', 'FUEL'] } }, select: { unit: true } });
      const bad = lines.filter((l) => convertQty(1, l.unit, unit) === null).length;
      if (bad && b?.confirmUnitChange !== true) {
        json(res, { error: `${bad} kannet ei saa ühikusse "${unit}" teisendada ja need jäävad laoarvestusest välja.`, needsConfirm: true }, 409);
        return true;
      }
    }
    try {
      const saved = await tenantTransaction(async (tx) => {
        if (isDefaultService && !old?.isDefaultService) {
          await tx.article.updateMany({ where: { categoryId: categoryId!, isDefaultService: true, ...(id ? { NOT: { id } } : {}) }, data: { isDefaultService: false } });
        }
        const cropVarietyId = await applySeedVariety(tx, varietyPlan);
        if (cropVarietyId !== undefined) data.cropVarietyId = cropVarietyId;
        let s = id ? await tx.article.update({ where: { id }, data: unitFactor ? { ...data, unit: old!.unit } : data }) : await tx.article.create({ data });
        if (unitFactor) {
          await changeArticleUnit(tx, s.id, old!.unit, unit, unitFactor);
          s = await tx.article.findUniqueOrThrow({ where: { id: s.id } });
        } else if (unitChanged) await recomputeArticleStock(tx, [s.id]);
        // Kütus kantakse maha artikli vaikimisi laost: lao vahetus liigutab kütuse kanderead teise lattu
        else if (old && old.defaultWarehouseId !== s.defaultWarehouseId) await recomputeArticleStock(tx, [s.id]);
        // Ümbernimetamine: plaani- ja kanderead saavad uue nime; vana nimi jääb varunimeks (PRIA import seob selle materjaliga)
        if (old && old.name !== name) {
          // Tööaja ridade nimi tuleb töötajast/masinast, mitte artiklist: nimi muutub ainult materjali- ja kütuseridadel
          await tx.fieldWorkLine.updateMany({ where: { articleId: s.id, kind: 'MATERIAL' }, data: { label: name } });
          await tx.workEntryLine.updateMany({ where: { articleId: s.id, kind: { in: ['MATERIAL', 'FUEL'] } }, data: { label: name } });
          const aliases = [...new Set([...old.aliases, nameKey(old.name)])].filter((a) => a !== nameKey(name));
          return tx.article.update({ where: { id: s.id }, data: { aliases } });
        }
        return s;
      }, { timeout: 60000 }); // ühiku teisendus uuendab iga kande-, plaani- ja laokande rea eraldi
      json(res, { ...saved, price: saved.price === null || !finance ? null : Number(saved.price) });
    } catch (err: any) {
      if (err?.code === 'P2002') json(res, { error: 'Selles kategoorias on sellise nimega artikkel juba olemas' }, 409);
      else throw err;
    }
    return true;
  }
  // Materjali asendamine teisega (nt PRIA kirjaviga): plaanid, kanded ja laokanded viiakse sihtmaterjalile,
  // asendatav kustutatakse ja tema nimi jääb sihtmaterjalile varunimeks (PRIA import seob selle edaspidi sihtmaterjaliga)
  if (pathname.startsWith('/api/articles/') && pathname.endsWith('/merge') && method === 'POST') {
    const id = decodeURIComponent(pathname.slice('/api/articles/'.length, -'/merge'.length));
    const b = await parseBody(req, MAX_BODY_BYTES);
    const targetId = text(b?.targetId, 64);
    const [source, target] = await Promise.all([
      prisma.article.findUnique({ where: { id } }),
      targetId ? prisma.article.findUnique({ where: { id: targetId } }) : null
    ]);
    if (!source || !target || source.id === target.id) {
      json(res, { error: 'Vali artikkel, millega asendada' }, 400);
      return true;
    }
    if (deleteDenied(req, res, source.createdBy)) return true;
    if (source.categoryId !== target.categoryId) {
      json(res, { error: 'Asendada saab ainult sama kategooria artikliga' }, 400);
      return true;
    }
    // Laokande read on laoühikus: eri ühiku korral teisendatakse; teisendamatu ühikuga laokandeid ei saa üle viia
    const docLines = await prisma.stockDocumentLine.findMany({ where: { articleId: source.id }, select: { id: true, quantity: true, countedQty: true, documentId: true } });
    // Teenuse kuivatuskulu kogus on tunnid: seda ei teisendata ega loeta ühikute kontrolli
    const isGoods = source.categoryId ? (await prisma.articleCategory.findUnique({ where: { id: source.categoryId }, select: { group: true } }))?.group !== 'SERVICE' : true;
    const lotCostLines = await prisma.harvestLotCost.findMany({ where: { articleId: source.id }, select: { id: true, quantity: true } });
    const convertibleLotCosts = isGoods ? lotCostLines.length : 0;
    // Müügiarve read: kogus on artikli laoühikus (raharead ilma koguseta ei vaja teisendust)
    const salesLines = await prisma.salesInvoiceLine.findMany({ where: { articleId: source.id }, select: { id: true, quantity: true, unitPrice: true } });
    const convertibleSalesLines = salesLines.filter((l) => l.quantity !== null).length;
    if ((docLines.length || convertibleLotCosts || convertibleSalesLines) && convertQty(1, source.unit, target.unit) === null) {
      const what = [docLines.length ? `${docLines.length} laokande rida` : null, convertibleSalesLines ? `${convertibleSalesLines} müügiarve rida` : null, convertibleLotCosts ? `${convertibleLotCosts} kuivatuskulu rida` : null].filter(Boolean).join(' ja ');
      json(res, { error: `Artiklil on ${what} ühikus "${source.unit}", mida ei saa ühikusse "${target.unit}" teisendada.` }, 409);
      return true;
    }
    if (lotUnitBlocked(await prisma.harvestLot.count({ where: { articleId: source.id } }), target.unit)) {
      json(res, { error: LOT_UNIT_ERROR }, 409);
      return true;
    }
    // Punkriartikkel: partii punkreid loetakse tükkides, teise ühikusse ei teisendata
    const bunkerLots = source.unit === target.unit ? 0 : await prisma.harvestLot.count({ where: { bunkerArticleId: source.id } });
    if (bunkerLots) {
      json(res, { error: `Artiklil on ${bunkerLots} saagipartii punkrid ühikus "${source.unit}", mida ei saa ühikusse "${target.unit}" teisendada.` }, 409);
      return true;
    }
    const counts = await tenantTransaction(async (tx) => {
      // Nimi muutub ainult materjali- ja kütuseridadel (tööaja ridade nimi tuleb töötajast/masinast)
      await tx.fieldWorkLine.updateMany({ where: { articleId: source.id, kind: 'MATERIAL' }, data: { label: target.name } });
      await tx.workEntryLine.updateMany({ where: { articleId: source.id, kind: { in: ['MATERIAL', 'FUEL'] } }, data: { label: target.name } });
      const plans = await tx.fieldWorkLine.updateMany({ where: { articleId: source.id }, data: { articleId: target.id } });
      const entries = await tx.workEntryLine.updateMany({ where: { articleId: source.id }, data: { articleId: target.id } });
      for (const l of docLines) {
        const counted = l.countedQty === null ? null : convertQty(l.countedQty, source.unit, target.unit)!;
        // Sama inventuuri sihtartikli rida: tegelikud seisud liidetakse (artikkel on inventuuris üks kord)
        const twin = counted === null ? null : await tx.stockDocumentLine.findFirst({ where: { documentId: l.documentId, articleId: target.id }, select: { id: true, countedQty: true } });
        if (twin) {
          await tx.stockDocumentLine.update({ where: { id: twin.id }, data: { countedQty: (twin.countedQty ?? 0) + counted! } });
          await tx.stockDocumentLine.delete({ where: { id: l.id } });
          continue;
        }
        await tx.stockDocumentLine.update({ where: { id: l.id }, data: { articleId: target.id, quantity: convertQty(l.quantity, source.unit, target.unit)!, countedQty: counted } });
      }
      // Saagipartii kuivatuskulud: kogus artikli ühikus; partii põhiartikkel liigub sihtartiklile
      for (const l of lotCostLines) {
        await tx.harvestLotCost.update({ where: { id: l.id }, data: { articleId: target.id, ...(isGoods ? { quantity: convertQty(l.quantity, source.unit, target.unit)! } : {}) } });
      }
      await tx.harvestLot.updateMany({ where: { articleId: source.id }, data: { articleId: target.id } });
      await tx.harvestLot.updateMany({ where: { bunkerArticleId: source.id }, data: { bunkerArticleId: target.id } });
      // Müügiarve read: kogus teisendatakse, ühikuhind pöördvõrdeliselt (summa jääb samaks)
      const salesFactor = convertQty(1, source.unit, target.unit);
      for (const l of salesLines) {
        await tx.salesInvoiceLine.update({
          where: { id: l.id },
          data: {
            articleId: target.id,
            ...(l.quantity !== null && salesFactor !== null
              ? { quantity: convertQty(l.quantity, source.unit, target.unit)!, unitPrice: l.unitPrice == null ? null : l.unitPrice.div(salesFactor).toDecimalPlaces(4) }
              : {})
          }
        });
      }
      const aliases = [...new Set([...target.aliases, ...source.aliases, nameKey(source.name)])].filter((a) => a !== nameKey(target.name));
      // Sihtmaterjali tühjad PRIA väljad täidetakse asendatava omadest
      await tx.article.update({
        where: { id: target.id },
        data: {
          aliases,
          isDefaultService: target.isDefaultService || source.isDefaultService,
          manufacturer: target.manufacturer ?? source.manufacturer,
          composition: target.composition ?? source.composition,
          price: target.price ?? source.price,
          cropId: target.cropId ?? source.cropId,
          defaultWarehouseId: target.defaultWarehouseId ?? source.defaultWarehouseId,
          priaRegister: target.priaRegister ?? source.priaRegister,
          priaKind: target.priaKind ?? source.priaKind,
          priaSpec: target.priaSpec ?? source.priaSpec,
          // Registri viide ja registrivälise märge tulevad kokku ühelt artiklilt (eelistatud sihtartikkel), muidu tekiks vastuolu
          ...(target.priaPlantProtectionId || target.priaFertilizerId || target.priaOffRegister
            ? {}
            : { priaPlantProtectionId: source.priaPlantProtectionId, priaFertilizerId: source.priaFertilizerId, priaOffRegister: source.priaOffRegister }),
          activeIngredient: target.activeIngredient ?? source.activeIngredient,
          nPct: target.nPct ?? source.nPct,
          pPct: target.pPct ?? source.pPct,
          kPct: target.kPct ?? source.kPct
        }
      });
      // Ressursside teenus ja kütus ning vaikimisi teenuse märge liiguvad sihtartiklile
      await tx.vehicle.updateMany({ where: { serviceArticleId: source.id }, data: { serviceArticleId: target.id } });
      await tx.vehicle.updateMany({ where: { fuelArticleId: source.id }, data: { fuelArticleId: target.id } });
      await tx.implement.updateMany({ where: { serviceArticleId: source.id }, data: { serviceArticleId: target.id } });
      await tx.relatedParty.updateMany({ where: { serviceArticleId: source.id }, data: { serviceArticleId: target.id } });
      // Artikli dokumendid (sertifikaadid jms) liiguvad sihtartiklile, muidu kustuks need koos asendatavaga
      await tx.attachment.updateMany({ where: { articleId: source.id }, data: { articleId: target.id } });
      await tx.article.delete({ where: { id: source.id } });
      await recomputeArticleStock(tx, [target.id]);
      return { plans: plans.count, entries: entries.count, stockLines: docLines.length };
    });
    json(res, { success: true, ...counts });
    return true;
  }
  if (pathname.startsWith('/api/articles/') && method === 'DELETE') {
    const id = idOf('/api/articles/');
    const article = await prisma.article.findUnique({ where: { id }, select: { createdBy: true, isDefaultService: true } });
    if (article && deleteDenied(req, res, article.createdBy)) return true;
    if (article?.isDefaultService) {
      json(res, { error: 'Vaikimisi teenust ei saa kustutada' }, 409);
      return true;
    }
    // Materjal võib olla kasutusel nii kannetes kui ka tööde plaanides (mõlemad keelavad kustutamise)
    const [usedInEntries, usedInPlans, usedInStock, usedInLots, usedInLotCosts, usedInSales] = await Promise.all([
      prisma.workEntryLine.count({ where: { articleId: id } }),
      prisma.fieldWorkLine.count({ where: { articleId: id } }),
      prisma.stockDocumentLine.count({ where: { articleId: id } }),
      prisma.harvestLot.count({ where: { OR: [{ articleId: id }, { bunkerArticleId: id }] } }),
      prisma.harvestLotCost.count({ where: { articleId: id } }),
      prisma.salesInvoiceLine.count({ where: { articleId: id } })
    ]);
    if (usedInEntries || usedInPlans || usedInStock || usedInLots || usedInLotCosts || usedInSales) {
      const where = [
        usedInEntries ? `${usedInEntries} kandes` : null,
        usedInPlans ? `${usedInPlans} töö plaanis` : null,
        usedInStock ? `${usedInStock} laokandes` : null,
        usedInLots ? `${usedInLots} saagipartiis` : null,
        usedInLotCosts ? `${usedInLotCosts} partii kuivatuskulus` : null,
        usedInSales ? `${usedInSales} müügiarve real` : null
      ].filter(Boolean).join(' ja ');
      json(res, { error: `Artikkel on kasutusel ${where}. Märgi see mitteaktiivseks.` }, 409);
      return true;
    }
    await prisma.article.delete({ where: { id } });
    json(res, { success: true, id });
    return true;
  }

  // Ühe põllu ühe hooaja tööd (põllu täisvaade)
  if (pathname === '/api/field-season-works' && method === 'GET') {
    const fieldId = int(url.searchParams.get('fieldId'));
    const year = int(url.searchParams.get('year'));
    if (!fieldId || !year) {
      json(res, { error: 'fieldId ja year on kohustuslikud' }, 400);
      return true;
    }
    const fs = await prisma.fieldSeason.findUnique({ where: { fieldId_year: { fieldId, year } } });
    if (!fs) {
      json(res, { fieldSeasonId: null, areaHa: 0, targetYieldTonsHa: null, actualYieldTonsHa: null, works: [] });
      return true;
    }
    const works = await prisma.fieldWork.findMany({
      where: { fieldSeasonId: fs.id },
      orderBy: [{ plannedDateFrom: 'asc' }, { sortOrder: 'asc' }],
      include: FIELD_WORK_INCLUDE
    });
    const finance = canSeeFinance(req);
    json(res, {
      fieldSeasonId: fs.id,
      areaHa: fs.areaHa,
      targetYieldTonsHa: fs.targetYieldTonsHa,
      actualYieldTonsHa: fs.actualYieldTonsHa,
      yieldFromLot: (await lotYieldSeasonIds(prisma, { id: fs.id })).size > 0, // saagikus tuleb saagipartiist; tühi = selgub pärast kaalumist
      yieldFromEntries: (await entryYieldSeasonIds(prisma, { id: fs.id })).size > 0, // saagikus tuleb koristuskannete tonnidest
      works: works.map((w) => fieldWorkDto(w, finance))
    });
    return true;
  }

  // --- Hooaja põllu tööd ---
  if (pathname === '/api/field-works' && method === 'GET') {
    const year = int(url.searchParams.get('year'));
    if (year === null) {
      json(res, { error: 'Hooaeg (year) on kohustuslik' }, 400);
      return true;
    }
    // Valikuline põllu filter (kaardi kontekstimenüü): sama loogika, ainult ühe põllu tööd
    const fieldIdFilter = url.searchParams.has('fieldId') ? int(url.searchParams.get('fieldId')) : null;
    const byField = fieldIdFilter ? { fieldId: fieldIdFilter } : {};
    const finance = canSeeFinance(req);
    const crops = await prisma.crop.findMany({ select: { id: true, name: true, isWinterCrop: true } });
    // Päring ainult loeb: kultuuri ei pärita eelmisest aastast (talivili kuulub koristusaasta hooaega)
    const rows = await prisma.fieldWork.findMany({
      where: { fieldSeason: { year, ...byField } },
      orderBy: [{ fieldSeasonId: 'asc' }, { sortOrder: 'asc' }],
      include: { ...FIELD_WORK_INCLUDE, fieldSeason: { select: { id: true, fieldId: true, crop: true, cropId: true, year: true } } }
    });

    // Järgmise aasta taliviljade ja suviviljade sügistööd (teostatakse selle aasta sügisel)
    const nextYearSeasons = await prisma.fieldSeason.findMany({
      where: { year: year + 1, ...byField },
      select: {
        id: true,
        fieldId: true,
        crop: true,
        year: true,
        fieldWorks: { select: { id: true } }
      }
    });

    const nextAutumnSeasonIds: number[] = [];
    for (const ns of nextYearSeasons) {
      if (!isUndeterminedCrop(ns.crop)) {
        nextAutumnSeasonIds.push(ns.id);
      }
    }

    const nextAutumnRows = nextAutumnSeasonIds.length > 0 ? await prisma.fieldWork.findMany({
      where: {
        fieldSeasonId: { in: nextAutumnSeasonIds }
      },
      orderBy: [{ fieldSeasonId: 'asc' }, { sortOrder: 'asc' }],
      include: { ...FIELD_WORK_INCLUDE, fieldSeason: { select: { id: true, fieldId: true, crop: true, cropId: true, year: true } } }
    }) : [];

    const worksDto: any[] = rows.map((w) => {
      const isWinter = isWinterSeason(w.fieldSeason, crops);
      const isAutumnPhase = isWinter && (w.phase === 'PREPARATION' || w.phase === 'SOWING');
      return {
        ...fieldWorkDto(w, finance),
        carriedOverFromYear: isAutumnPhase ? year - 1 : null,
        carriedOverToYear: null,
        seasonYear: year,
        isNextSeasonWinterSowing: false
      };
    });

    for (const w of nextAutumnRows) {
      const isWinter = isWinterSeason(w.fieldSeason, crops);
      const dto = fieldWorkDto(w, finance);
      // Dateeritud töö (varaseim kanne, muidu plaani algus) kuulub sügisesse, kui see on aastal Y (iga faas,
      // nt järgmise kultuuri sügishooldus). Kuupäevata: talivili ettevalmistus+külv, suvivili ettevalmistus,
      // hooldus ainult "Sügis …" plaaniga.
      const date = boardWorkDate(dto);
      if (date) {
        if (w.phase === 'HARVEST' || Number(date.slice(0, 4)) > year) continue;
      } else {
        // hooldus ainult täpselt "Sügis YYYY" plaaniga; "sügis … / kevad …" plaan kuulub järgmise hooaja hooldusse
        const undatedAutumn = w.phase === 'PREPARATION' || (isWinter && w.phase === 'SOWING') || (w.phase === 'CARE' && isExactAutumnText(w.plannedText));
        if (!undatedAutumn) continue;
      }
      const isAutumnPhase = w.phase === 'PREPARATION' || w.phase === 'SOWING';
      worksDto.push({
        ...dto,
        plannedText: isAutumnPhase ? (w.plannedText ?? `Sügis ${year}`) : w.plannedText,
        carriedOverFromYear: null,
        carriedOverToYear: year + 1,
        seasonYear: year + 1,
        isNextSeasonWinterSowing: isWinter && isAutumnPhase
      });
    }

    json(res, worksDto);
    return true;
  }
  if (pathname === '/api/field-works' && method === 'POST') {
    const b = await parseBody(req, MAX_BODY_BYTES);
    const fieldSeasonId = int(b?.fieldSeasonId);
    const workTypeId = text(b?.workTypeId, 64);
    const workType = workTypeId ? await prisma.workType.findUnique({ where: { id: workTypeId } }) : null;
    if (fieldSeasonId === null || !workType) {
      json(res, { error: 'Põld ja töö on kohustuslikud' }, 400);
      return true;
    }
    const preferredSortOrder = int(b?.sortOrder);
    const last = await prisma.fieldWork.findFirst({ where: { fieldSeasonId }, orderBy: { sortOrder: 'desc' }, select: { sortOrder: true } });
    const { data: plan, lines, articleError } = await planInput(b);
    if (articleError) {
      json(res, { error: articleError }, 400);
      return true;
    }
    const saved = await prisma.fieldWork.create({
      data: {
        ...(plan as object),
        fieldSeasonId,
        workTypeId: workType.id,
        phase: workType.phase,
        sortOrder: preferredSortOrder !== null ? preferredSortOrder : (last?.sortOrder ?? -1) + 1,
        plannedCount: 1,
        ...(lines ? { lines: { create: lines } } : {})
      } as Prisma.FieldWorkUncheckedCreateInput,
      include: FIELD_WORK_INCLUDE
    });
    json(res, fieldWorkDto(saved, canSeeFinance(req)));
    return true;
  }
  // Kiirpildistamine: hooaja tänane „Seire“ kanne (leiab olemasoleva või loob töö ja/või kande); lõpetatud tööd ei avata
  if (pathname === '/api/field-works/quick-monitoring' && method === 'POST') {
    const b = await parseBody(req, MAX_BODY_BYTES);
    const fieldSeasonId = int(b?.fieldSeasonId);
    const date = dateOnly(b?.date);
    if (fieldSeasonId === null || !date) {
      json(res, { error: 'Põld ja kuupäev on kohustuslikud' }, 400);
      return true;
    }
    const today = isoDate(date) as string;
    const workType = await prisma.workType.findFirst({
      where: { OR: [{ name: { equals: 'Seire', mode: 'insensitive' } }, { shortName: { equals: 'Seire', mode: 'insensitive' } }] },
      orderBy: [{ isActive: 'desc' }, { sortOrder: 'asc' }]
    });
    if (!workType) {
      json(res, { error: 'Tööliiki „Seire“ pole registris' }, 400);
      return true;
    }
    if (!(await prisma.fieldSeason.findUnique({ where: { id: fieldSeasonId }, select: { id: true } }))) {
      json(res, { error: 'Põllu hooaega ei leitud' }, 404);
      return true;
    }
    const entryId = await tenantTransaction(async (tx) => {
      // Samaaegsed salvestused sama hooaja peal järjestatakse: muidu tekiks kaks tööd või kaks tänast kannet
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${QUICK_MONITORING_LOCK}::int, ${fieldSeasonId}::int)`;
      const works = await tx.fieldWork.findMany({
        where: { fieldSeasonId, workTypeId: workType.id },
        orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
        select: { id: true, status: true, entries: { select: { id: true, date: true } } }
      });
      const decision = decideMonitoring(
        works.map((w) => ({ id: w.id, status: w.status, entries: w.entries.map((e) => ({ id: e.id, date: isoDate(e.date) as string })) })),
        today
      );
      if (decision.kind === 'useEntry') return decision.entryId;
      let workId: string;
      if (decision.kind === 'addEntry') {
        workId = decision.workId;
      } else {
        const last = await tx.fieldWork.findFirst({ where: { fieldSeasonId }, orderBy: { sortOrder: 'desc' }, select: { sortOrder: true } });
        workId = (await tx.fieldWork.create({
          data: { fieldSeasonId, workTypeId: workType.id, phase: workType.phase, sortOrder: (last?.sortOrder ?? -1) + 1, plannedCount: 1 } as Prisma.FieldWorkUncheckedCreateInput
        })).id;
      }
      const created = await tx.workEntry.create({
        data: { date, fieldWorkId: workId, createdById: userId, warehouseId: await resolveEntryWarehouseId(tx, null, null) }
      });
      await syncFieldWorkStatus(workId, false, userId, tx);
      return created.id;
    });
    json(res, { entryId });
    return true;
  }
  if (pathname === '/api/field-works/clear' && method === 'POST') {
    const b = await parseBody(req, MAX_BODY_BYTES);
    const fieldSeasonId = int(b?.fieldSeasonId);
    if (!fieldSeasonId) {
      json(res, { error: 'Põlluhooaja ID on kohustuslik' }, 400);
      return true;
    }
    const fs = await prisma.fieldSeason.findUnique({
      where: { id: fieldSeasonId },
      select: { season: { select: { isLocked: true } } }
    });
    if (fs?.season?.isLocked) {
      json(res, { error: 'Lukus hooaja töid ei saa muuta' }, 403);
      return true;
    }
    // Kindlad tööd (nt järgmise kultuuri sügisplokis kuvatud tööd, sh sügishooldus)
    if (Array.isArray(b?.workIds)) {
      const ids = (b.workIds as unknown[]).map((v) => text(v, 64)).filter((v): v is string => !!v);
      const where: Prisma.FieldWorkWhereInput = { fieldSeasonId, id: { in: ids } };
      const entriesCount = await prisma.workEntry.count({ where: { fieldWork: where } });
      if (entriesCount > 0) {
        json(res, { error: `Valitud töödel on ${entriesCount} kannet. Kandeid omavaid töid ei saa eemaldada.` }, 409);
        return true;
      }
      if (await bulkDeleteDenied(req, res, where)) return true;
      const { count } = await prisma.fieldWork.deleteMany({ where });
      json(res, { success: true, count, mode: 'IDS' });
      return true;
    }
    const mode = b?.mode === 'AUTUMN' ? 'AUTUMN' : 'ALL';
    if (mode === 'AUTUMN') {
      const entriesCount = await prisma.workEntry.count({
        where: { fieldWork: { fieldSeasonId, phase: { in: ['PREPARATION', 'SOWING'] } } }
      });
      if (entriesCount > 0) {
        json(res, { error: `Põllu sügistöödel on ${entriesCount} kannet. Töid ei saa eemaldada enne kannete kustutamist.` }, 409);
        return true;
      }
      if (await bulkDeleteDenied(req, res, { fieldSeasonId, phase: { in: ['PREPARATION', 'SOWING'] } })) return true;
      const { count } = await prisma.fieldWork.deleteMany({
        where: { fieldSeasonId, phase: { in: ['PREPARATION', 'SOWING'] } }
      });
      json(res, { success: true, count, mode });
      return true;
    }

    const entriesCount = await prisma.workEntry.count({
      where: { fieldWork: { fieldSeasonId } }
    });
    if (entriesCount > 0) {
      json(res, { error: `Põllu töödel on ${entriesCount} kannet. Töid ei saa eemaldada enne kannete kustutamist.` }, 409);
      return true;
    }
    if (await bulkDeleteDenied(req, res, { fieldSeasonId })) return true;
    let totalCount = 0;
    const { count } = await prisma.fieldWork.deleteMany({
      where: { fieldSeasonId }
    });
    totalCount += count;

    const nextSeasonId = int(b?.nextSeasonId);
    if (nextSeasonId) {
      const nextFs = await prisma.fieldSeason.findUnique({
        where: { id: nextSeasonId },
        select: { season: { select: { isLocked: true } } }
      });
      if (!nextFs?.season?.isLocked) {
        const nextEntries = await prisma.workEntry.count({
          where: { fieldWork: { fieldSeasonId: nextSeasonId, phase: { in: ['PREPARATION', 'SOWING'] } } }
        });
        if (nextEntries === 0) {
          // Järgmise hooaja sügistöödest eemaldatakse mitte-adminil ainult enda loodud
          const user = sessionUserOf(req);
          const resNext = await prisma.fieldWork.deleteMany({
            where: {
              fieldSeasonId: nextSeasonId,
              phase: { in: ['PREPARATION', 'SOWING'] },
              ...(user?.isAdmin ? {} : { createdBy: user?.username ?? '' })
            }
          });
          totalCount += resNext.count;
        }
      }
    }

    json(res, { success: true, count: totalCount });
    return true;
  }
  if (pathname.startsWith('/api/field-works/') && method === 'PATCH') {
    const id = idOf('/api/field-works/');
    const b = await parseBody(req, MAX_BODY_BYTES);
    const data: Record<string, unknown> = {};
    const { data: plan, lines, articleError } = await planInput(b);
    if (articleError) {
      json(res, { error: articleError }, 400);
      return true;
    }
    Object.assign(data, plan);
    const before = await prisma.fieldWork.findUnique({ where: { id }, select: { status: true, plannedAreaHa: true } });
    // Lõpetatud tööd saab ainult uuesti avada
    if (before?.status === 'DONE' && b?.status !== 'REOPEN') {
      json(res, { error: DONE_WORK_ERROR }, 409);
      return true;
    }
    // Plaaniridade asendus ja töö uuendus ühes tehingus: ebaõnnestunud lisamine ei kustuta vanu ridu
    await tenantTransaction(async (tx) => {
      if (lines) {
        await tx.fieldWorkLine.deleteMany({ where: { fieldWorkId: id } });
        if (lines.length) await tx.fieldWorkLine.createMany({ data: lines.map((l) => ({ ...l, fieldWorkId: id })) });
      }
      await tx.fieldWork.update({ where: { id }, data });
      if (b?.status === 'DONE') await finishFieldWork(tx, id, userId);
    });
    // Plaanitud pindala tegelik muutus võib töö lõpetada; lõpetatud tööd ei avata automaatselt (ainult REOPEN)
    const areaChanged = 'plannedAreaHa' in data && (data.plannedAreaHa ?? null) !== (before?.plannedAreaHa ?? null);
    if (areaChanged && !b?.status && before?.status !== 'DONE') await syncFieldWorkStatus(id, false, userId, prisma);
    // Lõpetatud töö avamine: olek kannete järgi.
    if (b?.status === 'REOPEN') await tenantTransaction((tx) => reopenFieldWork(tx, id));
    json(res, { success: true, id });
    return true;
  }
  if (pathname.startsWith('/api/field-works/') && method === 'DELETE') {
    const id = idOf('/api/field-works/');
    const fw = await prisma.fieldWork.findUnique({ where: { id }, select: { createdBy: true, status: true } });
    if (fw && deleteDenied(req, res, fw.createdBy)) return true;
    if (fw?.status === 'DONE') {
      json(res, { error: DONE_WORK_ERROR }, 409);
      return true;
    }
    const n = await prisma.workEntry.count({ where: { fieldWorkId: id } });
    if (n > 0) {
      json(res, { error: `Tööl on ${n} kannet. Kustuta enne kanded.` }, 409);
      return true;
    }
    await prisma.fieldWork.delete({ where: { id } });
    json(res, { success: true, id });
    return true;
  }

  // --- Telemeetria soovitused kande lisamisel/muutmisel ---
  if (pathname === '/api/field-works/telemetry-suggestions' && method === 'GET') {
    const fieldSeasonId = int(url.searchParams.get('fieldSeasonId'));
    const fieldWorkId = text(url.searchParams.get('fieldWorkId'), 64);
    const dateStr = text(url.searchParams.get('date'), 10);
    const excludeEntryId = text(url.searchParams.get('excludeEntryId'), 64);

    let resolvedFieldSeasonId = fieldSeasonId;
    if (!resolvedFieldSeasonId && fieldWorkId) {
      const fw = await prisma.fieldWork.findUnique({
        where: { id: fieldWorkId },
        select: { fieldSeasonId: true }
      });
      resolvedFieldSeasonId = fw?.fieldSeasonId ?? null;
    }

    if (!resolvedFieldSeasonId || !dateStr) {
      json(res, []);
      return true;
    }

    const suggestions = await getTelemetrySuggestionsForField(resolvedFieldSeasonId, dateStr, excludeEntryId);
    json(res, suggestions);
    return true;
  }

  // Koristuskande saagi ja kultuuri tüübi vaikeväärtused hooajale
  const harvestDefaultsMatch = pathname.match(/^\/api\/field-seasons\/(\d+)\/harvest-defaults$/);
  if (harvestDefaultsMatch && method === 'GET') {
    json(res, await harvestTypeDefaults(Number(harvestDefaultsMatch[1])));
    return true;
  }

  // Väetamiskande mulla fosfor: põllu viimase mullaproovi keskmine ja aasta
  const soilPMatch = pathname.match(/^\/api\/field-seasons\/(\d+)\/soil-phosphorus$/);
  if (soilPMatch && method === 'GET') {
    json(res, await soilPhosphorusDefault(Number(soilPMatch[1])));
    return true;
  }

  // --- Kanded (töötaja: ainult kogused) ---
  if (pathname === '/api/work-entries' && method === 'POST') {
    const b = await parseBody(req, MAX_BODY_BYTES);
    const fieldWorkId = text(b?.fieldWorkId, 64);
    const work = fieldWorkId ? await prisma.fieldWork.findUnique({ where: { id: fieldWorkId } }) : null;
    const { data, drafts, warehouseId, articleError, harvestLotId: harvestLotIdIn, harvestTonnesManualIn, tripId } = await resolveEntryInput(b, work?.fieldSeasonId ?? null);
    if (articleError) {
      json(res, { error: articleError }, 400);
      return true;
    }
    if (!work || !data.date) {
      json(res, { error: 'Töö ja kuupäev on kohustuslikud' }, 400);
      return true;
    }
    if (work.status === 'DONE') {
      json(res, { error: DONE_WORK_ERROR }, 409);
      return true;
    }
    const tripError = tripId ? await entryTripError(tripId, work.fieldSeasonId, null) : null;
    if (tripError) {
      json(res, { error: tripError }, 400);
      return true;
    }
    let saved;
    let harvestNotice: string | null = null;
    try {
      saved = await tenantTransaction(async (tx) => {
        // Lukustus: antud väärtus, muidu käsitsi sisestatud tonnid
        const harvestTonnesManual = harvestTonnesManualIn ?? (drafts.find((l) => l.kind === 'HARVEST')?.quantity ?? 0) > 0;
        let harvestLotId: string | null = null;
        if (drafts.some((l) => l.kind === 'HARVEST')) {
          const fs = await tx.fieldWork.findUniqueOrThrow({ where: { id: work.id }, select: { fieldSeason: { select: { id: true, areaHa: true } } } });
          harvestLotId = await applyEntryHarvest(tx, drafts, {
            fieldSeasonId: fs.fieldSeason.id, areaHa: data.areaHa, fieldAreaHa: fs.fieldSeason.areaHa,
            bunkers: data.harvestBunkers, manual: harvestTonnesManual, requestedLotId: harvestLotIdIn, old: null
          });
        }
        await validateLineWarehouses(tx, drafts.map((l) => l.warehouseId), []);
        const created = await tx.workEntry.create({
          data: {
            ...data, tripId: tripId ?? null, harvestLotId, harvestTonnesManual, date: data.date!, warehouseId: await resolveEntryWarehouseId(tx, warehouseId, null),
            fieldWorkId: work.id, createdById: userId, lines: { create: drafts }
          }
        });
        if (harvestLotId) harvestNotice = await afterEntryHarvest(tx, { lotIds: [harvestLotId], fieldSeasonId: work.fieldSeasonId, changed: true, hadBunkers: false });
        if (drafts.some((l) => l.kind === 'HARVEST')) await refreshEntryYields(tx, [work.fieldSeasonId], true);
        await recomputeArticleStock(tx, [...articleIdsOf(drafts), ...await lotBunkerArticleIds(tx, [harvestLotId])]);
        return tx.workEntry.findUniqueOrThrow({ where: { id: created.id }, include: ENTRY_INCLUDE });
      });
    } catch (err) {
      if (err instanceof StockValidationError || err instanceof HarvestLotError) {
        json(res, { error: err.message }, 400);
        return true;
      }
      throw err;
    }
    await syncFieldWorkStatus(work.id, b?.finish === true, userId, prisma);
    const finance = canSeeFinance(req);
    // Finantsjuhile hoiatus, kui kanne jääb inventuuri ette (muudab selle vahet)
    const notice = finance && saved.warehouseId
      ? await tenantTransaction(async (tx) => inventoryNotice(tx, await entryStockTouches(tx, saved.lines, saved.warehouseId!), saved.date, null))
          .catch((err) => { console.error('Inventuuri hoiatuse arvutus ebaõnnestus', err); return null; })
      : null;
    json(res, { ...entryDto(saved, finance), harvestNotice, ...(finance ? { inventoryNotice: notice } : {}) });
    return true;
  }
  if (pathname.startsWith('/api/work-entries/') && method === 'PUT') {
    const id = idOf('/api/work-entries/');
    const b = await parseBody(req, MAX_BODY_BYTES);
    const old = await prisma.workEntry.findUnique({ where: { id }, include: { lines: true, fieldWork: { select: { status: true, fieldSeasonId: true } } } });
    const { data, drafts, warehouseId, articleError, harvestLotId: harvestLotIdIn, harvestTonnesManualIn, tripId } = await resolveEntryInput(b, old?.fieldWork?.fieldSeasonId ?? null);
    if (articleError) {
      json(res, { error: articleError }, 400);
      return true;
    }
    if (!old || !data.date) {
      json(res, { error: 'Kannet ei leitud või kuupäev puudub' }, 400);
      return true;
    }
    if (old.fieldWork.status === 'DONE') {
      json(res, { error: DONE_WORK_ERROR }, 409);
      return true;
    }
    // Seost kontrollitakse ainult muutmisel (senine jääb ka siis, kui sõit vahepeal ümber arvutati)
    const newTripId = tripId === undefined ? old.tripId : tripId;
    const tripError = newTripId && newTripId !== old.tripId ? await entryTripError(newTripId, old.fieldWork.fieldSeasonId, id) : null;
    if (tripError) {
      json(res, { error: tripError }, 400);
      return true;
    }
    let saved;
    let harvestNotice: string | null = null;
    try {
      saved = await tenantTransaction(async (tx) => {
        const entryWarehouseId = await resolveEntryWarehouseId(tx, warehouseId, old.warehouseId);
        await validateLineWarehouses(tx, drafts.map((l) => l.warehouseId), [old.warehouseId, ...old.lines.map((l) => l.warehouseId)]);
        const oldHarvest = old.lines.find((l) => l.kind === 'HARVEST');
        const typed = (drafts.find((l) => l.kind === 'HARVEST')?.quantity ?? 0) > 0;
        // Puuduv lukustus jääb endiseks; saagireata kandele uus käsitsi sisestatud saak lukustab
        const harvestTonnesManual = harvestTonnesManualIn ?? (oldHarvest ? old.harvestTonnesManual : typed);
        let harvestLotId: string | null = null;
        if (drafts.some((l) => l.kind === 'HARVEST') || old.harvestLotId) {
          const fs = await tx.fieldWork.findUniqueOrThrow({ where: { id: old.fieldWorkId }, select: { fieldSeason: { select: { id: true, areaHa: true } } } });
          harvestLotId = await applyEntryHarvest(tx, drafts, {
            fieldSeasonId: fs.fieldSeason.id, areaHa: data.areaHa, fieldAreaHa: fs.fieldSeason.areaHa,
            bunkers: data.harvestBunkers, manual: harvestTonnesManual, requestedLotId: harvestLotIdIn,
            old: { harvestLotId: old.harvestLotId, harvestBunkers: old.harvestBunkers, harvestTonnesManual: old.harvestTonnesManual, harvestTonnes: oldHarvest?.quantity ?? 0 }
          });
        }
        // Külvirea PRIA väljad: kui klient neid ei saatnud, jäävad sama artikli vana rea väärtused
        const oldSeed = (articleId: string | null) => {
          const o = old.lines.find((l) => l.kind === 'MATERIAL' && l.articleId === articleId);
          return o ? { priaSeedCertificate: o.priaSeedCertificate, priaTreated: o.priaTreated, priaResown: o.priaResown, priaCatchCrop: o.priaCatchCrop, priaUndersown: o.priaUndersown } : {};
        };
        const withSeed = drafts.map((d) => (d.kind === 'MATERIAL' && d.priaSeedCertificate === undefined ? { ...d, ...oldSeed(d.articleId) } : d));
        const merged = mergeLines(old.lines.map(toStored), withSeed, old.financeStatus as FinanceStatus);
        await tx.workEntryLine.deleteMany({ where: { entryId: id } });
        const updated = await tx.workEntry.update({
          where: { id },
          data: {
            ...data,
            tripId: newTripId,
            harvestLotId,
            harvestTonnesManual,
            date: data.date!,
            warehouseId: entryWarehouseId,
            financeStatus: merged.financeStatus,
            lines: { create: merged.lines.map((l) => ({ ...l, unitPrice: l.unitPrice })) }
          }
        });
        if (harvestLotId || old.harvestLotId) {
          const newTonnes = merged.lines.find((l) => l.kind === 'HARVEST')?.quantity ?? 0;
          harvestNotice = await afterEntryHarvest(tx, {
            lotIds: [old.harvestLotId, harvestLotId], fieldSeasonId: old.fieldWork.fieldSeasonId,
            changed: old.harvestLotId !== harvestLotId || old.harvestBunkers !== data.harvestBunkers || old.harvestTonnesManual !== harvestTonnesManual
              || (harvestTonnesManual && (oldHarvest?.quantity ?? 0) !== newTonnes),
            hadBunkers: !!old.harvestLotId && !old.harvestTonnesManual && (old.harvestBunkers ?? 0) > 0
          });
        }
        if ([...old.lines, ...merged.lines].some((l) => l.kind === 'HARVEST')) await refreshEntryYields(tx, [old.fieldWork.fieldSeasonId], true);
        await recomputeArticleStock(tx, [...articleIdsOf(old.lines), ...articleIdsOf(merged.lines), ...await lotBunkerArticleIds(tx, [old.harvestLotId, harvestLotId])]);
        return tx.workEntry.findUniqueOrThrow({ where: { id: updated.id }, include: ENTRY_INCLUDE });
      });
    } catch (err) {
      if (err instanceof StockValidationError || err instanceof HarvestLotError) {
        json(res, { error: err.message }, 400);
        return true;
      }
      throw err;
    }
    await syncFieldWorkStatus(old.fieldWorkId, b?.finish === true, userId, prisma);
    const finance = canSeeFinance(req);
    const notice = finance && saved.warehouseId
      ? await tenantTransaction(async (tx) => inventoryNotice(tx, [
          ...(await entryStockTouches(tx, old.lines, old.warehouseId ?? await getDefaultWarehouseId(tx))),
          ...(await entryStockTouches(tx, saved.lines, saved.warehouseId!))
        ], old.date < saved.date ? old.date : saved.date, null))
          .catch((err) => { console.error('Inventuuri hoiatuse arvutus ebaõnnestus', err); return null; })
      : null;
    json(res, { ...entryDto(saved, finance), harvestNotice, ...(finance ? { inventoryNotice: notice } : {}) });
    return true;
  }
  if (pathname.startsWith('/api/work-entries/') && method === 'DELETE') {
    const id = idOf('/api/work-entries/');
    const e = await prisma.workEntry.findUnique({ where: { id }, include: { lines: { select: { kind: true, articleId: true } }, fieldWork: { select: { status: true, fieldSeasonId: true } } } });
    if (!e) {
      json(res, { error: 'Kannet ei leitud' }, 404);
      return true;
    }
    if (e.fieldWork.status === 'DONE') {
      json(res, { error: DONE_WORK_ERROR }, 409);
      return true;
    }
    if (deleteDenied(req, res, e.createdBy)) return true;
    if (e.financeStatus !== 'PENDING' && !canSeeFinance(req)) {
      json(res, { error: 'Kinnitatud kannet saab kustutada ainult finantsjuht' }, 403);
      return true;
    }
    try {
      await tenantTransaction(async (tx) => {
        await assertEntryLotOpen(tx, e.harvestLotId);
        const bunkerArticles = await lotBunkerArticleIds(tx, [e.harvestLotId]);
        await tx.workEntry.delete({ where: { id } });
        if (e.harvestLotId) {
          await afterEntryHarvest(tx, {
            lotIds: [e.harvestLotId], fieldSeasonId: e.fieldWork.fieldSeasonId, changed: true, hadBunkers: !e.harvestTonnesManual && (e.harvestBunkers ?? 0) > 0
          });
        }
        if (e.lines.some((l) => l.kind === 'HARVEST')) await refreshEntryYields(tx, [e.fieldWork.fieldSeasonId], true);
        await recomputeArticleStock(tx, [...articleIdsOf(e.lines), ...bunkerArticles]);
      });
    } catch (err) {
      if (err instanceof HarvestLotError) {
        json(res, { error: err.message }, 409);
        return true;
      }
      throw err;
    }
    await syncFieldWorkStatus(e.fieldWorkId, false, userId, prisma);
    json(res, { success: true, id });
    return true;
  }

  // --- Finantsid (finantsjuht ja admin) ---
  if (pathname.startsWith('/api/finance/')) {
    if (!canSeeFinance(req)) {
      json(res, { error: FINANCE_FORBIDDEN }, 403);
      return true;
    }
    if (pathname === '/api/finance/entries' && method === 'GET') {
      const year = int(url.searchParams.get('year'));
      const status = oneOf(url.searchParams.get('status'), ['PENDING', 'CONFIRMED', 'CHANGED'] as const);

      let fieldWorkWhere: any = undefined;
      if (year !== null) {
        // Järgmise aasta hooajad, mille sügistööd (ettevalmistus ja külv) tehakse käesoleval aastal
        const nextYearSeasons = await prisma.fieldSeason.findMany({
          where: { year: year + 1 },
          select: { id: true, crop: true }
        });
        const nextAutumnSeasonIds: number[] = [];
        for (const ns of nextYearSeasons) {
          if (!isUndeterminedCrop(ns.crop)) {
            nextAutumnSeasonIds.push(ns.id);
          }
        }

        fieldWorkWhere = {
          OR: [
            { fieldSeason: { year } },
            ...(nextAutumnSeasonIds.length > 0
              ? [
                  {
                    fieldSeasonId: { in: nextAutumnSeasonIds },
                    phase: { in: ['PREPARATION', 'SOWING'] }
                  }
                ]
              : [])
          ]
        };
      }

      const rows = await prisma.workEntry.findMany({
        where: {
          ...(fieldWorkWhere ? { fieldWork: fieldWorkWhere } : {}),
          ...(status ? { financeStatus: status } : {})
        },
        orderBy: { date: 'desc' },
        include: {
          ...ENTRY_INCLUDE,
          fieldWork: {
            select: {
              workType: { select: { name: true, shortName: true } },
              fieldSeason: { select: { id: true, year: true, crop: true, areaHa: true, field: { select: { num: true, name: true } } } }
            }
          }
        }
      });
      json(res, rows.map((e) => ({
        ...entryDto(e, true),
        workTypeName: workTypeDisplayName(e.fieldWork.workType),
        fieldSeasonId: e.fieldWork.fieldSeason.id,
        year: e.fieldWork.fieldSeason.year,
        crop: e.fieldWork.fieldSeason.crop,
        fieldAreaHa: e.fieldWork.fieldSeason.areaHa,
        fieldNum: e.fieldWork.fieldSeason.field.num,
        fieldName: e.fieldWork.fieldSeason.field.name
      })));
      return true;
    }
    if (pathname.startsWith('/api/finance/entries/') && method === 'PATCH') {
      const id = idOf('/api/finance/entries/');
      const b = await parseBody(req, MAX_BODY_BYTES);
      const entry = await prisma.workEntry.findUnique({ where: { id }, include: { lines: true } });
      if (!entry) {
        json(res, { error: 'Kannet ei leitud' }, 404);
        return true;
      }
      const prices: Record<string, unknown> = b?.prices && typeof b.prices === 'object' ? b.prices : {};
      // Kulumaterjali ja kütuse hind tuleb laost (FIFO), käsitsi seda ei muudeta
      const fromStock = (kind: string) => kind === 'MATERIAL' || kind === 'FUEL';
      const lines = entry.lines.map((l) => ({
        ...l,
        unitPrice: !fromStock(l.kind) && l.id in prices ? num(prices[l.id]) : decimalToNumber(l.unitPrice)
      }));
      const blocked = b?.confirm === true ? confirmBlockReason(lines) : null;
      if (blocked) {
        json(res, { error: blocked }, 400);
        return true;
      }
      await tenantTransaction(async (tx) => {
        for (const l of lines) {
          await tx.workEntryLine.update({
            where: { id: l.id },
            data: { unitPrice: l.unitPrice, ...(b?.confirm === true ? { confirmedQuantity: l.quantity } : {}) }
          });
        }
        await tx.workEntry.update({
          where: { id },
          data: {
            financeNotes: 'financeNotes' in b ? text(b.financeNotes, 2000) : entry.financeNotes,
            ...(b?.confirm === true ? { financeStatus: 'CONFIRMED', financeConfirmedAt: new Date(), financeConfirmedById: userId } : {})
          }
        });
      });
      json(res, { success: true, id });
      return true;
    }
    if (pathname === '/api/finance/field-results' && method === 'GET') {
      const year = int(url.searchParams.get('year'));
      if (year === null) {
        json(res, { error: 'Hooaeg (year) on kohustuslik' }, 400);
        return true;
      }
      json(res, await computeFieldResults(year));
      return true;
    }
    json(res, { error: 'Tundmatu finantspäring' }, 404);
    return true;
  }

  return false;
}

/** Põldude majandustulemus hooajal (ainult kinnitatud kanded + saagipartii kuivatuskulu jaotus; taliviljal ka eelmise sügise
 * ettevalmistus ja külv). Kasutavad finantsvaade (/api/finance/field-results) ja AI ühendus (summarize_field_results).
 * includeUnconfirmed: AI ühenduse hinnang ka kinnitamata kannetega (finantsvaade kasutab ainult kinnitatuid). */
export async function computeFieldResults(year: number, opts: { includeUnconfirmed?: boolean } = {}) {
  const crops = await prisma.crop.findMany({ select: { id: true, name: true, isWinterCrop: true } });
  const seasons = await prisma.fieldSeason.findMany({
    where: { year },
    select: {
      id: true,
      fieldId: true,
      crop: true,
      cropId: true,
      cropColor: true,
      areaHa: true,
      field: { select: { id: true, num: true, name: true } },
      fieldWorks: { select: { phase: true, entries: { select: { financeStatus: true, lines: { select: { kind: true, quantity: true, unitPrice: true } } } } } }
    }
  });
  // Partii kuivatuskulu põldudele: partii kulu × põllu võrdpunkrid / partii võrdpunkrid (arvutatakse lugemisel)
  const lots = await prisma.harvestLot.findMany({
    where: { season: { year } },
    select: {
      name: true, bunkerTonnes: true, externalBunkers: true,
      costs: { select: { quantity: true, unitPrice: true } },
      entries: { select: { harvestBunkers: true, harvestTonnesManual: true, fieldWork: { select: { fieldSeasonId: true } }, lines: { where: { kind: 'HARVEST' }, select: { quantity: true } } } }
    }
  });
  const drying = new Map<number, { total: number; lots: { name: string; amount: number }[] }>();
  for (const lot of lots) {
    const total = lot.costs.reduce((sum, c) => sum + c.quantity * (decimalToNumber(c.unitPrice) ?? 0), 0);
    if (!(total > 0)) continue;
    const shares = lotCostShares(lot.bunkerTonnes, lot.entries.map((e) => ({
      key: String(e.fieldWork.fieldSeasonId), bunkers: e.harvestBunkers, manual: e.harvestTonnesManual, tonnes: e.lines[0]?.quantity ?? 0
    })).concat(externalShare(lot.externalBunkers)));
    for (const [key, share] of shares) {
      if (key === EXTERNAL_KEY) continue; // importimata põldude osa ei lähe ühelegi Terise põllule
      const amount = Math.round(total * share * 100) / 100;
      const cur = drying.get(Number(key)) ?? { total: 0, lots: [] };
      cur.total = Math.round((cur.total + amount) * 100) / 100;
      cur.lots.push({ name: lot.name, amount });
      drying.set(Number(key), cur);
    }
  }
  const results = [];
  for (const s of seasons) {
    let entries = s.fieldWorks.flatMap((w) => w.entries);
    const isWinter = isWinterSeason(s, crops);
    // Kui tegemist on taliviljaga, kaasame saagiaasta tulemusse ka eelmise sügise ettevalmistuse ja külvi kanded!
    if (isWinter) {
      const prevSeason = await prisma.fieldSeason.findUnique({
        where: { fieldId_year: { fieldId: s.fieldId, year: year - 1 } },
        select: {
          fieldWorks: {
            where: { phase: { in: ['PREPARATION', 'SOWING'] } },
            select: { entries: { select: { financeStatus: true, lines: { select: { kind: true, quantity: true, unitPrice: true } } } } }
          }
        }
      });
      if (prevSeason) {
        const prevEntries = prevSeason.fieldWorks.flatMap((w) => w.entries);
        entries = [...prevEntries, ...entries];
      }
    }
    const confirmed = entries.filter((e) => e.financeStatus === 'CONFIRMED');
    const counted = opts.includeUnconfirmed ? entries : confirmed;
    const resObj = summarizeLines(counted.flatMap((e) => e.lines.map((l) => ({ kind: l.kind, quantity: l.quantity, unitPrice: decimalToNumber(l.unitPrice) }))));
    const dry = drying.get(s.id);
    results.push({
      fieldSeasonId: s.id,
      fieldId: s.field.id,
      fieldNum: s.field.num,
      fieldName: s.field.name,
      crop: s.crop,
      cropColor: s.cropColor,
      areaHa: s.areaHa,
      entriesTotal: entries.length,
      entriesConfirmed: confirmed.length,
      ...resObj,
      drying: dry?.total ?? 0,
      dryingLots: dry?.lots ?? [],
      costTotal: resObj.costTotal + (dry?.total ?? 0),
      profit: resObj.profit - (dry?.total ?? 0)
    });
  }
  return results.filter((r) => r.entriesTotal > 0);
}
