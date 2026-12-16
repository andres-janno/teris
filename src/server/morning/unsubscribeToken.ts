// src/server/morning/unsubscribeToken.ts — allkirjastatud lahtiütlemislink hommikusele kirjale (HMAC-SHA256, 60 päeva).
import { createHmac, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { authDb } from '../db.ts';
import { APP_BASE_URL, escapeHtml } from '../mail.ts';
import { htmlPage } from '../releaseNotes.ts';
import { secretsKey } from '../weather/credentials.ts';

const TTL_MS = 60 * 86_400_000;
const PATH = '/api/morning-summary/unsubscribe';

function key(): Buffer {
  const k = secretsKey();
  if (!k) throw new Error('SECRETS_KEY puudub, lahtiütlemislinki ei saa allkirjastada');
  return createHmac('sha256', k).update('teris-morning-unsubscribe-v1').digest();
}
const mac = (body: string): string => createHmac('sha256', key()).update(body).digest('base64url');

export function signUnsubscribeToken(userId: string, now: Date = new Date()): string {
  const body = Buffer.from(JSON.stringify({ u: userId, e: now.getTime() + TTL_MS })).toString('base64url');
  return `${body}.${mac(body)}`;
}

export function verifyUnsubscribeToken(token: string, now: Date = new Date()): { userId: string } | null {
  const [body, sig, ...rest] = token.split('.');
  if (!body || !sig || rest.length) return null;
  try {
    const want = Buffer.from(mac(body)), got = Buffer.from(sig);
    if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
    const p = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as { u?: unknown; e?: unknown };
    if (typeof p.u !== 'string' || typeof p.e !== 'number' || p.e < now.getTime()) return null;
    return { userId: p.u };
  } catch { return null; }
}

export const unsubscribeUrl = (userId: string): string => `${APP_BASE_URL}${PATH}?t=${signUnsubscribeToken(userId)}`;

/** Avalik (enne autentimist): GET = kinnitusleht (meiliskannerid avavad linke, seega ei muuda midagi), POST = väljalülitamine. */
export async function handleMorningUnsubscribe(req: IncomingMessage, res: ServerResponse, url: URL): Promise<boolean> {
  if (url.pathname !== PATH) return false;
  const method = req.method?.toUpperCase();
  if (method !== 'GET' && method !== 'POST') return false;
  const token = url.searchParams.get('t') ?? '';
  const send = (status: number, html: string) => {
    res.statusCode = status;
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.end(html);
  };
  const v = token.length <= 500 ? verifyUnsubscribeToken(token) : null;
  if (!v) { send(400, htmlPage('Link ei kehti', 'Link on aegunud või vigane. Hommikuse kokkuvõtte saab välja lülitada Terises kasutajamenüüst.')); return true; }
  if (method === 'POST') {
    req.resume(); // List-Unsubscribe-Post keha pole oluline
    await authDb().user.updateMany({ where: { id: v.userId }, data: { morningSummaryEmail: false } });
    send(200, htmlPage('Kokkuvõte välja lülitatud', 'Hommikune kokkuvõte e-postile on välja lülitatud. Soovi korral saab selle Terises kasutajamenüüst uuesti sisse lülitada.'));
    return true;
  }
  const form = `<form method="post" action="${PATH}?t=${escapeHtml(encodeURIComponent(token))}" style="margin:0 0 20px;"><button type="submit" style="background:#b91c1c;color:#fff;border:none;font-weight:600;padding:9px 16px;border-radius:8px;font-size:14px;cursor:pointer;">Lülita välja</button></form>`;
  send(200, htmlPage('Lülita hommikune kokkuvõte välja', 'Kas lõpetame Terise hommikuse kokkuvõtte saatmise e-postile?', form));
  return true;
}
