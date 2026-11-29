// src/server/mcp/tools/fieldWorkEdit.ts — põllutöö plaani muutmine ja kustutamine MCP kaudu.
// Reeglid on samad mis rakenduses (src/server/fieldWorks.ts): lõpetatud tööd saab ainult uuesti avada,
// kustutada saab kandeta ja lõpetamata tööd (looja või admin), lukus hooaja töid ei muudeta.
import { z } from 'zod';
import type { FieldWorkLine } from '@prisma/client';
import { canDelete, DELETE_FORBIDDEN_MESSAGE, prisma, tenantTransaction } from '../../db.ts';
import { articleAllowedOnLine } from '../../../services/articleRules.ts';
import { workTypeDisplayName } from '../../../services/workTypeName.ts';
import { syncFieldWorkStatus } from '../../fieldWorkStatus.ts';
import { PLAN_ARTICLE_SELECT, finishFieldWork, materialPlanLine, npkKgHa, reopenFieldWork, type PlanArticle } from '../../fieldWorkPlan.ts';
import { defineTool, type McpContext } from '../context.ts';
import { fieldLabel, fmtDate, fmtDateTime, parseDateInput, pickOne, round2, tallinnYear, ToolInputError } from '../format.ts';
import { resolveFieldSeason } from './fields.ts';

const canWrite = (ctx: McpContext): boolean => !ctx.license.readOnly;
const ci = (s: string) => ({ contains: s, mode: 'insensitive' as const });
const DONE_ERROR = 'Töö on lõpetatud: muutmiseks ava see enne uuesti (status: "REOPEN")';

const WORK_INCLUDE = {
  workType: { select: { name: true, shortName: true } },
  fieldSeason: { select: { num: true, year: true, areaHa: true, field: { select: { num: true, name: true } }, season: { select: { isLocked: true } } } },
  plannedWorker: { select: { name: true } },
  finishedBy: { select: { displayName: true, username: true } },
  lines: { orderBy: { sortOrder: 'asc' as const } },
  _count: { select: { entries: true } }
};

const workRef = {
  id: z.string().optional().describe('Töö id (list_field_works vastusest) — eelistatud'),
  field: z.string().optional().describe('Põllu nimi või number (kui id puudub; koos workType-ga)'),
  workType: z.string().optional().describe('Tööliigi nimi või lühinimi (kui id puudub)'),
  year: z.number().int().min(1990).max(2100).optional().describe('Hooaja aasta (vaikimisi jooksev aasta; kui id puudub)')
};

/** Leiab töö id järgi või põllu + tööliigi järgi; mitu sobivat → loend täpsustamiseks. */
async function resolveWorkId(a: { id?: string; field?: string; workType?: string; year?: number }): Promise<string> {
  if (a.id) return a.id;
  if (!a.field || !a.workType) throw new ToolInputError('Anna töö id või põld ja tööliik');
  const fs = await resolveFieldSeason(a.field, a.year ?? tallinnYear());
  const rows = await prisma.fieldWork.findMany({
    where: { fieldSeasonId: fs.id, workType: { OR: [{ name: ci(a.workType) }, { shortName: ci(a.workType) }] } },
    orderBy: [{ plannedDateFrom: 'asc' }, { sortOrder: 'asc' }],
    include: { workType: { select: { name: true, shortName: true } } }
  });
  if (rows.length === 1) return rows[0].id;
  if (rows.length === 0) throw new ToolInputError(`Põllul ${fs.label} pole tööd "${a.workType}"`);
  const list = rows.map((w) => `${w.id}: ${workTypeDisplayName(w.workType)}, ${w.plannedDateFrom ? fmtDate(w.plannedDateFrom) : w.plannedText ?? 'aeg määramata'}, ${w.status}`).join('; ');
  throw new ToolInputError(`Põllul ${fs.label} on mitu sobivat tööd — anna id: ${list}`);
}

type Work = NonNullable<Awaited<ReturnType<typeof loadWork>>>;
const loadWork = (id: string) => prisma.fieldWork.findUnique({ where: { id }, include: WORK_INCLUDE });

