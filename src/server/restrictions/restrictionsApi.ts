// src/server/restrictions/restrictionsApi.ts — hooaja põllupiirangud: vaatamine ja käsitsi ümberarvutus.
import type { IncomingMessage, ServerResponse } from 'http';
import type { Geometry } from 'geojson';
import { prisma } from '../db.ts';
import { json } from '../http.ts';
import { RESTRICTION_KINDS, type RestrictionKind, type RestrictionSourceInfo, type SeasonRestrictions, type SeasonRestrictionsDetail } from '../../types/restrictions.ts';
import { computeSeasonRestrictions, resetSeasonRestrictions } from './runner.ts';

type SummaryInput = {
  id: number; usableAreaHa: number | null; restrictionsComputedAt: Date | null; restrictionsError: string | null; restrictionsErrorAt: Date | null;
  restrictions: { kind: string; areaHa: number; lengthM: number | null; sources: unknown }[];
};

export function seasonRestrictionsSummary(fs: SummaryInput): SeasonRestrictions {
  const order = (k: string) => RESTRICTION_KINDS.indexOf(k as RestrictionKind);
  return {
    fieldSeasonId: fs.id,
    usableAreaHa: fs.usableAreaHa,
    computedAt: fs.restrictionsComputedAt?.toISOString() ?? null,
    error: fs.restrictionsError,
    errorAt: fs.restrictionsErrorAt?.toISOString() ?? null,
    items: [...fs.restrictions].sort((a, b) => order(a.kind) - order(b.kind))
      .map((r) => ({ kind: r.kind as RestrictionKind, areaHa: r.areaHa, lengthM: r.lengthM, sources: (r.sources ?? []) as RestrictionSourceInfo[] }))
  };
}

export const RESTRICTIONS_SELECT = {
  id: true, usableAreaHa: true, restrictionsComputedAt: true, restrictionsError: true, restrictionsErrorAt: true,
  restrictions: { select: { kind: true, areaHa: true, lengthM: true, sources: true } }
} as const;

async function detail(id: number): Promise<SeasonRestrictionsDetail | null> {
  const fs = await prisma.fieldSeason.findUnique({ where: { id }, select: { ...RESTRICTIONS_SELECT, restrictions: { select: { kind: true, areaHa: true, lengthM: true, sources: true, geometry: true } } } });
  if (!fs) return null;
  return { summary: seasonRestrictionsSummary(fs), geometries: fs.restrictions.map((r) => ({ kind: r.kind as RestrictionKind, geometry: r.geometry as unknown as Geometry })) };
}

const ROUTE = /^\/api\/field-seasons\/(\d+)\/restrictions(\/recompute)?$/;

export async function handleRestrictions(_req: IncomingMessage, res: ServerResponse, pathname: string, method: string): Promise<boolean> {
  const m = ROUTE.exec(pathname);
  if (!m) return false;
  const id = Number(m[1]);
  if (m[2] && method === 'POST') {
    if (!(await prisma.fieldSeason.findUnique({ where: { id }, select: { id: true } }))) { json(res, { error: 'Hooaega ei leitud' }, 404); return true; }
    await resetSeasonRestrictions(id);
    await computeSeasonRestrictions(id);
  } else if (m[2] || method !== 'GET') {
    json(res, { error: 'Meetod pole lubatud' }, 405);
    return true;
  }
  const d = await detail(id);
  if (!d) { json(res, { error: 'Hooaega ei leitud' }, 404); return true; }
  json(res, d);
  return true;
}
