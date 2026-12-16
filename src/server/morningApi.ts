// src/server/morningApi.ts — hommikuse kokkuvõtte API: kokkuvõte (GET) ja pritsimisreeglid (GET kõigile, PUT/DELETE admin).
import type { IncomingMessage, ServerResponse } from 'node:http';
import { json, parseBody } from './http.ts';
import { sessionUserOf } from './authGate.ts';
import { buildMorningSummary } from './morning/summary.ts';
import { loadSprayRules, parseSprayRules, saveSprayRules, resetSprayRules, isDefaultSprayRules } from './morning/sprayRules.ts';

const BASE = '/api/morning-summary';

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
