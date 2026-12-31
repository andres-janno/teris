// src/server/apiHandler.ts
import { normalizePppLabels } from './ppp/cropMatch.ts';
import { DEFAULT_CROP_COLOR, DEFAULT_VEHICLE_COLOR } from '../lib/dataColors.ts';
import type { IncomingMessage, ServerResponse } from 'http';
import { prisma, tenantTransaction, runInRequestContext, setRequestUser, requireTenantId, canDelete, DELETE_FORBIDDEN_MESSAGE, type TxClient } from './db.ts';
import { json, parseBody } from './http.ts';
import { authGate, sessionUserOf } from './authGate.ts';
import { handleLandingApi } from './landing/landingApi.ts';
import { handleAdminUsers } from './adminUsers.ts';
import { handleSupportGrants } from './supportGrants.ts';
import { handleApiKeys } from './apiKeys.ts';
import { handleHelpRead } from './helpArticles.ts';
import { handleReleaseNotesApi, handleReleaseNoteUnsubscribe } from './releaseNotes.ts';
import { handleFieldWorks } from './fieldWorks.ts';
import { handleArticleCategories } from './articleCategories.ts';
import { handleStock } from './stockApi.ts';
import { handleSalesInvoices } from './salesInvoiceApi.ts';
import { handleHarvestLots } from './harvestLotApi.ts';
import { previewGrainMerge, applyGrainMerge } from './harvestGrainMerge.ts';
import { entryYieldSeasonIds, harvestedTonnesBySeason, lockedYieldSeasonIds, lotYieldSeasonIds, refreshEntryYields } from './harvestYield.ts';
import { handleTrips } from './tripsApi.ts';
import { handleWeather } from './weather/weatherApi.ts';
import { handleRestrictions, seasonRestrictionsSummary, RESTRICTIONS_SELECT } from './restrictions/restrictionsApi.ts';
import { handlePpp } from './ppp/pppApi.ts';
import { handleMorning } from './morningApi.ts';
import { handleMorningUnsubscribe } from './morning/unsubscribeToken.ts';
import { handleAttachments } from './attachmentsApi.ts';
import { handlePriaApi } from './pria/priaApi.ts';
import { resourceCostIn, resourceCostOut } from './entryArticles.ts';
import { fetchCellularTelemetry, fetchEyeTelemetry, fetchDeviceHistory } from './telemetryAccess.ts';
import { getRecentRadarFrames, getCachedRadarFrame } from './weatherRadar.ts';
import { getSatiladuDates, validateSatiladuQuery, type SatiladuQuery } from './satiladu.ts';
import { applyLicenseGate, licenseOf, hasModule } from './licenseGate.ts';
import { checkFieldClouds, validateCloudCheckPolygons } from './satelliteClouds.ts';
import { isPlatformHost } from './platformHost.ts';
import { handlePlatformRequest } from './platformApi.ts';
import { validateImei, normalizeMac, IMEI_ERROR, MAC_ERROR } from './deviceIdentifiers.ts';
import { syncOwnership } from './deviceOwnership.ts';
import { ensureSeasons, isSeasonYear } from './seasons.ts';
import { latestEarlierSeason, buildCopiedSeason, buildCopiedParcelLink } from './fieldSeasonCopy.ts';
import { getDefaultWarehouseId, recomputeAllArticleStock } from './stock.ts';
import { ensurePriaWorkTypes, importFieldSeasonOperations, type PriaWorkTypes } from './fieldBookImport.ts';
import { splitPostHarvestOperations } from './fieldBookRules.ts';
import { planYearReplacement } from '../services/fieldYearReplace.ts';
import { fieldDeleteBlock, partyDeleteBlock, partyUsageCount, type FieldDeleteCheck, type PartyUsage } from '../services/deleteGuards.ts';
import { normalizeFieldNum } from '../services/fieldIdentity.ts';
import { resolveMissingPerformers } from './fieldBookPerformers.ts';
import { loadCropsForLink, resolveSeasonCrop, relinkSeasonCrops } from './seasonCropLink.ts';
import { derivePriaCropName } from '../services/priaCropName.ts';
import { deriveOwnershipType } from '../services/landTenure.ts';
import { buildSoilSampleUpsert, parseSoilSamplePatch, soilSampleDto } from './soilSamples.ts';

const TELEMETRY_STALE_MS = 10 * 60 * 1000; // 10 min ilma uue kirjeta = 'offline'

// Asendab hooaja katastriüksuste seosed kliendi saadetud nimekirjaga (järjekord säilib); tundmatu tunnus lisatakse registrisse.
// Sama tunnus võib korduda (eri omanikud); iga rida on eraldi seos.
async function syncSeasonCadastralParcels(fieldSeasonId: number, links: any[], db: TxClient): Promise<void> {
  const num = (v: unknown) => (v === null || v === undefined || v === '' || isNaN(Number(v)) ? null : Number(v));
  const rows: any[] = [];
  for (const l of links) {
    const cadastralCode = String(l?.cadastralCode ?? '').trim();
    if (!cadastralCode) continue;
    const parcelName = String(l?.parcelName ?? '').trim() || null;
    const parcel = await db.cadastralParcel.upsert({
      where: { tenantId_cadastralCode: { tenantId: requireTenantId(), cadastralCode } },
      update: parcelName ? { name: parcelName } : {},
      create: { cadastralCode, name: parcelName }
    });
    const data = {
      fieldAreaHa: num(l?.fieldAreaHa) ?? 0,
      // omandivorm tuletatakse omanikust (refreshParcelOwnership), kliendi väärtust ei võeta
      ownerName: String(l?.ownerName ?? '').trim() || null,
      landTaxEurHa: num(l?.landTaxEurHa),
      landTaxEurYear: num(l?.landTaxEurYear),
      rentFeeEurHa: num(l?.rentFeeEurHa),
      rentFeeEurYear: num(l?.rentFeeEurYear),
      notes: String(l?.notes ?? '').trim() || null
    };
    rows.push({ fieldSeasonId, cadastralParcelId: parcel.id, ...data });
  }
  await db.fieldCadastralParcel.deleteMany({ where: { fieldSeasonId } });
  if (rows.length) await db.fieldCadastralParcel.createMany({ data: rows });
}

// Omandivorm maaomaniku järgi (omanik = põllu operaator → oma maa, muu → renditud). Lukus hooaegu ei muudeta.
// fieldId puudumisel kõik põllud (nt operaatori/omaniku nime muutus registris).
export async function refreshParcelOwnership(db: TxClient, fieldId?: number): Promise<number> {
  const links = await db.fieldCadastralParcel.findMany({
    where: {
      fieldSeason: { ...(fieldId !== undefined ? { fieldId } : {}), OR: [{ seasonId: null }, { season: { isLocked: false } }] }
    },
    select: {
      id: true, ownershipType: true, ownerName: true, ownerPartyId: true,
      fieldSeason: { select: { field: { select: { operator: { select: { id: true, name: true } } } } } }
    }
  });
  let changed = 0;
  for (const l of links) {
    const ownershipType = deriveOwnershipType(l, l.fieldSeason.field.operator);
    if (ownershipType !== l.ownershipType) {
      await db.fieldCadastralParcel.update({ where: { id: l.id }, data: { ownershipType } });
      changed++;
    }
  }
  return changed;
}

// Masina/haakeriista väljalaskeaasta: täisarv 1900–2100, muu → tühi
const validYear = (v: unknown): number | null => {
  const n = Number(v);
  return v != null && v !== '' && Number.isInteger(n) && n >= 1900 && n <= 2100 ? n : null;
};

// Andmete importimine (PRIA, mullaproovid, põlluraamat) on lubatud ainult adminile.
const IMPORT_FORBIDDEN = 'Andmete importimine on lubatud ainult adminile';
const isAdmin = (req: IncomingMessage) => sessionUserOf(req)?.isAdmin === true;
// Finantsandmeid (tunnihind) näevad finantsjuht ja admin
const canSeeFinance = (req: IncomingMessage) => {
  const u = sessionUserOf(req) as { isAdmin?: boolean; isFinanceManager?: boolean } | null;
  return u?.isAdmin === true || u?.isFinanceManager === true;
};

// Kustutada saab ainult kirje looja või admin. Tagastab true, kui keelduv vastus on saadetud.
function denyDelete(req: IncomingMessage, res: ServerResponse, record: { createdBy: string | null } | null): boolean {
  if (!record || canDelete(sessionUserOf(req), record.createdBy)) return false;
  json(res, { error: DELETE_FORBIDDEN_MESSAGE }, 403);
  return true;
}

// Vabatekst (liik, VIN / seerianumber): tühikud kärbitud, tühi → null
function cleanText(value: unknown): string | null {
  const s = typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : '';
  return s || null;
}

function toPositiveNumber(value: unknown): number | null {
  const n = typeof value === 'string' ? Number(value.replace(',', '.')) : Number(value);
  return value != null && value !== '' && Number.isFinite(n) && n > 0 ? n : null;
}

