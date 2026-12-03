// src/services/personalCode.ts — isikukoodi kontroll (PRIA saatja X-Road-UserId). Eesti kood: kontrollnumber.
const W1 = [1, 2, 3, 4, 5, 6, 7, 8, 9, 1], W2 = [3, 4, 5, 6, 7, 8, 9, 1, 2, 3];

export const PERSONAL_CODE_CHARS = /^[A-Za-z0-9+\-*]+$/;

export function isValidPersonalCode(code: string, country: string): boolean {
  const c = code.trim();
  // Kood läheb X-Road-UserId HTTP päisesse: ainult ASCII tähed, numbrid ja + - *
  if (!PERSONAL_CODE_CHARS.test(c)) return false;
  if (country !== 'EST') return c.length >= 6 && c.length <= 20;
  if (!/^[1-6]\d{10}$/.test(c)) return false;
  const d = [...c].map(Number);
  const sum = (w: number[]) => w.reduce((s, x, i) => s + x * d[i], 0) % 11;
  let check = sum(W1);
  if (check === 10) { check = sum(W2); if (check === 10) check = 0; }
  return check === d[10];
}

export const maskPersonalCode = (code: string): string => `${code.slice(0, 4)}${'*'.repeat(Math.max(0, code.length - 5))}${code.slice(-1)}`;
