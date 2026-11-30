// src/server/soilSamplePdf.ts — labori PDF-ist loetud hinnangute salvestamine mullaproovidele.
// Yara PDF võib katta mitut proovi: iga proov leitakse tellimuse numbri järgi, sõltumata sellest, millise proovi külge PDF lisati.
import { prisma } from './db.ts';
import { parseYaraPdfRatings } from '../services/yaraPdfRatings.ts';

/** Kirjutab PDF-is leitud Yara proovide hinnangud üle; proovivõtu kuupäeva seab ainult siis, kui see puudub. Tagastab uuendatud proovide arvu. */
export async function applyYaraPdfToSoilSamples(pdfText: string | null | undefined): Promise<number> {
  if (!pdfText) return 0;
  const parsed = parseYaraPdfRatings(pdfText);
  if (parsed.length === 0) return 0;
  const samples = await prisma.soilSample.findMany({
    where: { lab: 'YARA', orderNo: { in: parsed.map((p) => p.orderNo) } },
    select: { id: true, orderNo: true, sampledAt: true }
  });
  let updated = 0;
  for (const s of samples) {
    const p = parsed.find((x) => x.orderNo === s.orderNo);
    if (!p) continue;
    await prisma.soilSample.update({
      where: { id: s.id },
      data: {
        labRatings: p.ratings,
        ...(!s.sampledAt && p.sampledAt ? { sampledAt: new Date(`${p.sampledAt}T00:00:00Z`) } : {})
      }
    });
    updated++;
  }
  return updated;
}
