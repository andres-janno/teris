// src/server/authGate.ts
// Rakenduse sisselogimine: sessioonid andmebaasis, /api/auth/* teekonnad,
// CSRF-kontroll muutvatele päringutele ja sessiooni nõue ülejäänud API-le.
import type { IncomingMessage, ServerResponse } from 'http';
import type { ApiOptions } from './apiHandler.ts';
import { authDb } from './db.ts';
import { loadLicenseState } from './license.ts';
import { maskPersonalCode } from '../services/personalCode.ts';
import { json, parseBody, hasRequestBody } from './http.ts';
import {
  SESSION_COOKIE,
  verifyPassword,
  hashPassword,
  validateNewPassword,
  generateSessionToken,
  hashToken,
  parseCookies,
  sessionCookie,
  clearSessionCookie,
  SUPPORT_COOKIE,
  supportCookie,
  clearSupportCookie,
  createLoginLimiter,
  checkMutationRequest,
  clientIpFrom,
  allowedDuringForcedPasswordChange
} from './auth.ts';
import { normalizeEmail } from './mail.ts';
import { getPriaSettings } from './pria/settings.ts';
import { findSupportSession, exchangeHandoff, SUPPORT_LINK_ERROR } from './supportSession.ts';
import { SUPPORT_READ_ONLY_MESSAGE } from './licenseGate.ts';
import { findValidToken, consumeTokenAndSetPassword, sendPasswordLink, isTenantActive } from './passwordTokens.ts';

const SESSION_TTL_MS = 14 * 24 * 60 * 60 * 1000;
const TOUCH_INTERVAL_MS = 5 * 60 * 1000;
const MAX_AUTH_BODY_BYTES = 16 * 1024;
const MAX_USERNAME_LENGTH = 64;
const limiter = createLoginLimiter({ max: 10, windowMs: 15 * 60 * 1000 });
const supportLimiter = createLoginLimiter({ max: 10, windowMs: 15 * 60 * 1000 });
const forgotLimiter = createLoginLimiter({ max: 5, windowMs: 15 * 60 * 1000 });

type DbUser = {
  id: string;
  username: string;
  displayName: string | null;
  passwordHash: string;
  isActive: boolean;
  isAdmin: boolean;
  isFinanceManager: boolean;
  mustChangePassword: boolean;
  tenantId: string;
  // PRIA saatja isikukood (privaatne; sünteetilisel tugikasutajal puudub)
  personalCode?: string | null;
  personalCodeCountry?: string;
  // Ainult sünteetilisel tugikasutajal (vt supportSession.ts)
  supportView?: boolean;
  supportValidUntil?: Date;
};
export type SessionUser = DbUser;

// Kasutaja avalik vaade koos ettevõtte nime ja litsentsiga (klient näitab ülariba ja lukustab nupud).
async function authUserPayload(u: DbUser) {
  const [tenant, license, pria] = await Promise.all([
    authDb().tenant.findUnique({ where: { id: u.tenantId }, select: { name: true } }),
    loadLicenseState(u.tenantId),
    getPriaSettings().catch(() => null)
  ]);
  return {
    id: u.id,
    username: u.username,
    displayName: u.displayName ?? null,
    isAdmin: u.isAdmin,
    isFinanceManager: u.isFinanceManager,
    mustChangePassword: u.mustChangePassword,
    tenantName: tenant?.name ?? '',
    license,
    personalCodeMasked: u.personalCode ? maskPersonalCode(u.personalCode) : null,
    personalCodeCountry: u.personalCodeCountry ?? 'EST',
    priaEnabled: !!pria && pria.mode !== 'off', // väljas režiimis peidetakse PRIA vaheleht ja isikukood
    ...(u.supportView ? { supportView: true, supportValidUntil: u.supportValidUntil?.toISOString() ?? null } : {})
  };
}

// Sessiooni kasutaja päringu kohta — hilisemad käsitlejad (nt adminUsers.ts) loevad
// selle siit, et sessiooni ei peaks teist korda andmebaasist otsima.
const sessionUsers = new WeakMap<IncomingMessage, DbUser | null>();

export function sessionUserOf(req: IncomingMessage): SessionUser | null {
  return sessionUsers.get(req) ?? null;
}

