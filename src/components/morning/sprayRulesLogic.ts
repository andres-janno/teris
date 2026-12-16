// src/components/morning/sprayRulesLogic.ts — pritsimisreeglite kontroll kliendis; tekstid ja reeglid on samad mis serveris
// (src/server/morning/sprayRules.ts parseSprayRules).
import { DEFAULT_SPRAY_RULES, SPRAY_RULE_LIMITS, type SprayRules } from '../../types/morning';

/** Vormi seis: tühi väli = null. */
export type SprayRulesDraft = { [K in keyof SprayRules]: number | null };
export type SprayRulesErrors = Partial<Record<keyof SprayRules, string>>;

const KEYS = Object.keys(SPRAY_RULE_LIMITS) as (keyof SprayRules)[];

export function validateSprayRules(d: SprayRulesDraft): SprayRulesErrors {
  const errors: SprayRulesErrors = {};
  for (const k of KEYS) {
    const lim = SPRAY_RULE_LIMITS[k];
    const v = d[k];
    if (v === null || !Number.isFinite(v)) errors[k] = `${lim.label}: sisesta arv`;
    else if (lim.integer && !Number.isInteger(v)) errors[k] = `${lim.label}: sisesta täisarv`;
    else if (v < lim.min || v > lim.max) errors[k] = `${lim.label}: lubatud ${lim.min}–${lim.max} ${lim.unit}`;
  }
  // Võrdlused ainult siis, kui mõlemad väljad on ise korras
  if (!errors.maxWindMs && !errors.maxGustMs && d.maxGustMs! < d.maxWindMs!) errors.maxGustMs = 'Puhangute piir ei saa olla väiksem kui tuule piir';
  if (!errors.minTempC && !errors.maxTempC && d.maxTempC! <= d.minTempC!) errors.maxTempC = 'Temperatuuri ülempiir peab olema suurem kui alampiir';
  return errors;
}

/** Täidetud (veatu) mustand API jaoks. */
export const toSprayRules = (d: SprayRulesDraft): SprayRules => d as SprayRules;

export const sameRules = (a: SprayRulesDraft, b: SprayRules): boolean => KEYS.every((k) => a[k] === b[k]);

/** Mustand on täpselt vaikeväärtused: salvestamine = serveri taastamine (rida kustutatakse, isDefault tõene), muidu salvestatakse oma reeglid. */
export const saveActionFor = (d: SprayRulesDraft): 'reset' | 'save' => (sameRules(d, DEFAULT_SPRAY_RULES) ? 'reset' : 'save');
