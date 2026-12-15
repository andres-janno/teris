// src/server/pria/registries.ts — PRIA avaandmete registrid (taimekaitsevahendid, väetised, sordid): parserid,
// sünkroniseerimine ja öine ajasti. Platvormi tabelid; registrist kadunud kirje jääb alles activeInRegister=false.
import { XMLParser } from 'fast-xml-parser';
import { prisma } from '../db.ts';
import { parsePppUses } from './pppUses.ts';
import { getPriaSettings, isXroadMode, settingsProblem } from './settings.ts';
import { XRoadTransport } from './transport.ts';
import { refreshClassifiersFromPria, CLASSIFIERS_EMPTY_ERROR } from './classifiers.ts';

export const REGISTRY_URLS = {
  PLANT_PROTECTION: 'https://avaandmed.agri.ee/avaandmed/taimekaitse/Taimekaitsevahendid.xml',
  FERTILIZER: 'https://avaandmed.agri.ee/avaandmed/vaetised/vaetised.xml',
  VARIETY: 'https://avaandmed.agri.ee/avaandmed/sordid/sordid.xml'
} as const;
export type RegistrySource = keyof typeof REGISTRY_URLS;

// htmlEntities: sordiregister kodeerib täpitähed numbriliste viidetena (&#xF6; → ö); vaikimisi neid ei teisendata
const parser = new XMLParser({ ignoreAttributes: true, removeNSPrefix: true, parseTagValue: false, trimValues: true, htmlEntities: true,
  isArray: (name) => ['Taimekaitsevahend', 'Toimeaine', 'row', 'koostisosa', 'osakaal'].includes(name) });
const arr = <T>(v: T | T[] | undefined): T[] => (v === undefined ? [] : Array.isArray(v) ? v : [v]);
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);
const num = (v: unknown): number | null => { const n = Number(str(v)); return str(v) !== null && Number.isFinite(n) ? n : null; };
const fmt = (n: number) => String(Math.round(n * 1000) / 1000);
// Toimeaine sees on samanimeline element (nimi); isArray teeb selle massiiviks, võta esimene.
const first = (v: unknown): unknown => (Array.isArray(v) ? v[0] : v);

export function parsePlantProtection(xml: string) {
  const doc = parser.parse(xml);
  return arr<any>(doc.Taimekaitsevahendid?.Taimekaitsevahend).map((t) => ({
    regNo: str(t.RegistreerimiseNumber)!,
    name: str(t.TaimekaitsevahendiNimi)!,
    kind: str(t.TaimekaitsevahendiLiik),
    activeIngredients: arr<any>(t.Toimeained?.Toimeaine).map((a) => [str(first(a.Toimeaine)), num(a.Sisaldus) !== null ? `${fmt(num(a.Sisaldus)!)} ${str(a.Uhik) ?? ''}`.trim() : null].filter(Boolean).join(' ')).join('; ') || null
  })).filter((r) => r.regNo && r.name);
}

export function parseFertilizers(xml: string) {
  const doc = parser.parse(xml);
  return arr<any>(doc.avaandmed_vaetised_v?.row).map((r) => {
    const names = arr<unknown>(r.koostisosad?.koostisosa).map(str);
    const shares = arr<unknown>(r.koostisosad?.osakaal).map(num);
    const pct = (el: string) => { const i = names.indexOf(el); return i >= 0 ? shares[i] ?? null : null; };
    return { regNo: str(r.register_nr)!, name: str(r.kaubandus_nimi) ?? str(r.nimi)!, kind: str(r.liik_nimi), registerType: str(r.register_tyyp), nPct: pct('N'), pPct: pct('P'), kPct: pct('K') };
  }).filter((r) => r.regNo && r.name);
}

export function parseVarieties(xml: string) {
  const doc = parser.parse(xml);
  return arr<any>(doc.avaandmed_sordid_v?.row).map((r) => ({ srid: Number(str(r.srid)), name: str(r.sordinimi)!, species: str(r.liiginimi), status: str(r.sordilehestaatus) }))
    .filter((r) => Number.isInteger(r.srid) && r.name);
}

const CHUNK = 200;
const EMPTY_SOURCE = 'Allikas oli tühi — kirjeid ei muudetud';
const USES_SHRUNK_SOURCE = 'Allikas sisaldab kasutusalasid üle poole vähem kui praegu';
const NO_USES_SOURCE = 'Allikas ei sisaldanud ühtegi kasutusala — kirjeid ei muudetud';

