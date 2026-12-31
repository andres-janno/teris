// src/services/units.ts — koguse teisendus materjali laoühikusse (kasutavad server ja klient)
const MASS: Record<string, number> = { g: 0.001, kg: 1, t: 1000 };
const VOLUME: Record<string, number> = { ml: 0.001, l: 1 }; // ml: PRIA registris osa taimekaitsevahendeid (nt Primus)

const norm = (u: string) => u.trim().toLowerCase();

/** Teisendab koguse ühikust `from` ühikusse `to`; teisendamatu paari korral null. */
export function convertQty(qty: number, from: string, to: string): number | null {
  const f = norm(from);
  const t = norm(to);
  if (f === t) return qty;
  for (const k of [MASS, VOLUME]) if (Object.hasOwn(k, f) && Object.hasOwn(k, t)) return Math.round(((qty * k[f]) / k[t]) * 1e9) / 1e9;
  return null;
}

/** Koguse kuvamine: alati 2 komakohta, tuhanded eraldatud (nt "−3 256,00"). */
export const formatQty = (n: number): string => formatDecimal(n);

/** Arv eesti kujul (koma, tuhanded eraldatud). `minDigits` 0 = lõpunulle ei näita (nt laius "5,5"). */
export function formatDecimal(n: number, digits = 2, minDigits = digits): string {
  return n.toLocaleString('et-EE', { minimumFractionDigits: minDigits, maximumFractionDigits: digits });
}
