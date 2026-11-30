// src/server/mcp/uploadLink.ts — AI ühenduse lühiajaline üleslaadimislink: /upload/<allkirjastatud token>.
// AI ei saa suurt faili tööriistale edasi anda, seega annab tööriist create_attachment_upload_link lingi, mille kasutaja
// avab (lehel valib faili) või millele klient saadab faili otse (curl -F file=@arve.pdf <link>).
// Token = base64url(JSON) + "." + HMAC-SHA256; sisaldab AI ühenduse võtme id-d, omanikku, kirjeldust ja aegumist.
// Link töötab ainult kuni aegumiseni ja seni, kuni võti on kehtiv (tühistamine sulgeb ka lingid); fail läheb ainult
// tokenis olevale kirjele ja kasutaja õigustega (finantsõigus laokannetel), salvestus nagu rakenduses (createAttachment).
import type { IncomingMessage, ServerResponse } from 'http';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { runInRequestContext, setRequestUser, runAsTenant } from '../db.ts';
import { json } from '../http.ts';
import { createLoginLimiter, clientIpFrom } from '../auth.ts';
import { loadLicenseState } from '../license.ts';
import { findActiveApiKeyById } from '../apiKeys.ts';
import { APP_BASE_URL } from '../mail.ts';
import { createAttachment } from '../attachments.ts';
import { parseUpload, discardUpload, UploadError, type ParsedUpload } from '../attachmentUpload.ts';
import { MAX_PDF_BYTES, MAX_THUMB_BYTES, MAX_DESCRIPTION_LENGTH, parseOwnerId, parseOwnerType, type AttachmentOwnerType } from '../../services/attachmentTypes.ts';
import { secretsKey } from '../weather/credentials.ts';