/** Ainult testidele: seab päringu sessioonikasutaja ilma sisselogimiseta. */
export function setSessionUserForTest(req: IncomingMessage, user: DbUser | null): void {
  sessionUsers.set(req, user);
}

// Vale kasutajanime korral kontrollitakse parooli selle vastu, et vastuse aeg ei
// paljastaks, kas kasutaja on olemas.
let dummyHash: Promise<string> | null = null;
const getDummyHash = () => (dummyHash ??= hashPassword('teris-map-dummy-password'));

function isSecure(req: IncomingMessage): boolean {
  if ((req.socket as any)?.encrypted) return true;
  const proto = req.headers['x-forwarded-proto'];
  if (typeof proto === 'string') {
    return proto.split(',')[0].trim().toLowerCase() === 'https';
  }
  const host = req.headers.host || '';
  if (host.startsWith('localhost') || host.startsWith('127.0.0.1') || host.startsWith('[::1]')) {
    return false;
  }
  return process.env.NODE_ENV === 'production';
}

function clientIp(req: IncomingMessage): string {
  return clientIpFrom(req.headers['x-forwarded-for'], req.socket.remoteAddress);
}

function sessionToken(req: IncomingMessage): string | undefined {
  const cookies = parseCookies(req.headers.cookie);
  return cookies[SESSION_COOKIE];
}

/** Kehtiv sessioon tokeni räsi järgi: sessioon pole aegunud, kasutaja ja tema ettevõte on aktiivsed. */
export async function findActiveSession(tokenHash: string) {
  const session = await authDb().session.findUnique({ where: { tokenHash }, include: { user: true } });
  if (!session || session.expiresAt.getTime() < Date.now() || !session.user.isActive) return null;
  const tenant = await authDb().tenant.findUnique({ where: { id: session.user.tenantId }, select: { status: true } });
  if (tenant?.status !== 'ACTIVE') return null;
  return { user: session.user, session };
}

function supportToken(req: IncomingMessage): string | undefined {
  return parseCookies(req.headers.cookie)[SUPPORT_COOKIE] || undefined;
}

// Tugisessioon: sünteetiline admin ainult lugemiseks (tavaline sessioon on eelistatud).
async function currentSupportSession(req: IncomingMessage): Promise<{ user: DbUser; sessionId: string; support: true } | null> {
  const token = supportToken(req);
  if (!token) return null;
  const found = await findSupportSession(hashToken(token));
  return found ? { user: found.user, sessionId: found.sessionId, support: true } : null;
}

/** Kas päringul on kehtiv tava- või tugisessioon (avalehe valik: rakendus või landing). Ei uuenda sessiooni. */
export async function hasValidSession(req: IncomingMessage): Promise<boolean> {
  const token = sessionToken(req);
  if (token && (await findActiveSession(hashToken(token)))) return true;
  const support = supportToken(req);
  return !!(support && (await findSupportSession(hashToken(support))));
}

async function currentSession(req: IncomingMessage, res: ServerResponse): Promise<{ user: DbUser; sessionId: string; support?: true } | null> {
  const token = sessionToken(req);
  if (!token) return currentSupportSession(req);
  const found = await findActiveSession(hashToken(token));
  if (!found) return currentSupportSession(req);
  const { session } = found;
  if (Date.now() - session.lastSeenAt.getTime() > TOUCH_INTERVAL_MS) {
    const now = new Date();
    // updateMany, mitte update: kui sessioon on vahepeal (nt paroolivahetusest) kustunud,
    // ei tohi see visata (P2025) — lihtsalt ei uuenda midagi.
    const { count } = await authDb().session.updateMany({
      where: { id: session.id },
      data: { lastSeenAt: now, expiresAt: new Date(now.getTime() + SESSION_TTL_MS) }
    });
    // Libisev aegumine peab jõudma ka küpsiseni, muidu brauser kustutab küpsise
    // 14 päeva pärast esimest sisselogimist, kuigi sessioon andmebaasis kehtib.
    if (count > 0) {
      await authDb().user.updateMany({ where: { id: session.user.id }, data: { lastLoginAt: now } });
      res.appendHeader('Set-Cookie', sessionCookie(token, SESSION_TTL_MS / 1000, isSecure(req)));
    }
  }
  return { user: session.user, sessionId: session.id };
}

