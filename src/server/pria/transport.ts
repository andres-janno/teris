// src/server/pria/transport.ts — PRIA e-põlluraamatu ühenduskiht. XRoadTransport = REST turvaserverile,
// MockPriaTransport (mockTransport.ts) = kohalik aseaine. Režiim platvormi seadetest (settings.ts).
import { countryCode2, PRIA_PATHS } from './paths.ts';
import { getPriaSettings, priaSubsystem, settingsProblem, type PriaSettings } from './settings.ts';
import { PriaRequestError, PriaUnavailableError, type PriaActivityDto, type PriaClassifierItem, type PriaDeleteResponse,
  type PriaError, type PriaFieldDto, type PriaRepresented, type PriaSaveResponse, type PriaUser } from './types.ts';
import { demoTransportFor } from './mockTransport.ts';
import { xroadFetch } from './xroadFetch.ts';

export interface PriaTransport {
  represented(u: PriaUser): Promise<PriaRepresented[]>;
  fields(u: PriaUser, clientId: number, year: number): Promise<PriaFieldDto[]>;
  activities(u: PriaUser, clientId: number, year: number, fieldExchangeId?: string): Promise<PriaActivityDto[]>;
  saveActivities(u: PriaUser, method: 'POST' | 'PUT', clientId: number, year: number, acts: PriaActivityDto[]): Promise<PriaSaveResponse>;
  deleteActivities(u: PriaUser, clientId: number, year: number, ids: string[]): Promise<PriaDeleteResponse>;
  /** u = null: päring ilma isikukoodita (klassifikaatorid seda ei nõua). */
  classifier(u: PriaUser | null, group: string): Promise<PriaClassifierItem[]>;
}

const TIMEOUT_MS = 60_000;
type Envelope = { success?: boolean; veateated?: PriaError[] };
type Query = Record<string, string | number | string[] | undefined>;

function queryString(q: Query): string {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(q)) {
    if (v === undefined) continue;
    for (const one of Array.isArray(v) ? v : [v]) p.append(k, String(one));
  }
  const s = p.toString();
  return s ? `?${s}` : '';
}


export class XRoadTransport implements PriaTransport {
  private cfg: PriaSettings;
  private fetchImpl: typeof fetch;
  constructor(cfg: PriaSettings, fetchImpl: typeof fetch = xroadFetch) { this.cfg = cfg; this.fetchImpl = fetchImpl; }

  private async call<T extends { success?: boolean; veateated?: PriaError[] }>(
    method: string, path: string, u: PriaUser | null, q: Query, body?: unknown, opts: { throwOnFailure?: boolean } = { throwOnFailure: true }
  ): Promise<T> {
    const url = `${this.cfg.securityServerUrl.replace(/\/+$/, '')}/r1/${priaSubsystem(this.cfg.serviceId)}/${path}${queryString(q)}`;
    const headers = {
      'X-Road-Client': this.cfg.xroadClient,
      ...(u ? { 'X-Road-UserId': `${countryCode2(u.country)}${u.personalCode}` } : {}), // vigane riigikood on programmeerimisviga, mitte PRIA katkestus
      accept: 'application/json',
      ...(body === undefined ? {} : { 'content-type': 'application/json' })
    };
    let res: Response;
    try {
      res = await this.fetchImpl(url, {
        method, headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(TIMEOUT_MS)
      });
    } catch (cause) {
      throw new PriaUnavailableError(undefined, { cause });
    }
    if (res.status >= 500) throw new PriaUnavailableError();
    const httpError = () => new PriaRequestError([{ kood: `HTTP_${res.status}`, kirjeldus: 'PRIA lükkas päringu tagasi' }]);
    let data: T;
    try { data = (await res.json()) as T; } catch (cause) {
      if (res.status >= 400) throw httpError();
      throw new PriaUnavailableError('PRIA vastus oli loetamatu, proovi hiljem', { cause });
    }
    // VIGA_037 tähendab ka möödunud hooaega (ee-dev 2026-12-14) — siis „proovi hiljem“ eksitaks, näita PRIA põhjust
    const closed = data.veateated?.find((e) => e.kood === 'VIGA_037');
    if (closed) throw new PriaUnavailableError(closed.kirjeldus ? `PRIA: ${closed.kirjeldus}` : undefined);
    if (res.status >= 400) throw data.veateated?.length ? new PriaRequestError(data.veateated) : httpError();
    if (opts.throwOnFailure && data.success === false) throw new PriaRequestError(data.veateated ?? []);
    return data;
  }

  async represented(u: PriaUser) {
    const r = await this.call<{ success?: boolean; veateated?: PriaError[]; esindatavad?: PriaRepresented[] } & Partial<{ length: number }>>(
      'GET', PRIA_PATHS.represented, u, { registrikoodRiik: u.country, registrikood: u.personalCode });
    // Juhendi järgi on väljund list; toeta nii paljast massiivi kui ümbrist
    return (Array.isArray(r) ? r : r.esindatavad ?? []) as PriaRepresented[];
  }
  async fields(u: PriaUser, clientId: number, year: number) {
    return (await this.call<Envelope & { pollud?: PriaFieldDto[] }>('GET', PRIA_PATHS.fields, u, { klientId: clientId, aasta: year })).pollud ?? [];
  }
  async activities(u: PriaUser, clientId: number, year: number, fieldExchangeId?: string) {
    return (await this.call<Envelope & { tegevused?: PriaActivityDto[] }>('GET', PRIA_PATHS.activities, u, { klientId: clientId, aasta: year, poldAndmevahetuseId: fieldExchangeId })).tegevused ?? [];
  }
  async saveActivities(u: PriaUser, method: 'POST' | 'PUT', clientId: number, year: number, acts: PriaActivityDto[]) {
    return this.call<PriaSaveResponse>(method, PRIA_PATHS.activities, u, {}, { klientId: clientId, aasta: year, tegevused: acts }, { throwOnFailure: false });
  }
  async deleteActivities(u: PriaUser, clientId: number, year: number, ids: string[]) {
    return this.call<PriaDeleteResponse>('DELETE', PRIA_PATHS.activities, u, { klientId: clientId, aasta: year, andmevahetuseId: ids }, undefined, { throwOnFailure: false });
  }
  async classifier(u: PriaUser | null, group: string) {
    return (await this.call<Envelope & { klassifikaatorid?: PriaClassifierItem[] }>('GET', PRIA_PATHS.classifier, u, { kood: group })).klassifikaatorid ?? [];
  }
}

/** Ettevõtte transport; null = PRIA ühendus välja lülitatud või seadistamata. */
export async function getTransport(tenantId: string): Promise<PriaTransport | null> {
  const s = await getPriaSettings();
  if (s.mode === 'off') return null;
  if (s.mode === 'mock') return demoTransportFor(tenantId);
  if (settingsProblem(s)) return null; // xroad ja xroadTest
  return new XRoadTransport(s);
}
