// src/server/morning/sprayRules.ts — ettevõtte pritsimisreeglid (tabel spray_weather_rules; rida puudub → vaikeväärtused). Ettevõtte kontekstis.
import { prisma } from '../db.ts';
import { DEFAULT_SPRAY_RULES, SPRAY_RULE_LIMITS, type SprayRules } from '../../types/morning.ts';

const KEYS = Object.keys(SPRAY_RULE_LIMITS) as (keyof SprayRules)[];
const fromRow = (r: SprayRules): SprayRules => Object.fromEntries(KEYS.map((k) => [k, r[k]])) as unknown as SprayRules;

export async function loadSprayRules(): Promise<SprayRules> {
  const row = await prisma.sprayWeatherRule.findFirst();
  return row ? fromRow(row) : { ...DEFAULT_SPRAY_RULES };
}
/** Ka salvestatud rida, mille väärtused võrduvad vaikeväärtustega, on „vaikimisi“. */
export async function isDefaultSprayRules(): Promise<boolean> {
  const cur = await loadSprayRules();
  return KEYS.every((k) => cur[k] === DEFAULT_SPRAY_RULES[k]);
}

export function parseSprayRules(body: unknown): { rules: SprayRules } | { error: string } {
  if (!body || typeof body !== 'object') return { error: 'Vigane päring' };
  const b = body as Record<string, unknown>;
  const out = {} as SprayRules;
  for (const k of KEYS) {
    const lim = SPRAY_RULE_LIMITS[k];
    const v = b[k];
    if (typeof v !== 'number' || !Number.isFinite(v)) return { error: `${lim.label}: sisesta arv` };
    if (lim.integer && !Number.isInteger(v)) return { error: `${lim.label}: sisesta täisarv` };
    if (v < lim.min || v > lim.max) return { error: `${lim.label}: lubatud ${lim.min}–${lim.max} ${lim.unit}` };
    out[k] = v;
  }
  if (out.maxGustMs < out.maxWindMs) return { error: 'Puhangute piir ei saa olla väiksem kui tuule piir' };
  if (out.maxTempC <= out.minTempC) return { error: 'Temperatuuri ülempiir peab olema suurem kui alampiir' };
  return { rules: out };
}

export async function saveSprayRules(r: SprayRules): Promise<void> {
  const cur = await prisma.sprayWeatherRule.findFirst({ select: { id: true } });
  if (cur) await prisma.sprayWeatherRule.update({ where: { id: cur.id }, data: r });
  else await prisma.sprayWeatherRule.create({ data: r });
}
export async function resetSprayRules(): Promise<void> { await prisma.sprayWeatherRule.deleteMany({}); }