// Üleandmislingi vahetus: ühekordne token -> tugisessiooni küpsis.
async function handleSupportLogin(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const body = await parseBody(req, MAX_AUTH_BODY_BYTES);
  const key = `sup:${clientIp(req)}`;
  if (supportLimiter.isBlocked(key)) {
    json(res, { error: 'Liiga palju katseid, proovi 15 minuti pärast' }, 429);
    return;
  }
  // Kehtiv tavasessioon: ei kirjuta seda vaikimisi tugivaatega üle.
  const normalToken = sessionToken(req);
  if (normalToken && (await findActiveSession(hashToken(normalToken)))) {
    json(res, { error: 'Logi enne tugivaate avamist tavakasutajana välja' }, 409);
    return;
  }
  const token = typeof body?.token === 'string' ? body.token.slice(0, 256) : '';
  const exchanged = await exchangeHandoff(token);
  if (!exchanged) {
    supportLimiter.registerFailure(key);
    json(res, { error: SUPPORT_LINK_ERROR }, 400);
    return;
  }
  const found = await findSupportSession(hashToken(exchanged.token));
  if (!found) {
    json(res, { error: SUPPORT_LINK_ERROR }, 400);
    return;
  }
  // Päringus olnud vana tugisessiooni rida koristatakse (parim katse), et see ei jääks aegumiseni alles.
  const oldSupport = supportToken(req);
  if (oldSupport && hashToken(oldSupport) !== hashToken(exchanged.token)) {
    await authDb().supportSession.deleteMany({ where: { sessionTokenHash: hashToken(oldSupport) } }).catch(() => {});
  }
  res.setHeader('Set-Cookie', supportCookie(exchanged.token, (exchanged.expiresAt.getTime() - Date.now()) / 1000, isSecure(req)));
  json(res, { user: await authUserPayload(found.user) });
}

async function handleLogin(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const body = await parseBody(req, MAX_AUTH_BODY_BYTES);
  const username = String(body?.username ?? '').trim().toLowerCase();
  const password = String(body?.password ?? '');

  // Ülipikk kasutajanimi ei saa kunagi kehtida (vt userCli.ts piirangut) — vastame
  // nagu vale parooli korral, ilma piirajat ega andmebaasi puudutamata.
  if (username.length > MAX_USERNAME_LENGTH) {
    json(res, { error: 'Vale kasutajanimi või parool' }, 401);
    return;
  }

  const keys = [`u:${username}`, `ip:${clientIp(req)}`];

  if (keys.some((k) => limiter.isBlocked(k))) {
    json(res, { error: 'Liiga palju katseid, proovi 15 minuti pärast' }, 429);
    return;
  }

  const user = username ? await authDb().user.findUnique({ where: { username } }) : null;
  // Kutsutud kasutajal (parool veel määramata) on passwordHash tühi — sellega ei
  // tohi kunagi sisse logida ning ajastus peab olema sama, mis olematu kasutaja korral.
  const pendingInvite = user?.passwordHash === '';
  const passwordOk = await verifyPassword(password, !user || pendingInvite ? await getDummyHash() : user.passwordHash);
  if (!user || !user.isActive || pendingInvite || !passwordOk) {
    keys.forEach((k) => limiter.registerFailure(k));
    json(res, { error: 'Vale kasutajanimi või parool' }, 401);
    return;
  }

  const tenant = await authDb().tenant.findUnique({ where: { id: user.tenantId }, select: { status: true } });
  if (tenant?.status !== 'ACTIVE') {
    keys.forEach((k) => limiter.registerFailure(k));
    json(res, { error: 'Vale kasutajanimi või parool' }, 401);
    return;
  }

  keys.forEach((k) => limiter.reset(k));

  // Aegunud sessioonide koristus — parim katse, ei tohi sisselogimist katkestada.
  try {
    await authDb().session.deleteMany({ where: { expiresAt: { lt: new Date() } } });
  } catch (err) {
    console.error('[Auth] Aegunud sessioonide koristus ebaõnnestus:', err);
  }

  const token = generateSessionToken();
  const userAgent = String(req.headers['user-agent'] ?? '').slice(0, 300);
  await authDb().session.create({
    data: {
      userId: user.id,
      tokenHash: hashToken(token),
      expiresAt: new Date(Date.now() + SESSION_TTL_MS),
      userAgent: userAgent || null
    }
  });
  await authDb().user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
  res.setHeader('Set-Cookie', sessionCookie(token, SESSION_TTL_MS / 1000, isSecure(req)));
  json(res, { user: await authUserPayload(user) });
}

