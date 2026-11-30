// src/server/mcp/tools/reports.ts — koondvaated: põldude majandustulemus (finants), külvikord üle aastate, kasutusjuhend.
import { z } from 'zod';
import { prisma, authDb } from '../../db.ts';
import { defineTool, canSeeFinance } from '../context.ts';
import { pickOne, fieldLabel, round2, tallinnYear, ToolInputError } from '../format.ts';
import { computeFieldResults } from '../../fieldWorks.ts';
import { GUIDE_CHAPTERS, visibleChapters, MODULE_LABELS } from '../../../help/guideChapters.ts';
import { HELP_SPOTS, isHelpKey } from '../../../help/helpRegistry.ts';
import { isBlankHelp } from '../../helpArticles.ts';

const perHa = (sum: number, ha: number | null | undefined) => (ha && ha > 0 ? round2(sum / ha) : null);

// --- Kasutusjuhend: HTML → lihttekst ---
const ENTITIES: Record<string, string> = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", ndash: '–', mdash: '—', hellip: '…', bdquo: '„', ldquo: '“', rdquo: '”' };
export function helpHtmlToText(html: string): string {
  return html
    .replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/<h[1-6][^>]*>/gi, '\n\n## ')
    .replace(/<li[^>]*>/gi, '\n- ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|h[1-6]|ul|ol|table|tr)>/gi, '\n')
    .replace(/<\/t[dh]>/gi, ' | ')
    .replace(/<[^>]+>/g, '')
    .replace(/&(#\d+|[a-z]+);/gi, (m, e: string) => (e[0] === '#' ? String.fromCharCode(Number(e.slice(1))) : ENTITIES[e.toLowerCase()] ?? m))
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

const SNIPPET = 160;
function snippets(text: string, q: string, max = 3): string[] {
  const out: string[] = [];
  const lower = text.toLowerCase();
  let i = lower.indexOf(q);
  while (i >= 0 && out.length < max) {
    const from = Math.max(0, i - SNIPPET / 2);
    out.push(`${from > 0 ? '…' : ''}${text.slice(from, i + q.length + SNIPPET / 2).replace(/\s+/g, ' ').trim()}…`);
    i = lower.indexOf(q, i + q.length + SNIPPET / 2);
  }
  return out;
}

export const reportTools = [
  defineTool({
    name: 'summarize_field_results',
    title: 'Põldude majandustulemus',
    description: 'Hooaja põldude kulud ja tulu nagu rakenduse Finantsid → põldude tulemus: tööaeg, masinad ja haakeriistad, kütus, materjalid, saagipartii kuivatuskulu (jagatud põldudele punkrite järgi), kulud kokku, tulu (hinnaga saak) ja tulem — kokku ja €/ha, lisaks kultuuride kaupa. Vaikimisi lähevad arvesse AINULT finantsjuhi kinnitatud kanded (entriesConfirmed / entriesTotal), nagu rakenduses; includeUnconfirmed = true arvestab ka kinnitamata kandeid (hinnang — hinnad võivad kinnitamisel muutuda, ütle seda kasutajale); taliviljal ka eelmise sügise ettevalmistuse ja külvi kanded. Hinnata read lähevad arvesse 0 €-ga. Nõuab finantsõigust.',
    input: {
      year: z.number().int().min(1990).max(2100).optional().describe('Hooaja aasta (vaikimisi jooksev)'),
      field: z.string().optional().describe('Põllu nimi või number — ainult see põld'),
      crop: z.string().optional().describe('Kultuuri nimi (osaline sobib) — ainult selle kultuuri põllud'),
      includeUnconfirmed: z.boolean().optional().describe('Arvesta ka kinnitamata kandeid (vaikimisi ainult kinnitatud)')
    },
    when: canSeeFinance,
    run: async (a) => {
      const year = a.year ?? tallinnYear();
      let rows = await computeFieldResults(year, { includeUnconfirmed: a.includeUnconfirmed === true });
      if (a.field) {
        const hit = pickOne('Põld', a.field, rows.map((r) => ({ id: String(r.fieldSeasonId), label: fieldLabel({ num: r.fieldNum, name: r.fieldName }), keys: [r.fieldNum, r.fieldName] })));
        rows = rows.filter((r) => String(r.fieldSeasonId) === hit.id);
      }
      if (a.crop) {
        const q = a.crop.trim().toLowerCase();
        rows = rows.filter((r) => (r.crop ?? '').toLowerCase().includes(q));
        if (!rows.length) throw new ToolInputError(`Hooajal ${year} pole kultuuriga "${a.crop}" põlde, millel on kandeid`);
      }
      const money = (r: { labor: number; equipment: number; fuel: number; articles: number; drying: number; costTotal: number; revenue: number; profit: number }, ha: number) => ({
        labor: round2(r.labor), equipment: round2(r.equipment), fuel: round2(r.fuel), materials: round2(r.articles), drying: round2(r.drying),
        costTotal: round2(r.costTotal), revenue: round2(r.revenue), profit: round2(r.profit),
        costPerHa: perHa(r.costTotal, ha), revenuePerHa: perHa(r.revenue, ha), profitPerHa: perHa(r.profit, ha)
      });
      const fields = rows.map((r) => ({
        field: fieldLabel({ num: r.fieldNum, name: r.fieldName }), crop: r.crop, areaHa: round2(r.areaHa),
        entriesTotal: r.entriesTotal, entriesConfirmed: r.entriesConfirmed, ...money(r, r.areaHa ?? 0)
      }));
      const byCrop = new Map<string, { crop: string; fields: number; areaHa: number; entriesTotal: number; entriesConfirmed: number; labor: number; equipment: number; fuel: number; articles: number; drying: number; costTotal: number; revenue: number; profit: number }>();
      for (const r of rows) {
        const key = r.crop ?? '(kultuurita)';
        const c = byCrop.get(key) ?? { crop: key, fields: 0, areaHa: 0, entriesTotal: 0, entriesConfirmed: 0, labor: 0, equipment: 0, fuel: 0, articles: 0, drying: 0, costTotal: 0, revenue: 0, profit: 0 };
        c.fields++; c.areaHa += r.areaHa ?? 0; c.entriesTotal += r.entriesTotal; c.entriesConfirmed += r.entriesConfirmed;
        c.labor += r.labor; c.equipment += r.equipment; c.fuel += r.fuel; c.articles += r.articles; c.drying += r.drying;
        c.costTotal += r.costTotal; c.revenue += r.revenue; c.profit += r.profit;
        byCrop.set(key, c);
      }
      const crops = [...byCrop.values()].sort((x, y) => y.areaHa - x.areaHa).map((c) => ({
        crop: c.crop, fields: c.fields, areaHa: round2(c.areaHa), entriesTotal: c.entriesTotal, entriesConfirmed: c.entriesConfirmed, ...money(c, c.areaHa)
      }));
      const unconfirmed = rows.reduce((s, r) => s + r.entriesTotal - r.entriesConfirmed, 0);
      const warning = unconfirmed === 0 ? null
        : a.includeUnconfirmed ? `${unconfirmed} kannet on kinnitamata — nende summad on arvestatud, aga hinnad võivad kinnitamisel muutuda.`
        : `${unconfirmed} kannet on kinnitamata ja nende kulud pole summades — tulemus on osaline (includeUnconfirmed = true arvestab ka neid).`;
      return {
        year, includeUnconfirmed: a.includeUnconfirmed === true, fieldsCount: fields.length, unconfirmedEntries: unconfirmed,
        ...(warning ? { warning } : {}),
        crops, fields
      };
    }
  }),
  defineTool({
    name: 'get_crop_rotation',
    title: 'Külvikord',
    description: 'Külvikord: põldude kultuurid aastate kaupa (nagu rakenduse vaade Külvikord). Põlluga: selle püsiva põllu kõik hooajad — aasta, hooaja number, kultuur, allakülv, PRIA nimetus, sort, pindala, saagi siht ja tegelik saak (t/ha). Ilma põlluta: kõik põllud, iga aasta kultuur (vaikimisi viimased 5 aastat kuni järgmise aastani).',
    input: {
      field: z.string().optional().describe('Püsiva põllu nimi või number (ka varasema hooaja number)'),
      fromYear: z.number().int().min(1990).max(2100).optional().describe('Alates aastast (ilma põlluta vaikimisi jooksev − 4)'),
      toYear: z.number().int().min(1990).max(2100).optional().describe('Kuni aastani (vaikimisi jooksev + 1)')
    },
    run: async (a) => {
      const now = tallinnYear();
      const toYear = a.toYear ?? now + 1;
      const fromYear = a.fromYear ?? (a.field ? 1990 : now - 4);
      if (fromYear > toYear) throw new ToolInputError('fromYear on suurem kui toYear');
      const fields = await prisma.field.findMany({
        select: {
          id: true, num: true, name: true, fieldCode: true,
          fieldSeasons: {
            where: { year: { gte: fromYear, lte: toYear } }, orderBy: { year: 'asc' },
            select: { year: true, num: true, crop: true, undersowing: true, priaCropName: true, cropVariety: true, areaHa: true, targetYieldTonsHa: true, actualYieldTonsHa: true }
          }
        }
      });
      if (a.field) {
        const hit = pickOne('Põld', a.field, fields.map((f) => ({
          id: String(f.id), label: fieldLabel({ num: f.num, name: f.name }),
          keys: [f.num, f.name, ...(f.fieldCode ? [f.fieldCode] : []), ...f.fieldSeasons.map((s) => s.num).filter((n): n is string => !!n)]
        })));
        const f = fields.find((x) => String(x.id) === hit.id)!;
        return {
          field: hit.label, fieldCode: f.fieldCode,
          seasons: f.fieldSeasons.map((s) => ({
            year: s.year, num: s.num ?? f.num, crop: s.crop, undersowing: s.undersowing === 'NONE' ? null : s.undersowing, priaCropName: s.priaCropName,
            variety: s.cropVariety, areaHa: round2(s.areaHa), targetYieldTHa: round2(s.targetYieldTonsHa), actualYieldTHa: round2(s.actualYieldTonsHa)
          }))
        };
      }
      const years: number[] = [];
      for (let y = fromYear; y <= toYear; y++) years.push(y);
      const rows = fields
        .filter((f) => f.fieldSeasons.length)
        .sort((x, y) => x.num.localeCompare(y.num, 'et', { numeric: true }))
        .map((f) => ({
          field: fieldLabel({ num: f.num, name: f.name }),
          crops: Object.fromEntries(years.map((y) => [String(y), f.fieldSeasons.find((s) => s.year === y)?.crop ?? null]))
        }));
      return { fromYear, toYear, total: rows.length, rows };
    }
  }),
  defineTool({
    name: 'get_user_guide',
    title: 'Kasutusjuhend',
    description: 'Terise kasutusjuhend (sama tekst mis rakenduse menüüs Juhend ja ?-ikoonide taga). Ilma parameetriteta: peatükkide nimekiri (key, pealkiri, kas tekst on olemas). chapter = peatüki tekst (key või pealkiri). query = otsing kõigist peatükkidest ja kohtjuhenditest (vastega lõigud). Kasuta, kui kasutaja küsib, kuidas rakenduses midagi teha; kui juhendis vastust pole, ütle seda.',
    input: {
      chapter: z.string().optional().describe('Peatüki võti (nt guide.stock) või pealkiri (nt Laoarvestus)'),
      query: z.string().optional().describe('Otsingusõna või fraas')
    },
    run: async (a, ctx) => {
      const chapters = visibleChapters((m) => ctx.license.modules.includes(m));
      const rows = await authDb().helpArticle.findMany({ select: { key: true, html: true } });
      const textOf = new Map(rows.filter((r) => !isBlankHelp(r.html)).map((r) => [r.key, helpHtmlToText(r.html)]));
      if (a.chapter) {
        const q = a.chapter.trim().toLowerCase();
        const ch = chapters.find((c) => c.key.toLowerCase() === q || c.title.toLowerCase() === q) ?? chapters.find((c) => c.title.toLowerCase().includes(q));
        if (!ch) {
          const hidden = GUIDE_CHAPTERS.find((c) => c.module && (c.key.toLowerCase() === q || c.title.toLowerCase().includes(q)));
          throw new ToolInputError(hidden?.module ? `Peatükk "${hidden.title}" eeldab moodulit ${MODULE_LABELS[hidden.module]}, mida ettevõttel pole` : `Peatükki "${a.chapter}" ei leitud — vaata nimekirja ilma parameetriteta`);
        }
        const text = textOf.get(ch.key);
        return { key: ch.key, title: ch.title, text: text ?? null, ...(text ? {} : { message: 'Selle peatüki tekst on veel kirjutamata.' }) };
      }
      if (a.query) {
        const q = a.query.trim().toLowerCase();
        if (q.length < 2) throw new ToolInputError('Otsingusõna on liiga lühike');
        const hits: { key: string; title: string; snippets: string[] }[] = [];
        for (const c of chapters) {
          const t = textOf.get(c.key);
          if (t && t.toLowerCase().includes(q)) hits.push({ key: c.key, title: c.title, snippets: snippets(t, q) });
        }
        for (const [key, t] of textOf) {
          if (!isHelpKey(key) || !t.toLowerCase().includes(q)) continue;
          const spot = HELP_SPOTS[key];
          hits.push({ key, title: `${spot.where} — ${spot.label}`, snippets: snippets(t, q) });
        }
        return { query: a.query, total: hits.length, hits };
      }
      return { chapters: chapters.map((c) => ({ key: c.key, title: c.title, hasText: textOf.has(c.key) })) };
    }
  })
];
