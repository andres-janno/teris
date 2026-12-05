// src/server/soilPhosphorus.ts — väetamiskande „suur fosfori kogus“ vaikeväärtused põllu viimasest mullaproovist.
import { prisma } from './db.ts';

export type SoilPhosphorusDefault = { phosphorus: number | null; year: number | null };

/** Viimase proovivõtu aasta proovide fosfori keskmine (mg/kg, 1 komakoht); proovideta põllul null. */
export function latestPhosphorus(samples: { year: number; phosphorus: number | null }[]): SoilPhosphorusDefault {
  const withP = samples.filter((s): s is { year: number; phosphorus: number } => s.phosphorus != null);
  if (!withP.length) return { phosphorus: null, year: null };
  const year = Math.max(...withP.map((s) => s.year));
  const sameYear = withP.filter((s) => s.year === year);
  const avg = sameYear.reduce((sum, s) => sum + s.phosphorus, 0) / sameYear.length;
  return { phosphorus: Math.round(avg * 10) / 10, year };
}

/** Hooaja põllu (PRIA massiivi järgi) viimane mullaproovi fosfor. */
export async function soilPhosphorusDefault(fieldSeasonId: number): Promise<SoilPhosphorusDefault> {
  const fs = await prisma.fieldSeason.findUnique({ where: { id: fieldSeasonId }, select: { field: { select: { fieldCode: true } } } });
  if (!fs?.field.fieldCode) return { phosphorus: null, year: null };
  const samples = await prisma.soilSample.findMany({
    where: { fieldCode: fs.field.fieldCode, phosphorus: { not: null } },
    select: { year: true, phosphorus: true }
  });
  return latestPhosphorus(samples);
}