// "Unustasid parooli": vastus on alati sama, et kontode olemasolu ei saaks välja uurida.
async function handleForgot(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const body = await parseBody(req, MAX_AUTH_BODY_BYTES);
  const login = String(body?.login ?? '').trim().toLowerCase().slice(0, 254);
  const keys = [`f:${login}`, `fip:${clientIp(req)}`];
  if (keys.some((k) => forgotLimiter.isBlocked(k))) {
    json(res, { error: 'Liiga palju katseid, proovi 15 minuti pärast' }, 429);
    return;
  }
  keys.forEach((k) => forgotLimiter.registerFailure(k));
  if (login) {
    const email = normalizeEmail(login);
    const user = await authDb().user.findFirst({ where: email ? { email } : { username: login } });
    if (user && user.isActive && user.email && (await isTenantActive(user.tenantId))) {
      const targetEmail = user.email;
      // Vastus ei tohi oodata kirja saatmist — muidu reedaks vastuse ajastus, kas
      // konto on olemas. Kutsutud (parool määramata) kasutajale saadetakse taas
      // kutse, mitte lähtestus, et tema kutse tähtaega ei lühendataks.
      json(res, { success: true });
      // Konto enda limiit lisaks login/IP limiidile — takistab ühe kasutaja
      // e-posti uputamist ka siis, kui kutsuja vahetab iga kord IP-d.
      const accountKey = `fu:${user.id}`;
      const accountBlocked = forgotLimiter.isBlocked(accountKey);
      forgotLimiter.registerFailure(accountKey);
      if (!accountBlocked) {
        void sendPasswordLink(
          { id: user.id, username: user.username, displayName: user.displayName, email: targetEmail },
          user.passwordHash === '' ? 'INVITE' : 'RESET'
        ).catch((err) => console.error('[Auth] forgot:', err instanceof Error ? err.message : err));
      }
      return;
    }
  }
  json(res, { success: true });
}

async function handleTokenCheck(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const body = await parseBody(req, MAX_AUTH_BODY_BYTES);
  const token = await findValidToken(String(body?.token ?? ''));
  if (!token) {
    json(res, { error: 'Link on aegunud või juba kasutatud' }, 400);
    return;
  }
  json(res, { valid: true, purpose: token.purpose, username: token.user.username });
}

async function handleSetPassword(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const body = await parseBody(req, MAX_AUTH_BODY_BYTES);
  const password = String(body?.password ?? '');
  const token = await findValidToken(String(body?.token ?? ''));
  if (!token) {
    json(res, { error: 'Link on aegunud või juba kasutatud' }, 400);
    return;
  }
  const problem = validateNewPassword(password);
  if (problem) {
    json(res, { error: problem }, 400);
    return;
  }
  const passwordHash = await hashPassword(password);
  const consumed = await consumeTokenAndSetPassword(token.id, token.user.id, passwordHash);
  if (!consumed) {
    json(res, { error: 'Link on aegunud või juba kasutatud' }, 400);
    return;
  }
  // Uus parool kehtib kohe — varasemad sisselogimise piirangud selle kasutajanime
  // peale ei tohi enam takistada.
  limiter.reset(`u:${token.user.username}`);
  json(res, { success: true, username: token.user.username });
}

