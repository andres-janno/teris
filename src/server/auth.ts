// src/server/auth.ts
// Autentimise puhtad funktsioonid (ilma andmebaasita, testitavad).
import { randomBytes, scrypt as scryptCallback, timingSafeEqual, createHash } from 'node:crypto';
import { Buffer } from 'node:buffer';

export const SESSION_COOKIE = 'teris_session';

const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const KEY_LENGTH = 64;

function scrypt(password: string, salt: Buffer, keylen: number, opts: { N: number; r: number; p: number }): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scryptCallback(password, salt, keylen, opts, (err, key) => (err ? reject(err) : resolve(key)));
  });
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await scrypt(password, salt, KEY_LENGTH, { N: SCRYPT_N, r: SCRYPT_R, p: SCRYPT_P });
  return `scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${salt.toString('base64')}$${key.toString('base64')}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const [, n, r, p, saltB64, hashB64] = parts;
  const expected = Buffer.from(hashB64, 'base64');
  if (expected.length === 0 || !saltB64) return false;
  try {
    const key = await scrypt(password, Buffer.from(saltB64, 'base64'), expected.length, {
      N: Number(n),
      r: Number(r),
      p: Number(p)
    });
    return key.length === expected.length && timingSafeEqual(key, expected);
  } catch {
    return false;
  }
}

export function validateNewPassword(password: string): string | null {
  return password.length >= 10 ? null : 'Parool peab olema vähemalt 10 märki';
}

export function generateSessionToken(): string {
  return randomBytes(32).toString('base64url');
}

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function parseCookies(header?: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of (header ?? '').split(';')) {
    const eq = part.indexOf('=');
    if (eq < 0) continue;
    const key = part.slice(0, eq).trim();
    if (!key) continue;
    try {
      out[key] = decodeURIComponent(part.slice(eq + 1).trim());
    } catch {
      // vigase kodeeringuga küpsis jäetakse vahele
    }
  }
  return out;
}

export function sessionCookie(token: string, maxAgeSec: number, secure: boolean = true): string {
  const sec = secure ? '; Secure' : '';
  return `${SESSION_COOKIE}=${token}; Path=/; HttpOnly${sec}; SameSite=Lax; Max-Age=${Math.floor(maxAgeSec)}`;
}

export function clearSessionCookie(secure: boolean = true): string {
  const sec = secure ? '; Secure' : '';
  return `${SESSION_COOKIE}=; Path=/; HttpOnly${sec}; SameSite=Lax; Max-Age=0`;
}

export const SUPPORT_COOKIE = 'teris_support_session';

export function supportCookie(token: string, maxAgeSec: number, secure: boolean = true): string {
  const sec = secure ? '; Secure' : '';
  return `${SUPPORT_COOKIE}=${token}; Path=/; HttpOnly${sec}; SameSite=Lax; Max-Age=${Math.floor(maxAgeSec)}`;
}

export function clearSupportCookie(secure: boolean = true): string {
  const sec = secure ? '; Secure' : '';
  return `${SUPPORT_COOKIE}=; Path=/; HttpOnly${sec}; SameSite=Lax; Max-Age=0`;
}

export function createLoginLimiter(opts: { max: number; windowMs: number }, now: () => number = () => Date.now()) {
  const failures = new Map<string, number[]>();
  const recent = (key: string) => (failures.get(key) ?? []).filter((t) => now() - t < opts.windowMs);
  const store = (key: string, list: number[]) => {
    if (list.length === 0) failures.delete(key);
    else failures.set(key, list);
  };
  return {
    isBlocked(key: string): boolean {
      const list = recent(key);
      store(key, list);
      return list.length >= opts.max;
    },
    registerFailure(key: string): void {
      const list = recent(key);
      list.push(now());
      store(key, list);
    },
    reset(key: string): void {
      failures.delete(key);
    },
    size(): number {
      return failures.size;
    }
  };
}

// Apache mod_proxy lisab tegeliku kliendiaadressi X-Forwarded-For loendi LÕPPU
// (esimene väärtus on kliendi enda pandav ja seega võltsitav).
export function clientIpFrom(xForwardedFor: string | string[] | undefined, remoteAddress: string | undefined): string {
  const header = Array.isArray(xForwardedFor) ? xForwardedFor[xForwardedFor.length - 1] : xForwardedFor;
  const parts = (header ?? '').split(',').map((p) => p.trim()).filter(Boolean);
  const last = parts[parts.length - 1];
  return last || remoteAddress || 'tundmatu';
}

export function checkMutationRequest(
  r: { method: string; origin?: string; contentType?: string; hasBody: boolean; path?: string },
  allowedOrigins: string[]
): 'ok' | 'bad-origin' | 'bad-content-type' {
  const method = r.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return 'ok';
  if (!r.origin || !allowedOrigins.includes(r.origin)) return 'bad-origin';
  const type = (r.contentType ?? '').toLowerCase();
  // Failide üleslaadimine on ainus multipart-teekond; päritolu kontrollitakse ikka
  const upload = method === 'POST' && r.path === '/api/attachments' && type.startsWith('multipart/form-data');
  // Müügiarve PDF-i andmete tuvastus saadab PDF-i toorkehana
  const pdf = method === 'POST' && r.path === '/api/sales-invoices/parse-pdf' && type.startsWith('application/pdf');
  if (r.hasBody && !type.startsWith('application/json') && !upload && !pdf) return 'bad-content-type';
  return 'ok';
}

// Parooli sundvahetuse ajal lubatud päringud; kõik muu saab 403 'Parool tuleb vahetada'.
export function allowedDuringForcedPasswordChange(pathname: string, method: string): boolean {
  const m = method.toUpperCase();
  return (
    (pathname === '/api/auth/me' && m === 'GET') ||
    (pathname === '/api/auth/password' && m === 'POST') ||
    (pathname === '/api/auth/logout' && m === 'POST')
  );
}
