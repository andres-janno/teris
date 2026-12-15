// src/server/ppp/pppTestData.ts — ajutine ettevõte + platvormi toode taimekaitse testideks
import { prisma, runAsTenant } from '../db.ts';
import { PRIA_ACTIVITY } from '../../services/pria.ts';
import type { TestTenant } from '../mcp/testTenant.ts';

export type PppSeed = { productId: string; regNo: string; articleId: string; seasonId: number; w1: string; w2: string; plan: string; e1: string; e2: string; harvestWork: string };

/** Kaer, ühe kasutusalaga toode: 0,2–0,4 l/ha, 1 kord, vahe 14 p, ooteaeg 35 p, puhver 10 m, tolmeldajad ainult 22–05. */
export async function seedPpp(t: TestTenant): Promise<PppSeed> {
  const regNo = `zz-ppp-${process.pid}-${Date.now()}`;
  const product = await prisma.priaPlantProtectionProduct.create({ data: { regNo, name: `zz-ppp ${regNo}`, kind: 'Herbitsiid', authorizationEndsAt: new Date('2030-01-31'),
    uses: { create: [{ cropLabel: 'Kaer', eppoCode: 'AVESA', pests: 'Umbrohi', doseMin: 0.2, doseMax: 0.4, unit: 'l/ha', place: 'Avamaa', maxApplications: 1, minIntervalDays: 14, phiDays: 35, restrictions: '', waterBufferM: 10, pollinatorNightOnly: true }] } } });
  try {
  return await runAsTenant(t.tenantId, async () => {
    const crop = await prisma.crop.create({ data: { id: `zz-ppp-crop-${process.pid}`, name: 'Kaer', group: 'CEREAL', isWinterCrop: false } });
    await prisma.fieldSeason.update({ where: { id: t.ids.fieldSeasonId }, data: { cropId: crop.id, crop: 'Kaer', restrictionsComputedAt: new Date() } });
    await prisma.fieldSeasonRestriction.create({ data: { fieldSeasonId: t.ids.fieldSeasonId, kind: 'WATER_PROTECTION', areaHa: 1, geometry: {}, sources: [{ name: 'Vooru oja', code: 'x', widthM: 10, note: '' }], computedAt: new Date() } });
    await prisma.article.update({ where: { id: t.ids.articleId }, data: { priaPlantProtectionId: product.id, unit: 'l' } });
    const ppWt = await prisma.workType.create({ data: { name: 'zz-ppp pritsimine', phase: 'CARE', priaCode: PRIA_ACTIVITY.PLANT_PROTECTION } });
    const hvWt = await prisma.workType.create({ data: { name: 'zz-ppp koristus', phase: 'HARVEST', priaCode: PRIA_ACTIVITY.HARVEST } });
    const mk = (workTypeId: string, extra: Record<string, unknown> = {}) => prisma.fieldWork.create({ data: { fieldSeasonId: t.ids.fieldSeasonId, workTypeId, phase: 'CARE', status: 'DONE', ...extra } as any });
    const w1 = await mk(ppWt.id); const w2 = await mk(ppWt.id); const hw = await mk(hvWt.id);
    const plan = await mk(ppWt.id, { status: 'PLANNED', plannedDateFrom: new Date('2026-08-01'), lines: { create: [{ kind: 'MATERIAL', articleId: t.ids.articleId, label: 'x', ratePerHa: 0.3, unit: 'l' }] } });
    const entry = (workId: string, date: string, qty: number, start: string, end: string, extra: Record<string, unknown> = {}) => prisma.workEntry.create({ data: { fieldWorkId: workId, date: new Date(date), startTime: start, endTime: end, areaHa: 10, ...extra, lines: { create: [{ kind: 'MATERIAL', articleId: t.ids.articleId, label: 'x', quantity: qty, unit: 'l' }] } } as any });
    const e1 = await entry(w1.id, '2026-06-10', 3, '23:00', '23:30');
    const e2 = await entry(w2.id, '2026-06-20', 5, '10:00', '11:00');
    await prisma.workEntry.create({ data: { fieldWorkId: hw.id, date: new Date('2026-07-15'), areaHa: 10 } as any });
    return { productId: product.id, regNo, articleId: t.ids.articleId, seasonId: t.ids.fieldSeasonId, w1: w1.id, w2: w2.id, plan: plan.id, e1: e1.id, e2: e2.id, harvestWork: hw.id };
  });
  } catch (e) { await cleanupPpp(regNo); throw e; }
}

export async function cleanupPpp(regNo: string): Promise<void> {
  await prisma.priaPlantProtectionProduct.deleteMany({ where: { regNo } });
}