function workOut(w: Work) {
  return {
    id: w.id,
    year: w.fieldSeason.year,
    field: fieldLabel({ num: w.fieldSeason.num ?? w.fieldSeason.field.num, name: w.fieldSeason.field.name }),
    work: workTypeDisplayName(w.workType), phase: w.phase, status: w.status,
    planned: w.plannedDateFrom ? [fmtDate(w.plannedDateFrom), fmtDate(w.plannedDateTo)].filter(Boolean).join(' – ') : w.plannedText,
    plannedAreaHa: round2(w.plannedAreaHa ?? w.fieldSeason.areaHa), method: w.method, plannedWorker: w.plannedWorker?.name ?? null,
    finishedAt: fmtDateTime(w.finishedAt), finishedBy: w.finishedBy ? (w.finishedBy.displayName || w.finishedBy.username) : null,
    notes: w.notes, entries: w._count.entries,
    plannedArticles: w.lines.filter((l) => l.kind === 'MATERIAL').map((l) => ({
      name: l.label, ratePerHa: round2(l.ratePerHa), unit: l.unit, activeIngredient: l.activeIngredient ?? undefined,
      nKgHa: round2(l.nKgHa) ?? undefined, pKgHa: round2(l.pKgHa) ?? undefined, kKgHa: round2(l.kKgHa) ?? undefined
    })),
    plannedHarvest: w.lines.filter((l) => l.kind === 'HARVEST').map((l) => ({
      name: l.label, ratePerHa: round2(l.ratePerHa), unit: l.unit, priaKind: l.priaKind ?? undefined, priaSpec: l.priaSpec ?? undefined
    }))
  };
}

type LineDraft = Omit<FieldWorkLine, 'id' | 'tenantId' | 'fieldWorkId' | 'sortOrder'>;
const draftOf = ({ id: _i, tenantId: _t, fieldWorkId: _f, sortOrder: _s, ...rest }: FieldWorkLine): LineDraft => rest;

/** Plaani materjalirida nime järgi: täpne nimi, muidu ainus osaline vaste; mitu → viga. */
function findMaterialLine(query: string, lines: LineDraft[]): number | null {
  const q = query.trim().toLowerCase();
  const mats = lines.map((l, i) => ({ l, i })).filter((x) => x.l.kind === 'MATERIAL');
  const exact = mats.filter((x) => x.l.label.toLowerCase() === q);
  if (exact.length >= 1) return exact[0].i;
  const partial = mats.filter((x) => x.l.label.toLowerCase().includes(q));
  if (partial.length === 1) return partial[0].i;
  if (partial.length > 1) throw new ToolInputError(`Materjal "${query}" sobib plaanis mitmele: ${partial.map((x) => x.l.label).join('; ')} — täpsusta`);
  return null;
}

const nullableText = (max: number, what: string) => z.string().max(max).nullable().optional().describe(`${what} (null = tühjenda)`);