export const UPLOAD_LINK_TTL_MS = 60 * 60 * 1000;
const UPLOAD_ROUTE = /^\/upload\/([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)\/?$/;
const limiter = createLoginLimiter({ max: 20, windowMs: 15 * 60 * 1000 });

export type UploadTokenPayload = { k: string; t: AttachmentOwnerType; o: string; d?: string; l: string; e: number };

export const isUploadPath = (pathname: string): boolean => UPLOAD_ROUTE.test(pathname);
export const NO_UPLOAD_SECRET = 'Serveri seadistuses puudub SECRETS_KEY — üleslaadimislinki ei saa luua';

function signingKey(): Buffer | null {
  const k = secretsKey();
  return k ? createHmac('sha256', Buffer.from(k, 'hex')).update('teris-attachment-upload-v1').digest() : null;
}

const mac = (key: Buffer, data: string) => createHmac('sha256', key).update(data).digest('base64url');

export function signUploadToken(p: UploadTokenPayload): string {
  const key = signingKey();
  if (!key) throw new Error(NO_UPLOAD_SECRET);
  const body = Buffer.from(JSON.stringify(p)).toString('base64url');
  return `${body}.${mac(key, body)}`;
}

/** Kehtiv ja aegumata token → sisu; muidu null. */
export function verifyUploadToken(token: string, now = Date.now()): UploadTokenPayload | null {
  const key = signingKey();
  const [body, sig] = token.split('.');
  if (!key || !body || !sig) return null;
  const expected = Buffer.from(mac(key, body));
  const given = Buffer.from(sig);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  try {
    const p = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as UploadTokenPayload;
    if (typeof p.k !== 'string' || !parseOwnerType(p.t) || typeof p.o !== 'string' || typeof p.l !== 'string' || typeof p.e !== 'number') return null;
    return p.e > now ? p : null;
  } catch {
    return null;
  }
}

export const uploadUrlFor = (token: string): string => `${APP_BASE_URL}/upload/${token}`;

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

function sendHtml(res: ServerResponse, status: number, html: string): void {
  res.statusCode = status;
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Referrer-Policy', 'no-referrer'); // link on volitus — ära lekita seda välistele lehtedele
  res.setHeader('X-Robots-Tag', 'noindex');
  res.end(html);
}

const PAGE_STYLE = `
:root{--bg:#f6f7f4;--card:#fff;--fg:#1d2420;--muted:#5d665f;--line:#d9ddd6;--accent:#2f6b3f;--ok:#2f6b3f;--err:#b3261e}
@media (prefers-color-scheme:dark){:root:not([data-theme=light]){--bg:#141815;--card:#1d221e;--fg:#e8ebe6;--muted:#a3aba4;--line:#343b35;--accent:#7cc08e;--ok:#7cc08e;--err:#f2b8b5}}
:root[data-theme=dark]{--bg:#141815;--card:#1d221e;--fg:#e8ebe6;--muted:#a3aba4;--line:#343b35;--accent:#7cc08e;--ok:#7cc08e;--err:#f2b8b5}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font:15px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif}
main{max-width:520px;margin:48px auto;padding:0 16px}.card{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:24px}
h1{font-size:20px;margin:0 0 4px}p{margin:0 0 16px;color:var(--muted)}.target{color:var(--fg);font-weight:600}
label{display:block;font-weight:600;margin:16px 0 6px}input[type=text]{width:100%;padding:8px 10px;border:1px solid var(--line);border-radius:6px;background:transparent;color:inherit;font:inherit}
.drop{display:block;border:2px dashed var(--line);border-radius:8px;padding:24px;text-align:center;cursor:pointer;color:var(--muted)}.drop.over{border-color:var(--accent)}
.drop input{display:none}ul{list-style:none;padding:0;margin:16px 0 0}li{padding:6px 0;border-top:1px solid var(--line);display:flex;justify-content:space-between;gap:12px}
.ok{color:var(--ok)}.err{color:var(--err)}small{color:var(--muted)}`;

function page(title: string, inner: string): string {
  return `<!doctype html><html lang="et"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${esc(title)} · Teris</title><script>try{const t=localStorage.getItem('agrimap_theme');if(t==='dark'||t==='light')document.documentElement.dataset.theme=t}catch{}</script><style>${PAGE_STYLE}</style></head><body><main><div class="card">${inner}</div></main></body></html>`;
}

function uploadPage(p: UploadTokenPayload): string {
  const until = new Intl.DateTimeFormat('et-EE', { timeZone: 'Europe/Tallinn', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(p.e));
  return page('Faili lisamine', `
<h1>Lisa fail</h1>
<p>Kirje: <span class="target">${esc(p.l)}</span><br><small>Link kehtib kuni ${esc(until)}. Lubatud on PDF (kuni 20 MB) ning JPEG, PNG ja WebP pilt (kuni 8 MB).</small></p>
<label for="desc">Kirjeldus</label>
<input id="desc" type="text" maxlength="${MAX_DESCRIPTION_LENGTH}" value="${esc(p.d ?? '')}">
<label class="drop" id="drop">Lohista fail siia või <u>vali fail</u><input id="file" type="file" multiple accept="application/pdf,image/jpeg,image/png,image/webp"></label>
<ul id="list"></ul>
<script>
const list=document.getElementById('list'),drop=document.getElementById('drop'),input=document.getElementById('file');
async function send(f){const li=document.createElement('li');li.innerHTML='<span></span><span>Laadin…</span>';li.firstChild.textContent=f.name;list.append(li);
const fd=new FormData();fd.append('description',document.getElementById('desc').value);fd.append('file',f,f.name);
try{const r=await fetch(location.pathname,{method:'POST',body:fd});const j=await r.json().catch(()=>({}));
li.lastChild.textContent=r.ok?'Lisatud':(j.error||'Viga');li.lastChild.className=r.ok?'ok':'err';}catch{li.lastChild.textContent='Ühendus katkes';li.lastChild.className='err';}}
input.onchange=()=>{[...input.files].forEach(send);input.value='';};
drop.ondragover=(e)=>{e.preventDefault();drop.classList.add('over');};drop.ondragleave=()=>drop.classList.remove('over');
drop.ondrop=(e)=>{e.preventDefault();drop.classList.remove('over');[...e.dataTransfer.files].forEach(send);};
</script>`);
}

const expiredPage = () => page('Link ei kehti', '<h1>Link ei kehti</h1><p>Üleslaadimislink on aegunud või vigane. Küsi AI-abiliselt uus link või lisa fail Terises otse kirje juurde.</p>');

export async function handleUploadRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const pathname = new URL(req.url ?? '/', 'http://localhost').pathname;
  const ip = clientIpFrom(req.headers['x-forwarded-for'], req.socket.remoteAddress);
  const limitKey = `upload:${ip}`;
  const isPost = req.method === 'POST';
  const fail = (status: number, error: string) => {
    if (isPost) { req.resume(); return json(res, { error }, status); }
    return sendHtml(res, status, status === 410 ? expiredPage() : page('Viga', `<h1>Viga</h1><p>${esc(error)}</p>`));
  };

  if (limiter.isBlocked(limitKey)) return fail(429, 'Liiga palju katseid, proovi 15 minuti pärast');
  const payload = verifyUploadToken(UPLOAD_ROUTE.exec(pathname)?.[1] ?? '');
  const found = payload ? await findActiveApiKeyById(payload.k) : null;
  const ownerId = payload ? parseOwnerId(payload.t, payload.o) : null;
  if (!payload || !found || ownerId === null) {
    limiter.registerFailure(limitKey);
    return fail(410, 'Link on aegunud või vigane');
  }
  if (req.method !== 'GET' && !isPost) {
    res.setHeader('Allow', 'GET, POST');
    return fail(405, 'Lubatud on GET ja POST');
  }
  const { user } = found;
  const license = await loadLicenseState(user.tenantId);
  if (license.readOnly) return fail(403, 'Litsents on ainult lugemiseks — faile lisada ei saa');
  if (!isPost) return sendHtml(res, 200, uploadPage(payload));

  let upload: ParsedUpload | null = null;
  try {
    upload = await parseUpload(req, { fileBytes: MAX_PDF_BYTES, thumbBytes: MAX_THUMB_BYTES });
    // Omanik tuleb ainult tokenist; vormist loetakse ainult kirjeldus
    const description = (upload.fields.description ?? '').trim() || payload.d || '';
    const parsed: ParsedUpload = { file: upload.file, thumb: null, fields: { ownerType: payload.t, ownerId: payload.o, description } };
    const dto = await runInRequestContext(async () => {
      setRequestUser({ username: user.username, tenantId: user.tenantId });
      return runAsTenant(user.tenantId, () => createAttachment(parsed, user), user.username);
    });
    json(res, { ok: true, id: dto.id, fileName: dto.fileName, owner: payload.l });
  } catch (e) {
    if (e instanceof UploadError) json(res, { error: e.message }, e.status);
    else {
      console.error('[upload]', e instanceof Error ? e.message : e);
      json(res, { error: 'Serveri viga' }, 500);
    }
  } finally {
    await discardUpload(upload);
  }
}
