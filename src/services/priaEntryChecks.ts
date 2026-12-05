// src/services/priaEntryChecks.ts — kande vormist täidetavad PRIA nõuded: sama tekst ja reegel PRIA ehitajas ja kande aknas.
// Kande aken kontrollib neid jooksvalt; ülejäänud puudused (põllu seos, artiklid, klassifikaatorid) tulevad salvestatud olekust.
import { PRIA_ACTIVITY } from './pria.ts';

export const PRIA_ENTRY_MSG = {
  area: 'Pindala peab olema suurem kui 0 ha',
  noMaterials: 'Kandel pole ühtegi materjali',
  method: 'Väetamisviis puudub',
  highPhosphorus: 'Märgi, kas kasutati suure fosfori kogusega tooteid',
  soilPhosphorus: 'Suure fosfori koguse korral on vaja mulla fosforisisaldust ja mullaproovi aastat',
  growthStage: 'Kasvufaas puudub (kohustuslik alates hooajast 2027)',
  lab: 'Labor puudub'
} as const;

/** Kõik vormist sõltuvad teated: salvestatud oleku sellised teated asendatakse jooksva kontrolliga. */
export const PRIA_ENTRY_MESSAGES: ReadonlySet<string> = new Set(Object.values(PRIA_ENTRY_MSG));

export type PriaEntryForm = {
  areaHa: number | null;
  materialCount: number;
  method: string;
  highPhosphorus: boolean | null;
  phosphorusContent: number | null;
  soilSampleYear: number | null;
  growthStage: string;
  seasonYear: number;
};

/** Kande vormi PRIA puudused tegevuse järgi (sama reegel mis buildActivity-s; väetamisviisi ja labori koodi kontrollib ehitaja). */
export function priaEntryFormGaps(activity: string, f: PriaEntryForm): string[] {
  const gaps: string[] = [];
  if (!(f.areaHa != null && f.areaHa > 0)) gaps.push(PRIA_ENTRY_MSG.area);
  const needsMaterials: readonly string[] = [PRIA_ACTIVITY.PLANT_PROTECTION, PRIA_ACTIVITY.FERTILIZING, PRIA_ACTIVITY.LIMING, PRIA_ACTIVITY.SOWING];
  if (needsMaterials.includes(activity) && !f.materialCount) gaps.push(PRIA_ENTRY_MSG.noMaterials);
  if (activity === PRIA_ACTIVITY.PLANT_PROTECTION) {
    if (f.seasonYear >= 2027 && !f.growthStage) gaps.push(PRIA_ENTRY_MSG.growthStage);
  }
  if (activity === PRIA_ACTIVITY.FERTILIZING) {
    if (!f.method) gaps.push(PRIA_ENTRY_MSG.method);
    if (f.highPhosphorus == null) gaps.push(PRIA_ENTRY_MSG.highPhosphorus);
    if (f.highPhosphorus && (f.phosphorusContent == null || f.soilSampleYear == null)) gaps.push(PRIA_ENTRY_MSG.soilPhosphorus);
  }
  if (activity === PRIA_ACTIVITY.SOIL_SAMPLING && !f.method) gaps.push(PRIA_ENTRY_MSG.lab);
  return gaps;
}
