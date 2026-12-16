// src/server/morningApi.ts — hommikuse kokkuvõtte API: kokkuvõte (GET) ja pritsimisreeglid (GET kõigile, PUT/DELETE admin).
import type { IncomingMessage, ServerResponse } from 'node:http';
import { json, parseBody } from './http.ts';
import { sessionUserOf } from './authGate.ts';
import { authDb } from './db.ts';
import { sendMail } from './mail.ts';
import { buildMorningMail } from './morning/morningMail.ts';
import { unsubscribeUrl } from './morning/unsubscribeToken.ts';
import { buildMorningSummary } from './morning/summary.ts';
import { loadSprayRules, parseSprayRules, saveSprayRules, resetSprayRules, isDefaultSprayRules } from './morning/sprayRules.ts';

const BASE = '/api/morning-summary';
const TEST_MAIL_INTERVAL_MS = 60_000;
/** Viimane testkirja katse kasutaja kohta (mälus). */
const lastTestMail = new Map<string, number>();

export async function handleMorning(req: IncomingMessage, res: ServerResponse, pathname: string, method: string, _url: URL): Promise<boolean> {
  if (pathname !== BASE && !pathname.startsWith(`${BASE}/`)) return false;
  const user = sessionUserOf(req);
  if (!user) { json(res, { error: 'Pole sisse logitud' }, 401); return true; }
  try {
    // Vaates on alati ainult eile; esmaspäeva laiendus kehtib ainult e-kirjas
    if (pathname === BASE && method === 'GET') {
      json(res, await buildMorningSummary({ tenantId: user.tenantId, weekdaysOnly: false }));
      return true;
    }
    // Saadab kokkuvõtte praegusele kasutajale (ainult tema e-postile); ei muuda morningSummarySentOn-i ega vaja sisselülitatud lülitit
    if (pathname === `${BASE}/test-mail` && method === 'POST') {
      if (user.supportView || user.id.startsWith('support:')) { json(res, { error: 'Tugivaates ei saa kirja saata' }, 403); return true; }
      const me = await authDb().user.findUnique({ where: { id: user.id }, select: { email: true, morningSummaryWeekdaysOnly: true } });
      if (!me?.email) { json(res, { error: 'Kasutajal puudub e-posti aadress' }, 400); return true; }
      const now = Date.now();
      if (now - (lastTestMail.get(user.id) ?? 0) < TEST_MAIL_INTERVAL_MS) { json(res, { error: 'Proovikirja saab saata korra minutis' }, 429); return true; }
      lastTestMail.set(user.id, now);
      try {
        const summary = await buildMorningSummary({ tenantId: user.tenantId, weekdaysOnly: me.morningSummaryWeekdaysOnly });
        await sendMail(buildMorningMail(summary, { to: me.email, unsubscribeUrl: unsubscribeUrl(user.id) }), me.email);
      } catch (e) {
        if (lastTestMail.get(user.id) === now) lastTestMail.delete(user.id); // ebaõnnestunud saatmine ei lukusta kasutajat minutiks
        throw e;
      }
      json(res, { ok: true, to: me.email });
      return true;
    }
    if (pathname === `${BASE}/spray-rules`) {
      if (method === 'GET') { json(res, { rules: await loadSprayRules(), isDefault: await isDefaultSprayRules() }); return true; }
      if (method === 'PUT' || method === 'DELETE') {
        if (!user.isAdmin) { json(res, { error: 'Ainult administraator saab pritsimisreegleid muuta' }, 403); return true; }
        if (method === 'DELETE') { await resetSprayRules(); json(res, { ok: true }); return true; }
        let body: unknown;
        try { body = await parseBody(req, 10_000); } catch { json(res, { error: 'Päringu sisu on vigane' }, 400); return true; }
        const parsed = parseSprayRules(body);
        if ('error' in parsed) { json(res, { error: parsed.error }, 400); return true; }
        await saveSprayRules(parsed.rules);
        json(res, { ok: true });
        return true;
      }
    }
  } catch (e) {
    console.error('[Morning] päring ebaõnnestus:', e);
    json(res, { error: 'Päringut ei õnnestunud täita' }, 500);
    return true;
  }
  return false;
}
