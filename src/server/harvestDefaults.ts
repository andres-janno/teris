// src/server/harvestDefaults.ts — koristuskande saagi ja kultuuri tüübi vaikeväärtused.
import { prisma } from './db.ts';

/** Kultuuri tüüp on vaikimisi „Põhikultuur“ (POHIKULTUUR); saagi tüüp tuleb sama kultuuri viimaselt koristuskandelt (muidu „Terad“, TERAD). PRIA koodid. */
export async function harvestTypeDefaults(fieldSeasonId: number): Promise<{ priaSpec: string; priaKind: string }> {
  const season = await prisma.fieldSeason.findUnique({ where: { id: fieldSeasonId }, select: { crop: true, cropId: true } });
  const sameCrop = season ? (season.cropId ? { cropId: season.cropId } : { cropId: null, crop: season.crop }) : null;
  const last = sameCrop
    ? await prisma.workEntryLine.findFirst({
        where: { kind: 'HARVEST', priaKind: { not: null }, entry: { fieldWork: { fieldSeason: sameCrop } } },
        orderBy: { entry: { date: 'desc' } },
        select: { priaKind: true }
      })
    : null;
  return { priaSpec: 'POHIKULTUUR', priaKind: last?.priaKind || 'TERAD' };
}
