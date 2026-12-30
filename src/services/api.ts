// src/services/api.ts
import type { MasterField } from '../types/fieldRegister';
import type { SeasonRestrictionsDetail } from '../types/restrictions';
import type { FarmingSeason } from '../types/season';
import type { YearReplacementPlan } from './fieldYearReplace';
import type { FieldDeleteCheck } from './deleteGuards';
import type { Vehicle, Implement, TelemetryDevice, ImplementAssignment, DeviceAssignment, DeviceAssignmentInput, Trip, TripTrack, TripImportStatus, TripFilter, TripGap } from '../types/fleet';
import type { PointOfInterest } from '../types/poi';
import type { RelatedParty } from '../types/party';
import type { Crop, GrainMergePreview } from '../types/crop';
import type { SoilSample, SoilGeometry } from '../types/soilSample';
import type { PdfParseResult, SalesInvoiceDto, SalesInvoiceFilter, SalesInvoiceInput } from '../types/salesInvoice';
import type { AttachmentDto, AttachmentOwnerRef, LinkedAttachmentDto, MapPhotoDto } from './attachmentTypes';
import type { PreparedUpload } from './attachmentFiles';
import type { FieldBookImportPayload, FieldBookImportResult } from '../types/fieldOperation';
import { errorDetailsOf, errorTextOf, NETWORK_ERROR_CODE } from './apiErrorDetails';
import { fetchOrOffline } from './networkError';
import type { PriaAccess, PriaOverview, PriaFetchSummary, PriaSendResult, PriaFieldLinks, PriaEntryState, PriaEntryStatus, PriaClassifierOption, PriaRegistryKind, PriaRegistryItem, PriaRegistryMatch } from '../types/pria';
import type { AuthUser, AdminUser, SupportGrant, SupportAccessEntry } from '../types/auth';
import type { WorkType, Article, ArticleCategory, FieldWork, WorkEntry, WorkEntryInput, FinanceEntry, FieldResult, FinanceStatus, TelemetrySuggestion, FieldWorkPlanInput, FieldSeasonWorks } from '../types/fieldWork';
import type { ApiKeyRow, CreatedApiKey } from '../types/apiKey';
import type { HarvestLotSummary, HarvestLotDetail, HarvestLotInput, HarvestLotWeighingInput, HarvestLotWeighingField, HarvestLotCost } from '../types/harvestLot';
import type { GrainLoadRow, GrainLoadPreview, GrainLoadImportRow, GrainLoadImportResult } from '../types/grainLoad';
import type { WeatherCredentialStatus, WeatherPointRef, WeatherPointInfo, WeatherYears, WeatherMap, WeatherPeriod, WeatherMonth, WeatherCumulative, WeatherSeasonReport, WeatherSeasonHistoryRow } from '../types/weather';
import type { MorningSettings, MorningSettingsUpdate, MorningSummary, SprayRules } from '../types/morning';
import type { PppCheckRequest, PppCheckResult, PppBatchChecks, PppProductUsesDto, PppCropLabelsDto } from '../types/ppp';
import type { Warehouse, StockDocument, StockDocumentInput, StockDocumentFilter, ArticleMovements, StockLevel, InventoryPreviewRow } from '../types/stock';

let unauthorizedHandler: (() => void) | null = null;

// Kutsutakse, kui mõni andmepäring saab vastuseks 401 (sessioon aegus).
export function setUnauthorizedHandler(fn: (() => void) | null): void {
  unauthorizedHandler = fn;
}

let licenseErrorHandler: ((message: string) => void) | null = null;

// Kutsutakse, kui server keeldub litsentsi tõttu (aegunud litsents või litsentsita moodul).
export function setLicenseErrorHandler(fn: ((message: string) => void) | null): void {
  licenseErrorHandler = fn;
}

async function apiFetch(input: string, init?: RequestInit): Promise<Response> {
  const res = await fetchOrOffline(input, { credentials: 'same-origin', ...init });
  if (res.status === 401 && !input.startsWith('/api/auth/')) unauthorizedHandler?.();
  if (res.status === 403 && licenseErrorHandler) {
    const data = await res.clone().json().catch(() => null);
    if (data?.code === 'LICENSE_READ_ONLY' || data?.code === 'MODULE_NOT_LICENSED' || data?.code === 'SUPPORT_READ_ONLY') licenseErrorHandler(String(data.error));
  }
  return res;
}

// Serveri viga ApiError'ina (staatus + kood), et litsentsivigu ei näidataks kaks korda.
async function apiErrorOf(res: Response, fallback: string): Promise<ApiError> {
  const data = await res.json().catch(() => ({}));
  const err = new ApiError(errorTextOf(res.status, data, fallback), res.status, typeof data?.code === 'string' ? data.code : undefined);
  err.details = errorDetailsOf(data);
  return err;
}

async function errorMessage(res: Response, fallback: string): Promise<string> {
  const data = await res.json().catch(() => ({}));
  return errorTextOf(res.status, data, fallback);
}