/** Uuendab allika tabeli. opts.onlyIds piirab „kadunud“ märkimise (testid). Tagastab ridade arvu allikas. */
export async function syncRegistrySource(source: RegistrySource, xml: string, opts: { onlyIds?: (string | number)[]; now?: Date; onUnread?: (n: number) => void } = {}): Promise<number> {
  if (source === 'VARIETY') {
    const rows = parseVarieties(xml);
    if (!rows.length) throw new Error(EMPTY_SOURCE);
    for (let i = 0; i < rows.length; i += CHUNK) await prisma.$transaction(rows.slice(i, i + CHUNK).map((r) =>
      prisma.priaVariety.upsert({ where: { srid: r.srid }, update: { ...r, activeInRegister: true }, create: { ...r } })));
    await prisma.priaVariety.updateMany({ where: { srid: { notIn: rows.map((r) => r.srid), ...(opts.onlyIds ? { in: opts.onlyIds as number[] } : {}) }, activeInRegister: true }, data: { activeInRegister: false } });
    return rows.length;
  }
  if (source === 'FERTILIZER') {
    const rows = parseFertilizers(xml);
    if (!rows.length) throw new Error(EMPTY_SOURCE);
    for (let i = 0; i < rows.length; i += CHUNK) await prisma.$transaction(rows.slice(i, i + CHUNK).map((r) =>
      prisma.priaFertilizer.upsert({ where: { regNo: r.regNo }, update: { ...r, activeInRegister: true }, create: { ...r } })));
    await prisma.priaFertilizer.updateMany({ where: { regNo: { notIn: rows.map((r) => r.regNo), ...(opts.onlyIds ? { in: opts.onlyIds as string[] } : {}) }, activeInRegister: true }, data: { activeInRegister: false } });
    return rows.length;
  }
  const rows = parsePlantProtection(xml);
  if (!rows.length) throw new Error(EMPTY_SOURCE);
  const parsed = parsePppUses(xml);
  // kaitse: kui register tuleb ilma ühegi kasutusalata (formaat muutunud), ära kustuta vanu
  if (!parsed.products.some((p) => p.uses.length)) throw new Error(NO_USES_SOURCE);
  // kaitse: kui kasutusalade arv langeb alla poole praegusest, on allikas tõenäoliselt poolik — vanu ridu ei puudutata
  const newUseCount = parsed.products.reduce((n, p) => n + p.uses.length, 0);
  const storedUseCount = await prisma.priaPlantProtectionUse.count(opts.onlyIds ? { where: { product: { regNo: { in: opts.onlyIds as string[] } } } } : undefined);
  if (storedUseCount > 0 && newUseCount < storedUseCount * 0.5) throw new Error(`${USES_SHRUNK_SOURCE}: ${newUseCount} uut vs ${storedUseCount} praegust — kirjeid ei muudetud`);
  const extra = new Map(parsed.products.map((p) => [p.regNo, p]));
  const now = opts.now ?? new Date();
  for (let i = 0; i < rows.length; i += CHUNK) {
    const chunk = rows.slice(i, i + CHUNK);
    await prisma.$transaction(chunk.map((r) => {
      const authorizationEndsAt = extra.get(r.regNo)?.authorizationEndsAt ?? null;
      return prisma.priaPlantProtectionProduct.upsert({ where: { regNo: r.regNo },
        update: { ...r, authorizationEndsAt, activeInRegister: true, inactiveSince: null },
        create: { ...r, authorizationEndsAt } });
    }));
    const products = await prisma.priaPlantProtectionProduct.findMany({ where: { regNo: { in: chunk.map((r) => r.regNo) } }, select: { id: true, regNo: true } });
    const idByReg = new Map(products.map((p) => [p.regNo, p.id]));
    const data = chunk.flatMap((r) => (extra.get(r.regNo)?.uses ?? []).map((u) => ({ ...u, productId: idByReg.get(r.regNo)! })));
    await prisma.$transaction([
      prisma.priaPlantProtectionUse.deleteMany({ where: { productId: { in: products.map((p) => p.id) } } }),
      prisma.priaPlantProtectionUse.createMany({ data })
    ]);
  }
  const gone = await prisma.priaPlantProtectionProduct.findMany({
    where: { regNo: { notIn: rows.map((r) => r.regNo), ...(opts.onlyIds ? { in: opts.onlyIds as string[] } : {}) }, activeInRegister: true }, select: { id: true } });
  if (gone.length) await prisma.$transaction([
    prisma.priaPlantProtectionProduct.updateMany({ where: { id: { in: gone.map((g) => g.id) } }, data: { activeInRegister: false, inactiveSince: now } }),
    prisma.priaPlantProtectionUse.deleteMany({ where: { productId: { in: gone.map((g) => g.id) } } })
  ]);
  opts.onUnread?.(parsed.unreadFields);
  return rows.length;
}

