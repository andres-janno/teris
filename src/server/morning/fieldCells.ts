// src/server/morning/fieldCells.ts — ettevõtte põllud → Met Norway ruudud (0,05°). Käivita ettevõtte kontekstis (runAsTenant).
import { prisma } from '../db.ts';
import { geometryCenter } from '../weather/grid.ts';
import { cellOf, cellKey, type ForecastCell } from './forecast.ts';

export interface CellGroup { key: string; cell: ForecastCell; fieldNames: string[] }

/** Aasta hooaegade põllud ruutude kaupa; `skipped` = põllud, millel pole kuju (ilmast väljas, muudes plokkides alles). */
export async function loadCellGroups(year: number): Promise<{ groups: CellGroup[]; skipped: number }> {
  const seasons = await prisma.fieldSeason.findMany({ where: { year }, select: { geometry: true, field: { select: { name: true } } } });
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
  return { groups, skipped };
}
