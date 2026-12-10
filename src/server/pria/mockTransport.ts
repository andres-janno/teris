// src/server/pria/mockTransport.ts — PRIA aseaine: mälus põllud/tegevused/esindatavad, juhendi kontrollid.
// Testides otse; platvormi režiimil „mock“ ettevõtte demo (põllud Terise hooaegadest), et vaadet saaks enne X-teed läbi klõpsida.
import { createHash } from 'crypto';
import { prisma, authDb } from '../db.ts';
import { PriaUnavailableError, type PriaActivityDto, type PriaClassifierItem, type PriaDeleteResponse, type PriaError,
  type PriaFieldDto, type PriaRepresented, type PriaSaveResponse, type PriaUser } from './types.ts';
import type { PriaTransport } from './transport.ts';
import { activityWindow } from './time.ts';

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const err = (kood: string, kirjeldus: string): PriaError => ({ kood, kirjeldus });

export class MockPriaTransport implements PriaTransport {
  representedList: PriaRepresented[] = [];
  fieldsByYear = new Map<number, PriaFieldDto[]>();
  stored: (PriaActivityDto & { aasta: number })[] = [];
  classifiers = new Map<string, PriaClassifierItem[]>();
  closed = false;
  dropNextResponse = false;
  /** Järgmise salvestuse vastus jätab nii mitu esimest salvestatud tegevust nii salvestatud kui vigaste loendist välja (tegevus salvestatakse) — mitmetähenduslik tulemus. */
  omitNextSaved = 0;
  /** true = fields() geom on juba WGS84 (demo Terise hooaegadest); PRIA päris vastus on EPSG:3301. */
  geomIsWgs84 = false;
  /** Kutsutakse esimesel aasta põldude päringul (demo täidab Terise hooaegadest). */
  onFirstFields?: (year: number) => Promise<PriaFieldDto[]>;

  private guard() { if (this.closed) throw new PriaUnavailableError(); }
  private drop() { if (this.dropNextResponse) { this.dropNextResponse = false; throw new PriaUnavailableError('Ühendus katkes'); } }

  async represented(_u: PriaUser) { this.guard(); return this.representedList; }
  async fields(_u: PriaUser, _c: number, year: number) {
    this.guard();
    if (!this.fieldsByYear.has(year) && this.onFirstFields) this.fieldsByYear.set(year, await this.onFirstFields(year));
    return this.fieldsByYear.get(year) ?? [];
  }
  async activities(_u: PriaUser, _c: number, year: number, fieldExchangeId?: string) {
    this.guard();
    return this.stored.filter((a) => a.aasta === year && (!fieldExchangeId || a.poldAndmevahetuseId === fieldExchangeId)).map((a) => ({ ...a }));
  }
  async classifier(_u: PriaUser | null, group: string) { this.guard(); return this.classifiers.get(group) ?? []; }

  private validate(a: PriaActivityDto, year: number, method: 'POST' | 'PUT'): PriaError | null {
    const field = (this.fieldsByYear.get(year) ?? []).find((f) => f.andmevahetuseId === a.poldAndmevahetuseId);
    if (a.pindala == null || !a.tegevus) return err('VIGA_038', 'Sisendis puuduvad kohustuslikud väljad');
    if (a.andmevahetuseId && !UUID_V4.test(a.andmevahetuseId)) return err('VIGA_007', 'Sisendiks antud UUID on vigane, palun kontrollige andmeid');
    if (a.markused && a.markused.length > 1500) return err('VIGA_039', 'Märkused ei tohi olla pikemad kui 1500 märki');
    if (!field) return err('VIGA_014', 'Sisendiks antud andmevahetuse ID-ga põldu ei leitud');
    const w = activityWindow(year);
    if (a.algus < w.fromMs || a.lopp > w.toMs || a.algus > a.lopp) return err('VIGA_009', 'Tegevuse kuupäev ei sobi valitud hooajaga');
    if (a.pindala > 2 * field.poldPindala) return err('VIGA_013', 'Tegevuse pindala ei tohi olla üle kahe korra suurem kui põllu pindala');
    if (method === 'PUT' && !this.stored.some((s) => s.andmevahetuseId === a.andmevahetuseId)) return err('VIGA_018', 'Ülekirjutatavat kirjet ei leitud');
    return null;
  }

