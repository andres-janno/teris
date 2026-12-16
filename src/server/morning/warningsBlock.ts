// src/server/morning/warningsBlock.ts — „Hoiatused“: ainult tegevust vajavad asjad; punased enne. Ettevõtte kontekstis.
import { prisma } from '../db.ts';
import { checkPppForSeasons } from '../ppp/batch.ts';
import { buildOverview } from '../pria/overview.ts';
import { getPriaSettings } from '../pria/settings.ts';
import type { SummaryLink, WarningRow, WarningsBlock } from '../../types/morning.ts';
import { addDays, daysBetween, fmtDate, fmtNum } from './days.ts';
import { loadPppPlans } from './pppPlans.ts';

export const MAX_WARNING_ROWS = 10;
const UNSENT_AFTER_DAYS = 7;
const LICENSE_WARN_DAYS = 60;
const REGISTRY_STALE_DAYS = 14;

export function capWarnings(rows: WarningRow[], max = MAX_WARNING_ROWS): WarningsBlock {
  const sorted = [...rows.filter((r) => r.severity === 'error'), ...rows.filter((r) => r.severity === 'warning')];
  return { rows: sorted.slice(0, max), hidden: Math.max(0, sorted.length - max), redCount: rows.filter((r) => r.severity === 'error').length };
}

type PriaRow = Awaited<ReturnType<typeof buildOverview>>['rows'][number];
export interface WarningDeps {
  priaEnabled: () => Promise<boolean>;
  priaRows: (year: number) => Promise<PriaRow[]>;
  registryAsOf: () => Promise<Date | null>;
}
export const defaultWarningDeps: WarningDeps = {
  priaEnabled: async () => (await getPriaSettings()).mode !== 'off',
  priaRows: async (year) => (await buildOverview(year)).rows,
  registryAsOf: async () => (await prisma.priaRegistrySync.findUnique({ where: { source: 'PLANT_PROTECTION' } }))?.lastSuccessAt ?? null
};

const day = (s: string) => new Date(`${s}T00:00:00Z`);

/** Taimekaitsekontrolli vead: kanded viimasest 14 päevast ja plaanid (kanneteta tööd) alates 30 päeva tagant kuni 7 päeva ette. */
async function pppRows(today: string): Promise<WarningRow[]> {
  const select = { id: true, fieldSeason: { select: { id: true, year: true, field: { select: { name: true } } } }, workType: { select: { name: true } } } as const;
  const [entries, plans] = await Promise.all([
    prisma.workEntry.findMany({ where: { date: { gte: day(addDays(today, -14)), lte: day(today) } }, select: { id: true, date: true, fieldWork: { select } } }),
    prisma.fieldWork.findMany({
      where: {
        status: { not: 'DONE' }, entries: { none: {} }, plannedDateFrom: { not: null, lte: day(addDays(today, 7)) },
        OR: [{ plannedDateTo: { gte: day(addDays(today, -30)) } }, { plannedDateTo: null, plannedDateFrom: { gte: day(addDays(today, -30)) } }]
      },
      select
    })
  ]);
  const seasonIds = [...new Set([...entries.map((e) => e.fieldWork.fieldSeason.id), ...plans.map((w) => w.fieldSeason.id)])];
  if (!seasonIds.length) return [];
  const res = await checkPppForSeasons(seasonIds);
  const out: WarningRow[] = [];
  // Üks rida kande/plaani kohta: esimene viga + „(+N)“ ülejäänud vigade arvuga
  const push = (w: (typeof plans)[number], workId: string, msgs: { severity: string; productName: string | null; message: string }[] | undefined, when: string | null) => {
    const errs = (msgs ?? []).filter((x) => x.severity === 'error');
    if (!errs.length) return;
    const m = errs[0];
    out.push({
      severity: 'error', code: 'PPP_ERROR',
      text: `${w.fieldSeason.field.name}, ${w.workType.name}${when ? ` (${fmtDate(when)})` : ''}: ${m.productName ? `${m.productName} — ` : ''}${m.message}${errs.length > 1 ? ` (+${errs.length - 1})` : ''}`,
      link: { kind: 'work', workId, year: w.fieldSeason.year }
    });
  };
  for (const e of entries) push(e.fieldWork, e.fieldWork.id, res.entries[e.id], e.date.toISOString().slice(0, 10));
  for (const w of plans) push(w, w.id, res.works[w.id], null);
  return out;
}

