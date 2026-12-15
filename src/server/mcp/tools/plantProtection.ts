// src/server/mcp/tools/plantProtection.ts — taimekaitse registri kontroll AI ühenduses (ainult loeb)
import { z } from 'zod';
import { prisma } from '../../db.ts';
import { defineTool } from '../context.ts';
import { fmtDate, parseDateInput, pickOne, ToolInputError, tallinnYear } from '../format.ts';
import { resolveFieldSeason } from './fields.ts';
import { runPppCheck } from '../../ppp/check.ts';
import type { PppMessage } from '../../../types/ppp.ts';

export const pppCounts = (ms: PppMessage[]) => ({ errors: ms.filter((m) => m.severity === 'error').length, warnings: ms.filter((m) => m.severity === 'warning').length });

/** Lisab kirjutavate tööriistade vastusesse `plantProtectionChecks`; kontrolli viga ei tohi salvestust ebaõnnestuda. */
export async function pppResponseField(load: () => Promise<PppMessage[] | undefined>): Promise<{ plantProtectionChecks?: PppMessage[] }> {
  try { const ms = await load(); return ms ? { plantProtectionChecks: ms } : {}; } catch (e) { console.error('Taimekaitse kontroll ebaõnnestus', e); return {}; }
}

export const plantProtectionTools = [
  defineTool({
    name: 'check_plant_protection',
    title: 'Kontrolli taimekaitset',
    description: 'Kontrollib kavandatavat või tehtud taimekaitsekannet registri nõuete vastu (luba, kultuur, kulunorm, kordade arv ja vahe, ooteaeg, puhver veekogust, tolmeldajate pritsimisaeg). Tagastab punased (rikkumine) ja kollased (hoiatus) teated koos aluse tekstiga. Kontroll on abivahend, mitte ametlik otsus.',
    input: {
      field: z.string().min(1).describe('Põllu nimi või number'),
      year: z.number().int().min(1990).max(2100).optional().describe('Hooaja aasta (vaikimisi jooksev aasta)'),
      date: z.string().min(1).describe('Kuupäev (pp.kk.aaaa või aaaa-kk-pp)'),
      plan: z.boolean().optional().describe('true = planeeritav töö (kellaaja ja puhvri kontrolli ei tehta)'),
      startTime: z.string().optional().describe('Algusaeg HH:MM'),
      endTime: z.string().optional().describe('Lõppaeg HH:MM'),
      products: z.array(z.object({ article: z.string().min(1).describe('Artikli nimi (registriga seotud taimekaitsevahend)'), ratePerHa: z.number().positive().describe('Norm ha kohta (vaikimisi artikli ühikus)'), unit: z.string().min(1).optional().describe('Norme ühik (nt l, ml, kg, g); vaikimisi artikli ühik') })).min(1)
    },
    readOnly: true,
    run: async (i) => {
      const season = await resolveFieldSeason(i.field, i.year ?? tallinnYear());
      const date = parseDateInput(i.date, 'date')!;
      const lines: { articleId: string; ratePerHa: number; unit: string }[] = [];
      const unitsUsed: { article: string; unit: string }[] = [];
      for (const p of i.products) {
        const arts = await prisma.article.findMany({ where: { name: { contains: p.article, mode: 'insensitive' } }, select: { id: true, name: true, unit: true, priaPlantProtectionId: true }, take: 20 });
        const a = pickOne('Artikkel', p.article, arts.map((x) => ({ id: x.id, label: x.name, keys: [x.name] })));
        const full = arts.find((x) => x.id === a.id)!;
        if (!full.priaPlantProtectionId) throw new ToolInputError(`Artikkel „${full.name}“ pole taimekaitsevahendite registriga seotud`);
        const unit = p.unit ?? full.unit;
        lines.push({ articleId: full.id, ratePerHa: p.ratePerHa, unit });
        unitsUsed.push({ article: full.name, unit });
      }
      const r = await runPppCheck({ mode: i.plan ? 'plan' : 'entry', fieldSeasonId: season.id, date: date.toISOString().slice(0, 10), startTime: i.startTime ?? null, endTime: i.endTime ?? null, lines });
      return { field: season.label, date: fmtDate(date), messages: r.messages, checkedProducts: r.checkedProducts, registryAsOf: fmtDate(r.registryAsOf ? new Date(r.registryAsOf) : null), counts: pppCounts(r.messages), unitsUsed, note: 'Kontroll on abivahend, mitte ametlik otsus.' };
    }
  }),
  defineTool({
    name: 'get_plant_protection_uses',
    title: 'Taimekaitsevahendi kasutusalad',
    description: 'Taimekaitsevahendi registrikaart: kultuurid, normid, kordade arv, vahe, ooteaeg ja piirangud. Toode nime või registreerimisnumbri järgi; valikuline kultuuri filter.',
    input: { product: z.string().min(1).describe('Toote nimi või registreerimisnumber'), crop: z.string().optional().describe('Kultuuri filter (osaline nimi)') },
    readOnly: true,
    run: async (i) => {
      const cands = await prisma.priaPlantProtectionProduct.findMany({ where: { OR: [{ name: { contains: i.product, mode: 'insensitive' } }, { regNo: i.product }] }, take: 20 });
      const pick = pickOne('Toode', i.product, cands.map((p) => ({ id: p.id, label: p.name, keys: [p.name, p.regNo] })));
      const p = await prisma.priaPlantProtectionProduct.findUnique({ where: { id: pick.id }, include: { uses: { orderBy: [{ place: 'asc' }, { cropLabel: 'asc' }] } } });
      const uses = p!.uses.filter((u) => !i.crop || u.cropLabel.toLowerCase().includes(i.crop.toLowerCase()));
      return {
        product: p!.name, regNo: p!.regNo, activeInRegister: p!.activeInRegister, authorizationEndsAt: fmtDate(p!.authorizationEndsAt), inactiveSince: fmtDate(p!.inactiveSince),
        total: p!.uses.length, shown: uses.length,
        uses: uses.map(({ id: _id, productId: _pid, ...u }) => u)
      };
    }
  })
];