  async saveActivities(_u: PriaUser, method: 'POST' | 'PUT', _c: number, year: number, acts: PriaActivityDto[]): Promise<PriaSaveResponse> {
    this.guard();
    // Demo: põllud laetakse ka saatmisel (pärast serveri taaskäivitust pole „Too PRIA andmed“ neid mällu toonud)
    if (!this.fieldsByYear.has(year) && this.onFirstFields) this.fieldsByYear.set(year, await this.onFirstFields(year));
    const saved: PriaActivityDto[] = [];
    const failed: PriaSaveResponse['vigasedTegevused'] = [];
    for (const a of acts) {
      const e = this.validate(a, year, method);
      if (e) { failed.push({ ...a, veateated: [e] }); continue; }
      const row = { ...a, andmevahetuseId: a.andmevahetuseId || crypto.randomUUID(), aasta: year, olek: 'SISESTATUD' };
      if (method === 'PUT') this.stored = this.stored.map((s) => (s.andmevahetuseId === row.andmevahetuseId ? row : s));
      else this.stored.push(row);
      if (this.omitNextSaved > 0) this.omitNextSaved--;
      else saved.push({ ...row });
    }
    this.drop();
    return { success: failed.length === 0, salvestatudTegevused: saved, vigasedTegevused: failed };
  }

  async deleteActivities(_u: PriaUser, _c: number, year: number, ids: string[]): Promise<PriaDeleteResponse> {
    this.guard();
    const done: string[] = [];
    const failed: NonNullable<PriaDeleteResponse['vigasedTegevused']> = [];
    for (const id of ids) {
      if (this.stored.some((s) => s.andmevahetuseId === id && s.aasta === year)) { this.stored = this.stored.filter((s) => s.andmevahetuseId !== id); done.push(id); }
      else failed.push({ tegevus: id, veateated: [err('VIGA_035', 'Sellise andmevahetuse ID ja klient ID-ga kirjet ei leitud')] });
    }
    this.drop();
    return { success: failed.length === 0, kustutatudTegevused: done, vigasedTegevused: failed };
  }
}

/** Sama sisend → sama UUID v4 kuju (demo põldude stabiilne andmevahetuseId). */
export function stableUuid(seed: string): string {
  const h = createHash('sha256').update(seed).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-${'89ab'[parseInt(h[16], 16) % 4]}${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

const demos = new Map<string, MockPriaTransport>();

/** Režiim „mock“: ettevõtte demo-PRIA (protsessi mälus; taaskäivitus tühjendab tegevused). */
export async function demoTransportFor(tenantId: string): Promise<MockPriaTransport> {
  let m = demos.get(tenantId);
  if (m) return m;
  m = new MockPriaTransport();
  m.geomIsWgs84 = true;
  const tenant = await authDb().tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { name: true, registryCode: true } });
  m.representedList = [{ id: 1, nimi: tenant.name, registrikood: tenant.registryCode, isikukood: null, onVaatamiseOigus: true, onSisestamiseOigus: true, onEsitamineOigus: true, onTaielikVolitus: true }];
  m.onFirstFields = async (year) => {
    const seasons = await prisma.fieldSeason.findMany({ where: { year }, include: { field: { select: { fieldCode: true } } } });
    return seasons.map((s) => ({
      aasta: year, andmevahetuseId: stableUuid(`${tenantId}:${s.id}`), geom: s.geometry as unknown as GeoJSON.Geometry,
      massiivXyId: s.field.fieldCode, poldNr: s.num ?? String(s.id), poldPindala: s.areaHa, pollukultuur: null
    }));
  };
  // Taaskäivitus tühjendab mälu: varem demosse saadetud tegevused taastatakse Terise saatmise kirjetest
  const sent = await prisma.priaActivitySync.findMany({ where: { sentHash: { not: null }, status: { not: 'DELETED' } }, select: { exchangeId: true, year: true, sentPayload: true } });
  for (const r of sent) {
    if (r.sentPayload && typeof r.sentPayload === 'object') m.stored.push({ ...(r.sentPayload as unknown as PriaActivityDto), andmevahetuseId: r.exchangeId, aasta: r.year });
  }
  demos.set(tenantId, m);
  return m;
}
