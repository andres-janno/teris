// src/server/pria/priaApi.ts — /api/pria/*: õigus, isikukood, toomine, sidumine, koondvaade, saatmine, registrid.
import type { IncomingMessage, ServerResponse } from 'http';
import { prisma, authDb, requireTenantId, tenantTransaction } from '../db.ts';
import { json, parseBody } from '../http.ts';
import { sessionUserOf } from '../authGate.ts';
import { isValidPersonalCode, maskPersonalCode } from '../../services/personalCode.ts';
import { getTransport, type PriaTransport } from './transport.ts';
import { getPriaAccess, clearPriaAccess } from './access.ts';
import { fetchPriaData } from './fetchPria.ts';
import { sendToPria } from './sync.ts';
import { buildOverview, entriesPriaStatus, entryPriaState } from './overview.ts';
import { matchFields } from './fieldMatch.ts';
import { loadClassifierIndex } from './classifiers.ts';
import { suggestRegistryMatches } from './registryMatch.ts';
import { PriaRequestError, PriaUnavailableError } from './types.ts';

let testTransport: PriaTransport | null | undefined;
/** Testid: undefined = päris seaded, null = „väljas“, objekt = see transport. */
export function setTransportForTest(t: PriaTransport | null | undefined) { testTransport = t; }
const transportFor = async () => (testTransport !== undefined ? testTransport : getTransport(requireTenantId()));

const fail = (res: ServerResponse, message: string, status: number) => { json(res, { error: message }, status); return true; };
const yearOf = (v: unknown) => { const y = Number(v); return Number.isInteger(y) && y >= 2000 && y <= 2100 ? y : null; };
const COUNTRIES = ['EST', 'FIN', 'LVA', 'LTU'];
const SEASON_LINK = /^\/api\/pria\/field-links\/(\d{1,9})$/;
const ENTRY_STATE = /^\/api\/pria\/entry\/([\w-]{1,64})$/;

/** Teenuse vead → HTTP: `.status` (nt saatmise lukk 409), PRIA katkestus 503, PRIA tagasilükkamine 422. Muu läheb üldisele veakäsitlejale (ilma stack'ita). */
function mapError(res: ServerResponse, e: unknown): boolean {
  if (e instanceof PriaUnavailableError) return fail(res, 'PRIA ei võta praegu vastu, proovi hiljem', 503);
  if (e instanceof PriaRequestError) { json(res, { error: `PRIA lükkas päringu tagasi: ${e.message}`, errors: e.errors }, 422); return true; }
  const status = (e as { status?: unknown } | null)?.status;
  if (e instanceof Error && typeof status === 'number' && status >= 400 && status < 600) return fail(res, e.message, status);
  throw e;
}

export async function handlePriaApi(req: IncomingMessage, res: ServerResponse, pathname: string, method: string, url: URL): Promise<boolean> {
  if (!pathname.startsWith('/api/pria/')) return false;
  const user = sessionUserOf(req);
  if (!user) return fail(res, 'Sisselogimine on vajalik', 401);
  if (user.tenantId !== requireTenantId()) return fail(res, 'Ligipääs puudub', 403);
  try {
    return await route(req, res, pathname, method, url, user);
  } catch (e) {
    return mapError(res, e);
  }
}

