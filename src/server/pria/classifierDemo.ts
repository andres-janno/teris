// src/server/pria/classifierDemo.ts — demorežiimi (platvormi PRIA režiim „mock“) klassifikaatorid.
// PRIA päris koodid tulevad X-tee klassifikaatoriteenusest; demos tuletatakse koodid Terise PRIA nimetustest,
// et kogu saatmist saaks enne X-teed läbi proovida. Andmebaasi neid ei kirjutata (päris andmed jäävad puhtaks).
import { PRIA_ACTIVITIES, YIELD_TYPES, SEED_CATEGORIES } from '../../services/pria.ts';

/** Nimetus → koodilaadne võti: „Kündmine“ → KYNDMINE, „Purustusniide (hekseldamine)“ → PURUSTUSNIIDE_HEKSELDAMINE. */
export function demoCode(name: string): string {
  return name.toUpperCase().replace(/Ü/g, 'Y').replace(/[ÕÖ]/g, 'O').replace(/Ä/g, 'A').replace(/Š/g, 'S').replace(/Ž/g, 'Z')
    .replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '');
}

export const DEMO_CLASSIFIERS: { group: string; code: string; name: string }[] = [
  ...PRIA_ACTIVITIES.map((a) => ({ group: 'TEGEVUS', code: demoCode(a.name), name: a.name })),
  ...YIELD_TYPES.map((n) => ({ group: 'SAAGI_TYYP', code: demoCode(n), name: n })),
  ...SEED_CATEGORIES.map((n) => ({ group: 'SERTIFIKAAT', code: n, name: n }))
];
