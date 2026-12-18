// src/services/harvestGrain.ts — saagipartii vili: mitu kultuuri (nt talioder ja suvioder) ühes partiis
/** Kultuuri vili saagipartiis; tühi tunnus = kultuuri enda nimi */
export const grainOf = (crop: { name: string; harvestGrain?: string | null }): string => crop.harvestGrain?.trim() || crop.name;
const norm = (s: string) => s.trim().toLocaleLowerCase('et');
/** Kas kaks vilja nime on sama vili (tõstu- ja tühikutundetu) */
export const sameGrain = (a: string, b: string): boolean => norm(a) === norm(b);
/** Vilja tera- või punkriartikli vaikenimi */
export const grainArticleName = (grain: string, kind: 'GRAIN' | 'BUNKERS') => `${grain.trim()} ${kind === 'GRAIN' ? 'terad' : 'punkrid'}`;
