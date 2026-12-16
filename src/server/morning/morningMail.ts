// src/server/morning/morningMail.ts — hommikuse kokkuvõtte e-kiri: HTML + tekst, lühike versioon (ilm tekstina, ilma tunnitabelita).
import { APP_BASE_URL, buildHtmlTextMail, escapeHtml as esc } from '../mail.ts';
import type { MorningSummary, SprayWindow, WeatherDay, WeatherSelection, WorkRow, Range } from '../../types/morning.ts';
import { addDays, fmtDate, fmtNum } from './days.ts';
import { pollinatorNightNote } from '../../services/sprayWindows.ts';
import { redWarningCount } from './summary.ts';

const MAX_ROWS = 10;

/** Ettevõtte nimi ühel real (reavahetus nimes ei tohi kirja rikkuda). */
const tenantLabel = (s: MorningSummary): string => s.tenantName.replace(/\s+/g, ' ').trim();

export function mailSubject(s: MorningSummary): string {
  const n = redWarningCount(s);
  return `Teris — hommikune kokkuvõte ${fmtDate(s.today)} (${tenantLabel(s)})${n ? ` · ${n === 1 ? '1 hoiatus' : `${n} hoiatust`}` : ''}`;
}

const rng = (r: Range): string => (r.min === r.max ? fmtNum(r.min) : `${fmtNum(r.min)}–${fmtNum(r.max)}`);
const win = (w: SprayWindow[]): string => (w.length ? w.map((x) => `${x.from}–${x.to}`).join(', ') : 'aken puudub');
const tallinnTime = (iso: string): string => new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Tallinn', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(iso));
const withHa = (name: string, ha: number | null): string => `${name}${ha !== null ? `, ${fmtNum(ha, 2)} ha` : ''}`;
const withList = (text: string, xs: string[]): string => (xs.length ? `${text} (${xs.join(', ')})` : text);

function dayLabel(s: MorningSummary, date: string): string {
  if (date === s.today) return 'Täna';
  return date === addDays(s.today, 1) ? 'Homme' : fmtDate(date);
}
function dayLine(s: MorningSummary, d: WeatherDay): string {
  const windows = `${win(d.windows)}${d.windows.length ? '' : d.noWindowReason ? ` (${d.noWindowReason})` : ''}`;
  const t = d.temp.min === d.temp.max ? `${fmtNum(d.temp.min)}` : `${fmtNum(d.temp.min)}…${fmtNum(d.temp.max)}`;
  const parts = [`${t} °C`, `sademed ${rng(d.precipMm)} mm`, `tuul kuni ${rng(d.windMax)} m/s`];
  if (d.gustMax) parts.push(`puhangud kuni ${rng(d.gustMax)} m/s`);
  return `${dayLabel(s, d.date)}: ${windows}; ${parts.join(', ')}${d.nightWindows ? `; tolmeldajatele öösel: ${win(d.nightWindows)}` : ''}`;
}
const windowsKey = (x: WeatherSelection): string => JSON.stringify(x.days.map((d) => [d.date, d.windows, d.nightWindows]));
function otherSelectionLine(s: MorningSummary, x: WeatherSelection): string {
  return `${x.fieldNames.join(', ')}: ${x.days.map((d) => `${dayLabel(s, d.date)} ${win(d.windows)}${d.nightWindows ? ` (öösel ${win(d.nightWindows)})` : ''}`).join('; ')}`;
}
const workLine = (w: WorkRow): string => `${withList(withHa(`${w.fieldName} — ${w.workName}`, w.areaHa), w.products)}${w.daysLate ? `, ${w.daysLate} p hilinenud` : ''}`;

interface Section { title: string; lines: string[] }
/** Kuni 10 rida; ülejäänud ja ülalt poolt peidetud read koondatakse ühele reale „… ja veel N“. */
function capped(rows: string[], alreadyHidden = 0): string[] {
  const hidden = Math.max(0, rows.length - MAX_ROWS) + alreadyHidden;
  return [...rows.slice(0, MAX_ROWS), ...(hidden ? [`… ja veel ${hidden}`] : [])];
}

