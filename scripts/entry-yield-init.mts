// scripts/entry-yield-init.mts — koristuskannetega põldude tegelik saak kannetest (partiist saagikusega põlde ei puudutata).
// Korduvkäivitatav. Käivita: npx tsx scripts/entry-yield-init.mts [--dry-run]   (kuiv jooks tühistab tehingu)
import { authDb, runAsTenant, tenantTransaction } from '../src/server/db.ts';
import { entryYieldSeasonIds, refreshEntryYields } from '../src/server/harvestYield.ts';

const dryRun = process.argv.includes('--dry-run');
class DryRun extends Error {}
const tenants = await authDb().tenant.findMany({ select: { id: true, name: true } });
for (const t of tenants) {
  await runAsTenant(t.id, async () => {
    const lines: string[] = [];
    await tenantTransaction(async (tx) => {
      const ids = [...await entryYieldSeasonIds(tx)];
      if (!ids.length) return;
      const sel = { id: true, year: true, crop: true, actualYieldTonsHa: true, field: { select: { name: true } } } as const;
      const before = await tx.fieldSeason.findMany({ where: { id: { in: ids } }, select: sel });
      await refreshEntryYields(tx, ids);
      const after = new Map((await tx.fieldSeason.findMany({ where: { id: { in: ids } }, select: sel })).map((s) => [s.id, s.actualYieldTonsHa]));
      for (const s of before.sort((a, b) => a.year - b.year || a.crop.localeCompare(b.crop) || a.field.name.localeCompare(b.field.name))) {
        const n = after.get(s.id) ?? null;
        if (n !== s.actualYieldTonsHa) lines.push(`  ${s.year} ${s.crop} ${s.field.name}: ${s.actualYieldTonsHa ?? '–'} → ${n ?? '–'}`);
      }
      console.log(`${t.name}: kannetest saagikusega põlde ${ids.length}, muutub ${lines.length}`);
      for (const l of lines) console.log(l);
      if (dryRun) throw new DryRun();
    }, { timeout: 120000 }).catch((e) => { if (!(e instanceof DryRun)) throw e; });
  });
}
if (dryRun) console.log('Kuiv jooks: midagi ei salvestatud');
await authDb().$disconnect();
process.exit(0);
