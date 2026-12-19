// src/server/harvestGrainMerge.ts — kultuuri saagipartii vilja muutmine: sama hooaja lahtised sama vilja partiid
// liidetakse üheks (kanded, kaalumised, kulud, „Põld kaalutud“ märked). Suletud partiid jäävad puutumata.
// Kavand: docs/superpowers/specs/2026-12-18-saagipartii-vili-design.md
import type { TxClient } from './db.ts';
import { grainOf, sameGrain, grainArticleName } from '../services/harvestGrain.ts';
import { defaultLotName } from '../services/harvestLotRules.ts';
import { HarvestLotError, lockLots, lotGrain } from './harvestLots.ts';
import { recomputeArticleStock } from './stock.ts';
import { recomputeWeighedFields } from './harvestYield.ts';

export interface GrainMergePlan { year: number; target: { id: string; name: string }; merged: { id: string; name: string }[]; newName: string }
export interface GrainMergePreview { merges: GrainMergePlan[]; closedLeft: string[] }

const LOT_SELECT = {
  id: true, name: true, status: true, seasonId: true, cropId: true, grainName: true, articleId: true, bunkerArticleId: true, createdAt: true,
  season: { select: { year: true } }, crop: { select: { name: true } }, article: { select: { name: true } }, bunkerArticle: { select: { name: true } },
  _count: { select: { weighings: true } }
} as const;

/** Partii nimi on kultuuri vaikenimi (nt „Talioder 2026“ või „Talioder 2026 2“) */
const isDefaultName = (name: string, cropName: string, year: number) => name === `${cropName} ${year}` || name.startsWith(`${cropName} ${year} `);

/** Puudutatud partiid: kultuuri juhitud partiid ja uue vilja partiid; hooaja kaupa sihtpartii (kõige rohkem kaalumisi, siis vanim) */
async function plan(tx: TxClient, cropId: string, newGrain: string | null) {
  const crop = await tx.crop.findUnique({ where: { id: cropId }, select: { id: true, name: true } });
  if (!crop) throw Object.assign(new HarvestLotError('Kultuuri ei leitud'), { http: 404 });
  const lots = await tx.harvestLot.findMany({ select: LOT_SELECT, orderBy: { createdAt: 'asc' } });
  // Olemasoleva vilja kirjapilt (partiilt või teiselt kultuurilt) võidab: „ oder“ → „Oder“
  const typed = grainOf({ name: crop.name, harvestGrain: newGrain });
  const others = (await tx.crop.findMany({ where: { id: { not: crop.id } }, select: { name: true, harvestGrain: true } })).map((c) => grainOf(c));
  const grain = [...lots.map((l) => lotGrain(l)), ...others].find((g) => sameGrain(g, typed)) ?? typed;
  const touched = lots.filter((l) => l.cropId === crop.id || sameGrain(lotGrain(l), grain));
  const groups: { year: number; target: (typeof lots)[number]; merged: typeof lots }[] = [];
  for (const seasonId of new Set(touched.map((l) => l.seasonId))) {
    const open = touched.filter((l) => l.seasonId === seasonId && l.status === 'OPEN')
      .sort((a, b) => b._count.weighings - a._count.weighings || a.createdAt.getTime() - b.createdAt.getTime());
    if (open.length) groups.push({ year: open[0].season.year, target: open[0], merged: open.slice(1) });
  }
  const taken = lots.map((l) => l.name);
  const nameFor = (g: (typeof groups)[number]) =>
    isDefaultName(g.target.name, g.target.crop.name, g.year) || isDefaultName(g.target.name, lotGrain(g.target), g.year)
      ? defaultLotName(grain, g.year, taken.filter((n) => n !== g.target.name && !g.merged.some((m) => m.name === n)))
      : g.target.name;
  return { crop, grain, groups: groups.map((g) => ({ ...g, newName: nameFor(g) })), closedLeft: touched.filter((l) => l.status === 'CLOSED').map((l) => l.name) };
}

/** Mis juhtub, kui kultuuri vili muuta: liidetavad partiid hooaja kaupa ja eraldi jäävad suletud partiid. */
export async function previewGrainMerge(tx: TxClient, cropId: string, newGrain: string | null): Promise<GrainMergePreview> {
  const p = await plan(tx, cropId, newGrain);
  return {
    merges: p.groups.filter((g) => g.merged.length).map((g) => ({
      year: g.year, target: { id: g.target.id, name: g.target.name }, merged: g.merged.map((l) => ({ id: l.id, name: l.name })), newName: g.newName
    })),
    closedLeft: p.closedLeft
  };
}