async function stockRows(): Promise<WarningRow[]> {
  const rows = await prisma.articleStock.findMany({ where: { qty: { lt: 0 } }, select: { qty: true, articleId: true, warehouseId: true, warehouse: { select: { name: true } }, article: { select: { name: true, unit: true } } }, orderBy: { qty: 'asc' }, take: 200 });
  // Üks rida artikli kohta: ladude miinused kokku, lingi ladu = suurima miinusega ladu
  const byArticle = new Map<string, typeof rows>();
  for (const r of rows) byArticle.set(r.articleId, [...(byArticle.get(r.articleId) ?? []), r]);
  return [...byArticle.values()].map((rs) => {
    const total = rs.reduce((sum, r) => sum + r.qty, 0);
    const where = rs.length === 1 ? rs[0].warehouse.name : `${rs.length} ladu: ${rs.map((r) => r.warehouse.name).join(', ')}`;
    return {
      severity: 'error' as const, code: 'STOCK_NEGATIVE' as const,
      text: `${rs[0].article.name}: laojääk ${fmtNum(total)} ${rs[0].article.unit} (${where})`,
      link: { kind: 'stock', warehouseId: rs[0].warehouseId } as SummaryLink
    };
  });
}

async function priaRows(today: string, deps: WarningDeps): Promise<WarningRow[]> {
  if (!(await deps.priaEnabled())) return [];
  const year = Number(today.slice(0, 4));
  // jooksev + eelmine aasta (jaanuaris jäävad detsembri saatmata kanded muidu märkamata)
  const seenKeys = new Set<string>();
  const rows = [...(await deps.priaRows(year)), ...(await deps.priaRows(year - 1))].filter((r) => {
    const k = r.entryId ?? r.key ?? `${r.fieldWorkId}|${r.date}|${r.workName}`;
    if (seenKeys.has(k)) return false;
    seenKeys.add(k);
    return true;
  });
  const out: WarningRow[] = [];
  for (const r of rows) {
    const link: SummaryLink | null = r.fieldWorkId ? { kind: 'work', workId: r.fieldWorkId, year: Number(r.date?.slice(0, 4)) || year } : null;
    const what = `${r.fieldName}, ${r.workName} (${fmtDate(r.date)})`;
    if (r.status === 'ERROR') out.push({ severity: 'error', code: 'PRIA_ERROR', text: `PRIA: ${what} — ${r.errors?.[0] || 'saatmine ebaõnnestus'}`, link });
    else if ((r.status === 'READY' || r.status === 'CHANGED') && r.date && daysBetween(r.date, today) >= UNSENT_AFTER_DAYS) out.push({ severity: 'warning', code: 'PRIA_UNSENT', text: `PRIA-sse saatmata: ${what}`, link });
  }
  return out;
}

async function licenseRows(today: string): Promise<WarningRow[]> {
  const plans = await loadPppPlans(today, 7);
  const out: WarningRow[] = [];
  const seen = new Set<string>();
  for (const p of plans) {
    if (!p.authorizationEndsAt || seen.has(p.productId)) continue;
    const left = daysBetween(today, p.authorizationEndsAt);
    if (left < 0 || left > LICENSE_WARN_DAYS) continue; // aegunud müügiluba püüab kinni punane taimekaitsekontroll
    seen.add(p.productId);
    out.push({ severity: 'warning', code: 'PPP_LICENSE_ENDING', text: `${p.productName}: müügiluba lõpeb ${fmtDate(p.authorizationEndsAt)} (${left} p), planeeritud: ${p.fieldName}`, link: { kind: 'work', workId: p.workId, year: p.year } });
  }
  return out;
}

async function registryRows(today: string, deps: WarningDeps): Promise<WarningRow[]> {
  if ((await prisma.article.count({ where: { priaPlantProtectionId: { not: null } } })) === 0) return [];
  const at = await deps.registryAsOf();
  if (at && daysBetween(at.toISOString().slice(0, 10), today) <= REGISTRY_STALE_DAYS) return [];
  return [{ severity: 'warning', code: 'REGISTRY_STALE', text: at ? `Taimekaitsevahendite register on vananenud (viimane uuendus ${fmtDate(at.toISOString().slice(0, 10))}), kontrollid ei ole usaldusväärsed` : 'Taimekaitsevahendite registrit pole kunagi uuendatud, kontrollid ei ole usaldusväärsed', link: null }];
}

export async function buildWarningsBlock(today: string, deps: WarningDeps = defaultWarningDeps): Promise<WarningsBlock> {
  const parts = await Promise.all([pppRows(today), stockRows(), priaRows(today, deps), licenseRows(today), registryRows(today, deps)]);
  return capWarnings(parts.flat());
}
