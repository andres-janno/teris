// src/server/morning/pppPlans.ts — lähimate päevade taimekaitseplaanid koos toodetega (tolmeldajate ja müügiloa hoiatused). Ettevõtte kontekstis.
// Plaan = taimekaitsetöö ilma kanneteta ja mitte lõpetatud; plaani aeg kattub vahemikuga [täna, täna + days].
import { prisma } from '../db.ts';
import { PRIA_ACTIVITY } from '../../services/pria.ts';
import { addDays } from './days.ts';

export interface PlanProduct {
  workId: string; year: number; fieldId: number; fieldName: string;
  productId: string; productName: string;
  authorizationEndsAt: string | null; // YYYY-MM-DD
  pollinatorNightOnly: boolean;       // tootel on kasutusala, mis on lubatud ainult 22:00–05:00
  plannedFrom: string;
}

const day = (s: string) => new Date(`${s}T00:00:00Z`);

export async function loadPppPlans(today: string, days: number): Promise<PlanProduct[]> {
  const works = await prisma.fieldWork.findMany({
    where: {
      status: { not: 'DONE' },
      workType: { priaCode: PRIA_ACTIVITY.PLANT_PROTECTION },
      entries: { none: {} },
      plannedDateFrom: { not: null, lte: day(addDays(today, days)) },
      OR: [{ plannedDateTo: { gte: day(today) } }, { plannedDateTo: null, plannedDateFrom: { gte: day(today) } }],
      lines: { some: { kind: 'MATERIAL', article: { priaPlantProtectionId: { not: null } } } }
    },
    select: {
      id: true, plannedDateFrom: true,
      fieldSeason: { select: { year: true, field: { select: { id: true, name: true } } } },
      lines: { where: { kind: 'MATERIAL', article: { priaPlantProtectionId: { not: null } } }, select: { article: { select: { priaPlantProtectionId: true } } } }
    }
  });
  const ids = [...new Set(works.flatMap((w) => w.lines.map((l) => l.article!.priaPlantProtectionId!)))];
  if (!ids.length) return [];
  const products = new Map((await prisma.priaPlantProtectionProduct.findMany({
    where: { id: { in: ids } },
    select: { id: true, name: true, authorizationEndsAt: true, uses: { where: { place: 'Avamaa', pollinatorNightOnly: true }, select: { id: true }, take: 1 } }
  })).map((p) => [p.id, p]));
  const out: PlanProduct[] = [];
  for (const w of works) {
    for (const productId of new Set(w.lines.map((l) => l.article!.priaPlantProtectionId!))) {
      const p = products.get(productId);
      if (!p) continue;
      out.push({
        workId: w.id, year: w.fieldSeason.year, fieldId: w.fieldSeason.field.id, fieldName: w.fieldSeason.field.name,
        productId, productName: p.name, authorizationEndsAt: p.authorizationEndsAt ? p.authorizationEndsAt.toISOString().slice(0, 10) : null,
        pollinatorNightOnly: p.uses.length > 0, plannedFrom: w.plannedDateFrom!.toISOString().slice(0, 10)
      });
    }
  }
  return out;
}
