// scripts/harvest-grain-init.mts — vanad saagipartiid: vili = kultuuri nimi, punkriartikkel = kultuuri punkriartikkel.
// Korduvkäivitatav. Käivita: npx tsx scripts/harvest-grain-init.mts
import { authDb, runAsTenant, tenantTransaction } from '../src/server/db.ts';
import { ensureBunkerArticle } from '../src/server/harvestLots.ts';

const tenants = await authDb().tenant.findMany({ select: { id: true, name: true } });
for (const t of tenants) {
  await runAsTenant(t.id, async () => {
    const n = await tenantTransaction(async (tx) => {
      const lots = await tx.harvestLot.findMany({
        where: { OR: [{ grainName: null }, { bunkerArticleId: null }] },
        select: { id: true, grainName: true, bunkerArticleId: true, crop: { select: { id: true, name: true } } }
      });
      for (const l of lots) {
        const grain = l.grainName ?? l.crop.name;
        await tx.harvestLot.update({ where: { id: l.id }, data: { grainName: grain, bunkerArticleId: l.bunkerArticleId ?? await ensureBunkerArticle(tx, grain, l.crop) } });
      }
      return lots.length;
    });
    console.log(`${t.name}: täidetud partiisid ${n}`);
  });
}
await authDb().$disconnect();
process.exit(0);