export const fieldWorkEditTools = [
  defineTool({
    name: 'update_field_work',
    title: 'Muuda põllutöö plaani',
    description: 'Muudab olemasoleva põllutöö plaani. Muutuvad ainult antud väljad; null tühjendab välja. Töö leitakse id järgi (list_field_works) või põllu + tööliigi järgi. ' +
      'articles muudab plaanitud materjale ükshaaval (teisi ridu ei puudutata): olemasoleva materjali norm/ühik, asendus teise artikliga (replaceWith; norm jääb, kui uut ei anta), uue lisamine (materjal, mida plaanis pole) või eemaldamine (remove: true); N/P/K kg/ha arvutatakse uuesti. ' +
      'status: "DONE" lõpetab töö, "REOPEN" avab lõpetatud töö (olek kannete järgi). Lõpetatud tööd saab muuta alles pärast avamist (võib anda koos: REOPEN + muudatused). Lukus hooaja töid ei muudeta. Nõuab kehtivat (mitte-read-only) litsentsi.',
    readOnly: false,
    when: canWrite,
    input: {
      ...workRef,
      plannedDateFrom: nullableText(10, 'Plaanitud alguskuupäev (pp.kk.aaaa või aaaa-kk-pp)'),
      plannedDateTo: nullableText(10, 'Plaanitud lõppkuupäev (tühi = üks päev)'),
      plannedText: nullableText(80, 'Ligikaudne aeg tekstina, nt "okt 2026"'),
      plannedAreaHa: z.number().positive().nullable().optional().describe('Plaanitud pindala ha (null = kogu põllu pindala)'),
      method: nullableText(80, 'Tööviis, nt "Paisklaotamine"'),
      plannedWorker: z.string().nullable().optional().describe('Plaanitud teostaja nimi (seotud isik; null = eemalda)'),
      notes: nullableText(2000, 'Märkused'),
      articles: z.array(z.object({
        article: z.string().min(1).describe('Materjali nimi (plaanis olev või lisatav artikkel)'),
        ratePerHa: z.number().positive().nullable().optional().describe('Uus norm ha kohta (null = norm puudub)'),
        unit: z.string().min(1).max(20).optional().describe('Ühik (lisamisel vaikimisi artikli ühik)'),
        replaceWith: z.string().min(1).optional().describe('Asenda see materjal selle artikliga'),
        remove: z.boolean().optional().describe('Eemalda materjal plaanist')
      })).max(50).optional().describe('Plaanitud materjalide muudatused'),
      plannedHarvest: z.object({
        ratePerHa: z.number().positive().nullable().optional().describe('Plaanitud saak t/ha'),
        priaKind: z.string().max(120).nullable().optional().describe('Saagi tüüp, nt "Terad"'),
        priaSpec: z.string().max(120).nullable().optional().describe('Kultuuri tüüp, nt "Põhikultuur"')
      }).nullable().optional().describe('Plaanitud saak (null = eemalda)'),
      status: z.enum(['DONE', 'REOPEN']).optional().describe('DONE = lõpeta töö, REOPEN = ava lõpetatud töö')
    },
    run: async (a, ctx) => {
      const id = await resolveWorkId(a);
      const work = await loadWork(id);
      if (!work) throw new ToolInputError('Tööd ei leitud');
      if (work.fieldSeason.season?.isLocked) throw new ToolInputError('Lukus hooaja tööd ei saa muuta');
      const reopen = a.status === 'REOPEN';
      if (reopen && work.status !== 'DONE') throw new ToolInputError('Töö pole lõpetatud — avada pole vaja');
      if (work.status === 'DONE' && !reopen) throw new ToolInputError(DONE_ERROR);

      const data: Record<string, unknown> = {};
      const date = (v: string | null | undefined, label: string) => (v === null ? null : parseDateInput(v, label) ?? null);
      if (a.plannedDateFrom !== undefined) data.plannedDateFrom = date(a.plannedDateFrom, 'plannedDateFrom');
      if (a.plannedDateTo !== undefined) data.plannedDateTo = date(a.plannedDateTo, 'plannedDateTo');
      const fromD = (data.plannedDateFrom !== undefined ? data.plannedDateFrom : work.plannedDateFrom) as Date | null;
      const toD = (data.plannedDateTo !== undefined ? data.plannedDateTo : work.plannedDateTo) as Date | null;
      if (fromD && toD && fromD > toD) throw new ToolInputError('Alguskuupäev on hilisem kui lõppkuupäev');
      if (a.plannedText !== undefined) data.plannedText = a.plannedText?.trim() || null;
      if (a.plannedAreaHa !== undefined) data.plannedAreaHa = a.plannedAreaHa;
      if (a.method !== undefined) data.method = a.method?.trim() || null;
      if (a.notes !== undefined) data.notes = a.notes?.trim() || null;
      if (a.plannedWorker !== undefined) {
        if (a.plannedWorker === null || !a.plannedWorker.trim()) data.plannedWorkerId = null;
        else {
          const parties = await prisma.relatedParty.findMany({ select: { id: true, name: true } });
          data.plannedWorkerId = pickOne('Teostaja', a.plannedWorker, parties.map((p) => ({ id: p.id, label: p.name, keys: [p.name] }))).id;
        }
      }

      // Plaaniread: muudetakse koopiat; salvestatakse kõik korraga (nagu rakenduses)
      let lines: LineDraft[] | null = null;
      if (a.articles?.length || a.plannedHarvest !== undefined) {
        lines = work.lines.map(draftOf);
        if (a.articles?.length) {
          const all = await prisma.article.findMany({ select: PLAN_ARTICLE_SELECT });
          const byId = new Map(all.map((r) => [r.id, r]));
          const candidates = all.map((r) => ({ id: r.id, label: r.name, keys: [r.name] }));
          const resolveArticle = (name: string): PlanArticle => {
            const art = byId.get(pickOne('Artikkel', name, candidates).id)!;
            if (!articleAllowedOnLine('MATERIAL', art.category)) throw new ToolInputError(`Artikkel "${art.name}" ei sobi materjalireale`);
            return art;
          };
          for (const op of a.articles) {
            const idx = findMaterialLine(op.article, lines);
            if (idx === null) {
              if (op.remove || op.replaceWith) throw new ToolInputError(`Materjali "${op.article}" selle töö plaanis pole`);
              const art = resolveArticle(op.article);
              lines.push(materialPlanLine(art, op.ratePerHa ?? null, op.unit?.trim() || art.unit) as LineDraft);
              continue;
            }
            if (op.remove) {
              lines.splice(idx, 1);
              continue;
            }
            const cur = lines[idx];
            const rate = op.ratePerHa !== undefined ? op.ratePerHa : cur.ratePerHa;
            const unit = op.unit?.trim() || cur.unit;
            if (op.replaceWith) {
              lines[idx] = materialPlanLine(resolveArticle(op.replaceWith), rate, unit) as LineDraft;
            } else {
              const art = cur.articleId ? byId.get(cur.articleId) : undefined;
              lines[idx] = { ...cur, ratePerHa: rate, unit, ...(art ? npkKgHa(art, rate, unit) : { nKgHa: null, pKgHa: null, kKgHa: null }) };
            }
          }
        }
        if (a.plannedHarvest !== undefined) {
          const old = lines.find((l) => l.kind === 'HARVEST');
          lines = lines.filter((l) => l.kind !== 'HARVEST');
          const h = a.plannedHarvest;
          if (h !== null) {
            const pick = <K extends 'ratePerHa' | 'priaKind' | 'priaSpec'>(k: K) => (h[k] !== undefined ? (typeof h[k] === 'string' ? (h[k] as string).trim() || null : h[k]) : old?.[k] ?? null);
            lines.push({
              ...(old ?? { kind: 'HARVEST', articleId: null, label: 'Saak', unit: 't', priaRegister: null, activeIngredient: null, nKgHa: null, pKgHa: null, kKgHa: null }),
              ratePerHa: pick('ratePerHa') as number | null, priaKind: pick('priaKind') as string | null, priaSpec: pick('priaSpec') as string | null
            } as LineDraft);
          }
        }
      }

      const userId = ctx.user.id;
      await tenantTransaction(async (tx) => {
        if (reopen) await reopenFieldWork(tx, id);
        if (lines) {
          await tx.fieldWorkLine.deleteMany({ where: { fieldWorkId: id } });
          if (lines.length) await tx.fieldWorkLine.createMany({ data: lines.map((l, i) => ({ ...l, fieldWorkId: id, sortOrder: i })) });
        }
        if (Object.keys(data).length) await tx.fieldWork.update({ where: { id }, data });
        if (a.status === 'DONE') await finishFieldWork(tx, id, userId);
        // Plaanitud pindala muutus võib töö lõpetada (100% tehtud); lõpetatud tööd ei avata automaatselt
        else if ('plannedAreaHa' in data && (data.plannedAreaHa ?? null) !== (work.plannedAreaHa ?? null)) await syncFieldWorkStatus(id, false, userId, tx);
      });
      return workOut((await loadWork(id))!);
    }
  }),
  defineTool({
    name: 'delete_field_work',
    title: 'Kustuta põllutöö',
    description: 'Kustutab põllutöö plaani. Lubatud ainult siis, kui tööl pole kandeid ja töö pole lõpetatud; kustutada saab töö looja või admin. Lukus hooaja töid ei kustutata. Töö leitakse id järgi (list_field_works) või põllu + tööliigi järgi. Pöördumatu — kinnita enne kasutajaga.',
    readOnly: false,
    destructive: true,
    when: canWrite,
    input: workRef,
    run: async (a, ctx) => {
      const id = await resolveWorkId(a);
      const work = await loadWork(id);
      if (!work) throw new ToolInputError('Tööd ei leitud');
      if (work.fieldSeason.season?.isLocked) throw new ToolInputError('Lukus hooaja tööd ei saa kustutada');
      if (work.status === 'DONE') throw new ToolInputError('Lõpetatud tööd ei saa kustutada');
      if (work._count.entries > 0) throw new ToolInputError(`Tööl on ${work._count.entries} kannet. Kustuta enne kanded.`);
      if (!canDelete(ctx.user, work.createdBy)) throw new ToolInputError(DELETE_FORBIDDEN_MESSAGE);
      const out = workOut(work);
      await prisma.fieldWork.delete({ where: { id } });
      return { deleted: true, id, field: out.field, work: out.work, planned: out.planned };
    }
  })
];