export async function authGate(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string,
  method: string,
  options: ApiOptions
): Promise<boolean> {
  const csrf = checkMutationRequest(
    {
      method,
      origin: typeof req.headers.origin === 'string' ? req.headers.origin : undefined,
      contentType: typeof req.headers['content-type'] === 'string' ? req.headers['content-type'] : undefined,
      hasBody: hasRequestBody(req),
      path: pathname
    },
    options.allowedOrigins
  );
  if (csrf !== 'ok') {
    json(res, { error: 'Keelatud päring' }, 403);
    return true;
  }

  if (pathname === '/api/auth/login' && method === 'POST') {
    await handleLogin(req, res);
    return true;
  }

  if (pathname === '/api/auth/support-login' && method === 'POST') {
    await handleSupportLogin(req, res);
    return true;
  }

  if (pathname === '/api/auth/logout' && method === 'POST') {
    const token = sessionToken(req);
    if (token) await authDb().session.deleteMany({ where: { tokenHash: hashToken(token) } });
    const cookies = [clearSessionCookie(isSecure(req))];
    const sToken = supportToken(req);
    if (sToken) {
      await authDb().supportSession.deleteMany({ where: { sessionTokenHash: hashToken(sToken) } });
      cookies.push(clearSupportCookie(isSecure(req)));
    }
    res.setHeader('Set-Cookie', cookies);
    json(res, { success: true });
    return true;
  }

  // Tugivaatega ei saa paroolivoogusid kasutada. Teadlikult range: keelame ka siis, kui
  // brauseris on lisaks kehtiv tavasessioon (need teekonnad on avalikud ja sessioonist sõltumatud).
  if (
    method === 'POST' &&
    ['/api/auth/forgot', '/api/auth/token', '/api/auth/set-password'].includes(pathname) &&
    (await currentSupportSession(req))
  ) {
    json(res, { error: SUPPORT_READ_ONLY_MESSAGE, code: 'SUPPORT_READ_ONLY' }, 403);
    return true;
  }

  if (pathname === '/api/auth/forgot' && method === 'POST') {
    await handleForgot(req, res);
    return true;
  }
  if (pathname === '/api/auth/token' && method === 'POST') {
    await handleTokenCheck(req, res);
    return true;
  }
  if (pathname === '/api/auth/set-password' && method === 'POST') {
    await handleSetPassword(req, res);
    return true;
  }

  const current = await currentSession(req, res);

  sessionUsers.set(req, current?.user ?? null);

  if (current?.user.mustChangePassword && !allowedDuringForcedPasswordChange(pathname, method)) {
    json(res, { error: 'Parool tuleb vahetada' }, 403);
    return true;
  }

  if (pathname === '/api/auth/me' && method === 'GET') {
    if (current) json(res, { user: await authUserPayload(current.user) });
    else json(res, { error: 'Sisselogimine on vajalik' }, 401);
    return true;
  }

  if (pathname === '/api/auth/password' && method === 'POST') {
    if (!current) {
      json(res, { error: 'Sisselogimine on vajalik' }, 401);
      return true;
    }
    if (current.support) {
      json(res, { error: SUPPORT_READ_ONLY_MESSAGE, code: 'SUPPORT_READ_ONLY' }, 403);
      return true;
    }
    const body = await parseBody(req, MAX_AUTH_BODY_BYTES);
    const currentPassword = String(body?.currentPassword ?? '');
    const newPassword = String(body?.newPassword ?? '');
    if (!(await verifyPassword(currentPassword, current.user.passwordHash))) {
      json(res, { error: 'Praegune parool on vale' }, 401);
      return true;
    }
    // Ajutise parooli puhul on see oluline: admin teab ajutist parooli.
    if (newPassword === currentPassword) {
      json(res, { error: 'Uus parool peab erinema praegusest' }, 400);
      return true;
    }
    const problem = validateNewPassword(newPassword);
    if (problem) {
      json(res, { error: problem }, 400);
      return true;
    }
    await authDb().user.update({
      where: { id: current.user.id },
      data: { passwordHash: await hashPassword(newPassword), mustChangePassword: false }
    });
    await authDb().session.deleteMany({ where: { userId: current.user.id, NOT: { id: current.sessionId } } });
    // Uus parool teeb varasemad kutse/lähtestuslingid kehtetuks.
    await authDb().passwordToken.deleteMany({ where: { userId: current.user.id } });
    json(res, { success: true });
    return true;
  }

  if (pathname.startsWith('/api/auth/')) {
    json(res, { error: 'Not found' }, 404);
    return true;
  }

  if (options.requireAuth && !current) {
    json(res, { error: 'Sisselogimine on vajalik' }, 401);
    return true;
  }

  return false;
}