export type RegistryDeps = { fetchText: (url: string) => Promise<string>; now: () => Date };
const defaultDeps: RegistryDeps = {
  fetchText: async (url) => { const r = await fetch(url, { signal: AbortSignal.timeout(120_000) }); if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.text(); },
  now: () => new Date()
};
const MIN_HOURS_BETWEEN_RUNS = 20;
let running = false;
export const isRegistryLoadRunning = () => running;

/** Laeb kõik kolm allikat; force=false jätab vahele allika, mis õnnestus viimase 20 h jooksul. Viga ei peata teisi allikaid. */
export async function runRegistryLoad(deps: RegistryDeps = defaultDeps, opts: { force?: boolean } = {}): Promise<void> {
  if (running) return;
  running = true;
  try {
    for (const source of Object.keys(REGISTRY_URLS) as RegistrySource[]) {
      const now = deps.now();
      const prev = await prisma.priaRegistrySync.findUnique({ where: { source } });
      if (!opts.force && prev?.lastSuccessAt && now.getTime() - prev.lastSuccessAt.getTime() < MIN_HOURS_BETWEEN_RUNS * 3_600_000) continue;
      try {
        let unread = 0;
        const count = await syncRegistrySource(source, await deps.fetchText(REGISTRY_URLS[source]), { now, onUnread: (n) => { unread = n; } });
        if (unread > 0) console.warn(`pria registry ${source}: ${unread} lugemata välja (tundmatu või vigane sisu)`);
        await prisma.priaRegistrySync.upsert({ where: { source }, update: { lastAttemptAt: now, lastSuccessAt: now, rowCount: count, lastError: null, unreadFields: unread }, create: { source, lastAttemptAt: now, lastSuccessAt: now, rowCount: count, unreadFields: unread } });
      } catch (e) {
        const msg = String((e as Error).message ?? e).slice(0, 500);
        await prisma.priaRegistrySync.upsert({ where: { source }, update: { lastAttemptAt: now, lastError: msg }, create: { source, lastAttemptAt: now, lastError: msg } });
      }
    }
    await refreshClassifiersIfXroad(deps.now(), opts.force);
  } finally { running = false; }
}

/** X-tee režiimis klassifikaatorid PRIA-st (isikukoodi pole vaja); viga salvestub CLASSIFIERS reale. */
async function refreshClassifiersIfXroad(now: Date, force?: boolean): Promise<void> {
  const s = await getPriaSettings().catch(() => null);
  if (!s || !isXroadMode(s.mode) || settingsProblem(s)) return;
  try {
    await refreshClassifiersFromPria(new XRoadTransport(s), null, now, { force });
  } catch (e) {
    const msg = String((e as Error).message ?? e).slice(0, 500);
    if (msg !== CLASSIFIERS_EMPTY_ERROR) await prisma.priaRegistrySync.upsert({ where: { source: 'CLASSIFIERS' }, update: { lastAttemptAt: now, lastError: msg }, create: { source: 'CLASSIFIERS', lastAttemptAt: now, lastError: msg } });
  }
}

export function startPriaRegistryScheduler(): void {
  const tick = () => {
    const hour = Number(new Date().toLocaleString('en-US', { timeZone: 'Europe/Tallinn', hour: 'numeric', hour12: false }));
    if (hour < 4 || hour > 6) return;
    runRegistryLoad().catch((err) => console.error('pria registry load failed:', err));
  };
  setInterval(tick, 60 * 60_000).unref();
}

export async function registryStatus() {
  const rows = await prisma.priaRegistrySync.findMany({ orderBy: { source: 'asc' } });
  return rows.map((r) => ({ source: r.source, lastAttemptAt: r.lastAttemptAt?.toISOString() ?? null, lastSuccessAt: r.lastSuccessAt?.toISOString() ?? null, rowCount: r.rowCount, lastError: r.lastError, unreadFields: r.unreadFields }));
}
