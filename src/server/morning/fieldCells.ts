// src/server/morning/fieldCells.ts — ettevõtte põllud → Met Norway ruudud (0,05°). Käivita ettevõtte kontekstis (runAsTenant).
import { prisma } from '../db.ts';
import { geometryCenter } from '../weather/grid.ts';
import { cellOf, cellKey, type ForecastCell } from './forecast.ts';

export interface CellGroup { key: string; cell: ForecastCell; fieldNames: string[] }

/** Hooaja aasta, mida kasutada: antud aasta, kui ettevõttel on selle aasta hooaegu, muidu viimane varasem aasta, kus neid on (1. jaanuaril pole uusi hooaegu veel loodud). Ühtki hooaega pole → null. */
export async function resolveSeasonYear(year: number): Promise<number | null> {
  if (await prisma.fieldSeason.count({ where: { year } })) return year;
  return (await prisma.fieldSeason.findFirst({ where: { year: { lt: year } }, orderBy: { year: 'desc' }, select: { year: true } }))?.year ?? null;
}

/** Hooaegade põllud ruutude kaupa (aasta resolveSeasonYear reegli järgi); `skipped` = põllud, millel pole kuju (ilmast väljas, muudes plokkides alles); `noSeasons` = ettevõttel pole ühtegi hooaega. */
export async function loadCellGroups(year: number): Promise<{ groups: CellGroup[]; skipped: number; noSeasons: boolean }> {
  const useYear = await resolveSeasonYear(year);
  if (useYear === null) return { groups: [], skipped: 0, noSeasons: true };
  const seasons = await prisma.fieldSeason.findMany({ where: { year: useYear }, select: { geometry: true, field: { select: { name: true } } } });
  const by = new Map<string, CellGroup>();
  let skipped = 0;
  for (const s of seasons) {
    const c = geometryCenter(s.geometry);
    if (!c) { skipped++; continue; }
    const cell = cellOf(c.lat, c.lon);
    const key = cellKey(cell);
    (by.get(key) ?? by.set(key, { key, cell, fieldNames: [] }).get(key)!).fieldNames.push(s.field.name);
  }
  const groups = [...by.values()]
    .map((g) => ({ ...g, fieldNames: [...new Set(g.fieldNames)].sort((a, b) => a.localeCompare(b, 'et')) }))
    .sort((a, b) => b.fieldNames.length - a.fieldNames.length || a.key.localeCompare(b.key));
  return { groups, skipped, noSeasons: false };
}
