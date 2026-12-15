// src/server/ppp/context.ts — taimekaitse kontrolli sisend andmebaasist (hooaja töökanded, plaanid, koristus, veepiirangud, register)
import { prisma } from '../db.ts';
import { tallinnToday } from '../license.ts';
import { isUndeterminedCrop } from '../fieldWorkRules.ts';
import { PRIA_ACTIVITY } from '../../services/pria.ts';
import { checkPlantProtection } from './checkEngine.ts';
import type { PppProduct, PppUse, PppHistoryItem, PppCheckSelf, PppCheckContext } from './checkEngine.ts';
import { matchCropLabels } from './cropMatch.ts';
import type { PppCropRef } from './cropMatch.ts';
import type { PppCheckResult } from '../../types/ppp.ts';

export const PRODUCT_SELECT = {
  id: true, regNo: true, name: true, activeInRegister: true, authorizationEndsAt: true, inactiveSince: true,
  uses: { where: { place: 'Avamaa' }, select: { cropLabel: true, eppoCode: true, doseMin: true, doseMax: true, unit: true, maxApplications: true, minIntervalDays: true, phiDays: true, waterBufferM: true, pollinatorNightOnly: true, restrictions: true, pests: true, place: true } }
} as const;

export type PppProductRow = {
  id: string; regNo: string; name: string; activeInRegister: boolean; authorizationEndsAt: Date | null; inactiveSince: Date | null;
  uses: PppUse[];
};

export function toPppProduct(p: PppProductRow): PppProduct {
  return {
    id: p.id, regNo: p.regNo, name: p.name, activeInRegister: p.activeInRegister,
    inactiveSince: p.inactiveSince ? tallinnToday(p.inactiveSince) : null,
    authorizationEndsAt: p.authorizationEndsAt ? p.authorizationEndsAt.toISOString().slice(0, 10) : null,
    uses: p.uses
  };
}

export type PppEnv = { labels: string[]; registryAsOf: string | null; today: string };

export async function loadPppEnv(now = new Date()): Promise<PppEnv> {
  const [labels, sync] = await Promise.all([
    prisma.priaPlantProtectionUse.findMany({ where: { place: 'Avamaa' }, distinct: ['cropLabel'], select: { cropLabel: true } }),
    prisma.priaRegistrySync.findUnique({ where: { source: 'PLANT_PROTECTION' } })
  ]);
  return { labels: labels.map((l) => l.cropLabel), registryAsOf: sync?.lastSuccessAt?.toISOString() ?? null, today: tallinnToday(now) };
}

export type PppItem = {
  key: string; kind: 'entry' | 'plan'; id: string; workId: string;
  date: string | null; dateTo: string | null; startTime: string | null; endTime: string | null;
  lines: { productId: string; ratePerHa: number | null; unit: string }[];
};

export type SeasonPppData = {
  cropRef: PppCropRef | null;
  items: PppItem[];
  harvest: { doneFrom: string | null; plannedFrom: string | null };
  waterBuffer: { names: string[] } | null;
};

const iso = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

