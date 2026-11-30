// scripts/soil-pdf-ratings-init.mts — loeb juba lisatud labori PDF-idest (mullaproovi manused) hinnangud proovidele.
// Korduvkäivitatav (hinnangud kirjutatakse üle, kuupäev ainult puudumisel). Käivita: npx tsx scripts/soil-pdf-ratings-init.mts
import { authDb, prisma, runAsTenant } from '../src/server/db.ts';
import { applyYaraPdfToSoilSamples } from '../src/server/soilSamplePdf.ts';

const tenants = await authDb().tenant.findMany({ select: { id: true, name: true } });
for (const t of tenants) {
  await runAsTenant(t.id, async () => {
    const pdfs = await prisma.attachment.findMany({
      where: { soilSampleId: { not: null }, kind: 'PDF', pdfText: { not: null } },
      select: { fileName: true, pdfText: true }
    });
    for (const a of pdfs) console.log(`${t.name}: ${a.fileName} → uuendatud ${await applyYaraPdfToSoilSamples(a.pdfText)} proovi`);
  });
}
await authDb().$disconnect();
process.exit(0);
