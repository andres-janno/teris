// src/server/ppp/pppApi.ts — /api/ppp/* marsruudid
import type { IncomingMessage, ServerResponse } from 'node:http';
import { json, parseBody } from '../http.ts';
import { PppRequestError, runPppCheck } from './check.ts';

export async function handlePpp(req: IncomingMessage, res: ServerResponse, pathname: string, method: string, _url: URL): Promise<boolean> {
  if (!pathname.startsWith('/api/ppp/')) return false;
  try {
    if (pathname === '/api/ppp/check' && method === 'POST') {
      json(res, await runPppCheck(await parseBody(req)));
      return true;
    }
  } catch (e) {
    if (e instanceof PppRequestError) { json(res, { error: e.message }, e.status); return true; }
    throw e;
  }
  return false;
}
