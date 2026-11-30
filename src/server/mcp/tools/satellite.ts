// src/server/mcp/tools/satellite.ts — Sentinel-2 pildipäevad (Satiladu) põldude pilvisusega ja põllu NDVI.
import { z } from 'zod';
import type { Polygon, MultiPolygon } from 'geojson';
import { prisma } from '../../db.ts';
import { defineTool, type McpContext } from '../context.ts';
import { parseDateInput, ToolInputError } from '../format.ts';
import { resolveFieldSeason } from './fields.ts';
import { checkFieldClouds, CLEAR_MIN_COVERAGE, CLEAR_MAX_CLOUD, type DateCloudStat } from '../../satelliteClouds.ts';
import { computeFieldNdviServer } from '../../satelliteNdvi.ts';
import { NDVI_CLASSES } from '../../../services/ndvi.ts';

const SOURCE = 'Maa- ja Ruumiamet, Satiladu (Copernicus Sentinel-2)';
const DAY_MS = 24 * 60 * 60 * 1000;
const DEFAULT_DAYS = 30;
const MAX_DAYS = 366;
const NDVI_SEARCH_DAYS = 60;

const hasSatellite = (ctx: McpContext) => ctx.license.modules.includes('SATELLITE');
const iso = (d: Date) => d.toISOString().slice(0, 10);
const pct = (x: number) => Math.round(x * 100);
const isClear = (s: DateCloudStat) => s.coverage >= CLEAR_MIN_COVERAGE && s.cloud <= CLEAR_MAX_CLOUD;
const fmtIso = (s: string) => `${s.slice(8, 10)}.${s.slice(5, 7)}.${s.slice(0, 4)}`;

type Geo = Polygon | MultiPolygon;
const isGeo = (g: unknown): g is Geo => !!g && typeof g === 'object' && ((g as Geo).type === 'Polygon' || (g as Geo).type === 'MultiPolygon');
const toPolygons = (g: Geo): [number, number][][][] => (g.type === 'Polygon' ? [g.coordinates] : g.coordinates) as [number, number][][][];

/** Tallinna tänane kuupäev UTC südaööna */
function today(): Date {
  const t = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Tallinn' }).format(new Date());
  return new Date(`${t}T00:00:00Z`);
}

function period(from: string | undefined, to: string | undefined, defaultDays: number): { from: string; to: string } {
  const t = parseDateInput(to, 'to') ?? today();
  const f = parseDateInput(from, 'from') ?? new Date(t.getTime() - (defaultDays - 1) * DAY_MS);
  if (f > t) throw new ToolInputError('Alguskuupäev on hilisem kui lõppkuupäev');
  if (t.getTime() - f.getTime() > MAX_DAYS * DAY_MS) throw new ToolInputError(`Periood on liiga pikk (kuni ${MAX_DAYS} päeva)`);
  return { from: iso(f), to: iso(t) };
}

async function fieldGeometry(query: string, year: number): Promise<{ label: string; geometry: Geo }> {
  const fs = await resolveFieldSeason(query, year);
  const row = await prisma.fieldSeason.findUnique({ where: { id: fs.id }, select: { geometry: true } });
  if (!isGeo(row?.geometry)) throw new ToolInputError(`Põllul ${fs.label} pole kuju — satelliidiandmeid ei saa lugeda`);
  return { label: fs.label, geometry: row.geometry };
}

async function cloudCheck(from: string, to: string, polygons: [number, number][][][]) {
  try {
    return await checkFieldClouds(from, to, polygons, 20_000);
  } catch (err) {
    console.error('MCP pilvekontroll ebaõnnestus:', err);
    throw new ToolInputError('Satiladu pildipäevade loend pole hetkel saadaval — proovi hiljem uuesti');
  }
}