// Kuupäev ilma kellaajata (@db.Date): 'YYYY-MM-DD' ↔ Date (UTC südaöö)
function dateOnlyIn(value: unknown): Date | null {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T00:00:00.000Z`) : null;
}

function dateOnlyOut(value: Date | null): string | undefined {
  return value ? value.toISOString().slice(0, 10) : undefined;
}

// Soetusmaksumus ja amortisatsioon (masinad ja haakeriistad). Meetod andmebaasis suurtähtedega.
const DEPRECIATION_METHODS = ['LINEAR', 'DECLINING'];

function depreciationIn(body: any) {
  const method = typeof body.depreciationMethod === 'string' ? body.depreciationMethod.toUpperCase() : '';
  const rate = toPositiveNumber(body.depreciationRate);
  return {
    acquisitionCost: toPositiveNumber(body.acquisitionCost),
    acquisitionDate: dateOnlyIn(body.acquisitionDate),
    depreciationRate: rate != null && rate <= 100 ? rate : null,
    depreciationMethod: DEPRECIATION_METHODS.includes(method) ? method : null
  };
}

function depreciationOut(row: { acquisitionCost: number | null; acquisitionDate: Date | null; depreciationRate: number | null; depreciationMethod: string | null }) {
  return {
    acquisitionCost: row.acquisitionCost ?? undefined,
    acquisitionDate: dateOnlyOut(row.acquisitionDate),
    depreciationRate: row.depreciationRate ?? undefined,
    depreciationMethod: row.depreciationMethod?.toLowerCase() ?? undefined
  };
}

// Hetkel kehtivad haakimised haakimise registrist (ainus tõeallikas). Kui register sisaldab
// kattuvaid kirjeid, loeb iga masina ja haakeriista puhul viimasena alanud kirje.
async function activeHitches() {
  const now = new Date();
  const rows = await prisma.implementAssignment.findMany({
    where: { startedAt: { lte: now }, OR: [{ endedAt: null }, { endedAt: { gt: now } }] },
    orderBy: { startedAt: 'desc' }
  });
  const byVehicle = new Map<string, string>();
  const byImplement = new Map<string, string>();
  for (const r of rows) {
    if (byVehicle.has(r.vehicleId) || byImplement.has(r.implementId)) continue;
    byVehicle.set(r.vehicleId, r.implementId);
    byImplement.set(r.implementId, r.vehicleId);
  }
  return { byVehicle, byImplement };
}

// Hetkel kehtivad seadmete seosed seadmete seoste registrist (ainus tõeallikas).
// Kattuvate kirjete korral loeb iga seadme, masina ja haakeriista puhul viimasena alanud kirje.
async function activeDeviceLinks() {
  const now = new Date();
  const rows = await prisma.deviceAssignment.findMany({
    where: { startedAt: { lte: now }, OR: [{ endedAt: null }, { endedAt: { gt: now } }] },
    orderBy: { startedAt: 'desc' }
  });
  const byDevice = new Map<string, { vehicleId?: string; implementId?: string }>();
  const byVehicle = new Map<string, string>();
  const byImplement = new Map<string, string>();
  for (const r of rows) {
    if (byDevice.has(r.deviceId)) continue;
    if (r.vehicleId && !byVehicle.has(r.vehicleId)) {
      byVehicle.set(r.vehicleId, r.deviceId);
      byDevice.set(r.deviceId, { vehicleId: r.vehicleId });
    } else if (r.implementId && !byImplement.has(r.implementId)) {
      byImplement.set(r.implementId, r.deviceId);
      byDevice.set(r.deviceId, { implementId: r.implementId });
    }
  }
  return { byDevice, byVehicle, byImplement };
}

const DEVICE_ASSIGNMENT_INCLUDE = {
  device: { select: { id: true, model: true, imei: true, macAddress: true, connectivityType: true } },
  vehicle: { select: { id: true, name: true } },
  implement: { select: { id: true, name: true } }
} as const;

function formatDeviceAssignment(a: any) {
  return {
    id: a.id,
    deviceId: a.deviceId,
    deviceModel: a.device?.model,
    deviceIdentifier: a.device?.imei ?? a.device?.macAddress ?? undefined,
    deviceConnectivity: a.device?.connectivityType?.toLowerCase(),
    vehicleId: a.vehicleId ?? undefined,
    vehicleName: a.vehicle?.name,
    implementId: a.implementId ?? undefined,
    implementName: a.implement?.name,
    startedAt: a.startedAt.toISOString(),
    endedAt: a.endedAt ? a.endedAt.toISOString() : undefined,
    notes: a.notes ?? undefined,
    createdAt: a.createdAt.toISOString()
  };
}

// Registri kirje sisend: seade + täpselt üks sihtmärk (masin VÕI haakeriist), algus ≤ lõpp
function parseDeviceAssignmentBody(body: any): { data?: any; error?: string } {
  const { deviceId, vehicleId, implementId, startedAt, endedAt, notes } = body;
  if (!deviceId) return { error: 'Vali seade.' };
  if (!vehicleId === !implementId) return { error: 'Vali kas masin või haakeriist (üks neist).' };
  const start = startedAt ? new Date(startedAt) : new Date();
  const end = endedAt ? new Date(endedAt) : null;
  if (isNaN(start.getTime()) || (end && isNaN(end.getTime()))) return { error: 'Vigane kuupäev või kellaaeg.' };
  if (end && end < start) return { error: 'Lõppaeg ei saa olla varasem kui algusaeg.' };
  return {
    data: {
      deviceId,
      vehicleId: vehicleId || null,
      implementId: implementId || null,
      startedAt: start,
      endedAt: end,
      notes: typeof notes === 'string' && notes.trim() ? notes.trim() : null
    }
  };
}

export interface ApiOptions {
  allowedOrigins: string[];
  requireAuth: boolean;
  platformAllowedOrigins: string[];
  platformOnAnyHost?: boolean; // arendus: platvormi API ka muul hostil (localhost)
}

const toSeasonDto = (s: { id: number; year: number; name: string; isLocked: boolean; closedAt: Date | null; closedBy: string | null; notes: string | null }) => ({
  id: s.id,
  year: s.year,
  name: s.name,
  isLocked: s.isLocked,
  closedAt: s.closedAt?.toISOString() ?? null,
  closedBy: s.closedBy,
  notes: s.notes
});

const optText = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 300) : null);

// Kultuuri PRIA nimetuse reegel (services/priaCropName.ts)
const cropPriaFields = (crop: any) => ({
  priaName: optText(crop.priaName),
  priaUndersowing: crop.priaUndersowing === true,
  priaNameWithoutUndersowing: optText(crop.priaNameWithoutUndersowing),
  priaNameWithUndersowing: optText(crop.priaNameWithUndersowing),
  priaNameWithLegumeUndersowing: optText(crop.priaNameWithLegumeUndersowing),
  ...('pppCropLabels' in crop ? { pppCropLabels: normalizePppLabels(crop.pppCropLabels) } : {})
});

// PRIA reegli muutus: lukustamata hooaegadel, mille PRIA nimi oli vana reegli järgi tuletatud, uus nimi.
// PRIA impordist tulnud või käsitsi erinev nimi ja lukus hooajad jäävad muutmata.
const VARIETY_PRIA_INCLUDE = { priaVariety: { select: { name: true, srid: true, activeInRegister: true } } } as const;
/** Sordi registrikirje nimi ja number kliendile (sordiregistri kirje on platvormi tase, mitte sordi enda väli). */
const cropWithVarietyRegistry = <C extends { varieties: { priaVariety: { name: string; srid: number; activeInRegister: boolean } | null }[] }>(c: C) => ({
  ...c,
  varieties: c.varieties.map(({ priaVariety, ...v }) => ({ ...v, priaVarietyName: priaVariety?.name ?? null, priaVarietyNo: priaVariety ? String(priaVariety.srid) : null, priaVarietyActive: priaVariety?.activeInRegister ?? null }))
});

async function refreshDerivedPriaNames(previous: Parameters<typeof derivePriaCropName>[0] & { varieties: { id: string; priaName: string | null }[] }, cropId: string) {
  const current = (await loadCropsForLink(prisma as unknown as TxClient)).find((c) => c.id === cropId);
  if (!current) return;
  const seasons = await prisma.fieldSeason.findMany({
    where: { cropId, OR: [{ seasonId: null }, { season: { isLocked: false } }] },
    select: { id: true, varietyId: true, undersowing: true, priaCropName: true }
  });
  for (const s of seasons) {
    const oldName = derivePriaCropName(previous, previous.varieties.find((v) => v.id === s.varietyId), s.undersowing);
    const newName = derivePriaCropName(current, current.varieties.find((v) => v.id === s.varietyId), s.undersowing);
    if (s.priaCropName === oldName && newName !== oldName) {
      await prisma.fieldSeason.update({ where: { id: s.id }, data: { priaCropName: newName } });
    }
  }
}

// Ühe põllu salvestus: põllu andmed + saadetud hooaja kirjed (ainult need aastad, mis history's on).
async function saveMasterFieldItem(item: any, db: TxClient) {
    const num = item.num || 'x';
    const fieldCode = String(item.fieldCode);
    const operatorId = item.operatorId || null;

    // Kui klient saadab olemasoleva põllu sisemise ID (redigeerimine
    // FieldManagerModal'is), sobitame ALATI selle järgi — muidu, kui
    // kasutaja muudab nt operaatorit, muutuks loomulik võti
    // (massiiv+number+operaator) ja allolev findFirst ei leiaks vana
    // rida üles, luues selle asemel DUPLIKAADI (nii juhtuski:
    // "Murikatsi Mirka" operaatori muutmine tekitas teise Field'i
    // koos kõigi aastate field_seasons kirjetega).
    // Ainult siis, kui ID puudub/ei leidu (nt PRIA import, kus id on
    // kliendi genereeritud järjenumber), sobitame loomuliku võtmega
    // (massiiv, põllunumber, operaator) — sama massiiv+number võib
    // korduda eri operaatoritel. Prisma compound-unique `where` ei
    // luba `null` väärtust nullable veeru jaoks, seega kasutame
    // findFirst'i, mitte upsert'i.
    const itemId = Number(item.id);
    let existingField = !isNaN(itemId)
      ? await db.field.findUnique({ where: { id: itemId } })
      : null;
    if (!existingField) {
      // Klient sobitab PRIA impordil massiivi + kuju järgi (fieldIdentity.ts); siin ainult kordusimpordi kaitse:
      // sama massiivi põld, millel sama aasta hooaeg on juba sama numbriga olemas.
      const years = Array.isArray(item.history) ? item.history.map((h: any) => Number(h.year)) : [];
      const again = years.length
        ? await db.fieldSeason.findFirst({ where: { year: { in: years }, num, field: { fieldCode } }, select: { fieldId: true } })
        : null;
      if (again) existingField = await db.field.findUnique({ where: { id: again.fieldId } });
    }
    const fieldUpdateData = {
      num,
      fieldCode,
      operatorId,
      name: item.name,
      cadastralCode: item.cadastralCode ?? null,
      soilType: item.soilType ?? null,
      notes: item.notes ?? null
    };
    const upsertedField = existingField
      ? await db.field.update({ where: { id: existingField.id }, data: fieldUpdateData })
      : await db.field.create({ data: fieldUpdateData });

    if (item.history && Array.isArray(item.history)) {
      const crops = await loadCropsForLink(db); // hooaja kultuuritekst → registri kultuur
      for (const h of item.history) {
        const statusUpper = (h.status || 'not_started').toUpperCase();
        // Puuduv hooaeg luuakse (import ega põllu salvestus ei jää hooajata)
        const seasonId = (await ensureSeasons([h.year], db)).get(Number(h.year)) ?? null;
        const existingSeason = await db.fieldSeason.findUnique({
          where: { fieldId_year: { fieldId: upsertedField.id, year: Number(h.year) } },
          select: { id: true, cropId: true, cropVariety: true, undersowing: true, priaCropName: true, num: true, operatorId: true }
        });
        // Aasta number ja operaator: saadetud väärtus, muidu hooaja senine, muidu põllu oma
        const seasonNum: string = h.num !== undefined ? (String(h.num || '').trim() || num) : (existingSeason?.num ?? num);
        const seasonOperatorId: string | null = h.operatorId !== undefined ? (h.operatorId || null) : (existingSeason ? existingSeason.operatorId : operatorId);
        const cropFields = resolveSeasonCrop(
          { crop: h.crop, cropId: h.cropId, cropVariety: h.cropVariety, undersowing: h.undersowing }, crops, existingSeason
        );
        // Saagipartiist või koristuskannetest tulevat saagikust põllu salvestus ei muuda
        const yieldFromLot = existingSeason ? (await lockedYieldSeasonIds(db, { id: existingSeason.id })).size > 0 : false;
        const savedSeason = await db.fieldSeason.upsert({
          where: {
            fieldId_year: {
              fieldId: upsertedField.id,
              year: Number(h.year)
            }
          },
          update: {
            seasonId,
            num: seasonNum,
            operatorId: seasonOperatorId,
            areaHa: Number(h.areaHa) || 0,
            eligibleAreaHa: h.eligibleAreaHa != null ? Number(h.eligibleAreaHa) : null,
            areaChangeReason: h.areaChangeReason ?? null,
            ...cropFields,
            cropVariety: h.cropVariety ?? null,
            cropColor: h.cropColor || DEFAULT_CROP_COLOR,
            targetYieldTonsHa: h.targetYieldTonsHa != null ? Number(h.targetYieldTonsHa) : null,
            actualYieldTonsHa: yieldFromLot ? undefined : h.actualYieldTonsHa != null ? Number(h.actualYieldTonsHa) : null,
            workedAreaHa: Number(h.workedAreaHa) || 0,
            workProgress: Number(h.workProgress) || 0,
            status: statusUpper as any,
            seedingDate: h.seedingDate ? new Date(h.seedingDate) : null,
            harvestDate: h.harvestDate ? new Date(h.harvestDate) : null,
            notes: h.notes ?? null,
            geometry: h.geometry || item.geometry || null
          },
          create: {
            fieldId: upsertedField.id,
            seasonId,
            year: Number(h.year),
            num: seasonNum,
            operatorId: seasonOperatorId,
            areaHa: Number(h.areaHa) || 0,
            eligibleAreaHa: h.eligibleAreaHa != null ? Number(h.eligibleAreaHa) : null,
            areaChangeReason: h.areaChangeReason ?? null,
            ...cropFields,
            cropVariety: h.cropVariety ?? null,
            cropColor: h.cropColor || DEFAULT_CROP_COLOR,
            targetYieldTonsHa: h.targetYieldTonsHa != null ? Number(h.targetYieldTonsHa) : null,
            actualYieldTonsHa: h.actualYieldTonsHa != null ? Number(h.actualYieldTonsHa) : null,
            workedAreaHa: Number(h.workedAreaHa) || 0,
            workProgress: Number(h.workProgress) || 0,
            status: statusUpper as any,
            seedingDate: h.seedingDate ? new Date(h.seedingDate) : null,
            harvestDate: h.harvestDate ? new Date(h.harvestDate) : null,
            notes: h.notes ?? null,
            geometry: h.geometry || item.geometry || null
          }
        });
        await refreshEntryYields(db, [savedSeason.id]); // pindala muutus muudab kannetest saagikust
        // Hooaja katastriüksused: ainult kui klient need saatis (PRIA import ei saada → jäävad puutumata).
        if (Array.isArray(h.cadastralParcels)) {
          await syncSeasonCadastralParcels(savedSeason.id, h.cadastralParcels, db);
        }
      }
    }
  // Põllu number ja operaator = viimase hooaja omad
  const latest = await db.fieldSeason.findFirst({ where: { fieldId: upsertedField.id }, orderBy: { year: 'desc' }, select: { num: true, operatorId: true } });
  if (latest && (latest.num !== upsertedField.num || latest.operatorId !== upsertedField.operatorId)) {
    await db.field.update({ where: { id: upsertedField.id }, data: { num: latest.num ?? upsertedField.num, operatorId: latest.operatorId } });
  }
  // Omanik või operaator võis muutuda
  await refreshParcelOwnership(db, upsertedField.id);

  return upsertedField;
}


// Põllu kustutamise kontroll: kanded ja planeeritud tööd (ilma kanneteta) hooaegade kaupa, lukus hooajad
async function fieldDeleteCheck(fieldId: number): Promise<FieldDeleteCheck> {
  const seasons = await prisma.fieldSeason.findMany({
    where: { fieldId },
    select: { year: true, fieldWorks: { select: { _count: { select: { entries: true } } } } },
    orderBy: { year: 'asc' }
  });
  const entries = seasons
    .map((s) => ({ year: s.year, count: s.fieldWorks.reduce((n, w) => n + w._count.entries, 0) }))
    .filter((e) => e.count > 0);
  const plannedWorks = seasons.reduce((n, s) => n + s.fieldWorks.filter((w) => w._count.entries === 0).length, 0);
  // Lukk aasta järgi: vanal kirjel võib hooaja viide puududa
  const locked = await prisma.season.findMany({ where: { isLocked: true, year: { in: seasons.map((s) => s.year) } }, select: { year: true }, orderBy: { year: 'asc' } });
  return { entries, plannedWorks, lockedYears: locked.map((s) => s.year) };
}

// Isiku kasutus: kõik viited, mis kustutamisel tühjendataks (või mis kustutamise keelavad)
const PARTY_USAGE_SELECT = {
  cadastralParcels: true, fieldsAsOperator: true, seasonsAsOperator: true, workEntries: true,
  plannedFieldWorks: true, stockDocuments: true, salesInvoices: true
} as const;
const partyUsageOut = (c: Record<keyof typeof PARTY_USAGE_SELECT, number>): Required<PartyUsage> => ({
  ownedParcelsCount: c.cadastralParcels,
  operatorFieldsCount: c.fieldsAsOperator,
  operatorSeasonsCount: c.seasonsAsOperator,
  workEntriesCount: c.workEntries,
  plannedWorksCount: c.plannedFieldWorks,
  stockDocumentsCount: c.stockDocuments,
  salesInvoicesCount: c.salesInvoices
});

export function handleApiRequest(req: IncomingMessage, res: ServerResponse, options: ApiOptions): Promise<void> {
  // Kirjete looja/muutja (createdBy/updatedBy) täidetakse selle päringu kasutaja järgi
  return runInRequestContext(() => routeApiRequest(req, res, options));
}

async function routeApiRequest(req: IncomingMessage, res: ServerResponse, options: ApiOptions): Promise<void> {
  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  const pathname = url.pathname;
  const method = req.method?.toUpperCase() || 'GET';

  try {
    // Platvormi host ei näe kunagi ettevõtte API-t; ettevõtte host ei näe platvormi API-t
    if (isPlatformHost(req) || (options.platformOnAnyHost && pathname.startsWith('/api/platform/'))) {
      await handlePlatformRequest(req, res, pathname, method, url, options);
      return;
    }
    if (pathname.startsWith('/api/platform/')) return json(res, { error: 'Not found' }, 404);
    if (await handleLandingApi(req, res, pathname, method, options.allowedOrigins)) return;
    if (await handleReleaseNoteUnsubscribe(res, pathname, method, url)) return;
    if (await handleMorningUnsubscribe(req, res, url)) return;
    if (await authGate(req, res, pathname, method, options)) return;
    const sessionUser = sessionUserOf(req);
    setRequestUser(sessionUser ? { username: sessionUser.username, tenantId: sessionUser.tenantId } : null);
    if (sessionUser && (await applyLicenseGate(req, res, pathname, method, sessionUser.tenantId, sessionUser.supportView === true))) return;
    if (await handleAdminUsers(req, res, pathname, method)) return;
    if (await handleSupportGrants(req, res, pathname, method)) return;
    if (await handleApiKeys(req, res, pathname, method)) return;
    if (await handleHelpRead(res, pathname, method)) return;
    if (await handleReleaseNotesApi(req, res, pathname, method, sessionUser)) return;
    if (await handleArticleCategories(req, res, pathname, method)) return;
    if (await handleFieldWorks(req, res, pathname, method, url)) return;
    if (await handleStock(req, res, pathname, method, url)) return;
    if (await handleSalesInvoices(req, res, pathname, method, url)) return;
    if (await handleHarvestLots(req, res, pathname, method, url)) return;
    if (await handleTrips(req, res, pathname, method, url)) return;
    if (await handleWeather(req, res, pathname, method, url)) return;
    if (await handleRestrictions(req, res, pathname, method)) return;
    if (await handlePpp(req, res, pathname, method, url)) return;
    if (await handleMorning(req, res, pathname, method, url)) return;
    if (await handleAttachments(req, res, pathname, method, url)) return;
    if (await handlePriaApi(req, res, pathname, method, url)) return;

    // 1. Health check / status
    if (pathname === '/api/status' && method === 'GET') {
      const [seasonsCount, fieldsCount, fieldSeasonsCount, poisCount, vehiclesCount, cropsCount] =
        await Promise.all([
          prisma.season.count(),
          prisma.field.count(),
          prisma.fieldSeason.count(),
          prisma.pointOfInterest.count(),
          prisma.vehicle.count(),
          prisma.crop.count()
        ]);

      return json(res, {
        status: 'connected',
        database: 'teris_db',
        counts: {
          seasons: seasonsCount,
          fields: fieldsCount,
          fieldSeasons: fieldSeasonsCount,
          pois: poisCount,
          vehicles: vehiclesCount,
          crops: cropsCount
        }
      });
    }

    // 2. Seasons
    if (pathname === '/api/seasons' && method === 'GET') {
      const dbSeasons = await prisma.season.findMany({
        orderBy: { year: 'desc' }
      });
      return json(res, dbSeasons.map(toSeasonDto));
    }

    if (pathname === '/api/seasons' && method === 'POST') {
      const body = await parseBody(req);
      const year = Number(body.year);
      if (!Number.isInteger(year) || year < 1990 || year > 2100) return json(res, { error: 'Vigane hooaja aasta' }, 400);
      const name = typeof body.name === 'string' && body.name.trim() ? body.name.trim() : `Hooaeg ${year}`;
      const notes = typeof body.notes === 'string' && body.notes.trim() ? body.notes : null;
      const isLocked = Boolean(body.isLocked);
      const existing = await prisma.season.findUnique({ where: { tenantId_year: { tenantId: requireTenantId(), year } } });
      // Sulgemise aeg ja sulgeja pannakse serveris (lukustamisel), avamisel need eemaldatakse
      const lockFields = isLocked
        ? existing?.isLocked
          ? {}
          : { closedAt: new Date(), closedBy: sessionUserOf(req)?.username ?? null }
        : { closedAt: null, closedBy: null };
      const saved = await prisma.season.upsert({
        where: { tenantId_year: { tenantId: requireTenantId(), year } },
        update: { name, notes, isLocked, ...lockFields },
        create: { year, name, notes, isLocked, ...lockFields }
      });
      return json(res, toSeasonDto(saved));
    }

    // Uus hooaeg kõigile (või valitud) põldudele: puuduv aasta kirje kopeeritakse põllu viimasest varasemast aastast.
    const copyMatch = pathname.match(/^\/api\/seasons\/(\d{4})\/fields$/);
    if (pathname.startsWith('/api/seasons/') && copyMatch && method === 'POST') {
      const year = Number(copyMatch[1]);
      if (!isSeasonYear(year)) return json(res, { error: 'Vigane hooaja aasta' }, 400);
      const body = await parseBody(req).catch(() => ({}));
      const fieldIds = Array.isArray(body?.fieldIds)
        ? body.fieldIds.map(Number).filter((n: number) => Number.isInteger(n))
        : null;
      const result = await tenantTransaction(async (tx) => {
        const seasonId = (await ensureSeasons([year], tx)).get(year)!;
        const season = await tx.season.findUnique({ where: { id: seasonId }, select: { isLocked: true } });
        if (season?.isLocked) return { locked: true, created: 0 };
        const fields = await tx.field.findMany({
          where: {
            ...(fieldIds ? { id: { in: fieldIds } } : {}),
            fieldSeasons: { none: { year } }
          },
          select: {
            id: true,
            fieldSeasons: {
              where: { year: { lt: year } },
              orderBy: { year: 'desc' },
              take: 1,
              include: { cadastralParcels: { orderBy: { id: 'asc' } } }
            }
          }
        });
        let created = 0;
        for (const f of fields) {
          const src = latestEarlierSeason(f.fieldSeasons, year);
          if (!src) continue;
          const saved = await tx.fieldSeason.create({ data: buildCopiedSeason(src, f.id, year, seasonId) });
          if (src.cadastralParcels.length) {
            await tx.fieldCadastralParcel.createMany({
              data: src.cadastralParcels.map((l) => buildCopiedParcelLink(l, saved.id))
            });
          }
          created++;
        }
        return { locked: false, created };
      }, { timeout: 60000 });
      if (result.locked) return json(res, { error: `Hooaeg ${year} on lukus — seda ei saa muuta` }, 403);
      return json(res, { created: result.created });
    }

    // 3. Master Fields (Fields + FieldSeasons)
    if (pathname === '/api/master-fields' && method === 'GET') {
      const dbFields = await prisma.field.findMany({
        include: {
          fieldSeasons: {
            orderBy: { year: 'desc' },
            include: {
              _count: { select: { fieldWorks: true } },
              operator: { select: { name: true } },
              restrictions: RESTRICTIONS_SELECT.restrictions,
              cadastralParcels: { include: { cadastralParcel: true }, orderBy: { id: 'asc' } }
            }
          },
          operator: true
        },
        orderBy: { id: 'asc' }
      });

      const lotYield = await lotYieldSeasonIds(prisma);
      const entryYield = await entryYieldSeasonIds(prisma);
      const harvestedTonnes = await harvestedTonnesBySeason(prisma);
      const mapped = dbFields.map((f) => ({
        id: f.id,
        num: f.num,
        name: f.name,
        fieldCode: f.fieldCode,
        cadastralCode: f.cadastralCode,
        soilType: f.soilType,
        drainageSystem: f.drainageSystem,
        operatorId: f.operatorId ?? undefined,
        operatorName: f.operator?.name ?? undefined,
        notes: f.notes,
        history: f.fieldSeasons.map((fs) => ({
          fieldSeasonId: fs.id,
          year: fs.year,
          num: fs.num ?? f.num,
          operatorId: fs.operatorId ?? undefined,
          operatorName: fs.operator?.name ?? undefined,
          areaHa: fs.areaHa,
          eligibleAreaHa: fs.eligibleAreaHa,
          areaChangeReason: fs.areaChangeReason,
          crop: fs.crop,
          cropId: fs.cropId,
          undersowing: fs.undersowing,
          priaCropName: fs.priaCropName,
          cropVariety: fs.cropVariety,
          cropColor: fs.cropColor,
          worksCount: fs._count.fieldWorks,
          cadastralParcels: fs.cadastralParcels.map((link) => ({
            cadastralCode: link.cadastralParcel.cadastralCode,
            parcelName: link.cadastralParcel.name ?? undefined,
            ownershipType: link.ownershipType,
            ownerName: link.ownerName ?? '',
            fieldAreaHa: link.fieldAreaHa,
            landTaxEurHa: link.landTaxEurHa ?? undefined,
            landTaxEurYear: link.landTaxEurYear ?? undefined,
            rentFeeEurHa: link.rentFeeEurHa ?? undefined,
            rentFeeEurYear: link.rentFeeEurYear ?? undefined,
            notes: link.notes ?? undefined
          })),
          targetYieldTonsHa: fs.targetYieldTonsHa,
          actualYieldTonsHa: fs.actualYieldTonsHa,
          harvestedTonnes: harvestedTonnes.get(fs.id) ?? null,
          yieldFromLot: lotYield.has(fs.id),
          yieldFromEntries: entryYield.has(fs.id),
          workedAreaHa: fs.workedAreaHa,
          workProgress: fs.workProgress,
          status: fs.status.toLowerCase(),
          seedingDate: fs.seedingDate?.toISOString().split('T')[0] ?? null,
          harvestDate: fs.harvestDate?.toISOString().split('T')[0] ?? null,
          boundaryPointsCount: fs.boundaryPointsCount,
          perimeterM: fs.perimeterM,
          notes: fs.notes,
          restrictions: seasonRestrictionsSummary(fs),
          geometry: fs.geometry
        }))
      }));

      return json(res, mapped);
    }

    if (pathname === '/api/master-fields' && method === 'POST') {
      const body = await parseBody(req);
      if (Array.isArray(body)) return json(res, { error: 'Põldude import on muutunud — laadi leht uuesti' }, 400);

      // Üksik põld: lukus hooaja kirjet ei muudeta; kontroll ja kirjutamine ühes tehingus.
      const years = (Array.isArray(body?.history) ? body.history : []).map((h: any) => Number(h?.year));
      const lockedYear = await tenantTransaction(async (tx) => {
        const locked = years.length
          ? await tx.season.findFirst({ where: { year: { in: years }, isLocked: true }, select: { year: true } })
          : null;
        if (locked) return locked.year;
        await saveMasterFieldItem(body, tx);
        return null;
      });
      if (lockedYear !== null) return json(res, { error: `Hooaeg ${lockedYear} on lukus — seda ei saa muuta` }, 403);
      return json(res, { success: true, count: 1 });
    }

    // PRIA põldude import ühte hooaega: lukukontroll, salvestus ja soovi korral asendamine ühes tehingus
    // (kõik või mitte midagi). Asendamine eemaldab aasta kirje ulatusse jäävatelt põldudelt, mida failis
    // polnud; põld ise ja teised aastad jäävad, töödega hooaja kirjet ei eemaldata (skipped).
    if (pathname === '/api/master-fields/import' && method === 'POST') {
      if (!isAdmin(req)) return json(res, { error: IMPORT_FORBIDDEN }, 403);
      const body = await parseBody(req);
      const year = Number(body?.year);
      const fields: any[] = Array.isArray(body?.fields) ? body.fields : [];
      const operatorId: string | null = body?.operatorId ? String(body.operatorId) : null;
      if (!isSeasonYear(year)) return json(res, { error: 'Vigane aasta' }, 400);
      if (!fields.length) return json(res, { error: 'Imporditavaid põlde pole' }, 400);
      if (fields.some((f) => !Array.isArray(f?.history) || f.history.length !== 1 || Number(f.history[0]?.year) !== year)) {
        return json(res, { error: `Igal põllul peab olema täpselt üks kirje hooaja ${year} kohta` }, 400);
      }
      const result = await tenantTransaction(async (tx) => {
        if (await tx.season.findFirst({ where: { year, isLocked: true }, select: { id: true } })) return null;
        const ids: number[] = [];
        for (const f of fields) ids.push((await saveMasterFieldItem(f, tx)).id);
        if (body.replace !== true) return { ids, replaced: null };
        const seasons = await tx.fieldSeason.findMany({
          where: { year },
          select: { fieldId: true, num: true, operatorId: true, _count: { select: { fieldWorks: true } }, field: { select: { num: true, name: true } } }
        });
        // Ulatus = selle aasta operaator (operaator võib aastati muutuda)
        const replaced = planYearReplacement(
          seasons.map((s) => ({ id: s.fieldId, num: s.num ?? s.field.num, name: s.field.name, operatorId: s.operatorId, history: [{ year, worksCount: s._count.fieldWorks }] })),
          year, operatorId, ids
        );
        // Kaskaad eemaldab ka hooaja katastriüksuste seosed
        await tx.fieldSeason.deleteMany({ where: { year, fieldId: { in: replaced.removed.map((r) => Number(r.fieldId)) } } });
        return { ids, replaced };
      }, { timeout: 120_000 }); // sadu põlde, iga põllu kohta mitu päringut
      if (!result) return json(res, { error: `Hooaeg ${year} on lukus — põlde ei imporditud` }, 403);
      return json(res, { success: true, count: result.ids.length, ...result });
    }

    // Kustutamise eelkontroll: kandeid ja planeeritud töid hooaegade kaupa
    if (pathname.startsWith('/api/master-fields/') && pathname.endsWith('/delete-check') && method === 'GET') {
      const fieldId = Number(pathname.replace('/api/master-fields/', '').replace('/delete-check', ''));
      if (isNaN(fieldId)) return json(res, { error: 'Vigane põllu id' }, 400);
      return json(res, await fieldDeleteCheck(fieldId));
    }

    if (pathname.startsWith('/api/master-fields/') && method === 'DELETE') {
      const idPart = pathname.replace('/api/master-fields/', '');
      const fieldId = Number(idPart);
      if (isNaN(fieldId)) {
        return json(res, { error: 'master-fields delete requires a numeric field id' }, 400);
      }
      if (denyDelete(req, res, await prisma.field.findUnique({ where: { id: fieldId }, select: { createdBy: true } }))) return;
      // Kandega ega lukus hooaja kirjega põldu ei kustutata (kaskaad kustutaks ka kanded ja lõpetatud aastate andmed)
      const blocked = fieldDeleteBlock(await fieldDeleteCheck(fieldId));
      if (blocked) return json(res, { error: blocked }, 409);
      await prisma.field.delete({ where: { id: fieldId } });
      return json(res, { success: true, id: idPart });
    }

    // 4. Points of Interest (POI)
    // Rakenduse kategooria ↔ andmebaasi enum (nimed erinevad; puuduv vaste → OTHER / 'other').
    const POI_CATEGORY_TO_DB: Record<string, string> = {
      dryer: 'DRYER',
      water_point: 'WATER_SOURCE',
      workshop: 'WORKSHOP',
      fuel_station: 'FUEL_STATION',
      warehouse: 'STORAGE',
      other: 'OTHER'
    };
    const POI_CATEGORY_FROM_DB: Record<string, string> = Object.fromEntries(
      Object.entries(POI_CATEGORY_TO_DB).map(([app, db]) => [db, app])
    );

    if (pathname === '/api/poi' && method === 'GET') {
      const dbPois = await prisma.pointOfInterest.findMany({
        orderBy: { name: 'asc' },
        include: { warehouse: { select: { id: true, name: true } } }
      });
      const mapped = dbPois.map((p) => ({
        id: p.id,
        name: p.name,
        category: POI_CATEGORY_FROM_DB[p.category] ?? 'other',
        position: [p.latitude, p.longitude],
        description: p.description ?? undefined,
        capacity: p.capacity ?? undefined,
        contactPerson: p.contactPerson ?? undefined,
        phone: p.phone ?? undefined,
        accessNotes: p.accessNotes ?? undefined,
        radiusM: p.radiusM,
        warehouse: p.warehouse ? { id: p.warehouse.id, name: p.warehouse.name } : undefined
      }));
      return json(res, mapped);
    }

    if (pathname === '/api/poi' && method === 'POST') {
      const body = await parseBody(req);
      const categoryUpper = POI_CATEGORY_TO_DB[body.category] ?? 'OTHER';
      const lat = Array.isArray(body.position) ? body.position[0] : body.latitude;
      const lng = Array.isArray(body.position) ? body.position[1] : body.longitude;

      // Raadius 5–1000 m (täisarv); puudub/vigane → olemasolev jääb, uuel 25
      const rawRadius = Number(body.radiusM);
      const radiusM = body.radiusM != null && Number.isFinite(rawRadius) ? Math.min(1000, Math.max(5, Math.round(rawRadius))) : undefined;

      const saved = await prisma.pointOfInterest.upsert({
        where: { id: body.id || `poi-${Date.now()}` },
        update: {
          name: body.name,
          category: categoryUpper as any,
          latitude: Number(lat),
          longitude: Number(lng),
          description: body.description ?? null,
          capacity: body.capacity ?? null,
          contactPerson: body.contactPerson ?? null,
          phone: body.phone ?? null,
          accessNotes: body.accessNotes ?? null,
          ...(radiusM !== undefined ? { radiusM } : {})
        },
        create: {
          id: body.id || `poi-${Date.now()}`,
          name: body.name,
          category: categoryUpper as any,
          latitude: Number(lat),
          longitude: Number(lng),
          description: body.description ?? null,
          capacity: body.capacity ?? null,
          contactPerson: body.contactPerson ?? null,
          phone: body.phone ?? null,
          accessNotes: body.accessNotes ?? null,
          radiusM: radiusM ?? 25
        }
      });
      return json(res, saved);
    }

    if (pathname.startsWith('/api/poi/') && method === 'DELETE') {
      const id = pathname.replace('/api/poi/', '');
      if (denyDelete(req, res, await prisma.pointOfInterest.findUnique({ where: { id }, select: { createdBy: true } }))) return;
      await prisma.pointOfInterest.delete({ where: { id } });
      return json(res, { success: true, id });
    }

    // 5. Fleet (Vehicles, Implements, Devices)
    if (pathname === '/api/fleet' && method === 'GET') {
      // Ilma telemeetria moodulita: tsdb päringuid pole, seadmeid ei anta, masinate asukoht ja aktiivsus on tühi
      const telemetry = hasModule(licenseOf(req), 'TELEMETRY');
      // ?telemetry=0: kiire register ilma tsdb päringuteta (rakenduse käivitus) — seadmed tulevad
      // ilma reaalajas asukoha/aktiivsuseta (staatus offline), täisandmed laeb klient kaardivaates
      const withLive = telemetry && url.searchParams.get('telemetry') !== '0';
      const finance = canSeeFinance(req);
      const [rawVehicles, rawImplements, rawDevices, activeAssignments, hitches, deviceLinks] = await Promise.all([
        prisma.vehicle.findMany({ include: { _count: { select: { attachments: true } } } }),
        prisma.implement.findMany({ include: { _count: { select: { attachments: true } } } }),
        prisma.telemetryDevice.findMany(),
        prisma.deviceAssignment.findMany({
          where: { endedAt: null }
        }),
        activeHitches(),
        activeDeviceLinks()
      ]);

      const vehicles = rawVehicles.map((v) => ({
        id: v.id,
        name: v.name,
        type: v.type.toLowerCase(),
        category: v.category ?? undefined,
        manufacturer: v.manufacturer ?? undefined,
        model: v.model,
        powerKw: v.powerKw ?? undefined,
        fuelCapacityL: v.fuelCapacityL ?? null,
        year: v.year ?? null,
        attachmentCount: v._count.attachments,
        ...depreciationOut(v),
        ...resourceCostOut(v, finance),
        registrationPlate: v.regNumber ?? undefined,
        serialNumber: v.serialNumber ?? undefined,
        color: v.color,
        assignedDeviceId: deviceLinks.byVehicle.get(v.id),
        assignedImplementId: hitches.byVehicle.get(v.id),
        lastKnownPosition: !telemetry ? null : (v.lastLatitude != null && v.lastLongitude != null)
          ? [v.lastLatitude, v.lastLongitude] as [number, number]
          : undefined,
        lastActiveAt: !telemetry ? null : v.lastActiveAt ? v.lastActiveAt.toISOString() : undefined,
        notes: (v as any).notes ?? undefined
      }));

      const implementsList = rawImplements.map((i) => ({
        id: i.id,
        name: i.name,
        type: i.type.toLowerCase(),
        category: i.category ?? undefined,
        ...depreciationOut(i),
        ...resourceCostOut({ serviceArticleId: i.serviceArticleId, hourlyRate: i.hourlyRate }, finance),
        model: i.model ?? '',
        manufacturer: i.manufacturer ?? '',
        registrationPlate: i.regNumber ?? undefined,
        serialNumber: i.serialNumber ?? undefined,
        workingWidthM: i.workingWidthM,
        year: i.year ?? undefined,
        attachmentCount: i._count.attachments,
        assignedDeviceId: deviceLinks.byImplement.get(i.id),
        assignedVehicleId: hitches.byImplement.get(i.id),
        notes: i.notes ?? undefined
      }));

      const cellularImeis = rawDevices
        .filter((d) => d.connectivityType === 'CELLULAR' && d.imei)
        .map((d) => d.imei as string);
      const eyeMacs = rawDevices
        .filter((d) => d.connectivityType === 'EYE_SENSOR' && d.macAddress)
        .map((d) => d.macAddress as string);

      const [cellularTelemetry, eyeTelemetry] = await Promise.all([
        withLive ? fetchCellularTelemetry(cellularImeis) : new Map<string, any>(),
        withLive ? fetchEyeTelemetry(eyeMacs) : new Map<string, any>()
      ]);

      const now = Date.now();

      const devices = (telemetry ? rawDevices : []).map((d) => {
        const assignment = activeAssignments.find((a) => a.deviceId === d.id);
        const isEye = d.connectivityType === 'EYE_SENSOR';
        const live = isEye
          ? (d.macAddress ? eyeTelemetry.get(d.macAddress.toUpperCase()) : undefined)
          : (d.imei ? cellularTelemetry.get(d.imei) : undefined);

        // Kontrolli, kas viimane mõõtmine tsdb-s toimus enne seadme praegusele masinale paigaldamist.
        // Kui jah, kuulus see eelmisele tehnikale ja praeguse masina jaoks pole uusi andmeid veel tulnud.
        const isBeforeAssignment = Boolean(
          assignment && live?.lastUpdate && (new Date(live.lastUpdate) < assignment.startedAt)
        );

        const effectiveLive = isBeforeAssignment ? null : live;
        const lastUpdate = effectiveLive?.lastUpdate ?? null;
        const isStale = !lastUpdate || (now - new Date(lastUpdate).getTime() > TELEMETRY_STALE_MS);

        let status: string;
        if (!effectiveLive || isStale) {
          status = 'offline';
        } else if (isEye) {
          status = 'idling';
        } else {
          const speed = Number(effectiveLive.speed ?? effectiveLive.speed_avl_kmh ?? 0);
          status = speed > 1 ? 'moving' : (effectiveLive.ignition ? 'idling' : 'stopped');
        }

        const base = {
          id: d.id,
          connectivityType: d.connectivityType.toLowerCase(),
          imei: d.imei ?? undefined,
          macAddress: d.macAddress ?? undefined,
          model: d.model,
          simNumber: d.simNumber ?? '',
          firmwareVersion: d.firmware ?? undefined,
          acquisitionDate: dateOnlyOut(d.acquisitionDate),
          assignedVehicleId: deviceLinks.byDevice.get(d.id)?.vehicleId,
          assignedImplementId: deviceLinks.byDevice.get(d.id)?.implementId,
          status,
          notes: (d as any).notes ?? undefined,
          reportsWhenParked: d.reportsWhenParked,
          lastUpdate: lastUpdate ?? '',
          // Viimane seadmelt saadud pakett (ka enne praegust paigaldust)
          lastReceivedAt: live?.lastUpdate ? new Date(live.lastUpdate).toISOString() : null
        };

        if (isEye) {
          return {
            ...base,
            // vahendav GPS-seade saadab anduri aku kohta kas pinge või protsendi; puuduvat näitu nulliks ei tehta
            batteryVoltage: effectiveLive?.eye_battery_v != null ? Number(effectiveLive.eye_battery_v) : undefined,
            batteryPercent: effectiveLive?.eye_battery_percent != null ? Number(effectiveLive.eye_battery_percent) : undefined,
            eyeTemperatureC: effectiveLive?.eye_temperature_c != null ? Number(effectiveLive.eye_temperature_c) : undefined,
            eyeHumidityPercent: effectiveLive?.eye_humidity_percent != null ? Number(effectiveLive.eye_humidity_percent) : undefined,
            eyeMagnetClosed: typeof effectiveLive?.eye_magnet_closed === 'boolean' ? effectiveLive.eye_magnet_closed : undefined,
            ignition: false,
            hydraulicActive: false,
            satelliteCount: 0,
            hdop: 9.9,
            position: undefined,
            heading: 0,
            speedKmH: 0
          };
        }

        return {
          ...base,
          batteryVoltage: effectiveLive?.external_voltage_v != null ? Number(effectiveLive.external_voltage_v) : undefined,
          // kõik seadmed kütust ja pöördeid ei saada: puuduvat näitu nulliks ei tehta; vananenud pöörded ei kirjelda praegust seisu
          fuelLevelPct: effectiveLive?.fuel_level_percent != null ? Number(effectiveLive.fuel_level_percent) : undefined,
          engineRpm: !isStale && effectiveLive?.engine_rpm != null ? Number(effectiveLive.engine_rpm) : undefined,
          // hydraulicActive: telemetry_tsdb ei anna selle jaoks (io_194) teadaolevat tähendust
          ignition: Boolean(effectiveLive?.ignition),
          hydraulicActive: false,
          satelliteCount: Number(effectiveLive?.satellites ?? 0),
          hdop: Number(effectiveLive?.gnss_hdop ?? 9.9),
          altitude: effectiveLive?.altitude != null ? Number(effectiveLive.altitude) : undefined,
          position: (effectiveLive?.latitude != null && effectiveLive?.longitude != null)
            ? [Number(effectiveLive.latitude), Number(effectiveLive.longitude)] as [number, number]
            : undefined,
          heading: Number(effectiveLive?.angle ?? 0),
          speedKmH: isStale ? 0 : Number(effectiveLive?.speed ?? effectiveLive?.speed_avl_kmh ?? 0)
        };
      });

      return json(res, { vehicles, implements: implementsList, devices });
    }

    async function recordImplementAssignment(implementId: string, vehicleId?: string | null, notes?: string) {
      const now = new Date();
      const currentActive = await prisma.implementAssignment.findFirst({
        where: { implementId, endedAt: null }
      });

      if (vehicleId && currentActive && currentActive.vehicleId === vehicleId) {
        return;
      }

      if (currentActive) {
        await prisma.implementAssignment.update({
          where: { id: currentActive.id },
          data: { endedAt: now }
        });
      }

      if (vehicleId) {
        await prisma.implementAssignment.updateMany({
          where: { vehicleId, endedAt: null },
          data: { endedAt: now }
        });
        await prisma.implementAssignment.create({
          data: {
            vehicleId,
            implementId,
            startedAt: now,
            notes: notes ?? null
          }
        });
      }
    }

    if (pathname === '/api/fleet/vehicles' && method === 'POST') {
      const v = await parseBody(req);
      const cost = await resourceCostIn(v, 'MACHINE', true, canSeeFinance(req));
      if ('error' in cost) return json(res, { error: cost.error }, 400);
      const vData: any = {
        name: v.name,
        type: (v.type || 'tractor').toUpperCase() as any,
        category: cleanText(v.category),
        manufacturer: cleanText(v.manufacturer),
        model: typeof v.model === 'string' ? v.model.trim() : '',
        powerKw: toPositiveNumber(v.powerKw),
        fuelCapacityL: toPositiveNumber(v.fuelCapacityL),
        year: validYear(v.year),
        ...depreciationIn(v),
        regNumber: v.registrationPlate || v.regNumber || null,
        serialNumber: cleanText(v.serialNumber),
        color: v.color || DEFAULT_VEHICLE_COLOR,
        notes: v.notes ?? null,
        ...cost.data
      };

      const saved = await prisma.vehicle.upsert({
        where: { id: v.id || `veh-${Date.now()}` },
        update: vData,
        create: {
          id: v.id || `veh-${Date.now()}`,
          ...vData
        }
      });

      // Haakimine ei käi masina vormi kaudu: see on ainult haakimise registris
      const { hourlyRate: _rate, ...savedRest } = saved;
      return json(res, { ...savedRest, ...resourceCostOut(saved, canSeeFinance(req)) });
    }

    if (pathname.startsWith('/api/fleet/vehicles/') && method === 'DELETE') {
      const id = pathname.replace('/api/fleet/vehicles/', '');
      if (denyDelete(req, res, await prisma.vehicle.findUnique({ where: { id }, select: { createdBy: true } }))) return;
      await prisma.vehicle.delete({ where: { id } });
      return json(res, { success: true, id });
    }

    if (pathname === '/api/fleet/implements' && method === 'POST') {
      const i = await parseBody(req);
      const cost = await resourceCostIn(i, 'IMPLEMENT', false, canSeeFinance(req));
      if ('error' in cost) return json(res, { error: cost.error }, 400);
      const iData: any = {
        name: i.name,
        category: cleanText(i.category),
        ...depreciationIn(i),
        workingWidthM: toPositiveNumber(i.workingWidthM) ?? null,
        manufacturer: i.manufacturer || null,
        model: i.model || null,
        regNumber: cleanText(i.registrationPlate),
        serialNumber: cleanText(i.serialNumber),
        year: validYear(i.year),
        notes: i.notes ?? null,
        ...cost.data
      };

      const saved = await prisma.implement.upsert({
        where: { id: i.id || `imp-${Date.now()}` },
        update: iData,
        create: {
          id: i.id || `imp-${Date.now()}`,
          // Tüüpi vormis enam pole (asendab vabatekstiline liik); veerg on kohustuslik
          type: 'OTHER',
          ...iData
        }
      });

      // Haakimine ei käi haakeriista vormi kaudu: see on ainult haakimise registris
      const { hourlyRate: _rate, ...savedRest } = saved;
      return json(res, { ...savedRest, ...resourceCostOut(saved, canSeeFinance(req)) });
    }

    if (pathname.startsWith('/api/fleet/implements/') && method === 'DELETE') {
      const id = pathname.replace('/api/fleet/implements/', '');
      if (denyDelete(req, res, await prisma.implement.findUnique({ where: { id }, select: { createdBy: true } }))) return;
      await prisma.implement.delete({ where: { id } });
      return json(res, { success: true, id });
    }

    if (pathname === '/api/fleet/devices' && method === 'POST') {
      const d = await parseBody(req);
      const connectivityType = (d.connectivityType || 'cellular').toUpperCase();
      // Tunnus kontrollitakse ja normaliseeritakse; teise tüübi tunnus jääb tühjaks
      let imei: string | null = null;
      let macAddress: string | null = null;
      if (connectivityType === 'EYE_SENSOR') {
        macAddress = normalizeMac(d.macAddress);
        if (!macAddress) return json(res, { error: MAC_ERROR }, 400);
      } else {
        imei = validateImei(d.imei);
        if (!imei) return json(res, { error: IMEI_ERROR }, 400);
      }
      const dData: any = {
        connectivityType: connectivityType as any,
        imei,
        macAddress,
        model: d.model,
        simNumber: d.simNumber || null,
        firmware: d.firmwareVersion || null,
        acquisitionDate: dateOnlyIn(d.acquisitionDate),
        status: (d.status || 'offline').toUpperCase() as any,
        notes: d.notes ?? null,
        reportsWhenParked: d.reportsWhenParked === true
      };
      const deviceId = d.id || `tel-${Date.now()}`;

      let saved;
      try {
        saved = await tenantTransaction(async (tx) => {
          const before = await tx.telemetryDevice.findUnique({ where: { id: deviceId }, select: { imei: true, macAddress: true, reportsWhenParked: true } });
          const row = await tx.telemetryDevice.upsert({
            where: { id: deviceId },
            update: dData,
            create: { id: deviceId, ...dData }
          });
          // Märke muutus muudab sõitude vahede toite/vaikimise kontrolli: järgmine import arvutab seadme sõidud ja vahed uuesti
          if (before && before.reportsWhenParked !== row.reportsWhenParked) {
            await tx.tripImportState.updateMany({ where: { deviceId: row.id }, data: { finalizedUntil: null } });
          }
          await syncOwnership(tx, before, row);
          return row;
        });
      } catch (e: any) {
        // Globaalne unikaalsus: teise ettevõtte seade on RLS-i tõttu nähtamatu, kuid indeks tabab; omanikku ei avaldata.
        // meta.target on selle draiveriga tühi, seega eristada imei/mac/id konflikti ei saa — kõik annavad sama vastuse.
        if (e?.code === 'P2002') {
          return json(res, { error: 'Seade on juba registreeritud — võtke ühendust kasutajatoega' }, 409);
        }
        throw e;
      }

      // Paigaldamine ei käi seadme vormi kaudu: see on ainult seadmete seoste registris
      return json(res, saved);
    }

    if (pathname.startsWith('/api/fleet/devices/') && method === 'DELETE') {
      const id = pathname.replace('/api/fleet/devices/', '');
      if (denyDelete(req, res, await prisma.telemetryDevice.findUnique({ where: { id }, select: { createdBy: true } }))) return;
      await tenantTransaction(async (tx) => {
        const before = await tx.telemetryDevice.findUnique({ where: { id }, select: { imei: true, macAddress: true } });
        await tx.telemetryDevice.delete({ where: { id } });
        await syncOwnership(tx, before, null);
      });
      return json(res, { success: true, id });
    }

    // Kaardi „Haagi“/„Vaheta“/lahtihaakimine: kirje tehakse haakimise registrisse
    if (pathname === '/api/fleet/implements/assign' && method === 'POST') {
      const { implementId, vehicleId, notes } = await parseBody(req);
      await recordImplementAssignment(implementId, vehicleId, notes);
      return json(res, { success: true });
    }

    if (pathname === '/api/fleet/implement-assignments' && method === 'GET') {
      const vehicleId = url.searchParams.get('vehicleId');
      const implementId = url.searchParams.get('implementId');

      const where: any = {};
      if (vehicleId) where.vehicleId = vehicleId;
      if (implementId) where.implementId = implementId;

      const assignments = await prisma.implementAssignment.findMany({
        where,
        include: {
          vehicle: { select: { id: true, name: true, type: true } },
          implement: { select: { id: true, name: true, category: true } }
        },
        orderBy: { startedAt: 'desc' },
        take: 200
      });

      const formatted = assignments.map((a) => ({
        id: a.id,
        vehicleId: a.vehicleId,
        implementId: a.implementId,
        vehicleName: a.vehicle?.name,
        vehicleType: a.vehicle?.type?.toLowerCase(),
        implementName: a.implement?.name,
        implementCategory: a.implement?.category ?? undefined,
        startedAt: a.startedAt.toISOString(),
        endedAt: a.endedAt ? a.endedAt.toISOString() : undefined,
        notes: a.notes ?? undefined,
        createdAt: a.createdAt.toISOString()
      }));

      return json(res, formatted);
    }

    if (pathname === '/api/fleet/implement-assignments' && method === 'POST') {
      const body = await parseBody(req);
      const { vehicleId, implementId, startedAt, endedAt, notes } = body;
      if (!vehicleId || !implementId) {
        return json(res, { error: 'vehicleId ja implementId on kohustuslikud' }, 400);
      }
      const created = await prisma.implementAssignment.create({
        data: {
          vehicleId,
          implementId,
          startedAt: startedAt ? new Date(startedAt) : new Date(),
          endedAt: endedAt ? new Date(endedAt) : null,
          notes: notes ?? null
        },
        include: {
          vehicle: { select: { id: true, name: true, type: true } },
          implement: { select: { id: true, name: true, category: true } }
        }
      });
      return json(res, {
        id: created.id,
        vehicleId: created.vehicleId,
        implementId: created.implementId,
        vehicleName: created.vehicle?.name,
        vehicleType: created.vehicle?.type?.toLowerCase(),
        implementName: created.implement?.name,
        implementCategory: created.implement?.category ?? undefined,
        startedAt: created.startedAt.toISOString(),
        endedAt: created.endedAt ? created.endedAt.toISOString() : undefined,
        notes: created.notes ?? undefined,
        createdAt: created.createdAt.toISOString()
      });
    }

    if (pathname.startsWith('/api/fleet/implement-assignments/') && (method === 'PUT' || method === 'PATCH')) {
      const id = pathname.replace('/api/fleet/implement-assignments/', '');
      const body = await parseBody(req);
      const { vehicleId, implementId, startedAt, endedAt, notes } = body;

      const updateData: any = {};
      if (vehicleId !== undefined) updateData.vehicleId = vehicleId;
      if (implementId !== undefined) updateData.implementId = implementId;
      if (startedAt !== undefined) updateData.startedAt = startedAt ? new Date(startedAt) : undefined;
      if (endedAt !== undefined) {
        updateData.endedAt = endedAt ? new Date(endedAt) : null;
      }
      if (notes !== undefined) updateData.notes = notes ?? null;

      const updated = await prisma.implementAssignment.update({
        where: { id },
        data: updateData,
        include: {
          vehicle: { select: { id: true, name: true, type: true } },
          implement: { select: { id: true, name: true, category: true } }
        }
      });

      return json(res, {
        id: updated.id,
        vehicleId: updated.vehicleId,
        implementId: updated.implementId,
        vehicleName: updated.vehicle?.name,
        vehicleType: updated.vehicle?.type?.toLowerCase(),
        implementName: updated.implement?.name,
        implementCategory: updated.implement?.category ?? undefined,
        startedAt: updated.startedAt.toISOString(),
        endedAt: updated.endedAt ? updated.endedAt.toISOString() : undefined,
        notes: updated.notes ?? undefined,
        createdAt: updated.createdAt.toISOString()
      });
    }

    if (pathname.startsWith('/api/fleet/implement-assignments/') && method === 'DELETE') {
      const id = pathname.replace('/api/fleet/implement-assignments/', '');
      const existing = await prisma.implementAssignment.findUnique({ where: { id } });
      if (denyDelete(req, res, existing)) return;
      await prisma.implementAssignment.delete({ where: { id } });
      return json(res, { success: true, id });
    }

    // Telemeetriaseadmete seoste register
    if (pathname === '/api/fleet/device-assignments' && method === 'GET') {
      const rows = await prisma.deviceAssignment.findMany({
        include: DEVICE_ASSIGNMENT_INCLUDE,
        orderBy: { startedAt: 'desc' },
        take: 500
      });
      return json(res, rows.map(formatDeviceAssignment));
    }

    if (pathname === '/api/fleet/device-assignments' && method === 'POST') {
      const { data, error } = parseDeviceAssignmentBody(await parseBody(req));
      if (error) return json(res, { error }, 400);
      const created = await prisma.deviceAssignment.create({ data, include: DEVICE_ASSIGNMENT_INCLUDE });
      return json(res, formatDeviceAssignment(created));
    }

    if (pathname.startsWith('/api/fleet/device-assignments/') && (method === 'PUT' || method === 'PATCH')) {
      const id = pathname.replace('/api/fleet/device-assignments/', '');
      const { data, error } = parseDeviceAssignmentBody(await parseBody(req));
      if (error) return json(res, { error }, 400);
      const updated = await prisma.deviceAssignment.update({ where: { id }, data, include: DEVICE_ASSIGNMENT_INCLUDE });
      return json(res, formatDeviceAssignment(updated));
    }

    if (pathname.startsWith('/api/fleet/device-assignments/') && method === 'DELETE') {
      const id = pathname.replace('/api/fleet/device-assignments/', '');
      const existing = await prisma.deviceAssignment.findUnique({ where: { id } });
      if (denyDelete(req, res, existing)) return;
      await prisma.deviceAssignment.delete({ where: { id } });
      return json(res, { success: true, id });
    }

    // Kaardi „Vaheta“ / seadmekaardi paigalduse valik: kirje tehakse seadmete seoste registrisse.
    // Seade on korraga seotud ühe masina VÕI haakeriistaga.
    if (pathname === '/api/fleet/devices/assign' && method === 'POST') {
      const { deviceId, vehicleId, implementId } = await parseBody(req);

      const device = await prisma.telemetryDevice.findUnique({
        where: { id: deviceId }
      });

      // Find current open assignment
      const activeAssignment = await prisma.deviceAssignment.findFirst({
        where: { deviceId, endedAt: null }
      });

      // Sama sidumine on juba aktiivne (nt masina vormi salvestamine seadet muutmata):
      // ajalugu ei poolitata uueks kirjeks.
      const sameTarget = activeAssignment && (
        (vehicleId && activeAssignment.vehicleId === vehicleId && !activeAssignment.implementId) ||
        (!vehicleId && implementId && activeAssignment.implementId === implementId && !activeAssignment.vehicleId)
      );
      if (sameTarget) return json(res, { success: true });

      let lastLat: number | null = null;
      let lastLng: number | null = null;

      if (device?.imei) {
        const liveMap = await fetchCellularTelemetry([device.imei]);
        const live = liveMap.get(device.imei);
        if (typeof live?.latitude === 'number' && typeof live?.longitude === 'number') {
          lastLat = live.latitude;
          lastLng = live.longitude;
        }
      }

      const now = new Date();

      if (activeAssignment) {
        await prisma.deviceAssignment.update({
          where: { id: activeAssignment.id },
          data: {
            endedAt: now,
            lastLatitude: lastLat ?? activeAssignment.lastLatitude,
            lastLongitude: lastLng ?? activeAssignment.lastLongitude
          }
        });
        if (activeAssignment.vehicleId && (lastLat !== null || activeAssignment.lastLatitude !== null)) {
          await prisma.vehicle.update({
            where: { id: activeAssignment.vehicleId },
            data: {
              lastLatitude: lastLat ?? activeAssignment.lastLatitude,
              lastLongitude: lastLng ?? activeAssignment.lastLongitude,
              lastActiveAt: now
            }
          });
        }
      }

      // Sihtmasinal/-haakeriistal saab korraga olla üks seade: lõpeta selle teise seadme seos
      if (vehicleId || implementId) {
        await prisma.deviceAssignment.updateMany({
          where: vehicleId ? { vehicleId, endedAt: null } : { implementId, endedAt: null },
          data: { endedAt: now }
        });
      }

      if (vehicleId) {
        await prisma.deviceAssignment.create({
          data: {
            deviceId,
            vehicleId,
            startedAt: now
          }
        });
      } else if (implementId) {
        await prisma.deviceAssignment.create({
          data: {
            deviceId,
            implementId,
            startedAt: now
          }
        });
      }
      return json(res, { success: true });
    }

    // 5a. Sajuradar (Keskkonnaagentuuri radarite koondpilt KAIA avaandmetest)
    if (pathname === '/api/weather/radar' && method === 'GET') {
      const frames = await getRecentRadarFrames();
      if (!frames.length) return json(res, { error: 'Radari andmed pole hetkel saadaval' }, 503);
      return json(res, {
        bounds: frames[frames.length - 1].bounds,
        frames: frames.map((f) => ({
          time: f.time,
          imageUrl: `/api/weather/radar.png?t=${encodeURIComponent(f.time)}`
        }))
      });
    }

    if (pathname === '/api/weather/radar.png' && method === 'GET') {
      const time = url.searchParams.get('t');
      const frame = time ? getCachedRadarFrame(time) : (await getRecentRadarFrames()).at(-1) ?? null;
      if (!frame) return json(res, { error: 'Radari kaader pole enam saadaval' }, 404);
      res.writeHead(200, {
        'Content-Type': 'image/png',
        'Content-Length': frame.png.length,
        // Ajatempliga kaader ei muutu kunagi
        'Cache-Control': time ? 'private, max-age=3600, immutable' : 'private, max-age=300'
      });
      res.end(frame.png);
      return;
    }

    // 5a2. Satelliidipildid: Satiladu (Maa- ja Ruumiamet) Sentinel-2 päevapiltide kuupäevad
    if (pathname === '/api/satellite/dates' && method === 'GET') {
      const query: SatiladuQuery = { from: url.searchParams.get('from') ?? '', to: url.searchParams.get('to') ?? '' };
      const invalid = validateSatiladuQuery(query);
      if (invalid) return json(res, { error: invalid }, 400);
      try {
        return json(res, { dates: await getSatiladuDates(query) });
      } catch (err) {
        console.error('Satiladu päring ebaõnnestus:', err);
        return json(res, { error: 'Satiladu kuupäevade loend pole hetkel saadaval' }, 502);
      }
    }

    // 5a3. Pilvisus põldude kohal perioodi päevadel (oma pilvekontroll, vt satelliteClouds.ts)
    if (pathname === '/api/satellite/cloud-check' && method === 'POST') {
      const body = await parseBody(req, 4 * 1024 * 1024);
      const query: SatiladuQuery = { from: String(body?.from ?? ''), to: String(body?.to ?? '') };
      const invalid = validateSatiladuQuery(query) ?? validateCloudCheckPolygons(body?.polygons);
      if (invalid) return json(res, { error: invalid }, 400);
      try {
        return json(res, await checkFieldClouds(query.from, query.to, body.polygons));
      } catch (err) {
        console.error('Pilvekontroll ebaõnnestus:', err);
        return json(res, { error: 'Pilvisuse kontroll pole hetkel võimalik' }, 502);
      }
    }

    // 5b. Telemetry history (real GPS track for a single cellular device or vehicle, from telemetry_tsdb)
    if (pathname === '/api/telemetry/history' && method === 'GET') {
      let imei = url.searchParams.get('imei');
      const vehicleId = url.searchParams.get('vehicleId');
      const hours = Number(url.searchParams.get('hours')) || 6;
      const fromParam = url.searchParams.get('from');
      const toParam = url.searchParams.get('to');

      const now = new Date();
      let start: Date;
      let end: Date;

      if (fromParam) {
        start = new Date(fromParam);
        end = toParam ? new Date(toParam) : new Date(start.getTime() + Math.max(1, hours) * 3600 * 1000);
      } else {
        end = toParam ? new Date(toParam) : now;
        start = new Date(end.getTime() - Math.max(1, hours) * 3600 * 1000);
      }

      let targetDevice: any = null;

      if (vehicleId) {
        // Otsi seadme seoseid antud masinale
        const assignments = await prisma.deviceAssignment.findMany({
          where: { vehicleId },
          orderBy: { startedAt: 'desc' },
          include: { device: true }
        });

        // Otsi seos, mis kattub päritud aknaga [start, end]
        const matching = assignments.find((a) => {
          const aStart = a.startedAt.getTime();
          const aEnd = a.endedAt ? a.endedAt.getTime() : Infinity;
          return aStart <= end.getTime() && aEnd >= start.getTime();
        });

        if (matching) {
          imei = matching.device?.imei ?? imei;
          targetDevice = matching.device ?? null;
          // Piira aken selle masinaga seotuse perioodiga, et teise masina sõidud ei lekiks
          if (matching.startedAt > start) start = matching.startedAt;
          if (matching.endedAt && matching.endedAt < end) end = matching.endedAt;
        } else if (assignments.length > 0 && !fromParam) {
          // Kui päriti jooksvat aega ilma from-ita, aga masinal pole selles aknas aktiivset seadet
          // (kõik seosed lõppesid minevikus), siis selle jooksva akna kohta punkte pole.
          return json(res, { points: [], implement: null });
        }
      }

      if (!imei) return json(res, { error: 'imei or vehicleId with assigned device required' }, 400);

      if (start >= end) {
        return json(res, { points: [], implement: null });
      }

      // Tuleta haakeriist:
      // 1) Kas seade ise on paigaldatud otse haakeriistale?
      let resolvedImplement: any = null;
      if (targetDevice?.implementId) {
        resolvedImplement = await prisma.implement.findUnique({ where: { id: targetDevice.implementId } });
      }

      // 2) Kui ei, otsi masina ja haakeriista ajalooliste seoste tabelist (ImplementAssignment),
      // mis kattub päringu ajavahemikuga [start, end]:
      if (!resolvedImplement && vehicleId) {
        const impAsgn = await prisma.implementAssignment.findFirst({
          where: {
            vehicleId,
            startedAt: { lte: end },
            OR: [{ endedAt: null }, { endedAt: { gte: start } }]
          },
          orderBy: { startedAt: 'desc' },
          include: { implement: true }
        });
        if (impAsgn?.implement) {
          resolvedImplement = impAsgn.implement;
        }
      }

      const queryHours = fromParam
        ? Math.max(1, Math.ceil((end.getTime() - start.getTime()) / (3600 * 1000)))
        : hours;
      const rows = await fetchDeviceHistory(imei, queryHours, start.toISOString(), end.toISOString());
      const points = rows
        .filter((r) => r.fields.latitude != null && r.fields.longitude != null)
        .map((r) => ({
          timestamp: r.time.toISOString(),
          lat: r.fields.latitude,
          lng: r.fields.longitude,
          altitude: r.fields.altitude ?? undefined,
          speedKmH: r.fields.speed ?? r.fields.speed_avl_kmh ?? 0,
          heading: r.fields.angle ?? 0
        }));

      return json(res, {
        points,
        implement: resolvedImplement
          ? {
              id: resolvedImplement.id,
              name: resolvedImplement.name,
              workingWidthM: resolvedImplement.workingWidthM ?? 0, // 0 = määramata (klient kasutab vaikimisi laiust)
              type: resolvedImplement.type
            }
          : null
      });
    }

    // 6. Related Parties
    if (pathname === '/api/parties' && method === 'GET') {
      const dbParties = await prisma.relatedParty.findMany({
        orderBy: { name: 'asc' },
        include: {
          _count: {
            select: PARTY_USAGE_SELECT
          }
        }
      });

      // Kustutamise kaitse põhineb päris viidetel (FK kasutusel) —
      // frontend kasutab neid loenduid, et otsustada, kas kustutamine
      // on ohutu, ja kui mitte, näidata seoste ülevaadet.
      const finance = canSeeFinance(req);
      const mapped = dbParties.map(({ _count, hourlyRate, ...p }) => ({
        ...p,
        ...resourceCostOut({ serviceArticleId: p.serviceArticleId, hourlyRate }, finance),
        ...partyUsageOut(_count),
        usageCount: partyUsageCount(partyUsageOut(_count))
      }));

      return json(res, mapped);
    }

    if (pathname === '/api/parties' && method === 'POST') {
      const p = await parseBody(req);
      const cost = await resourceCostIn(p, 'LABOR', false, canSeeFinance(req));
      if ('error' in cost) return json(res, { error: cost.error }, 400);
      const previousParty = p.id ? await prisma.relatedParty.findUnique({ where: { id: p.id }, select: { name: true } }) : null;
      const saved = await prisma.relatedParty.upsert({
        where: { id: p.id || `party-${Date.now()}` },
        update: {
          name: p.name,
          type: (p.type || 'PERSON') as any,
          code: p.code ?? null,
          vatNumber: p.vatNumber ?? null,
          roles: p.roles as any,
          phone: p.phone ?? null,
          email: p.email ?? null,
          address: p.address ?? null,
          bankAccount: p.bankAccount ?? null,
          notes: p.notes ?? null,
          ...cost.data
        },
        create: {
          id: p.id || `party-${Date.now()}`,
          name: p.name,
          type: (p.type || 'PERSON') as any,
          code: p.code ?? null,
          vatNumber: p.vatNumber ?? null,
          roles: p.roles as any,
          phone: p.phone ?? null,
          email: p.email ?? null,
          address: p.address ?? null,
          bankAccount: p.bankAccount ?? null,
          notes: p.notes ?? null,
          ...cost.data
        }
      });
      // Nime muutus: maaomaniku nimi katastriseostel kaasa, omandivorm uuesti (omanik vs operaator)
      if (previousParty && previousParty.name !== saved.name) {
        await prisma.fieldCadastralParcel.updateMany({
          where: { ownerName: previousParty.name, fieldSeason: { OR: [{ seasonId: null }, { season: { isLocked: false } }] } },
          data: { ownerName: saved.name }
        });
        await refreshParcelOwnership(prisma as unknown as TxClient);
      }
      const { hourlyRate, ...rest } = saved;
      return json(res, { ...rest, ...resourceCostOut({ serviceArticleId: saved.serviceArticleId, hourlyRate }, canSeeFinance(req)) });
    }

    if (pathname.startsWith('/api/parties/') && method === 'DELETE') {
      const id = pathname.replace('/api/parties/', '');
      if (denyDelete(req, res, await prisma.relatedParty.findUnique({ where: { id }, select: { createdBy: true } }))) return;
      // Kasutuses isikut ei kustutata: viited kannetel, laokannetel ja põldudel tühjeneksid märkamatult
      const party = await prisma.relatedParty.findUnique({ where: { id }, select: { name: true, _count: { select: PARTY_USAGE_SELECT } } });
      const blocked = party && partyDeleteBlock(party.name, partyUsageOut(party._count));
      if (blocked) return json(res, { error: blocked }, 409);
      await prisma.relatedParty.delete({ where: { id } });
      return json(res, { success: true, id });
    }

    // 7. Crops
    if (pathname === '/api/crops' && method === 'GET') {
      const dbCrops = await prisma.crop.findMany({
        include: { varieties: { include: VARIETY_PRIA_INCLUDE } },
        orderBy: { name: 'asc' }
      });
      return json(res, dbCrops.map(cropWithVarietyRegistry));
    }

    // Saagipartii vilja muutmise eelvaade: millised lahtised partiid liidetakse
    if (pathname === '/api/crops/grain-preview' && method === 'POST') {
      const b = await parseBody(req);
      if (!canSeeFinance(req)) return json(res, { error: 'Saagipartii vilja muutmine nõuab finantsõigust' }, 403);
      if (typeof b?.cropId !== 'string') return json(res, { error: 'Kultuur puudub' }, 400);
      return json(res, await tenantTransaction((tx) => previewGrainMerge(tx, b.cropId, optText(b.harvestGrain) ?? null)));
    }

    if (pathname === '/api/crops' && method === 'POST') {
      const crop = await parseBody(req);
      // Sordiregistri viited peavad olema olemas (enne salvestamist, et pooleli jäänud kultuuri ei tekiks)
      const wantedVarietyIds: string[] = Array.isArray(crop.varieties)
        ? crop.varieties.map((v: any) => (typeof v?.priaVarietyId === 'string' ? v.priaVarietyId : '')).filter(Boolean)
        : [];
      if (wantedVarietyIds.length) {
        const known = new Set((await prisma.priaVariety.findMany({ where: { id: { in: wantedVarietyIds } }, select: { id: true } })).map((r) => r.id));
        if (wantedVarietyIds.some((id) => !known.has(id))) return json(res, { error: 'Sordiregistri kirjet ei leitud: värskenda registrit ja proovi uuesti' }, 400);
      }
      const previous = crop.id ? await prisma.crop.findUnique({ where: { id: crop.id }, include: { varieties: true } }) : null;
      // Saagipartii vili: olemasoleval kultuuril salvestab selle applyGrainMerge (liidab partiid), enne kinnitus
      // Väli puudub kehas (nt teine vorm) → vili jääb samaks
      const harvestGrain = 'harvestGrain' in crop ? optText(crop.harvestGrain) ?? null : previous?.harvestGrain ?? null;
      const grainChanged = !!previous && harvestGrain !== (previous.harvestGrain ?? null);
      if (grainChanged) {
        if (!canSeeFinance(req)) return json(res, { error: 'Saagipartii vilja muutmine nõuab finantsõigust' }, 403);
        const preview = await tenantTransaction((tx) => previewGrainMerge(tx, previous.id, harvestGrain));
        if (preview.merges.length && crop.confirmGrainMerge !== true) return json(res, { error: 'Kinnita saagipartiide liitmine', grainMerge: preview }, 409);
      }
      const saved = await prisma.crop.upsert({
        where: { id: crop.id || `crop-${Date.now()}` },
        update: {
          name: crop.name,
          scientificName: crop.scientificName ?? null,
          group: (crop.group || 'CEREAL') as any,
          color: crop.color || DEFAULT_CROP_COLOR,
          icon: crop.icon ?? null,
          priaCode: crop.priaCode ?? null,
          defaultSeedRateKgHa: crop.defaultSeedRateKgHa ? Number(crop.defaultSeedRateKgHa) : null,
          defaultYieldTonsHa: crop.defaultYieldTonsHa ? Number(crop.defaultYieldTonsHa) : null,
          description: crop.description ?? null,
          isWinterCrop: crop.isWinterCrop === true,
          gddBaseC: Number.isFinite(Number(crop.gddBaseC)) ? Number(crop.gddBaseC) : 5,
          ...cropPriaFields(crop)
        },
        create: {
          id: crop.id || `crop-${Date.now()}`,
          name: crop.name,
          scientificName: crop.scientificName ?? null,
          group: (crop.group || 'CEREAL') as any,
          color: crop.color || DEFAULT_CROP_COLOR,
          icon: crop.icon ?? null,
          priaCode: crop.priaCode ?? null,
          defaultSeedRateKgHa: crop.defaultSeedRateKgHa ? Number(crop.defaultSeedRateKgHa) : null,
          defaultYieldTonsHa: crop.defaultYieldTonsHa ? Number(crop.defaultYieldTonsHa) : null,
          description: crop.description ?? null,
          isWinterCrop: crop.isWinterCrop === true,
          gddBaseC: Number.isFinite(Number(crop.gddBaseC)) ? Number(crop.gddBaseC) : 5,
          harvestGrain,
          ...cropPriaFields(crop)
        }
      });
      if (grainChanged) await tenantTransaction((tx) => applyGrainMerge(tx, saved.id, harvestGrain));
      // Põllukirjetes on kultuuri värv koopiana: värvi muutmisel uuendame selle kultuuri kirjed.
      if (previous && previous.color !== saved.color) {
        await prisma.fieldSeason.updateMany({
          where: { OR: [{ cropId: saved.id }, { cropId: null, cropColor: previous.color, crop: { contains: previous.name, mode: 'insensitive' } }] },
          data: { cropColor: saved.color }
        });
      }
      // Sordid tulevad kultuuriga koos täisnimekirjana: puuduvad kustutatakse (viited sordile → NULL), ülejäänud upsert.
      if (Array.isArray(crop.varieties)) {
        const varieties = crop.varieties.filter((v: any) => v?.id && v?.name?.trim());
        await prisma.cropVariety.deleteMany({
          where: { cropId: saved.id, id: { notIn: varieties.map((v: any) => v.id) } }
        });
        for (const v of varieties) {
          const data = {
            name: v.name.trim(),
            breeder: v.breeder ?? null,
            maturityDays: v.maturityDays ?? null,
            winterHardiness: v.winterHardiness ?? null,
            recommendedSeedRateKgHa: v.recommendedSeedRateKgHa ? Number(v.recommendedSeedRateKgHa) : null,
            potentialYieldTonsHa: v.potentialYieldTonsHa ? Number(v.potentialYieldTonsHa) : null,
            qualityClass: v.qualityClass ?? null,
            priaName: optText(v.priaName),
            notes: v.notes ?? null,
            isActive: v.isActive !== false,
            // Sordiregistri viide salvestub ainult kui võti on kehas ja kirje olemas
            ...('priaVarietyId' in v ? { priaVarietyId: optText(v.priaVarietyId) } : {})
          };
          await prisma.cropVariety.upsert({
            where: { id: v.id },
            update: data,
            create: { id: v.id, cropId: saved.id, ...data }
          });
        }
      }
      // Uus või ümbernimetatud kultuur muudab hooaegade seost ja kuvatavat nime (PRIA nimi hooajal jääb)
      if (!previous || previous.name !== saved.name) await relinkSeasonCrops(prisma as unknown as TxClient);
      if (previous) await refreshDerivedPriaNames(previous, saved.id);
      const withVarieties = await prisma.crop.findUnique({ where: { id: saved.id }, include: { varieties: { include: VARIETY_PRIA_INCLUDE } } });
      return json(res, withVarieties ? cropWithVarietyRegistry(withVarieties) : saved);
    }

    if (pathname.startsWith('/api/crops/') && method === 'DELETE') {
      const id = pathname.replace('/api/crops/', '');
      if (denyDelete(req, res, await prisma.crop.findUnique({ where: { id }, select: { createdBy: true } }))) return;
      const lotCount = await prisma.harvestLot.count({ where: { cropId: id } });
      if (lotCount > 0) return json(res, { error: `Kultuuril on ${lotCount} saagipartiid — kultuuri ei saa kustutada` }, 409);
      await prisma.crop.delete({ where: { id } });
      await relinkSeasonCrops(prisma as unknown as TxClient); // seotud hooajad võivad sobida mõne teise kultuuriga
      return json(res, { success: true, id });
    }

    // 8. Soil Samples (mullaproovid)
    if (pathname === '/api/soil-samples' && method === 'GET') {
      const rows = await prisma.soilSample.findMany({ orderBy: { year: 'desc' }, include: { _count: { select: { attachments: true } } } });
      return json(res, rows.map(soilSampleDto));
    }

    if (pathname === '/api/soil-samples/import' && method === 'POST') {
      if (!isAdmin(req)) return json(res, { error: IMPORT_FORBIDDEN }, 403);
      const body = await parseBody(req);
      const list: Record<string, unknown>[] = Array.isArray(body) ? body : [body];
      let upserts;
      try {
        upserts = list.map((s) => ({ s, ...buildSoilSampleUpsert(s) }));
      } catch (e) {
        return json(res, { error: (e as Error).message }, 400);
      }
      await ensureSeasons(list.map((x) => x?.year));
      for (const { create, update } of upserts) {
        await prisma.soilSample.upsert({
          where: { tenantId_sampleNumber: { tenantId: requireTenantId(), sampleNumber: create.sampleNumber } },
          update, create
        });
      }
      return json(res, { success: true, count: upserts.length });
    }

    if (pathname.startsWith('/api/soil-samples/') && method === 'PATCH') {
      const id = Number(pathname.slice('/api/soil-samples/'.length));
      if (!Number.isInteger(id)) return json(res, { error: 'Vigane proovi id' }, 400);
      const parsed = parseSoilSamplePatch(await parseBody(req));
      if ('error' in parsed) return json(res, { error: parsed.error }, 400);
      const exists = await prisma.soilSample.findUnique({ where: { id }, select: { id: true } });
      if (!exists) return json(res, { error: 'Mullaproovi ei leitud' }, 404);
      const row = await prisma.soilSample.update({ where: { id }, data: parsed.data, include: { _count: { select: { attachments: true } } } });
      return json(res, soilSampleDto(row));
    }

    // 9. Põlluraamat (e-PRIA väljavõtte import)
    if (pathname === '/api/field-book/import' && method === 'POST') {
      if (!isAdmin(req)) return json(res, { error: IMPORT_FORBIDDEN }, 403);
      const body = await parseBody(req);
      const operatorId: string | undefined = body?.operatorId;
      let fieldsIn: any[] = Array.isArray(body?.fields) ? body.fields : [];
      if (!operatorId) return json(res, { error: 'operatorId on kohustuslik' }, 400);
      const userId = sessionUserOf(req)?.id ?? null;

      const result = await tenantTransaction(
        async (tx) => {
          let imported = 0, created = 0, complemented = 0, linked = 0, entriesAdded = 0, unknown = 0, movedToNext = 0;
          let types: PriaWorkTypes | null = null; // PRIA töötüübid laaditakse üks kord impordi kohta
          // Puuduvad teostajad lisatakse töötajana samas tehingus: viga tühistab kogu impordi
          let partiesCreated = 0;
          if (body?.createMissingPerformers === true) {
            const resolved = await resolveMissingPerformers(tx, fieldsIn);
            fieldsIn = resolved.fields;
            partiesCreated = resolved.created;
          }
          const warehouseId = await getDefaultWarehouseId(tx); // imporditud kanded seotakse põhilaoga
          const skipped: { fieldCode: string; num: string; season: number; reason: string }[] = [];
          const seasonIds = await ensureSeasons(fieldsIn.map((f) => f?.season), tx);
          // Lukus hooajad impordi aastate järgi (hooajakirje seos võib puududa või viidata teisele aastale)
          const lockedIds = new Set(
            (await tx.season.findMany({ where: { id: { in: [...seasonIds.values()] }, isLocked: true }, select: { id: true } })).map((s) => s.id)
          );

          for (const f of fieldsIn) {
            // Sama massiivi selle aasta hooaeg, mille number (kirjapildist sõltumata) ja operaator klapivad
            const candidates = await tx.fieldSeason.findMany({
              where: { year: Number(f.season), field: { fieldCode: String(f.fieldCode) } },
              include: { season: { select: { isLocked: true } }, field: { select: { num: true, operatorId: true } } }
            });
            const fieldSeason = candidates.find((c) => normalizeFieldNum(c.num ?? c.field.num) === normalizeFieldNum(String(f.num)) && (c.operatorId ?? c.field.operatorId) === operatorId) ?? null;
            if (!fieldSeason) { skipped.push({ fieldCode: f.fieldCode, num: f.num, season: f.season, reason: 'põldu ei leitud' }); continue; }
            if (lockedIds.has(seasonIds.get(Number(f.season))!) || fieldSeason.season?.isLocked) { skipped.push({ fieldCode: f.fieldCode, num: f.num, season: f.season, reason: 'hooaeg on lukus' }); continue; }
            const seasonId = seasonIds.get(Number(f.season));
            if (seasonId && fieldSeason.seasonId !== seasonId) {
              await tx.fieldSeason.update({ where: { id: fieldSeason.id }, data: { seasonId } });
            }

            types ??= await ensurePriaWorkTypes(tx);
            const ops = Array.isArray(f.operations) ? f.operations : [];
            // PRIA: koristuse järel tehtud sügistööd kuuluvad järgmise aasta põllu hooajale (kui see on olemas ja lukus pole)
            const nextYear = Number(f.season) + 1;
            const nextSeason = await tx.fieldSeason.findUnique({
              where: { fieldId_year: { fieldId: fieldSeason.fieldId, year: nextYear } },
              include: { season: { select: { isLocked: true } } }
            });
            const split = splitPostHarvestOperations(ops, nextSeason?.crop ?? null, Number(f.season));
            let currentOps = split.current;
            if (nextSeason && split.next.length) {
              const nextLocked = !!nextSeason.season?.isLocked
                || !!(await tx.season.findFirst({ where: { year: nextYear, isLocked: true }, select: { id: true } }));
              if (nextLocked) {
                currentOps = ops;
                skipped.push({ fieldCode: f.fieldCode, num: f.num, season: f.season, reason: `${split.next.length} tööd jäid hooajale ${f.season}, sest ${nextYear} on lukus` });
              } else {
                const rn = await importFieldSeasonOperations(tx, nextSeason.id, split.next, { userId, fieldAreaHa: nextSeason.areaHa, types, warehouseId });
                created += rn.created;
                complemented += rn.complemented;
                linked += rn.linked;
                entriesAdded += rn.entriesAdded;
                unknown += rn.unknown;
                movedToNext += split.next.length;
              }
            }
            const r = await importFieldSeasonOperations(tx, fieldSeason.id, currentOps, {
              userId, fieldAreaHa: fieldSeason.areaHa, types, warehouseId
            });
            created += r.created;
            complemented += r.complemented;
            linked += r.linked;
            entriesAdded += r.entriesAdded;
            unknown += r.unknown;

            // Tühi väärtus failis ei kustuta olemasolevat.
            const seasonUpdate: Record<string, unknown> = {};
            if (f.targetYieldTonsHa != null) seasonUpdate.targetYieldTonsHa = Number(f.targetYieldTonsHa);
            // Saagipartiist tulevat saagikust import üle ei kirjuta
            if (f.actualYieldTonsHa != null && !(await lockedYieldSeasonIds(tx, { id: fieldSeason.id })).size) seasonUpdate.actualYieldTonsHa = Number(f.actualYieldTonsHa);
            if (f.seedingDate) seasonUpdate.seedingDate = new Date(f.seedingDate);
            if (f.harvestDate) seasonUpdate.harvestDate = new Date(f.harvestDate);
            if (Object.keys(seasonUpdate).length > 0) await tx.fieldSeason.update({ where: { id: fieldSeason.id }, data: seasonUpdate });
            imported++;
          }
          // Import lisab materjaliga kandeid → laoseis ja FIFO hinnad uuesti
          if (entriesAdded + created > 0) await recomputeAllArticleStock(tx);
          return { imported, created, complemented, linked, entriesAdded, unknown, movedToNext, skipped, partiesCreated };
        },
        { timeout: 120000 }
      );
      return json(res, { success: true, ...result });
    }

    return json(res, { error: 'Not found' }, 404);
  } catch (err: any) {
    console.error('[API Error]:', err);
    // Sisemine veateade (nt Prisma stack) ei tohi kliendini jõuda — see on nähtav
    // ka autentimata authGate'i teede kaudu. Erand: keha suuruse piirang, mis on
    // kasutajale mõistetav ja kajastab tema enda päringut, mitte serveri siseasju.
    if (err instanceof Error && err.message === 'Päringu keha on liiga suur') {
      return json(res, { error: err.message }, 413);
    }
    return json(res, { error: 'Serveri viga' }, 500);
  }
}
