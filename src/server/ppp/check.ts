// src/server/ppp/check.ts — POST /api/ppp/check: ühe kande või plaani kontroll (mustand või salvestatud)
import { prisma } from '../db.ts';
import { evaluateDraft, loadPppEnv, loadSeasonPppData } from './context.ts';
import type { PppCheckRequest, PppCheckResult } from '../../types/ppp.ts';

export class PppRequestError extends Error {
  status: number;
  constructor(message: string, status = 400) { super(message); this.status = status; }
}

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const optDate = (v: unknown, name: string): string | null => {
  if (v == null || v === '') return null;
  if (typeof v !== 'string' || !ISO.test(v) || Number.isNaN(Date.parse(v))) throw new PppRequestError(`Vigane kuupäev: ${name}`);
  return v;
};
const optTime = (v: unknown, name: string): string | null => {
  if (v == null || v === '') return null;
  if (typeof v !== 'string' || !HHMM.test(v)) throw new PppRequestError(`Vigane kellaaeg: ${name}`);
  return v;
};
const optString = (v: unknown): string | null => (typeof v === 'string' && v ? v : null);
const optNum = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

export function parseCheckRequest(body: unknown): PppCheckRequest {
  const b = (body ?? {}) as Record<string, unknown>;
  if (b.mode !== 'entry' && b.mode !== 'plan') throw new PppRequestError('Vigane režiim');
  if (!Number.isInteger(b.fieldSeasonId)) throw new PppRequestError('Hooaeg puudub');
  const lines = Array.isArray(b.lines) ? b.lines : [];
  return {
    mode: b.mode, fieldSeasonId: b.fieldSeasonId as number, fieldWorkId: optString(b.fieldWorkId), entryId: optString(b.entryId),
    date: optDate(b.date, 'date'), dateTo: optDate(b.dateTo, 'dateTo'), startTime: optTime(b.startTime, 'startTime'), endTime: optTime(b.endTime, 'endTime'),
    areaHa: optNum(b.areaHa),
    lines: lines.flatMap((l: any) => { const articleId = optString(l?.articleId); return articleId ? [{ articleId, ratePerHa: optNum(l?.ratePerHa), quantity: optNum(l?.quantity), unit: optString(l?.unit) }] : []; })
  };
}

export async function runPppCheck(body: unknown, now = new Date()): Promise<PppCheckResult> {
  const req = parseCheckRequest(body);
  const season = await prisma.fieldSeason.findUnique({ where: { id: req.fieldSeasonId }, select: { id: true } });
  if (!season) throw new PppRequestError('Hooaega ei leitud', 404);
  const env = await loadPppEnv(now);
  const data = (await loadSeasonPppData([season.id], env)).get(season.id)!;
  const articles = await prisma.article.findMany({ where: { id: { in: req.lines.map((l) => l.articleId) } }, select: { id: true, unit: true, priaPlantProtectionId: true } });
  const byId = new Map(articles.map((a) => [a.id, a]));
  const lines = req.lines.flatMap((l) => {
    const a = byId.get(l.articleId);
    if (!a?.priaPlantProtectionId) return [];
    const ratePerHa = l.ratePerHa ?? (l.quantity != null && req.areaHa ? l.quantity / req.areaHa : null);
    return [{ productId: a.priaPlantProtectionId, ratePerHa, unit: l.unit ?? a.unit }];
  });
  const key = req.mode === 'plan' ? `w:${req.fieldWorkId ?? '~'}` : req.entryId ? `e:${req.entryId}` : '~';
  return evaluateDraft(data, {
    mode: req.mode, key, workId: req.fieldWorkId, excludePlanKey: req.mode === 'entry' && req.fieldWorkId ? `w:${req.fieldWorkId}` : null,
    date: req.date, dateTo: req.dateTo, startTime: req.startTime, endTime: req.endTime, lines
  }, env);
}