/** Laeb mitme hooaja taimekaitse- ja koristustööd. Ettevõtte kontekst (runAsTenant) peab olema seatud. */
export async function loadSeasonPppData(seasonIds: number[], _env: PppEnv): Promise<Map<number, SeasonPppData>> {
  const out = new Map<number, SeasonPppData>();
  if (!seasonIds.length) return out;
  const seasons = await prisma.fieldSeason.findMany({
    where: { id: { in: seasonIds } },
    select: { id: true, crop: true, priaCropName: true, cropEntity: { select: { name: true, group: true, isWinterCrop: true, priaName: true, pppCropLabels: true } },
      restrictionsComputedAt: true, restrictions: { select: { kind: true, areaHa: true, lengthM: true, sources: true } } }
  });
  const works = await prisma.fieldWork.findMany({
    where: { fieldSeasonId: { in: seasonIds }, workType: { priaCode: { in: [PRIA_ACTIVITY.PLANT_PROTECTION, PRIA_ACTIVITY.HARVEST] } } },
    select: { id: true, fieldSeasonId: true, plannedDateFrom: true, plannedDateTo: true, workType: { select: { priaCode: true } },
      lines: { where: { kind: 'MATERIAL' }, select: { articleId: true, ratePerHa: true, unit: true, article: { select: { priaPlantProtectionId: true } } } },
      entries: { select: { id: true, date: true, dateTo: true, startTime: true, endTime: true, areaHa: true,
        lines: { where: { kind: 'MATERIAL' }, select: { quantity: true, unit: true, ratePerHa: true, article: { select: { priaPlantProtectionId: true } } } } } } }
  });
  for (const s of seasons) {
    const c = s.cropEntity;
    const cropRef: PppCropRef | null = c ? { name: c.name, priaName: c.priaName ?? s.priaCropName ?? null, group: c.group, isWinterCrop: c.isWinterCrop, pppCropLabels: c.pppCropLabels }
      : (s.crop && !isUndeterminedCrop(s.crop) ? { name: s.crop, priaName: s.priaCropName ?? null, group: null, isWinterCrop: false, pppCropLabels: [] } : null);
    const water = s.restrictionsComputedAt ? s.restrictions.filter((r) => (r.kind === 'WATER_PROTECTION' && (r.areaHa ?? 0) > 0) || (r.kind === 'DITCH' && (r.lengthM ?? 0) > 0)) : [];
    let waterBuffer: SeasonPppData['waterBuffer'] = null;
    if (water.length) {
      const names = new Set<string>();
      for (const r of water) {
        if (r.kind === 'DITCH') { names.add('kraav'); continue; }
        for (const src of (Array.isArray(r.sources) ? r.sources : []) as { name?: string }[]) if (src?.name) names.add(src.name);
      }
      if (!names.size) names.add('veekaitsevöönd');
      waterBuffer = { names: [...names] };
    }
    out.set(s.id, { cropRef, items: [], harvest: { doneFrom: null, plannedFrom: null }, waterBuffer });
  }
  for (const w of works) {
    const d = out.get(w.fieldSeasonId);
    if (!d) continue;
    if (w.workType?.priaCode === PRIA_ACTIVITY.HARVEST) {
      for (const e of w.entries) { const dt = iso(e.date); if (dt && (!d.harvest.doneFrom || dt < d.harvest.doneFrom)) d.harvest.doneFrom = dt; }
      const pf = iso(w.plannedDateFrom);
      if (!w.entries.length && pf && (!d.harvest.plannedFrom || pf < d.harvest.plannedFrom)) d.harvest.plannedFrom = pf;
      continue;
    }
    for (const e of w.entries) {
      d.items.push({ key: `e:${e.id}`, kind: 'entry', id: e.id, workId: w.id, date: iso(e.date), dateTo: iso(e.dateTo), startTime: e.startTime, endTime: e.endTime,
        lines: e.lines.filter((l) => l.article?.priaPlantProtectionId).map((l) => ({ productId: l.article!.priaPlantProtectionId!, unit: l.unit,
          ratePerHa: l.ratePerHa ?? (l.quantity != null && e.areaHa ? l.quantity / e.areaHa : null) })) });
    }
    if (!w.entries.length) {
      d.items.push({ key: `w:${w.id}`, kind: 'plan', id: w.id, workId: w.id, date: iso(w.plannedDateFrom), dateTo: iso(w.plannedDateTo), startTime: null, endTime: null,
        lines: w.lines.filter((l) => l.article?.priaPlantProtectionId).map((l) => ({ productId: l.article!.priaPlantProtectionId!, unit: l.unit, ratePerHa: l.ratePerHa })) });
    }
  }
  return out;
}

export type PppDraft = Omit<PppCheckSelf, 'lines'> & { excludePlanKey: string | null; lines: { productId: string; ratePerHa: number | null; unit: string }[] };

/** Kontrollib ühte (salvestatud või mustandi) kannet/plaani hooaja ajaloo vastu. */
export async function evaluateDraft(data: SeasonPppData, self: PppDraft, env: PppEnv, preloaded?: Map<string, PppProduct>): Promise<PppCheckResult> {
  let products = preloaded;
  if (!products) {
    const ids = new Set<string>([...self.lines.map((l) => l.productId), ...data.items.flatMap((i) => i.lines.map((l) => l.productId))]);
    const rows = await prisma.priaPlantProtectionProduct.findMany({ where: { id: { in: [...ids] } }, select: PRODUCT_SELECT });
    products = new Map(rows.map((r) => [r.id, toPppProduct(r)]));
  }
  const history: PppHistoryItem[] = data.items
    .filter((i) => i.key !== self.key && i.key !== self.excludePlanKey && i.date && i.lines.length)
    .map((i) => ({ key: i.key, kind: i.kind, workId: i.workId, date: i.date!, dateTo: i.dateTo, regNos: i.lines.map((l) => products.get(l.productId)?.regNo).filter((x): x is string => !!x) }));
  const ctx: PppCheckContext = {
    cropName: data.cropRef?.name ?? null,
    cropLabels: data.cropRef ? matchLabels(data.cropRef, env.labels) : null,
    history, harvest: data.harvest, waterBuffer: data.waterBuffer, registryAsOf: env.registryAsOf, today: env.today
  };
  return checkPlantProtection({ mode: self.mode, key: self.key, workId: self.workId, date: self.date, dateTo: self.dateTo, startTime: self.startTime, endTime: self.endTime,
    lines: self.lines.flatMap((l) => { const product = products.get(l.productId); return product ? [{ product, ratePerHa: l.ratePerHa, unit: l.unit }] : []; }) }, ctx);
}

const matchLabels = (c: PppCropRef, labels: string[]) => matchCropLabels(c, labels).labels;
