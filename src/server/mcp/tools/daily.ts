// src/server/mcp/tools/daily.ts — päeva kokkuvõte (vaade „Täna“) ja PRIA põlluraamatu ülevaade AI ühenduses.
import { z } from 'zod';
import { defineTool } from '../context.ts';
import { fmtDateTime, limitRows, tallinnYear, ToolInputError } from '../format.ts';
import { buildMorningSummary } from '../../morning/summary.ts';
import { loadSprayRules } from '../../morning/sprayRules.ts';
import { buildOverview } from '../../pria/overview.ts';
import type { BlockResult, WeatherDay } from '../../../types/morning.ts';

/** 'aaaa-kk-pp' → 'pp.kk.aaaa' (päevad on juba Tallinna kalendripäevad). */
const fmtDate = (d: string | null | undefined): string | null => (d ? d.slice(0, 10).split('-').reverse().join('.') : null);

const FORECAST_SOURCE = 'Met Norway (api.met.no) tunniprognoos';

/** Ploki viga jääb plokki (nagu vaates): teised plokid tulevad ikka. */
const block = <T, R>(b: BlockResult<T>, map: (d: T) => R): R | { error: string } => (b.ok ? map(b.data) : { error: b.message });

const dayOut = (d: WeatherDay, hours: boolean) => ({
  date: fmtDate(d.date),
  tempC: d.temp, precipMm: d.precipMm, windMaxMs: d.windMax, gustMaxMs: d.gustMax,
  sprayWindows: d.windows,
  pollinatorNightWindows: d.nightWindows,
  noWindowReason: d.noWindowReason,
  ...(hours ? { hours: d.hours } : {})
});

/** PRIA olekute tähendus (sama mis rakenduse PRIA vaates). */
export const PRIA_STATUS_TEXT = {
  READY: 'saatmata (valmis saatmiseks)',
  CHANGED: 'muudetud pärast saatmist (vaja uuesti saata)',
  SENT: 'PRIA-s, kooskõlas',
  ERROR: 'PRIA lükkas tagasi (vaata vigu)',
  BLOCKED: 'ei saa saata — andmed puudu (vaata takistusi)',
  PENDING_DELETE: 'ootab PRIA-st kustutamist',
  EXCLUDED: 'PRIA-sse saatmisest välja jäetud'
} as const;