/** Salvestab kultuuri vilja ja liidab partiid (kutsuja tehingus). Tagastab tehtud liitmised. */
export async function applyGrainMerge(tx: TxClient, cropId: string, newGrain: string | null): Promise<GrainMergePreview> {
  await lockLots(tx);
  const preview = await previewGrainMerge(tx, cropId, newGrain);
  const p = await plan(tx, cropId, newGrain);
  await tx.crop.update({ where: { id: cropId }, data: { harvestGrain: newGrain?.trim() ? p.grain : null } });
  const articles = new Set<string>();
  for (const g of p.groups) {
    const t = g.target;
    const ids = g.merged.map((l) => l.id);
    if (ids.length) {
      await tx.workEntry.updateMany({ where: { harvestLotId: { in: ids } }, data: { harvestLotId: t.id } });
      await tx.harvestLotWeighing.updateMany({ where: { lotId: { in: ids } }, data: { lotId: t.id } });
      await tx.harvestLotCost.updateMany({ where: { lotId: { in: ids } }, data: { lotId: t.id } });
      const have = new Set((await tx.harvestLotField.findMany({ where: { lotId: t.id }, select: { fieldSeasonId: true } })).map((f) => f.fieldSeasonId));
      for (const f of await tx.harvestLotField.findMany({ where: { lotId: { in: ids } }, select: { id: true, fieldSeasonId: true } })) {
        if (have.has(f.fieldSeasonId)) await tx.harvestLotField.delete({ where: { id: f.id } });
        else await tx.harvestLotField.update({ where: { id: f.id }, data: { lotId: t.id } });
      }
      for (const l of g.merged) { articles.add(l.articleId); if (l.bunkerArticleId) articles.add(l.bunkerArticleId); }
      // Importimata põllud liidetakse sihtpartiisse
      const ext = await tx.harvestLot.findMany({ where: { id: { in: [t.id, ...ids] }, externalBunkers: { gt: 0 } }, select: { externalBunkers: true, externalAreaHa: true, externalNotes: true } });
      if (ext.length) {
        await tx.harvestLot.update({ where: { id: t.id }, data: {
          externalBunkers: ext.reduce((s, x) => s + (x.externalBunkers ?? 0), 0),
          externalAreaHa: ext.reduce((s, x) => s + (x.externalAreaHa ?? 0), 0) || null,
          externalNotes: ext.map((x) => x.externalNotes).filter(Boolean).join('; ') || null
        } });
      }
      await tx.harvestLot.deleteMany({ where: { id: { in: ids } } });
    }
    await tx.harvestLot.update({ where: { id: t.id }, data: { grainName: p.grain, name: g.newName } });
    // Kultuuri vaikenimega artiklid saavad vilja nime, kui sellenimelist artiklit veel pole
    for (const [id, cur, kind] of [[t.articleId, t.article.name, 'GRAIN'], [t.bunkerArticleId, t.bunkerArticle?.name, 'BUNKERS']] as const) {
      if (!id || !cur) continue;
      articles.add(id);
      const want = grainArticleName(p.grain, kind);
      if (cur === grainArticleName(t.crop.name, kind) && cur !== want && !(await tx.article.findFirst({ where: { name: { equals: want, mode: 'insensitive' } }, select: { id: true } }))) {
        await tx.article.update({ where: { id }, data: { name: want } });
      }
    }
    await recomputeWeighedFields(tx, t.id);
  }
  await recomputeArticleStock(tx, [...articles]);
  // Liidetud partiide artiklid, mida ükski partii ei kasuta ja mille laoseis on 0 → mitteaktiivseks
  for (const id of articles) {
    const used = await tx.harvestLot.count({ where: { OR: [{ articleId: id }, { bunkerArticleId: id }] } });
    const qty = (await tx.articleStock.aggregate({ where: { articleId: id }, _sum: { qty: true } }))._sum.qty ?? 0;
    if (!used && Math.abs(qty) < 1e-9) await tx.article.update({ where: { id }, data: { isActive: false } });
  }
  return preview;
}