async function route(req: IncomingMessage, res: ServerResponse, pathname: string, method: string, url: URL, user: NonNullable<ReturnType<typeof sessionUserOf>>): Promise<boolean> {
  const priaUser = () => ({ country: user.personalCodeCountry ?? 'EST', personalCode: user.personalCode! });
  const access = async () => getPriaAccess(user, await transportFor());
  // PRIA-ga suhtlevad teekonnad: seadistamata või PRIA kinni → selge keeldumine
  const refusal = (a: Awaited<ReturnType<typeof access>>) => ('clientId' in a ? null : fail(res, a.message, a.state === 'NOT_CONFIGURED' || a.state === 'UNAVAILABLE' ? 503 : 403));

  if (pathname === '/api/pria/access' && method === 'GET') return json(res, await access()), true;

  if (pathname === '/api/pria/personal-code' && method === 'PUT') {
    const b = await parseBody(req, 2_000);
    const code = b?.personalCode == null || b.personalCode === '' ? null : String(b.personalCode).trim();
    const country = COUNTRIES.includes(b?.country) ? b.country : 'EST';
    if (code && !isValidPersonalCode(code, country)) return fail(res, 'Isikukood on vigane: lubatud on ainult tähed (A-Z), numbrid ja märgid + - *, ilma tühikuta', 400);
    try {
      await prisma.user.update({ where: { id: user.id }, data: { personalCode: code, personalCodeCountry: country } });
    } catch (e) {
      // Prisma veateade sisaldab päringu andmeid (isikukoodi): üldisele veakäsitlejale läheb ainult kood, mitte andmed
      throw Object.assign(new Error('Isikukoodi salvestamine ebaõnnestus'), { status: 500, prismaCode: (e as { code?: string } | null)?.code });
    }
    clearPriaAccess(user.id);
    return json(res, { personalCodeMasked: code ? maskPersonalCode(code) : null }), true;
  }

  if (pathname === '/api/pria/client' && method === 'POST') {
    if (!user.isAdmin) return fail(res, 'Ainult admin saab PRIA kliendi valida', 403);
    const t = await transportFor();
    if (!t) return fail(res, 'PRIA ühendus pole seadistatud', 503);
    if (!user.personalCode) return fail(res, 'Lisa enne oma isikukood', 400);
    const id = Number((await parseBody(req, 2_000))?.clientId);
    // Esindatavate loend värskelt PRIA-st igas seisus (ka siis, kui klient on juba valitud ja seda tuleb parandada)
    const represented = await t.represented(priaUser());
    if (!Number.isSafeInteger(id) || !represented.some((c) => c.id === id)) return fail(res, 'Seda PRIA klienti sinu esindatavate seas pole', 400);
    await authDb().tenant.update({ where: { id: requireTenantId() }, data: { priaClientId: BigInt(id) } });
    clearPriaAccess();
    return json(res, { success: true }), true;
  }

  if (pathname === '/api/pria/overview' && method === 'GET') {
    const year = yearOf(url.searchParams.get('year'));
    if (!year) return fail(res, 'Aasta puudub', 400);
    return json(res, await buildOverview(year)), true;
  }

  if (pathname === '/api/pria/fetch' && method === 'POST') {
    const year = yearOf((await parseBody(req, 2_000))?.year);
    if (!year) return fail(res, 'Aasta puudub', 400);
    const a = await access();
    if (a.state !== 'OK' && a.state !== 'VIEW_ONLY') return refusal(a)!;
    return json(res, await fetchPriaData({ year, user: priaUser(), userName: user.displayName || user.username, clientId: a.clientId, transport: (await transportFor())! })), true;
  }

  if (pathname === '/api/pria/send' && method === 'POST') {
    const b = await parseBody(req, 200_000);
    const year = yearOf(b?.year);
    const entryIds = Array.isArray(b?.entryIds) ? b.entryIds.map(String).slice(0, 2000) : [];
    const syncIds = Array.isArray(b?.syncIds) ? b.syncIds.map(String).slice(0, 2000) : [];
    if (!year) return fail(res, 'Aasta puudub', 400);
    const a = await access();
    if (a.state === 'VIEW_ONLY') return fail(res, 'Sul on PRIA-s ainult vaatamise õigus', 403);
    if (a.state !== 'OK') return refusal(a)!;
    return json(res, await sendToPria({ year, entryIds, syncIds, user: priaUser(), userId: user.id, clientId: a.clientId, transport: (await transportFor())! })), true;
  }

  if (pathname === '/api/pria/field-links' && method === 'GET') {
    const year = yearOf(url.searchParams.get('year'));
    if (!year) return fail(res, 'Aasta puudub', 400);
    const [seasons, priaFields, lockedSeason] = await Promise.all([
      prisma.fieldSeason.findMany({ where: { year }, include: { field: { select: { name: true, fieldCode: true } } }, orderBy: { id: 'asc' } }),
      prisma.priaField.findMany({ where: { year }, orderBy: { fieldNo: 'asc' } }),
      prisma.season.findFirst({ where: { year, isLocked: true }, select: { id: true } })
    ]);
    const { suggestions } = matchFields(
      seasons.map((s) => ({ seasonId: s.id, fieldCode: s.field.fieldCode, num: s.num, geometry: s.geometry, priaFieldId: s.priaFieldId, priaLinkMode: s.priaLinkMode })),
      priaFields.map((p) => ({ id: p.id, blockId: p.blockId, fieldNo: p.fieldNo, geometry: p.geometry })));
    return json(res, {
      seasons: seasons.map((s) => ({ seasonId: s.id, fieldName: s.field.name, num: s.num, fieldCode: s.field.fieldCode, areaHa: s.areaHa, geometry: s.geometry, priaFieldId: s.priaFieldId, linkMode: s.priaLinkMode })),
      priaFields: priaFields.map((p) => ({ id: p.id, fieldNo: p.fieldNo, blockId: p.blockId, areaHa: p.areaHa, geometry: p.geometry })),
      suggestions,
      locked: lockedSeason !== null
    }), true;
  }

  const link = SEASON_LINK.exec(pathname);
  if (link && method === 'PUT') {
    if (!user.isAdmin) return fail(res, 'Põlde saab PRIA põldudega siduda ainult admin', 403);
    const b = await parseBody(req, 2_000);
    const priaFieldId = b?.priaFieldId ? String(b.priaFieldId) : null;
    const mode = b?.mode === 'CONFIRMED' ? 'CONFIRMED' : 'MANUAL';
    const season = await prisma.fieldSeason.findUnique({ where: { id: Number(link[1]) }, select: { id: true, year: true } });
    if (!season) return fail(res, 'Hooaega ei leitud', 404);
    if (priaFieldId) {
      const pf = await prisma.priaField.findUnique({ where: { id: priaFieldId }, select: { year: true } });
      if (!pf || pf.year !== season.year) return fail(res, 'PRIA põldu ei leitud', 404);
    }
    // Vana sidumise eemaldus ja uus sidumine ühes tehingus: pooleli jäänud viga ei jäta põldu sidumata
    const locked = await tenantTransaction(async (tx) => {
      if (await tx.season.findFirst({ where: { year: season.year, isLocked: true }, select: { id: true } })) return true;
      if (priaFieldId) await tx.fieldSeason.updateMany({ where: { priaFieldId, id: { not: season.id } }, data: { priaFieldId: null, priaLinkMode: null } });
      await tx.fieldSeason.update({ where: { id: season.id }, data: { priaFieldId, priaLinkMode: priaFieldId ? mode : null } });
      return false;
    });
    if (locked) return fail(res, `Hooaeg ${season.year} on lukus — põldude sidumist ei saa muuta`, 403);
    return json(res, { success: true }), true;
  }

  // Mitme kande olek (kandekaardid): ?ids=a,b
  if (pathname === '/api/pria/entry-states' && method === 'GET') {
    const ids = String(url.searchParams.get('ids') ?? '').split(',').map((s) => s.trim()).filter((s) => /^[\w-]{1,64}$/.test(s)).slice(0, 500);
    return json(res, await entriesPriaStatus(ids)), true;
  }

  const es = ENTRY_STATE.exec(pathname);
  if (es && method === 'GET') {
    const state = await entryPriaState(es[1]);
    return state ? (json(res, state), true) : fail(res, 'Kannet ei leitud või sellel pole PRIA tegevust', 404);
  }

  if (pathname === '/api/pria/classifier' && method === 'GET') {
    return json(res, (await loadClassifierIndex()).list(String(url.searchParams.get('group') ?? ''))), true;
  }

  if (pathname === '/api/pria/registry' && method === 'GET') {
    const q = String(url.searchParams.get('q') ?? '').trim();
    const kind = url.searchParams.get('kind');
    const where = { ...(q ? { name: { contains: q, mode: 'insensitive' as const } } : {}) };
    if (kind === 'PLANT_PROTECTION') return json(res, (await prisma.priaPlantProtectionProduct.findMany({ where, take: 30, orderBy: [{ activeInRegister: 'desc' }, { name: 'asc' }] }))
      .map((r) => ({ id: r.id, name: r.name, regNo: r.regNo, detail: [r.kind, r.activeIngredients].filter(Boolean).join(' · '), active: r.activeInRegister }))), true;
    if (kind === 'FERTILIZER') return json(res, (await prisma.priaFertilizer.findMany({ where, take: 30, orderBy: [{ activeInRegister: 'desc' }, { name: 'asc' }] }))
      .map((r) => ({ id: r.id, name: r.name, regNo: r.regNo, detail: r.kind ?? '', active: r.activeInRegister }))), true;
    if (kind === 'VARIETY') return json(res, (await prisma.priaVariety.findMany({ where, take: 30, orderBy: [{ activeInRegister: 'desc' }, { name: 'asc' }] }))
      .map((r) => ({ id: r.id, name: r.name, regNo: String(r.srid), detail: r.species ?? '', active: r.activeInRegister }))), true;
    return fail(res, 'Tundmatu register', 400);
  }

  if (pathname === '/api/pria/registry-matches') {
    if (!user.isAdmin) return fail(res, 'Ainult admin', 403);
    if (method === 'GET') return json(res, await suggestRegistryMatches()), true;
    if (method === 'POST') {
      const b = await parseBody(req, 200_000);
      if (!Array.isArray(b?.items) || b.items.length > 2000) return fail(res, 'Vasteid on vigane või liiga palju', 400);
      const KINDS = ['PLANT_PROTECTION', 'FERTILIZER', 'VARIETY'];
      const items = [] as { kind: string; targetId: string; registryId: string }[];
      for (const it of b.items) {
        if (!it || typeof it !== 'object' || !KINDS.includes(it.kind) || !it.targetId || !it.registryId) return fail(res, 'Vastete sisend on vigane', 400);
        items.push({ kind: it.kind, targetId: String(it.targetId), registryId: String(it.registryId) });
      }
      // Registrikirjed peavad olema olemas (üks päring tabeli kohta)
      const idsOf = (kind: string) => [...new Set(items.filter((i) => i.kind === kind).map((i) => i.registryId))];
      const known = new Set<string>();
      const found = await Promise.all([
        prisma.priaPlantProtectionProduct.findMany({ where: { id: { in: idsOf('PLANT_PROTECTION') } }, select: { id: true } }),
        prisma.priaFertilizer.findMany({ where: { id: { in: idsOf('FERTILIZER') } }, select: { id: true } }),
        prisma.priaVariety.findMany({ where: { id: { in: idsOf('VARIETY') } }, select: { id: true } })
      ]);
      ['PLANT_PROTECTION', 'FERTILIZER', 'VARIETY'].forEach((k, n) => found[n].forEach((r) => known.add(`${k}:${r.id}`)));
      if (items.some((i) => !known.has(`${i.kind}:${i.registryId}`))) return fail(res, 'Registrikirjet ei leitud: värskenda registrit ja proovi uuesti', 400);
      const updated = await tenantTransaction(async (tx) => {
        let n = 0;
        for (const it of items) {
          if (it.kind === 'PLANT_PROTECTION') n += (await tx.article.updateMany({ where: { id: it.targetId }, data: { priaPlantProtectionId: it.registryId, priaOffRegister: false } })).count;
          else if (it.kind === 'FERTILIZER') n += (await tx.article.updateMany({ where: { id: it.targetId }, data: { priaFertilizerId: it.registryId, priaOffRegister: false } })).count;
          else n += (await tx.cropVariety.updateMany({ where: { id: it.targetId }, data: { priaVarietyId: it.registryId } })).count;
        }
        return n;
      });
      return json(res, { updated }), true;
    }
  }
  return false;
}