function sections(s: MorningSummary): Section[] {
  const out: Section[] = [];
  const fail = (title: string, m: string) => out.push({ title, lines: [m] });

  const WARN = 'Hoiatused';
  if (!s.warnings.ok) fail(WARN, s.warnings.message);
  else if (s.warnings.data.rows.length || s.warnings.data.hidden) {
    out.push({ title: WARN, lines: capped(s.warnings.data.rows.map((r) => `${r.severity === 'error' ? 'PUNANE: ' : ''}${r.text}`), s.warnings.data.hidden) });
  }

  const WEATHER = 'Ilm ja pritsimisaknad';
  if (!s.weather.ok) fail(WEATHER, s.weather.message);
  else if (!s.weather.data.available) fail(WEATHER, s.weather.data.message);
  else {
    const w = s.weather.data;
    const [first, ...others] = w.selections;
    const rows = [
      ...first.days.map((d) => `${others.length ? `${first.label} — ` : ''}${dayLine(s, d)}`),
      ...others.filter((x) => windowsKey(x) !== windowsKey(first)).map((x) => otherSelectionLine(s, x))
    ];
    const note = pollinatorNightNote(w.nightOnlyProducts);
    const lines = [...(note ? [note] : []), ...capped(rows)];
    if (w.failedFields > 0) lines.push(`${w.failedFields} põllu prognoos ei ole saadaval`);
    if (w.skippedFields > 0) lines.push(`${w.skippedFields} põllul puudub kuju, ilmaprognoosi neile ei tehta`);
    if (w.stale) lines.push(`Prognoos seisuga ${tallinnTime(w.asOf)}`);
    out.push({ title: WEATHER, lines });
  }

  const WORKS = 'Tänased ja hilinenud tööd';
  if (!s.works.ok) fail(WORKS, s.works.message);
  else {
    const w = s.works.data;
    const rows = [...w.today.map((x) => `Täna: ${workLine(x)}`), ...w.late.map((x) => `Hilinenud: ${workLine(x)}`), ...w.inProgress.map((x) => `Pooleli: ${workLine(x)}`)];
    const lines = capped(rows);
    if (w.olderLate) lines.push(`${w.olderLate} vanemat tööd ootab`);
    out.push({ title: WORKS, lines: lines.length ? lines : ['Täna plaanitud ega hilinenud töid pole'] });
  }

  const r = s.yesterday.ok ? s.yesterday.data : s.range;
  const single = r.from === r.to;
  const range = single ? fmtDate(r.from) : `${fmtDate(r.from)}–${fmtDate(r.to)}`;
  const YEST = single ? 'Eile tehtud' : `Tehtud ${range}`;
  if (!s.yesterday.ok) fail(YEST, s.yesterday.message);
  else {
    const y = s.yesterday.data;
    const rows = [
      ...y.entries.map((e) => withList(withHa(`${e.fieldName} — ${e.workName}`, e.areaHa), e.materials)),
      ...(y.trips ?? []).map((t) => `${t.vehicle}: ${t.trips} ${t.trips === 1 ? 'sõit' : 'sõitu'}, ${fmtNum(t.km, 2)} km, ${fmtNum(t.hours, 2)} h${t.fieldHa !== null ? `, põllul ${fmtNum(t.fieldHa, 2)} ha` : ''}${t.fuelL !== null ? `, kütus ${fmtNum(t.fuelL, 2)} l` : ''}`),
      ...y.checks.map((c) => `Kontrollida: ${c.text}`)
    ];
    out.push({ title: YEST, lines: rows.length || y.hiddenChecks ? capped(rows, y.hiddenChecks) : [`${single ? 'Eile' : range} kandeid ega sõite polnud`] });
  }
  return out;
}

export function renderMorningMail(s: MorningSummary, o: { unsubscribeUrl: string }): { subject: string; html: string; text: string } {
  const secs = sections(s);
  const open = `${APP_BASE_URL}/#summary`;
  const secHtml = secs.map((x) => `<h3 style="margin:18px 0 4px;font-size:15px;color:#0f172a;border-bottom:1px solid #e2e8f0;padding-bottom:4px;">${esc(x.title)}</h3><ul style="margin:4px 0 0;padding-left:20px;">${x.lines.map((l) => `<li style="margin:4px 0;line-height:1.5;color:#1e293b;">${esc(l)}</li>`).join('')}</ul><p style="margin:6px 0 0;font-size:13px;"><a href="${esc(open)}" style="color:#15803d;">Ava Terises</a></p>`).join('');
  const html = [
    '<!DOCTYPE html>',
    '<html lang="et"><body style="margin:0;padding:24px;background:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#0f172a;">',
    '<div style="max-width:640px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:12px;padding:28px;">',
    `<h2 style="margin:0;font-size:20px;line-height:1.3;">Hommikune kokkuvõte ${esc(fmtDate(s.today))}</h2>`,
    `<div style="margin:2px 0 0;font-size:13px;color:#64748b;">${esc(tenantLabel(s))}</div>`,
    secHtml,
    '<hr style="margin:24px 0 12px;border:none;border-top:1px solid #e2e8f0;">',
    `<p style="margin:0;font-size:12px;color:#64748b;">Ilmaandmed: Met Norway (CC BY 4.0). <a href="${esc(o.unsubscribeUrl)}" style="color:#475569;">Loobu kokkuvõttest</a></p>`,
    '</div></body></html>'
  ].join('\n');
  const text = [
    `Hommikune kokkuvõte ${fmtDate(s.today)} (${tenantLabel(s)})`, '',
    ...secs.flatMap((x) => [x.title.toUpperCase(), ...x.lines.map((l) => `- ${l}`), `Ava Terises: ${open}`, '']),
    'Ilmaandmed: Met Norway (CC BY 4.0)',
    `Loobu kokkuvõttest: ${o.unsubscribeUrl}`
  ].join('\n');
  return { subject: mailSubject(s), html, text };
}

export function buildMorningMail(s: MorningSummary, o: { to: string; unsubscribeUrl: string }): string {
  const r = renderMorningMail(s, { unsubscribeUrl: o.unsubscribeUrl });
  return buildHtmlTextMail({ to: o.to, subject: r.subject, html: r.html, text: r.text, extraHeaders: { 'List-Unsubscribe': `<${o.unsubscribeUrl}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' } });
}