// Viga koos HTTP staatuse ja serveri veakoodiga (nt LICENSE_READ_ONLY).
export class ApiError extends Error {
  status: number;
  code?: string;
  details?: string[]; // serveri `errors` loetavate ridadena (nt PRIA veateated)
  constructor(message: string, status: number, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

// Litsentsi- või tugivaate vea dialoogi näitab juba apiFetch; kutsuja ei tohi sama teadet uuesti näidata.
export function isLicenseError(err: unknown): boolean {
  return err instanceof ApiError && (err.code === 'LICENSE_READ_ONLY' || err.code === 'MODULE_NOT_LICENSED' || err.code === 'SUPPORT_READ_ONLY');
}

export const api = {
  async getMe(): Promise<AuthUser> {
    const res = await apiFetch('/api/auth/me');
    if (!res.ok) throw new Error(await errorMessage(res, 'Pole sisse logitud'));
    return (await res.json()).user;
  },

  async login(username: string, password: string): Promise<AuthUser> {
    const res = await apiFetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password })
    });
    if (!res.ok) throw new Error(await errorMessage(res, 'Sisselogimine ebaõnnestus'));
    return (await res.json()).user;
  },

  async supportLogin(token: string): Promise<AuthUser> {
    const res = await apiFetch('/api/auth/support-login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token })
    });
    if (!res.ok) throw new ApiError(await errorMessage(res, 'Tugivaate avamine ebaõnnestus'), res.status);
    return (await res.json()).user;
  },

  async logout(): Promise<void> {
    const res = await apiFetch('/api/auth/logout', { method: 'POST' });
    if (!res.ok) throw new Error(await errorMessage(res, 'Väljalogimine ebaõnnestus'));
  },

  async changePassword(currentPassword: string, newPassword: string): Promise<void> {
    const res = await apiFetch('/api/auth/password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ currentPassword, newPassword })
    });
    if (!res.ok) throw Object.assign(new Error(await errorMessage(res, 'Parooli muutmine ebaõnnestus')), { status: res.status });
  },

  async listApiKeys(): Promise<ApiKeyRow[]> {
    const res = await apiFetch('/api/api-keys');
    if (!res.ok) throw new Error(await errorMessage(res, 'Võtmete laadimine ebaõnnestus'));
    return res.json();
  },

  async createApiKey(name: string): Promise<CreatedApiKey> {
    const res = await apiFetch('/api/api-keys', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name })
    });
    if (!res.ok) throw new Error(await errorMessage(res, 'Võtme loomine ebaõnnestus'));
    return res.json();
  },

  async revokeApiKey(id: string): Promise<void> {
    const res = await apiFetch(`/api/api-keys/${encodeURIComponent(id)}`, { method: 'DELETE' });
    if (!res.ok) throw new Error(await errorMessage(res, 'Võtme tühistamine ebaõnnestus'));
  },

  async listUsers(): Promise<AdminUser[]> {
    const res = await apiFetch('/api/admin/users');
    if (!res.ok) throw new Error(await errorMessage(res, 'Kasutajate laadimine ebaõnnestus'));
    return (await res.json()).users;
  },

  async createUser(data: { username: string; displayName: string; email: string; isAdmin: boolean; isFinanceManager: boolean; password?: string }): Promise<{ user: AdminUser; emailSent: boolean }> {
    const res = await apiFetch('/api/admin/users', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data)
    });
    if (!res.ok) throw new Error(await errorMessage(res, 'Kasutaja lisamine ebaõnnestus'));
    return res.json();
  },

  async updateUser(id: string, data: { displayName?: string; email?: string; isActive?: boolean; isAdmin?: boolean; isFinanceManager?: boolean }): Promise<AdminUser> {
    const res = await apiFetch(`/api/admin/users/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data)
    });
    if (!res.ok) throw new Error(await errorMessage(res, 'Kasutaja muutmine ebaõnnestus'));
    return (await res.json()).user;
  },

  async resetUserPassword(id: string, password: string): Promise<void> {
    const res = await apiFetch(`/api/admin/users/${encodeURIComponent(id)}/password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password })
    });
    if (!res.ok) throw new Error(await errorMessage(res, 'Parooli lähtestamine ebaõnnestus'));
  },

  async sendUserLink(id: string): Promise<{ emailSent: boolean }> {
    const res = await apiFetch(`/api/admin/users/${encodeURIComponent(id)}/send-link`, { method: 'POST' });
    if (!res.ok) throw new Error(await errorMessage(res, 'Lingi saatmine ebaõnnestus'));
    return res.json();
  },

  async forgotPassword(login: string): Promise<void> {
    const res = await apiFetch('/api/auth/forgot', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ login })
    });
    if (!res.ok) throw new Error(await errorMessage(res, 'Päring ebaõnnestus'));
  },

  async checkPasswordToken(token: string): Promise<{ purpose: 'INVITE' | 'RESET'; username: string }> {
    const res = await apiFetch('/api/auth/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token })
    });
    if (!res.ok) throw new Error(await errorMessage(res, 'Lingi kontrollimine ebaõnnestus'));
    return res.json();
  },

  async setPasswordWithToken(token: string, password: string): Promise<{ username: string }> {
    const res = await apiFetch('/api/auth/set-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token, password })
    });
    if (!res.ok) throw new Error(await errorMessage(res, 'Parooli määramine ebaõnnestus'));
    return res.json();
  },

  async listSupportGrants(): Promise<SupportGrant[]> {
    const res = await apiFetch('/api/support-grants');
    if (!res.ok) throw new Error(await errorMessage(res, 'Kasutajatoe lubade laadimine ebaõnnestus'));
    return res.json();
  },

  async createSupportGrant(duration: '1h' | '24h' | '7d'): Promise<SupportGrant> {
    const res = await apiFetch('/api/support-grants', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ duration })
    });
    if (!res.ok) throw new Error(await errorMessage(res, 'Ligipääsu andmine ebaõnnestus'));
    return res.json();
  },

  async revokeSupportGrant(id: string): Promise<SupportGrant> {
    const res = await apiFetch(`/api/support-grants/${encodeURIComponent(id)}/revoke`, { method: 'POST' });
    if (!res.ok) throw new Error(await errorMessage(res, 'Ligipääsu tühistamine ebaõnnestus'));
    return res.json();
  },

  async listSupportAccessLog(): Promise<SupportAccessEntry[]> {
    const res = await apiFetch('/api/support-access-log');
    if (!res.ok) throw new Error(await errorMessage(res, 'Sisenemiste logi laadimine ebaõnnestus'));
    return res.json();
  },

  async deleteUser(id: string): Promise<void> {
    const res = await apiFetch(`/api/admin/users/${encodeURIComponent(id)}`, { method: 'DELETE' });
    if (!res.ok) throw new Error(await errorMessage(res, 'Kasutaja kustutamine ebaõnnestus'));
  },

  async getStatus(): Promise<{ status: string; database: string; counts: Record<string, number> }> {
    const res = await apiFetch('/api/status');
    if (!res.ok) throw new Error(await errorMessage(res, 'Serveri oleku kontroll ebaõnnestus'));
    return res.json();
  },

  async getMasterFields(): Promise<MasterField[]> {
    const res = await apiFetch('/api/master-fields');
    if (!res.ok) throw new Error(await errorMessage(res, 'Põldude laadimine ebaõnnestus'));
    return res.json();
  },

  async saveMasterField(field: MasterField): Promise<{ success: boolean; count: number }> {
    const res = await apiFetch('/api/master-fields', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(field)
    });
    if (!res.ok) throw await apiErrorOf(res, 'Põllu salvestamine ebaõnnestus');
    return res.json();
  },

  // PRIA põldude import ühte hooaega (kõik või mitte midagi); replace eemaldab failist puuduvate põldude aasta kirjed.
  async importMasterFields(input: { year: number; fields: MasterField[]; replace: boolean; operatorId?: string }): Promise<{ count: number; ids: number[]; replaced: YearReplacementPlan | null }> {
    const res = await apiFetch('/api/master-fields/import', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...input, operatorId: input.operatorId ?? null })
    });
    if (!res.ok) throw await apiErrorOf(res, 'Põldude import ebaõnnestus');
    return res.json();
  },

  // Uus hooaeg: server loob puuduvad aasta kirjed (valitud või kõigile põldudele) eelmise aasta põhjal.
  async copyFieldSeasons(year: number, fieldIds?: number[]): Promise<{ created: number }> {
    const res = await apiFetch(`/api/seasons/${year}/fields`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(fieldIds ? { fieldIds } : {})
    });
    if (!res.ok) throw await apiErrorOf(res, 'Uue hooaja põldude loomine ebaõnnestus');
    return res.json();
  },

  async getFieldDeleteCheck(id: number | string): Promise<FieldDeleteCheck> {
    const res = await apiFetch(`/api/master-fields/${id}/delete-check`);
    if (!res.ok) throw new Error(await errorMessage(res, 'Põllu kontroll ebaõnnestus'));
    return res.json();
  },

  async deleteMasterField(id: number | string): Promise<{ success: boolean }> {
    const res = await apiFetch(`/api/master-fields/${id}`, {
      method: 'DELETE'
    });
    if (!res.ok) throw new Error(await errorMessage(res, 'Põllu kustutamine ebaõnnestus'));
    return res.json();
  },

  async getSeasons(): Promise<FarmingSeason[]> {
    const res = await apiFetch('/api/seasons');
    if (!res.ok) throw new Error(await errorMessage(res, 'Hooaegade laadimine ebaõnnestus'));
    return res.json();
  },

  async saveSeason(season: FarmingSeason): Promise<any> {
    const res = await apiFetch('/api/seasons', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(season)
    });
    if (!res.ok) throw await apiErrorOf(res, 'Hooaja salvestamine ebaõnnestus');
    return res.json();
  },

  // telemetry: false → kiire register ilma seadmete reaalajas asukohtadeta (tsdb päringuid ei tehta)
  async getFleet(opts?: { telemetry?: boolean }): Promise<{ vehicles: Vehicle[]; implements: Implement[]; devices: TelemetryDevice[] }> {
    const res = await apiFetch(opts?.telemetry === false ? '/api/fleet?telemetry=0' : '/api/fleet');
    if (!res.ok) throw new Error(await errorMessage(res, 'Tehnika laadimine ebaõnnestus'));
    const data = await res.json();
    // Ilma telemeetria moodulita saadab server asukoha ja viimase aktiivsuse null-ina; klient kasutab undefined
    return {
      ...data,
      vehicles: (data.vehicles ?? []).map((v: Vehicle) => ({
        ...v,
        lastKnownPosition: v.lastKnownPosition ?? undefined,
        lastActiveAt: v.lastActiveAt ?? undefined
      }))
    };
  },

  async getWeatherRadar(): Promise<{ bounds: [[number, number], [number, number]]; frames: { time: string; imageUrl: string }[] }> {
    const res = await apiFetch('/api/weather/radar');
    if (!res.ok) throw new Error(await errorMessage(res, 'Radari andmed pole saadaval'));
    return res.json();
  },

  async getWeatherCredential(): Promise<WeatherCredentialStatus> {
    const res = await apiFetch('/api/weather/credential');
    if (!res.ok) throw new Error(await errorMessage(res, 'Ilmaandmete ühenduse olek pole saadaval'));
    return res.json();
  },

  async saveWeatherCredential(key: string): Promise<WeatherCredentialStatus> {
    const res = await apiFetch('/api/weather/credential', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key })
    });
    if (!res.ok) throw new Error(await errorMessage(res, 'Võtme salvestamine ebaõnnestus'));
    return res.json();
  },

  async deleteWeatherCredential(): Promise<WeatherCredentialStatus> {
    const res = await apiFetch('/api/weather/credential', { method: 'DELETE' });
    if (!res.ok) throw new Error(await errorMessage(res, 'Võtme eemaldamine ebaõnnestus'));
    return res.json();
  },

  async getWeatherPoints(): Promise<{ points: WeatherPointInfo[]; loading: boolean }> {
    const res = await apiFetch('/api/weather/points');
    if (!res.ok) throw new Error(await errorMessage(res, 'Ilmapunktid pole saadaval'));
    return res.json();
  },

  async getWeatherMap(): Promise<WeatherMap> {
    const res = await apiFetch('/api/weather/map');
    if (!res.ok) throw new Error(await errorMessage(res, 'Ilmaandmed pole saadaval'));
    return await res.json();
  },

  async getWeatherYears(point: WeatherPointRef, base: number, period: WeatherPeriod = 'growing'): Promise<WeatherYears> {
    const res = await apiFetch(`/api/weather/years?${new URLSearchParams({ point: String(point), base: String(base), period })}`);
    if (!res.ok) throw new Error(await errorMessage(res, 'Ilmaandmed pole saadaval'));
    return res.json();
  },

  async getWeatherMonths(years: number[], point: WeatherPointRef, base: number, period: WeatherPeriod = 'growing'): Promise<WeatherMonth[]> {
    const res = await apiFetch(`/api/weather/months?${new URLSearchParams({ years: years.join(','), point: String(point), base: String(base), period })}`);
    if (!res.ok) throw new Error(await errorMessage(res, 'Ilmaandmed pole saadaval'));
    return (await res.json()).months;
  },

  async getWeatherCumulative(years: number[], point: WeatherPointRef, base: number, period: WeatherPeriod = 'growing'): Promise<WeatherCumulative> {
    const res = await apiFetch(`/api/weather/cumulative?${new URLSearchParams({ years: years.join(','), point: String(point), base: String(base), period })}`);
    if (!res.ok) throw new Error(await errorMessage(res, 'Ilmaandmed pole saadaval'));
    return await res.json();
  },

  async getWeatherSeason(fieldSeasonId: number): Promise<WeatherSeasonReport> {
    const res = await apiFetch(`/api/weather/season/${fieldSeasonId}`);
    if (!res.ok) throw new Error(await errorMessage(res, 'Ilmakokkuvõte pole saadaval'));
    return res.json();
  },

  async getSeasonRestrictions(fieldSeasonId: number): Promise<SeasonRestrictionsDetail> {
    const res = await apiFetch(`/api/field-seasons/${fieldSeasonId}/restrictions`);
    if (!res.ok) throw new Error(await errorMessage(res, 'Piirangud pole saadaval'));
    return res.json();
  },

  async recomputeSeasonRestrictions(fieldSeasonId: number): Promise<SeasonRestrictionsDetail> {
    const res = await apiFetch(`/api/field-seasons/${fieldSeasonId}/restrictions/recompute`, { method: 'POST' });
    if (!res.ok) throw new Error(await errorMessage(res, 'Ümberarvutus ebaõnnestus'));
    return res.json();
  },

  async getWeatherSeasonHistory(fieldSeasonId: number): Promise<WeatherSeasonHistoryRow[]> {
    const res = await apiFetch(`/api/weather/season/${fieldSeasonId}/history`);
    if (!res.ok) throw new Error(await errorMessage(res, 'Ilmaajalugu pole saadaval'));
    return (await res.json()).rows;
  },

  async getWeatherSeasons(year: number): Promise<{ fieldSeasonId: number; gdd: number; precipMm: number }[]> {
    const res = await apiFetch(`/api/weather/seasons?year=${year}`);
    if (!res.ok) throw new Error(await errorMessage(res, 'Ilmakokkuvõte pole saadaval'));
    return (await res.json()).rows;
  },

  /** Satiladu Sentinel-2 päevapiltide kuupäevad (AAAA-KK-PP, uusim ees) */
  async getSatelliteDates(from: string, to: string): Promise<string[]> {
    const res = await apiFetch(`/api/satellite/dates?${new URLSearchParams({ from, to })}`);
    if (!res.ok) throw new Error(await errorMessage(res, 'Satelliidipiltide loend pole saadaval'));
    return (await res.json()).dates;
  },

  /**
   * Pilvisus antud põldude kohal perioodi päevadel (uusim ees). Server kontrollib piiratud aja jooksul
   * osa päevi; kui stats.length < total, korda päringut (kontrollitud päevad on vahemälus).
   */
  async checkSatelliteClouds(
    from: string,
    to: string,
    polygons: number[][][][]
  ): Promise<{ stats: { date: string; coverage: number; cloud: number }[]; total: number }> {
    const res = await apiFetch('/api/satellite/cloud-check', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ from, to, polygons })
    });
    if (!res.ok) throw new Error(await errorMessage(res, 'Pilvisuse kontroll ebaõnnestus'));
    return res.json();
  },

  async getTelemetryHistory(
    target: string | { imei?: string; vehicleId?: string; hours?: number; from?: string; to?: string },
    hours = 6,
    from?: string,
    to?: string
  ): Promise<{
    points: { timestamp: string; lat: number; lng: number; altitude?: number; speedKmH: number; heading: number }[];
    implement?: { id: string; name: string; workingWidthM: number; type?: string } | null;
  }> {
    const q = new URLSearchParams();
    if (typeof target === 'string') {
      q.set('imei', target);
      if (from) q.set('from', from);
      else q.set('hours', String(hours));
      if (to) q.set('to', to);
    } else {
      if (target.imei) q.set('imei', target.imei);
      if (target.vehicleId) q.set('vehicleId', target.vehicleId);
      if (target.from) q.set('from', target.from);
      else if (target.hours) q.set('hours', String(target.hours));
      if (target.to) q.set('to', target.to);
    }
    const res = await apiFetch(`/api/telemetry/history?${q.toString()}`);
    if (!res.ok) throw new Error(await errorMessage(res, 'Sõiduajaloo laadimine ebaõnnestus'));
    return res.json();
  },

  async saveVehicle(vehicle: Vehicle): Promise<any> {
    const res = await apiFetch('/api/fleet/vehicles', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(vehicle)
    });
    if (!res.ok) throw await apiErrorOf(res, 'Masina salvestamine ebaõnnestus');
    return res.json();
  },

  async deleteVehicle(id: string): Promise<any> {
    const res = await apiFetch(`/api/fleet/vehicles/${id}`, {
      method: 'DELETE'
    });
    if (!res.ok) throw new Error(await errorMessage(res, 'Masina kustutamine ebaõnnestus'));
    return res.json();
  },

  async saveImplement(implement: Implement): Promise<any> {
    const res = await apiFetch('/api/fleet/implements', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(implement)
    });
    if (!res.ok) throw await apiErrorOf(res, 'Haakeriista salvestamine ebaõnnestus');
    return res.json();
  },

  async deleteImplement(id: string): Promise<any> {
    const res = await apiFetch(`/api/fleet/implements/${id}`, {
      method: 'DELETE'
    });
    if (!res.ok) throw new Error(await errorMessage(res, 'Haakeriista kustutamine ebaõnnestus'));
    return res.json();
  },

  async assignImplement(implementId: string, vehicleId?: string): Promise<any> {
    const res = await apiFetch('/api/fleet/implements/assign', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ implementId, vehicleId })
    });
    if (!res.ok) throw await apiErrorOf(res, 'Haakeriista sidumine ebaõnnestus');
    return res.json();
  },

  async getImplementAssignments(params?: { vehicleId?: string; implementId?: string }): Promise<ImplementAssignment[]> {
    const query = new URLSearchParams();
    if (params?.vehicleId) query.set('vehicleId', params.vehicleId);
    if (params?.implementId) query.set('implementId', params.implementId);
    const qs = query.toString() ? `?${query.toString()}` : '';
    const res = await apiFetch(`/api/fleet/implement-assignments${qs}`);
    if (!res.ok) throw new Error(await errorMessage(res, 'Haakimiste registri laadimine ebaõnnestus'));
    return res.json();
  },

  async createImplementAssignment(data: {
    vehicleId: string;
    implementId: string;
    startedAt?: string;
    endedAt?: string | null;
    notes?: string;
  }): Promise<ImplementAssignment> {
    const res = await apiFetch('/api/fleet/implement-assignments', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data)
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(errorTextOf(res.status, err, 'Haakimise kirje salvestamine ebaõnnestus'));
    }
    return res.json();
  },

  async updateImplementAssignment(
    id: string,
    data: {
      vehicleId?: string;
      implementId?: string;
      startedAt?: string;
      endedAt?: string | null;
      notes?: string;
    }
  ): Promise<ImplementAssignment> {
    const res = await apiFetch(`/api/fleet/implement-assignments/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data)
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(errorTextOf(res.status, err, 'Haakimise kirje salvestamine ebaõnnestus'));
    }
    return res.json();
  },

  async deleteImplementAssignment(id: string): Promise<any> {
    const res = await apiFetch(`/api/fleet/implement-assignments/${id}`, {
      method: 'DELETE'
    });
    if (!res.ok) throw new Error(await errorMessage(res, 'Haakimise kirje kustutamine ebaõnnestus'));
    return res.json();
  },

  async getDeviceAssignments(): Promise<DeviceAssignment[]> {
    const res = await apiFetch('/api/fleet/device-assignments');
    if (!res.ok) throw new Error(await errorMessage(res, 'Seadmete seoste registri laadimine ebaõnnestus'));
    return res.json();
  },

  async getTrips(f: TripFilter): Promise<Trip[]> {
    const q = new URLSearchParams({ from: f.from, to: f.to });
    if (f.vehicleId) q.set('vehicleId', f.vehicleId);
    if (f.implementId) q.set('implementId', f.implementId);
    if (f.status) q.set('status', f.status);
    if (f.unknownPlace) q.set('unknownPlace', '1');
    if (f.unlinkedOnly) q.set('unlinkedOnly', '1');
    if (f.deleted) q.set('deleted', '1');
    if (f.gaps) q.set('gaps', f.gaps);
    const res = await apiFetch(`/api/fleet/trips?${q}`);
    if (!res.ok) throw new Error(await errorMessage(res, 'Sõitude laadimine ebaõnnestus'));
    return res.json();
  },

  async getTripImportStatus(): Promise<TripImportStatus> {
    const res = await apiFetch('/api/fleet/trips/import-status');
    if (!res.ok) throw new Error(await errorMessage(res, 'Impordi oleku laadimine ebaõnnestus'));
    return res.json();
  },

  async getTripTrack(id: string): Promise<TripTrack> {
    const res = await apiFetch(`/api/fleet/trips/${id}/track`);
    if (!res.ok) throw new Error(await errorMessage(res, 'Sõidu raja laadimine ebaõnnestus'));
    const body = await res.json();
    return { points: body.points, swaths: body.swaths ?? [] };
  },

  async updateTrip(
    id: string,
    patch: { notes?: string | null; manualImplement?: boolean; implementId?: string | null; widthM?: number | null }
  ): Promise<Trip> {
    const res = await apiFetch(`/api/fleet/trips/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch)
    });
    if (!res.ok) throw new Error(await errorMessage(res, 'Sõidu salvestamine ebaõnnestus'));
    return res.json();
  },

  async updateTripNotes(id: string, notes: string | null): Promise<Trip> {
    return this.updateTrip(id, { notes });
  },

  async deleteTrip(id: string): Promise<Trip> {
    const res = await apiFetch(`/api/fleet/trips/${id}`, { method: 'DELETE' });
    if (!res.ok) throw new Error(await errorMessage(res, 'Sõidu kustutamine ebaõnnestus'));
    return res.json();
  },

  async restoreTrip(id: string): Promise<Trip> {
    const res = await apiFetch(`/api/fleet/trips/${id}/restore`, { method: 'POST' });
    if (!res.ok) throw new Error(await errorMessage(res, 'Sõidu taastamine ebaõnnestus'));
    return res.json();
  },

  async reviewTripGap(id: string, reviewed: boolean, note?: string): Promise<TripGap> {
    const res = await apiFetch(`/api/fleet/trips/gaps/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reviewed, note })
    });
    if (!res.ok) throw new Error(await errorMessage(res, 'Hoiatuse kontrolli salvestamine ebaõnnestus'));
    return res.json();
  },

  async createDeviceAssignment(data: DeviceAssignmentInput): Promise<DeviceAssignment> {
    const res = await apiFetch('/api/fleet/device-assignments', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data)
    });
    if (!res.ok) throw new Error(await errorMessage(res, 'Seose kirje salvestamine ebaõnnestus'));
    return res.json();
  },

  async updateDeviceAssignment(id: string, data: DeviceAssignmentInput): Promise<DeviceAssignment> {
    const res = await apiFetch(`/api/fleet/device-assignments/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data)
    });
    if (!res.ok) throw new Error(await errorMessage(res, 'Seose kirje salvestamine ebaõnnestus'));
    return res.json();
  },

  async deleteDeviceAssignment(id: string): Promise<any> {
    const res = await apiFetch(`/api/fleet/device-assignments/${id}`, { method: 'DELETE' });
    if (!res.ok) throw new Error(await errorMessage(res, 'Seose kirje kustutamine ebaõnnestus'));
    return res.json();
  },

  async saveDevice(device: TelemetryDevice): Promise<any> {
    const res = await apiFetch('/api/fleet/devices', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(device)
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new ApiError(errorTextOf(res.status, data, 'Seadme salvestamine ebaõnnestus'), res.status, typeof data?.code === 'string' ? data.code : undefined);
    }
    return res.json();
  },

  async deleteDevice(id: string): Promise<any> {
    const res = await apiFetch(`/api/fleet/devices/${id}`, {
      method: 'DELETE'
    });
    if (!res.ok) throw new Error(await errorMessage(res, 'Seadme kustutamine ebaõnnestus'));
    return res.json();
  },

  async assignDevice(deviceId: string, vehicleId?: string, implementId?: string): Promise<any> {
    const res = await apiFetch('/api/fleet/devices/assign', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ deviceId, vehicleId, implementId })
    });
    if (!res.ok) throw await apiErrorOf(res, 'Seadme sidumine ebaõnnestus');
    return res.json();
  },

  async getPois(): Promise<PointOfInterest[]> {
    const res = await apiFetch('/api/poi');
    if (!res.ok) throw new Error(await errorMessage(res, 'Asukohtade laadimine ebaõnnestus'));
    return res.json();
  },

  async savePoi(poi: Partial<PointOfInterest>): Promise<any> {
    const res = await apiFetch('/api/poi', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(poi)
    });
    if (!res.ok) throw await apiErrorOf(res, 'Asukoha salvestamine ebaõnnestus');
    return res.json();
  },

  async deletePoi(id: string): Promise<any> {
    const res = await apiFetch(`/api/poi/${id}`, {
      method: 'DELETE'
    });
    if (!res.ok) throw new Error(await errorMessage(res, 'Asukoha kustutamine ebaõnnestus'));
    return res.json();
  },

  async getParties(): Promise<RelatedParty[]> {
    const res = await apiFetch('/api/parties');
    if (!res.ok) throw new Error(await errorMessage(res, 'Isikute laadimine ebaõnnestus'));
    return res.json();
  },

  async saveParty(party: RelatedParty): Promise<any> {
    const res = await apiFetch('/api/parties', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(party)
    });
    if (!res.ok) throw await apiErrorOf(res, 'Isiku salvestamine ebaõnnestus');
    return res.json();
  },

  async deleteParty(id: string): Promise<any> {
    const res = await apiFetch(`/api/parties/${id}`, {
      method: 'DELETE'
    });
    if (!res.ok) throw new Error(await errorMessage(res, 'Isiku kustutamine ebaõnnestus'));
    return res.json();
  },

  async getCrops(): Promise<Crop[]> {
    const res = await apiFetch('/api/crops');
    if (!res.ok) throw new Error(await errorMessage(res, 'Kultuuride laadimine ebaõnnestus'));
    return res.json();
  },

  async saveCrop(crop: Crop, failText = 'Kultuuri salvestamine ebaõnnestus'): Promise<any> {
    const res = await apiFetch('/api/crops', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(crop)
    });
    if (!res.ok) throw await apiErrorOf(res, failText);
    return res.json();
  },

  /** Saagipartii vilja muutmise eelvaade: liidetavad lahtised partiid ja eraldi jäävad suletud partiid */
  async previewCropGrain(cropId: string, harvestGrain: string | null): Promise<GrainMergePreview> {
    const res = await apiFetch('/api/crops/grain-preview', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cropId, harvestGrain })
    });
    if (!res.ok) throw await apiErrorOf(res, 'Saagipartiide eelvaade ebaõnnestus');
    return res.json();
  },

  async deleteCrop(id: string): Promise<any> {
    const res = await apiFetch(`/api/crops/${id}`, {
      method: 'DELETE'
    });
    if (!res.ok) throw new Error(await errorMessage(res, 'Kultuuri kustutamine ebaõnnestus'));
    return res.json();
  },

  async getSoilSamples(): Promise<SoilSample[]> {
    const res = await apiFetch('/api/soil-samples');
    if (!res.ok) throw new Error(await errorMessage(res, 'Mullaproovide laadimine ebaõnnestus'));
    return res.json();
  },

  async importSoilSamples(samples: SoilSample[]): Promise<{ success: boolean; count: number }> {
    const res = await apiFetch('/api/soil-samples/import', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(samples)
    });
    if (!res.ok) throw new Error(await errorMessage(res, 'Mullaproovide import ebaõnnestus'));
    return res.json();
  },

  async updateSoilSample(id: number, patch: { geometry?: SoilGeometry | null; sampledAt?: string | null }): Promise<SoilSample> {
    const res = await apiFetch(`/api/soil-samples/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch)
    });
    if (!res.ok) throw new Error(await errorMessage(res, 'Mullaproovi salvestamine ebaõnnestus'));
    return res.json();
  },

  async listAttachments(owner: AttachmentOwnerRef): Promise<AttachmentDto[]> {
    const q = new URLSearchParams({ ownerType: owner.type, ownerId: String(owner.id) });
    return jsonOrThrow(await apiFetch(`/api/attachments?${q.toString()}`), 'Manuste laadimine ebaõnnestus');
  },

  /** Laokannete manused, mille ridadel see artikkel on (ainult finantsjuht ja admin). */
  async listArticleDocumentAttachments(articleId: string): Promise<LinkedAttachmentDto[]> {
    return jsonOrThrow(await apiFetch(`/api/attachments/article-documents?articleId=${encodeURIComponent(articleId)}`), 'Laokannete manuste laadimine ebaõnnestus');
  },

  async updateAttachment(id: string, patch: { description: string | null }): Promise<AttachmentDto> {
    return jsonOrThrow(await apiFetch(`/api/attachments/${encodeURIComponent(id)}`, jsonInit('PATCH', patch)), 'Kirjelduse salvestamine ebaõnnestus');
  },

  async deleteAttachment(id: string): Promise<void> {
    await jsonOrThrow(await apiFetch(`/api/attachments/${encodeURIComponent(id)}`, { method: 'DELETE' }), 'Manuse kustutamine ebaõnnestus');
  },

  async getMorningSummary(): Promise<MorningSummary> {
    return jsonOrThrow(await apiFetch('/api/morning-summary'), 'Päeva kokkuvõtte laadimine ebaõnnestus');
  },
  async getMorningSettings(): Promise<MorningSettings> {
    return jsonOrThrow(await apiFetch('/api/morning-summary/settings'), 'Hommikuse kokkuvõtte seadete laadimine ebaõnnestus');
  },
  async saveMorningSettings(s: MorningSettingsUpdate): Promise<MorningSettings> {
    return jsonOrThrow(await apiFetch('/api/morning-summary/settings', jsonInit('PUT', s)), 'Hommikuse kokkuvõtte seadete salvestamine ebaõnnestus');
  },
  async sendMorningTestMail(): Promise<{ to: string }> {
    return jsonOrThrow(await apiFetch('/api/morning-summary/test-mail', { method: 'POST' }), 'Proovikirja saatmine ebaõnnestus');
  },
  async getSprayRules(): Promise<{ rules: SprayRules; isDefault: boolean }> {
    return jsonOrThrow(await apiFetch('/api/morning-summary/spray-rules'), 'Pritsimisreeglite laadimine ebaõnnestus');
  },
  async saveSprayRules(rules: SprayRules): Promise<void> {
    await jsonOrThrow(await apiFetch('/api/morning-summary/spray-rules', jsonInit('PUT', rules)), 'Pritsimisreeglite salvestamine ebaõnnestus');
  },
  async resetSprayRules(): Promise<void> {
    await jsonOrThrow(await apiFetch('/api/morning-summary/spray-rules', { method: 'DELETE' }), 'Pritsimisreeglite taastamine ebaõnnestus');
  },
  async pppCheck(req: PppCheckRequest): Promise<PppCheckResult> {
    return jsonOrThrow(await apiFetch('/api/ppp/check', jsonInit('POST', req)), 'Taimekaitse kontroll ebaõnnestus');
  },
  async getPppChecks(year: number): Promise<PppBatchChecks> {
    return jsonOrThrow(await apiFetch(`/api/ppp/checks?year=${year}`), 'Taimekaitse kontrolli laadimine ebaõnnestus');
  },
  async pppUses(productId: string): Promise<PppProductUsesDto> {
    return jsonOrThrow(await apiFetch(`/api/ppp/uses?productId=${encodeURIComponent(productId)}`), 'Kasutusalade laadimine ebaõnnestus');
  },
  async pppCropLabels(p: { name: string; priaName?: string | null; group?: string | null; winter?: boolean }): Promise<PppCropLabelsDto> {
    return jsonOrThrow(await apiFetch(`/api/ppp/crop-labels?${new URLSearchParams({ name: p.name, priaName: p.priaName ?? '', group: p.group ?? '', winter: p.winter ? '1' : '' })}`), 'Kultuuride laadimine ebaõnnestus');
  },

  async getMapPhotos(from: string, to: string): Promise<MapPhotoDto[]> {
    return jsonOrThrow(await apiFetch(`/api/attachments/map?from=${from}&to=${to}`), 'Piltide laadimine ebaõnnestus');
  },

  // Üleslaadimine XHR-iga (fetch ei anna üleslaadimise edenemist). Sessiooni- ja litsentsivead käsitletakse nagu apiFetch-is.
  uploadAttachment(owner: AttachmentOwnerRef, p: PreparedUpload, onProgress: (fraction: number) => void): Promise<AttachmentDto> {
    return new Promise((resolve, reject) => {
      const form = new FormData();
      form.append('ownerType', owner.type);
      form.append('ownerId', String(owner.id));
      if (p.takenAt) form.append('takenAt', p.takenAt);
      if (p.location) form.append('location', JSON.stringify(p.location));
      if (p.width) form.append('width', String(p.width));
      if (p.height) form.append('height', String(p.height));
      form.append('file', p.file, p.fileName);
      if (p.thumb) form.append('thumb', p.thumb, 'thumb.jpg');
      const xhr = new XMLHttpRequest();
      xhr.open('POST', '/api/attachments');
      xhr.upload.onprogress = (e) => { if (e.lengthComputable) onProgress(e.loaded / e.total); };
      xhr.onerror = () => reject(new ApiError(errorTextOf(0, { code: NETWORK_ERROR_CODE }, 'Üleslaadimine ebaõnnestus'), 0, NETWORK_ERROR_CODE));
      xhr.onabort = () => reject(new Error('Üleslaadimine katkestati'));
      xhr.onload = () => {
        let data: { error?: unknown; code?: unknown } | null = null;
        try { data = JSON.parse(xhr.responseText); } catch { /* vastus pole JSON */ }
        if (xhr.status >= 200 && xhr.status < 300 && data) { resolve(data as unknown as AttachmentDto); return; }
        if (xhr.status === 401) unauthorizedHandler?.();
        const code = typeof data?.code === 'string' ? data.code : undefined;
        if (xhr.status === 403 && (code === 'LICENSE_READ_ONLY' || code === 'MODULE_NOT_LICENSED' || code === 'SUPPORT_READ_ONLY')) licenseErrorHandler?.(String(data?.error));
        reject(new ApiError(errorTextOf(xhr.status, data, 'Üleslaadimine ebaõnnestus'), xhr.status, code));
      };
      xhr.send(form);
    });
  },

  async importFieldBook(payload: FieldBookImportPayload): Promise<FieldBookImportResult> {
    const res = await apiFetch('/api/field-book/import', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(errorTextOf(res.status, err, 'Põlluraamatu import ebaõnnestus'));
    }
    return res.json();
  },

  // --- Põllutööde register (PRIA põlluraamatust lahus) ---
  async getWorkTypes(): Promise<WorkType[]> {
    return jsonOrThrow(await apiFetch('/api/work-types'), 'Tööde registri laadimine ebaõnnestus');
  },

  async saveWorkType(w: Partial<WorkType>): Promise<WorkType> {
    return jsonOrThrow(await apiFetch('/api/work-types', jsonInit('POST', w)), 'Töö salvestamine ebaõnnestus');
  },

  async deleteWorkType(id: string): Promise<void> {
    await jsonOrThrow(await apiFetch(`/api/work-types/${encodeURIComponent(id)}`, { method: 'DELETE' }), 'Töö kustutamine ebaõnnestus');
  },

  async getArticles(year?: number, warehouseId?: string): Promise<Article[]> {
    const q = new URLSearchParams();
    if (year) q.set('year', String(year));
    if (warehouseId) q.set('warehouseId', warehouseId);
    const qs = q.toString();
    return jsonOrThrow(await apiFetch(qs ? `/api/articles?${qs}` : '/api/articles'), 'Artiklite laadimine ebaõnnestus');
  },

  async saveArticle(m: Partial<Article> & { unitFactor?: number | null }, confirmUnitChange = false): Promise<Article> {
    return jsonOrThrow(await apiFetch('/api/articles', jsonInit('POST', { ...m, confirmUnitChange })), 'Artikli salvestamine ebaõnnestus');
  },

  async mergeArticle(id: string, targetId: string): Promise<{ plans: number; entries: number; stockLines: number }> {
    return jsonOrThrow(await apiFetch(`/api/articles/${encodeURIComponent(id)}/merge`, jsonInit('POST', { targetId })), 'Artikli asendamine ebaõnnestus');
  },

  async deleteArticle(id: string): Promise<void> {
    await jsonOrThrow(await apiFetch(`/api/articles/${encodeURIComponent(id)}`, { method: 'DELETE' }), 'Artikli kustutamine ebaõnnestus');
  },
  async getArticleCategories(): Promise<ArticleCategory[]> {
    return jsonOrThrow(await apiFetch('/api/article-categories'), 'Artikli kategooriate laadimine ebaõnnestus');
  },
  async saveArticleCategory(c: Partial<ArticleCategory>): Promise<ArticleCategory> {
    return jsonOrThrow(await apiFetch('/api/article-categories', jsonInit('POST', c)), 'Kategooria salvestamine ebaõnnestus');
  },
  async deleteArticleCategory(id: string): Promise<void> {
    await jsonOrThrow(await apiFetch(`/api/article-categories/${encodeURIComponent(id)}`, { method: 'DELETE' }), 'Kategooria kustutamine ebaõnnestus');
  },

  async getWarehouses(): Promise<Warehouse[]> {
    return jsonOrThrow(await apiFetch('/api/warehouses'), 'Ladude laadimine ebaõnnestus');
  },
  async saveWarehouse(w: Partial<Warehouse>): Promise<Warehouse> {
    return jsonOrThrow(await apiFetch('/api/warehouses', jsonInit('POST', w)), 'Lao salvestamine ebaõnnestus');
  },
  async deleteWarehouse(id: string): Promise<void> {
    await jsonOrThrow(await apiFetch(`/api/warehouses/${encodeURIComponent(id)}`, { method: 'DELETE' }), 'Lao kustutamine ebaõnnestus');
  },
  async getInventoryPreview(warehouseId: string, date: string, documentId?: string): Promise<InventoryPreviewRow[]> {
    const q = new URLSearchParams({ warehouseId, date, ...(documentId ? { documentId } : {}) });
    return jsonOrThrow(await apiFetch(`/api/stock/inventory-preview?${q}`), 'Arvestusliku seisu laadimine ebaõnnestus');
  },
  async getStockLevels(warehouseId?: string): Promise<StockLevel[]> {
    return jsonOrThrow(await apiFetch(`/api/stock/levels${warehouseId ? `?warehouseId=${encodeURIComponent(warehouseId)}` : ''}`), 'Laoseisu laadimine ebaõnnestus');
  },
  async getStockDocuments(f: StockDocumentFilter = {}): Promise<StockDocument[]> {
    const q = new URLSearchParams(Object.entries(f).filter(([, v]) => !!v) as [string, string][]);
    return jsonOrThrow(await apiFetch(`/api/stock/documents?${q}`), 'Laokannete laadimine ebaõnnestus');
  },
  async getStockDocument(id: string): Promise<StockDocument> {
    return jsonOrThrow(await apiFetch(`/api/stock/documents/${encodeURIComponent(id)}`), 'Laokande laadimine ebaõnnestus');
  },
  async saveStockDocument(input: StockDocumentInput, id?: string): Promise<StockDocument> {
    return jsonOrThrow(
      await apiFetch(id ? `/api/stock/documents/${encodeURIComponent(id)}` : '/api/stock/documents', jsonInit(id ? 'PUT' : 'POST', input)),
      'Laokande salvestamine ebaõnnestus'
    );
  },
  async getSalesInvoices(f: SalesInvoiceFilter = {}): Promise<SalesInvoiceDto[]> {
    const q = new URLSearchParams(Object.entries(f).filter(([, v]) => !!v) as [string, string][]);
    return jsonOrThrow(await apiFetch(`/api/sales-invoices?${q}`), 'Müügiarvete laadimine ebaõnnestus');
  },
  async getSalesInvoice(id: string): Promise<SalesInvoiceDto> {
    return jsonOrThrow(await apiFetch(`/api/sales-invoices/${encodeURIComponent(id)}`), 'Müügiarve laadimine ebaõnnestus');
  },
  async saveSalesInvoice(input: SalesInvoiceInput, id?: string): Promise<SalesInvoiceDto> {
    return jsonOrThrow(
      await apiFetch(id ? `/api/sales-invoices/${encodeURIComponent(id)}` : '/api/sales-invoices', jsonInit(id ? 'PUT' : 'POST', input)),
      'Müügiarve salvestamine ebaõnnestus'
    );
  },
  async deleteSalesInvoice(id: string): Promise<void> {
    await jsonOrThrow(await apiFetch(`/api/sales-invoices/${encodeURIComponent(id)}`, { method: 'DELETE' }), 'Müügiarve kustutamine ebaõnnestus');
  },
  /** Loeb PDF-ist arve ettepaneku (midagi ei salvestata); keha on toores PDF. */
  async parseSalesInvoicePdf(file: File): Promise<PdfParseResult> {
    return jsonOrThrow(
      await apiFetch('/api/sales-invoices/parse-pdf', { method: 'POST', headers: { 'Content-Type': 'application/pdf' }, body: file }),
      'PDF-i lugemine ebaõnnestus'
    );
  },
  async deleteStockDocument(id: string): Promise<void> {
    await jsonOrThrow(await apiFetch(`/api/stock/documents/${encodeURIComponent(id)}`, { method: 'DELETE' }), 'Laokande kustutamine ebaõnnestus');
  },
  async getHarvestLots(year?: number): Promise<HarvestLotSummary[]> {
    return jsonOrThrow(await apiFetch(year ? `/api/harvest-lots?year=${year}` : '/api/harvest-lots'), 'Saagipartiide laadimine ebaõnnestus');
  },
  async getHarvestLot(id: string): Promise<HarvestLotDetail> {
    return jsonOrThrow(await apiFetch(`/api/harvest-lots/${encodeURIComponent(id)}`), 'Saagipartii laadimine ebaõnnestus');
  },
  async getHarvestDefaults(fieldSeasonId: number | string): Promise<{ priaSpec: string | null; priaKind: string | null }> {
    return jsonOrThrow(await apiFetch(`/api/field-seasons/${encodeURIComponent(String(fieldSeasonId))}/harvest-defaults`), 'Saagi vaikeväärtuste laadimine ebaõnnestus');
  },
  async getSoilPhosphorus(fieldSeasonId: number | string): Promise<{ phosphorus: number | null; year: number | null }> {
    return jsonOrThrow(await apiFetch(`/api/field-seasons/${encodeURIComponent(String(fieldSeasonId))}/soil-phosphorus`), 'Mullaproovi fosfori laadimine ebaõnnestus');
  },
  async saveHarvestLot(input: HarvestLotInput): Promise<HarvestLotSummary> {
    // Server loob ja muudab samal POST-teel (muutmisel tuleb body's id)
    return jsonOrThrow(await apiFetch('/api/harvest-lots', jsonInit('POST', input)), 'Saagipartii salvestamine ebaõnnestus');
  },
  async deleteHarvestLot(id: string): Promise<void> {
    await jsonOrThrow(await apiFetch(`/api/harvest-lots/${encodeURIComponent(id)}`, { method: 'DELETE' }), 'Saagipartii kustutamine ebaõnnestus');
  },
  async closeHarvestLot(id: string): Promise<HarvestLotSummary> {
    return jsonOrThrow(await apiFetch(`/api/harvest-lots/${encodeURIComponent(id)}/close`, { method: 'POST' }), 'Partii sulgemine ebaõnnestus');
  },
  async reopenHarvestLot(id: string): Promise<HarvestLotSummary> {
    return jsonOrThrow(await apiFetch(`/api/harvest-lots/${encodeURIComponent(id)}/reopen`, { method: 'POST' }), 'Partii taasavamine ebaõnnestus');
  },
  async addHarvestLotWeighing(id: string, w: HarvestLotWeighingInput): Promise<void> {
    await jsonOrThrow(await apiFetch(`/api/harvest-lots/${encodeURIComponent(id)}/weighings`, jsonInit('POST', w)), 'Kaalumise lisamine ebaõnnestus');
  },
  async updateHarvestLotWeighing(id: string, wid: string, w: HarvestLotWeighingInput): Promise<void> {
    await jsonOrThrow(await apiFetch(`/api/harvest-lots/${encodeURIComponent(id)}/weighings/${encodeURIComponent(wid)}`, jsonInit('PUT', w)), 'Kaalumise salvestamine ebaõnnestus');
  },
  async setHarvestLotWeighingFields(id: string, wid: string, fields: Pick<HarvestLotWeighingField, 'fieldSeasonId' | 'bunkers'>[]): Promise<void> {
    await jsonOrThrow(await apiFetch(`/api/harvest-lots/${encodeURIComponent(id)}/weighings/${encodeURIComponent(wid)}/fields`, jsonInit('PUT', { fields })), 'Koorma põldude salvestamine ebaõnnestus');
  },
  async moveHarvestLotWeighingToStore(id: string, weighingId: string, fromWarehouseId: string): Promise<void> {
    await jsonOrThrow(await apiFetch(`/api/harvest-lots/${encodeURIComponent(id)}/weighings/${encodeURIComponent(weighingId)}/to-store`, jsonInit('POST', { fromWarehouseId })), 'Koorma muutmine ebaõnnestus');
  },
  async setHarvestLotExternal(id: string, input: { bunkers: number | null; areaHa: number | null; notes: string | null }): Promise<void> {
    await jsonOrThrow(await apiFetch(`/api/harvest-lots/${encodeURIComponent(id)}/external`, jsonInit('PUT', input)), 'Importimata põldude salvestamine ebaõnnestus');
  },
  async setHarvestLotFieldWeighed(id: string, fieldSeasonId: number, on: boolean): Promise<void> {
    await jsonOrThrow(await apiFetch(`/api/harvest-lots/${encodeURIComponent(id)}/fields/${fieldSeasonId}/weighed`, { method: on ? 'POST' : 'DELETE' }), 'Põllu märkimine ebaõnnestus');
  },
  async previewGrainLoads(rows: GrainLoadRow[]): Promise<GrainLoadPreview> {
    return jsonOrThrow(await apiFetch('/api/harvest-lots/loads/preview', jsonInit('POST', { rows })), 'Koormate kontroll ebaõnnestus');
  },
  async importGrainLoads(warehouseId: string, rows: GrainLoadImportRow[]): Promise<GrainLoadImportResult> {
    return jsonOrThrow(await apiFetch('/api/harvest-lots/loads', jsonInit('POST', { warehouseId, rows })), 'Koormate import ebaõnnestus');
  },
  async deleteHarvestLotWeighing(id: string, wid: string): Promise<void> {
    await jsonOrThrow(await apiFetch(`/api/harvest-lots/${encodeURIComponent(id)}/weighings/${encodeURIComponent(wid)}`, { method: 'DELETE' }), 'Kaalumise kustutamine ebaõnnestus');
  },
  async addHarvestLotCost(id: string, c: { date: string; articleId: string; quantity: string | number; notes: string | null }): Promise<HarvestLotCost> {
    return jsonOrThrow(await apiFetch(`/api/harvest-lots/${encodeURIComponent(id)}/costs`, jsonInit('POST', c)), 'Kuivatuskulu lisamine ebaõnnestus');
  },
  async deleteHarvestLotCost(id: string, cid: string): Promise<void> {
    await jsonOrThrow(await apiFetch(`/api/harvest-lots/${encodeURIComponent(id)}/costs/${encodeURIComponent(cid)}`, { method: 'DELETE' }), 'Kuivatuskulu kustutamine ebaõnnestus');
  },
  async getArticleMovements(articleId: string, warehouseId?: string): Promise<ArticleMovements> {
    return jsonOrThrow(
      await apiFetch(`/api/stock/articles/${encodeURIComponent(articleId)}/movements${warehouseId ? `?warehouseId=${encodeURIComponent(warehouseId)}` : ''}`),
      'Laokaardi laadimine ebaõnnestus'
    );
  },

  async getFieldSeasonWorks(fieldId: number | string, year: number): Promise<FieldSeasonWorks> {
    return jsonOrThrow(await apiFetch(`/api/field-season-works?fieldId=${encodeURIComponent(String(fieldId))}&year=${year}`), 'Põllu tööde laadimine ebaõnnestus');
  },
  async getFieldWorks(year: number, fieldId?: number | string): Promise<FieldWork[]> {
    const field = fieldId != null ? `&fieldId=${encodeURIComponent(String(fieldId))}` : '';
    return jsonOrThrow(await apiFetch(`/api/field-works?year=${year}${field}`), 'Põllutööde laadimine ebaõnnestus');
  },

  async addFieldWork(data: { fieldSeasonId: number; workTypeId: string; sortOrder?: number | null } & FieldWorkPlanInput): Promise<FieldWork> {
    return jsonOrThrow(await apiFetch('/api/field-works', jsonInit('POST', data)), 'Töö lisamine ebaõnnestus');
  },


  /** Kiirpildistamine: hooaja tänane „Seire“ kanne (leiab või loob); tagastab kande id. */
  async quickMonitoringEntry(fieldSeasonId: number, date: string): Promise<{ entryId: string }> {
    return jsonOrThrow(await apiFetch('/api/field-works/quick-monitoring', jsonInit('POST', { fieldSeasonId, date })), 'Seire kande loomine ebaõnnestus');
  },

  async updateFieldWork(id: string, data: FieldWorkPlanInput & { status?: 'DONE' | 'REOPEN' }): Promise<void> {
    await jsonOrThrow(await apiFetch(`/api/field-works/${encodeURIComponent(id)}`, jsonInit('PATCH', data)), 'Töö muutmine ebaõnnestus');
  },

  async deleteFieldWork(id: string): Promise<void> {
    await jsonOrThrow(await apiFetch(`/api/field-works/${encodeURIComponent(id)}`, { method: 'DELETE' }), 'Töö eemaldamine ebaõnnestus');
  },

  async clearFieldWorks(fieldSeasonId: number, nextSeasonId?: number | null, mode?: 'ALL' | 'AUTUMN', workIds?: string[]): Promise<{ success: boolean; count: number }> {
    return jsonOrThrow(
      await apiFetch('/api/field-works/clear', jsonInit('POST', { fieldSeasonId, nextSeasonId: nextSeasonId ?? undefined, mode, workIds })),
      'Põllu tööde eemaldamine ebaõnnestus'
    );
  },

  async saveWorkEntry(input: WorkEntryInput, id?: string): Promise<WorkEntry> {
    return jsonOrThrow(
      await apiFetch(id ? `/api/work-entries/${encodeURIComponent(id)}` : '/api/work-entries', jsonInit(id ? 'PUT' : 'POST', input)),
      'Kande salvestamine ebaõnnestus'
    );
  },

  async deleteWorkEntry(id: string): Promise<void> {
    await jsonOrThrow(await apiFetch(`/api/work-entries/${encodeURIComponent(id)}`, { method: 'DELETE' }), 'Kande kustutamine ebaõnnestus');
  },

  async getTelemetrySuggestions(fieldSeasonId: number, date: string, excludeEntryId?: string): Promise<TelemetrySuggestion[]> {
    const q = new URLSearchParams({
      fieldSeasonId: String(fieldSeasonId),
      date,
      ...(excludeEntryId ? { excludeEntryId } : {})
    });
    return jsonOrThrow(await apiFetch(`/api/field-works/telemetry-suggestions?${q.toString()}`), 'Telemeetria soovituste laadimine ebaõnnestus');
  },

  async getFinanceEntries(year: number, status?: FinanceStatus): Promise<FinanceEntry[]> {
    const q = `year=${year}${status ? `&status=${status}` : ''}`;
    return jsonOrThrow(await apiFetch(`/api/finance/entries?${q}`), 'Kannete laadimine ebaõnnestus');
  },

  async saveFinanceEntry(id: string, data: { prices: Record<string, number | null>; financeNotes?: string | null; confirm?: boolean }): Promise<void> {
    await jsonOrThrow(await apiFetch(`/api/finance/entries/${encodeURIComponent(id)}`, jsonInit('PATCH', data)), 'Finantsi salvestamine ebaõnnestus');
  },

  async getFieldResults(year: number): Promise<FieldResult[]> {
    return jsonOrThrow(await apiFetch(`/api/finance/field-results?year=${year}`), 'Põldude tulemuse laadimine ebaõnnestus');
  },
  async priaAccess(): Promise<PriaAccess> { return jsonOrThrow(await apiFetch('/api/pria/access'), 'PRIA ühenduse olek pole saadaval'); },
  async priaSetPersonalCode(personalCode: string | null, country: string): Promise<{ personalCodeMasked: string | null }> {
    return jsonOrThrow(await apiFetch('/api/pria/personal-code', jsonInit('PUT', { personalCode, country })), 'Isikukoodi salvestamine ebaõnnestus');
  },
  async priaChooseClient(clientId: number): Promise<void> { await jsonOrThrow(await apiFetch('/api/pria/client', jsonInit('POST', { clientId })), 'PRIA kliendi valik ebaõnnestus'); },
  async priaOverview(year: number): Promise<PriaOverview> { return jsonOrThrow(await apiFetch(`/api/pria/overview?year=${year}`), 'PRIA koondvaade pole saadaval'); },
  async priaFetch(year: number): Promise<PriaFetchSummary> { return jsonOrThrow(await apiFetch('/api/pria/fetch', jsonInit('POST', { year })), 'PRIA andmete toomine ebaõnnestus'); },
  async priaSend(year: number, entryIds: string[], syncIds: string[]): Promise<PriaSendResult> {
    return jsonOrThrow(await apiFetch('/api/pria/send', jsonInit('POST', { year, entryIds, syncIds })), 'PRIA-sse saatmine ebaõnnestus');
  },
  async priaFieldLinks(year: number): Promise<PriaFieldLinks> { return jsonOrThrow(await apiFetch(`/api/pria/field-links?year=${year}`), 'Põldude sidumine pole saadaval'); },
  async priaLinkField(seasonId: number, priaFieldId: string | null, mode: 'CONFIRMED' | 'MANUAL'): Promise<void> {
    await jsonOrThrow(await apiFetch(`/api/pria/field-links/${seasonId}`, jsonInit('PUT', { priaFieldId, mode })), 'Põllu sidumine ebaõnnestus');
  },
  /** 404 = kandel pole PRIA tegevust (või kannet pole): vastuseks null, mitte viga. */
  /** Kannete PRIA olek kandekaartidele; PRIA tegevuseta kanne puudub vastusest. */
  async priaEntryStatuses(entryIds: string[]): Promise<Record<string, PriaEntryStatus>> {
    if (!entryIds.length) return {};
    return jsonOrThrow(await apiFetch(`/api/pria/entry-states?ids=${entryIds.map(encodeURIComponent).join(',')}`), 'PRIA olek pole saadaval');
  },
  async priaEntryState(entryId: string): Promise<PriaEntryState> {
    const res = await apiFetch(`/api/pria/entry/${encodeURIComponent(entryId)}`);
    if (res.status === 404) return null;
    return jsonOrThrow(res, 'PRIA olek pole saadaval');
  },
  async priaClassifier(group: string): Promise<PriaClassifierOption[]> { return jsonOrThrow(await apiFetch(`/api/pria/classifier?group=${encodeURIComponent(group)}`), 'PRIA klassifikaator pole saadaval'); },
  async priaRegistry(kind: PriaRegistryKind, q: string): Promise<PriaRegistryItem[]> {
    return jsonOrThrow(await apiFetch(`/api/pria/registry?kind=${kind}&q=${encodeURIComponent(q)}`), 'PRIA register pole saadaval');
  },
  async priaRegistryMatches(): Promise<PriaRegistryMatch[]> { return jsonOrThrow(await apiFetch('/api/pria/registry-matches'), 'Registrivasted pole saadaval'); },
  async priaApplyRegistryMatches(items: { kind: PriaRegistryKind; targetId: string; registryId: string }[]): Promise<{ updated: number }> {
    return jsonOrThrow(await apiFetch('/api/pria/registry-matches', jsonInit('POST', { items })), 'Registrivastete salvestamine ebaõnnestus');
  },
};

function jsonInit(method: string, body: unknown): RequestInit {
  return { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) };
}

// Veateade serverist (eesti keeles) visatakse edasi, et selle saaks kasutajale näidata.
// Vastuse keha jääb veaobjekti külge (body), nt needsConfirm-vastuse lugemiseks.
async function jsonOrThrow<T>(res: Response, fallback: string): Promise<T> {
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    const message = errorTextOf(res.status, data, fallback);
    throw Object.assign(new Error(message), { status: res.status, body: data, details: errorDetailsOf(data) });
  }
  return res.json();
}