export const dailyTools = [
  defineTool({
    name: 'get_daily_summary',
    title: 'Päeva kokkuvõte',
    description: 'Päeva kokkuvõte (rakenduse vaade „Täna“): hoiatused (taimekaitse kontrolli vead, miinuses laoseis, PRIA vead ja saatmata kanded, lõppev taimekaitsevahendi luba, aegunud register), ilm ja pritsimisaknad täna ja homme Met Norway tunniprognoosi järgi (ilmaruutude kaupa; "Kõik põllud" = kõigi ruutude koondvaade), tänased, hilinenud ja pooleli tööd ning eilsed kanded ja sõidud koos kontrollidega (sõit ilma kandeta, kanne ilma sõiduta, jälgimata vahe). Pritsimisaken = järjestikused tunnid, mis vastavad pritsimisreeglitele (sprayRules); pollinatorNightWindows = tolmeldajatele ohtliku vahendi öised aknad 22–05 (null = lähima 7 päeva plaanis sellist vahendit pole). field piirab ilma selle põllu ruuduga; hours = true lisab tunniread.',
    input: {
      field: z.string().optional().describe('Põllu nimi — ilm ja pritsimisaknad ainult selle põllu ilmaruudu kohta'),
      hours: z.boolean().optional().describe('true = lisa ilmale tunniread (temperatuur, sademed, tuul, sobib pritsimiseks)')
    },
    run: async (a, ctx) => {
      const [s, sprayRules] = await Promise.all([buildMorningSummary({ tenantId: ctx.user.tenantId, weekdaysOnly: false }), loadSprayRules()]);
      const q = a.field?.trim().toLocaleLowerCase('et');
      const weather = block(s.weather, (w) => {
        if (!w.available) return { available: false, message: w.message };
        let sel = w.selections;
        if (q) {
          const exact = sel.filter((x) => x.key !== 'all' && x.fieldNames.some((n) => n.toLocaleLowerCase('et') === q));
          sel = exact.length ? exact : sel.filter((x) => x.key !== 'all' && x.fieldNames.some((n) => n.toLocaleLowerCase('et').includes(q)));
          if (!sel.length) throw new ToolInputError(`Põldu „${a.field}“ ilmaruutudes ei leitud (kujuta või tänavu hooajata põllul prognoosi pole).`);
        }
        return {
          available: true, forecastFetchedAt: fmtDateTime(new Date(w.asOf)), stale: w.stale,
          nightOnlyProducts: w.nightOnlyProducts, fieldsWithoutShape: w.skippedFields, fieldsForecastFailed: w.failedFields,
          sprayRules,
          areas: sel.map((x) => ({ label: x.label, fields: x.fieldNames, days: x.days.map((d) => dayOut(d, a.hours === true)) })),
          source: FORECAST_SOURCE
        };
      });
      return {
        today: fmtDate(s.today),
        yesterdayRange: { from: fmtDate(s.range.from), to: fmtDate(s.range.to) },
        warnings: block(s.warnings, (w) => ({ redCount: w.redCount, hidden: w.hidden, rows: w.rows.map((r) => ({ severity: r.severity, code: r.code, text: r.text })) })),
        weather,
        works: block(s.works, (w) => {
          const row = (r: (typeof w.today)[number]) => ({
            field: r.fieldName, work: r.workName, year: r.year, areaHa: r.areaHa, doneHa: r.doneHa, products: r.products,
            planFrom: fmtDate(r.planFrom), planTo: fmtDate(r.planTo), daysLate: r.daysLate
          });
          return { today: w.today.map(row), late: w.late.map(row), olderLateCount: w.olderLate, inProgress: w.inProgress.map(row) };
        }),
        yesterday: block(s.yesterday, (y) => ({
          entries: y.entries.map((e) => ({ field: e.fieldName, work: e.workName, areaHa: e.areaHa, materials: e.materials })),
          trips: y.trips,
          checks: y.checks.map((c) => ({ kind: c.kind, text: c.text })),
          hiddenChecks: y.hiddenChecks
        }))
      };
    }
  }),
  defineTool({
    name: 'get_pria_overview',
    title: 'PRIA põlluraamatu ülevaade',
    description: `PRIA põlluraamatu seis hooajal (nagu rakenduse PRIA vaade): kannete arv oleku kaupa, PRIA-ga sidumata põllud (needsLink), viimane PRIA-st laadimine, ainult PRIA-s olevad tegevused (priaOnly) ja kanded koos olekuga. Olekud: ${Object.entries(PRIA_STATUS_TEXT).map(([k, v]) => `${k} = ${v}`).join('; ')}. blockers = mis andmed puudu (target: ENTRY kanne, ARTICLE artikkel, FIELD_LINK põllu PRIA-ga sidumine, WORK_TYPE tööliik); errors = PRIA veateated. Vaikimisi ainult tähelepanu vajavad (kõik peale SENT ja EXCLUDED). Ainult lugemiseks — PRIA-sse saatmine käib rakenduses.`,
    input: {
      year: z.number().int().min(2020).max(2100).optional().describe('Hooaja aasta (vaikimisi jooksev)'),
      status: z.enum(['READY', 'CHANGED', 'SENT', 'ERROR', 'BLOCKED', 'PENDING_DELETE', 'EXCLUDED', 'ALL']).optional().describe('Näita ainult selle olekuga kandeid; ALL = kõik'),
      field: z.string().optional().describe('Põllu nimi (osaline)'),
      limit: z.number().int().min(1).max(1000).optional().describe('Ridade arv (vaikimisi 200)')
    },
    run: async (a) => {
      const year = a.year ?? tallinnYear();
      const o = await buildOverview(year);
      const counts: Record<string, number> = {};
      for (const r of o.rows) counts[r.status] = (counts[r.status] ?? 0) + 1;
      const q = a.field?.trim().toLocaleLowerCase('et');
      const rows = o.rows
        .filter((r) => (a.status === 'ALL' ? true : a.status ? r.status === a.status : r.status !== 'SENT' && r.status !== 'EXCLUDED'))
        .filter((r) => !q || r.fieldName.toLocaleLowerCase('et').includes(q))
        .sort((x, y) => x.date.localeCompare(y.date) || x.fieldName.localeCompare(y.fieldName, 'et'));
      const out = limitRows(rows, a.limit);
      return {
        year, counts, needsLinkFields: o.needsLink,
        lastFetchFromPria: o.fetchedAt ? fmtDateTime(new Date(o.fetchedAt)) : null,
        priaOnlyCount: o.priaOnly.length,
        priaOnly: o.priaOnly.slice(0, 50).map((p) => ({ priaFieldNo: p.fieldNo, activity: p.tegevusName ?? p.tegevus, date: fmtDate(p.date), areaHa: p.pindala })),
        total: out.total, shown: out.shown,
        rows: out.rows.map((r) => ({
          entryId: r.entryId, field: r.fieldName, work: r.workName, date: fmtDate(r.date), areaHa: r.areaHa,
          status: r.status, statusText: PRIA_STATUS_TEXT[r.status],
          ...(r.blockers.length ? { blockers: r.blockers.map((b) => ({ target: b.target, message: b.message })) } : {}),
          ...(r.errors.length ? { errors: r.errors } : {}),
          sentAt: r.sentAt ? fmtDateTime(new Date(r.sentAt)) : null,
          ...(r.adjusted ? { adjustedByPria: true } : {})
        }))
      };
    }
  })
];
