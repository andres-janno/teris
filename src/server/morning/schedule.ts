// src/server/morning/schedule.ts — hommikuse kirja ajasti: iga 5 min kontrollib, kelle kell on käes (Tallinna aeg).
// Seisund: User.morningSummarySentOn (päev, millal viimati saadeti); korduskatsed ja „täna saadetud“ märge on ka mälus
// (taaskäivitus lubab veel 3 katset; andmebaasi kirjutamise tõrge ei too samas protsessis topeltkirja).
import { authDb } from '../db.ts';
import { loadLicenseState, tallinnToday } from '../license.ts';
import { sendMail } from '../mail.ts';
import { tallinnMs } from '../pria/time.ts';
import { buildMorningMail } from './morningMail.ts';
import { anyBlockOk, buildMorningSummary } from './summary.ts';
import { unsubscribeUrl } from './unsubscribeToken.ts';
import { weekdayOf } from './days.ts';
import { startForecastScheduler } from './forecastLoader.ts';

export const MAIL_RETRIES = 3;
export const RETRY_GAP_MS = 15 * 60_000;
const TICK_MS = 5 * 60_000;

function parseTime(time: string): [number, number] { const [h, m] = time.split(':').map(Number); return [h, m]; }

export function isDue(now: Date, time: string, sentOn: string | null): boolean {
  const today = tallinnToday(now);
  if (sentOn === today) return false;
  const [h, m] = parseTime(time);
  return now.getTime() >= tallinnMs(today, h, m);
}

/**
 * Seadete muutmisel: täna juba saadetud jääb täna (hilisem kellaaeg või välja-sisse lülitamine ei saada uuesti);
 * muidu, kui tänane ajapunkt on juba möödas, märgi täna saadetuks (kiri ei lähe kohe); välja lülitades tühi.
 */
export function sentOnAfterChange(now: Date, enabled: boolean, time: string, current: string | null = null): string | null {
  const today = tallinnToday(now);
  if (current === today) return today;
  if (!enabled) return null;
  const [h, m] = parseTime(time);
  return now.getTime() >= tallinnMs(today, h, m) ? today : null;
}

export interface MailPassDeps {
  send: (raw: string, to: string) => Promise<void>;
  now: () => Date;
  build: typeof buildMorningSummary;
  /** Märgib päeva saadetuks (testides asendatav). */
  markSent: (userId: string, day: string) => Promise<void>;
}
const defaultDeps: MailPassDeps = {
  send: sendMail, now: () => new Date(), build: buildMorningSummary,
  markSent: async (userId, day) => { await authDb().user.update({ where: { id: userId }, data: { morningSummarySentOn: new Date(`${day}T00:00:00Z`) } }); }
};

const retry = new Map<string, { day: string; attempts: number; nextAt: number }>();
/** Kasutaja → päev, millal kiri selles protsessis juba edukalt läks (kaitse, kui sentOn-i kirjutamine ebaõnnestus). */
const sentInMemory = new Map<string, string>();
export function resetMailRetryState(): void { retry.clear(); sentInMemory.clear(); }

export async function runMorningMailPass(deps: Partial<MailPassDeps> = {}, opts: { tenantId?: string } = {}): Promise<{ sent: number; skipped: number; failed: number }> {
  const d = { ...defaultDeps, ...deps };
  const now = d.now();
  const today = tallinnToday(now);
  const res = { sent: 0, skipped: 0, failed: 0 };
  // Tugiligipääsu kasutajad (`support:…`) pole tabelis, seega siia ei satu
  const users = await authDb().user.findMany({
    where: { morningSummaryEmail: true, email: { not: null }, isActive: true, ...(opts.tenantId ? { tenantId: opts.tenantId } : {}) },
    select: { id: true, tenantId: true, email: true, morningSummaryTime: true, morningSummaryWeekdaysOnly: true, morningSummarySentOn: true }
  });
  for (const u of users) {
    const sentOn = u.morningSummarySentOn ? u.morningSummarySentOn.toISOString().slice(0, 10) : null;
    if (!isDue(now, u.morningSummaryTime, sentOn) || sentInMemory.get(u.id) === today) { res.skipped++; continue; }
    const wd = weekdayOf(today); // 0 = pühapäev, 6 = laupäev
    if (u.morningSummaryWeekdaysOnly && (wd === 0 || wd === 6)) { res.skipped++; continue; }
    const st = retry.get(u.id);
    if (st && st.day === today && (st.attempts >= MAIL_RETRIES || now.getTime() < st.nextAt)) { res.skipped++; continue; }
    let sentOk = false;
    try {
      const tenant = await authDb().tenant.findUnique({ where: { id: u.tenantId }, select: { status: true } });
      if (tenant?.status !== 'ACTIVE') { res.skipped++; continue; }
      if ((await loadLicenseState(u.tenantId, now)).readOnly) { res.skipped++; continue; }
      const to = u.email!;
      const summary = await d.build({ tenantId: u.tenantId, now, weekdaysOnly: u.morningSummaryWeekdaysOnly });
      if (!anyBlockOk(summary)) throw new Error('Kõik kokkuvõtte plokid ebaõnnestusid');
      await d.send(buildMorningMail(summary, { to, unsubscribeUrl: unsubscribeUrl(u.id) }), to);
      sentOk = true;
    } catch (err) {
      const attempts = (st && st.day === today ? st.attempts : 0) + 1;
      retry.set(u.id, { day: today, attempts, nextAt: now.getTime() + RETRY_GAP_MS });
      console.error(`[Morning] kirja saatmine ebaõnnestus (katse ${attempts}/${MAIL_RETRIES}):`, err instanceof Error ? err.message : err);
      res.failed++;
      continue;
    }
    if (!sentOk) continue;
    sentInMemory.set(u.id, today);
    retry.delete(u.id);
    res.sent++;
    try { await d.markSent(u.id, today); } catch (err) {
      console.error('[Morning] kiri saadeti, aga morningSummarySentOn kirjutamine ebaõnnestus (selles protsessis ei saadeta uuesti):', err instanceof Error ? err.message : err);
    }
  }
  return res;
}

let running = false;
let started = false;
export function startMorningSummaryScheduler(): void {
  if (started) return;
  started = true;
  const tick = () => {
    if (running) return;
    running = true;
    runMorningMailPass().catch((err) => console.error('[Morning] ajasti ebaõnnestus:', err)).finally(() => { running = false; });
  };
  setInterval(tick, TICK_MS).unref();
  setTimeout(tick, 45_000).unref();
  startForecastScheduler(); // ainult siit; prod.ts seda eraldi ei käivita
}