export const satelliteTools = [
  defineTool({
    name: 'list_satellite_images',
    title: 'Satelliidipildid',
    description: `Sentinel-2 päevapildid (Maa- ja Ruumiamet, Satiladu) perioodis koos pilvisusega põllu või kõigi hooaja põldude kohal. Uuemad eespool. coveragePct = mitu % põllust pildil on (lennuriba serv; 0 = põld jäi pildist välja), cloudPct = mitu % sellest on pilves (null, kui pilti põllu kohal pole); clear = true, kui kate ≥ ${pct(CLEAR_MIN_COVERAGE)}% ja pilvi ≤ ${pct(CLEAR_MAX_CLOUD)}% — ainult selliselt päevalt on NDVI usaldusväärne (get_field_ndvi). Vaikimisi viimased ${DEFAULT_DAYS} päeva, kuni ${MAX_DAYS} päeva. Kui checked < total, jõudis kontroll osa päevadeni — korda päringut (tulemused on vahemälus) või kitsenda perioodi.`,
    input: {
      field: z.string().optional().describe('Põllu nimi või number; ilma selleta kõik selle hooaja põllud koos'),
      year: z.number().int().min(2015).max(2100).optional().describe('Hooaja aasta põllu kuju jaoks (vaikimisi lõppkuupäeva aasta)'),
      from: z.string().optional().describe('Alguskuupäev pp.kk.aaaa'),
      to: z.string().optional().describe('Lõppkuupäev pp.kk.aaaa (vaikimisi täna)'),
      onlyClear: z.boolean().optional().describe('Ainult pilvevabad päevad (clear = true)')
    },
    when: hasSatellite,
    run: async (a) => {
      const p = period(a.from, a.to, DEFAULT_DAYS);
      const year = a.year ?? Number(p.to.slice(0, 4));
      let scope: string;
      let polygons: [number, number][][][];
      if (a.field) {
        const f = await fieldGeometry(a.field, year);
        scope = f.label;
        polygons = toPolygons(f.geometry);
      } else {
        const rows = await prisma.fieldSeason.findMany({ where: { year }, select: { geometry: true } });
        polygons = rows.flatMap((r) => (isGeo(r.geometry) ? toPolygons(r.geometry) : []));
        if (!polygons.length) throw new ToolInputError(`Hooajal ${year} pole kujuga põlde`);
        scope = `kõik hooaja ${year} põllud (${rows.length})`;
      }
      const { stats, total } = await cloudCheck(p.from, p.to, polygons);
      const rows = stats
        .map((s) => ({ date: fmtIso(s.date), coveragePct: pct(s.coverage), cloudPct: s.coverage > 0 ? pct(s.cloud) : null, clear: isClear(s) }))
        .filter((r) => !a.onlyClear || r.clear);
      return { scope, from: fmtIso(p.from), to: fmtIso(p.to), total, checked: stats.length, clearDays: stats.filter(isClear).length, rows, source: SOURCE };
    }
  }),
  defineTool({
    name: 'get_field_ndvi',
    title: 'Põllu NDVI',
    description: `Põllu taimkatteindeks NDVI Sentinel-2 pildilt (Maa- ja Ruumiamet, Satiladu): keskmine (0 … 0,9) ja jaotus klassidesse (${NDVI_CLASSES.map((c) => c.label).join(' / ')}; piirid 0,25 ja 0,5). Põllu 10 m serv ja pilves pikslid jäetakse välja; coveragePct = mitu % põllust läks arvesse, cloudPct = pilves osa. Ilma kuupäevata võetakse viimane pilvevaba päev (${NDVI_SEARCH_DAYS} päeva jooksul enne kuupäeva to/tänast). Kuupäeva saab valida list_satellite_images abil.`,
    input: {
      field: z.string().describe('Põllu nimi või number'),
      year: z.number().int().min(2015).max(2100).optional().describe('Hooaja aasta põllu kuju jaoks (vaikimisi pildi kuupäeva aasta)'),
      date: z.string().optional().describe('Pildi kuupäev pp.kk.aaaa; ilma selleta viimane pilvevaba päev'),
      to: z.string().optional().describe('Ilma date-ta: otsi viimast pilvevaba päeva kuni selle kuupäevani (vaikimisi täna)')
    },
    when: hasSatellite,
    run: async (a) => {
      const given = parseDateInput(a.date, 'date');
      const p = given ? null : period(undefined, a.to, NDVI_SEARCH_DAYS);
      const f = await fieldGeometry(a.field, a.year ?? Number((given ? iso(given) : p!.to).slice(0, 4)));
      let date: string;
      let picked = false;
      if (given) {
        date = iso(given);
      } else {
        const { stats, total } = await cloudCheck(p!.from, p!.to, toPolygons(f.geometry));
        const clear = stats.find(isClear);
        if (!clear) {
          return {
            field: f.label, date: null,
            message: `Perioodil ${fmtIso(p!.from)}–${fmtIso(p!.to)} pole põllu kohal pilvevaba pilti${stats.length < total ? ` (kontrollitud ${stats.length}/${total} päeva — korda päringut)` : ''}.`,
            source: SOURCE
          };
        }
        date = clear.date;
        picked = true;
      }
      let s;
      try {
        s = await computeFieldNdviServer(f.geometry, date);
      } catch (err) {
        console.error('MCP NDVI ebaõnnestus:', err);
        throw new ToolInputError('Satelliidipilti ei saanud laadida — proovi hiljem uuesti');
      }
      if (!s) return { field: f.label, date: fmtIso(date), message: 'Selle päeva pildil pole põllu kohal kasutatavaid piksleid (pilves või lennuribast väljas).', source: SOURCE };
      return {
        field: f.label,
        date: fmtIso(date),
        dateChosen: picked ? 'viimane pilvevaba päev' : 'antud kuupäev',
        meanNdvi: Math.round(s.mean * 100) / 100,
        classes: NDVI_CLASSES.map((c, i) => ({ class: c.label, sharePct: pct(s.classShares[i]) })),
        coveragePct: pct(s.coverage),
        cloudPct: pct(s.cloudShare),
        ...(s.coverage < 0.5 ? { warning: 'Alla poole põllust läks arvesse — tulemus ei pruugi kogu põldu esindada.' } : {}),
        source: SOURCE
      };
    }
  })
];
