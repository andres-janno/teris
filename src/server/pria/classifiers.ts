// src/server/pria/classifiers.ts — PRIA klassifikaatorid: algväärtused, PRIA-st värskendamine, otsing nime või koodi järgi.
import { prisma } from '../db.ts';
import { CLASSIFIER_SEED } from './classifierSeed.ts';
import type { PriaTransport } from './transport.ts';
import type { PriaUser } from './types.ts';

export type ClassifierIndex = {
  code(group: string, nameOrCode: string | null | undefined): string | null;
  name(group: string, code: string): string | null;
  list(group: string): { code: string; name: string }[];
  /** Kood mitmest grupist (esimene grupp, kus väärtus on kood või nimi). */
  codeIn(groups: readonly string[], nameOrCode: string | null | undefined): string | null;
  /** Koodi nimi ükskõik millisest grupist; tundmatu väärtus tagastatakse muutmata. */
  label(value: string): string;
};

const key = (s: string) => s.toLocaleLowerCase('et').replace(/[^\p{L}\p{N}]/gu, '');
/** Nimest tuletatud koodikuju (sama nimega mitme koodi korral eelistatakse seda): „Kultiveerimine“ → KULTIVEERIMINE. */
const codeLike = (name: string) => name.toUpperCase().replace(/[ÜÕÖÄ]/g, (c) => ({ Ü: 'U', Õ: 'O', Ö: 'O', Ä: 'A' })[c]!).replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '');

export function buildClassifierIndex(rows: { group: string; code: string; name: string }[]): ClassifierIndex {
  const byGroup = new Map<string, { code: string; name: string }[]>();
  for (const r of rows) (byGroup.get(r.group) ?? byGroup.set(r.group, []).get(r.group)!).push({ code: r.code, name: r.name });
  const code = (group: string, v: string | null | undefined): string | null => {
    if (!v) return null;
    const items = byGroup.get(group) ?? [];
    const exact = items.find((i) => i.code === v);
    if (exact) return exact.code;
    // Sama nimega mitu koodi (PRIA-s nt KULTIVEERIMINE ja kirjaveaga KULTIVEERIMNE): eelista nimest tuletatud koodi, siis tähestikus esimest
    const byName = items.filter((i) => key(i.name) === key(v));
    return byName.find((i) => i.code === codeLike(i.name))?.code ?? byName.map((i) => i.code).sort()[0] ?? null;
  };
  const labels = new Map(rows.map((r) => [r.code, r.name]));
  return {
    code,
    name: (group, c) => byGroup.get(group)?.find((i) => i.code === c)?.name ?? null,
    list: (group) => [...(byGroup.get(group) ?? [])].sort((a, b) => a.name.localeCompare(b.name, 'et')),
    codeIn: (groups, v) => { for (const g of groups) { const c = code(g, v); if (c) return c; } return null; },
    label: (v) => labels.get(v) ?? v
  };
}

/** Lisab puuduvad algväärtused (ei kirjuta üle PRIA-st tulnud ridu). */
export async function ensureClassifierSeed(): Promise<void> {
  const data = Object.entries(CLASSIFIER_SEED).flatMap(([group, items]) => items.map((i) => ({ group, code: i.code, name: i.name, source: 'SEED' as const })));
  await prisma.priaClassifier.createMany({ data, skipDuplicates: true });
}

/** Klassifikaatorid andmebaasist (PRIA-st laaditud; puudumisel PRIA koopia classifierSeed.ts). */
export async function loadClassifierIndex(): Promise<ClassifierIndex> {
  await ensureClassifierSeed();
  return buildClassifierIndex(await prisma.priaClassifier.findMany({ select: { group: true, code: true, name: true } }));
}

export const PRIA_CLASSIFIER_GROUPS = ['TEGEVUS', 'VAETAMISE_MATERJAL', 'LUPJAMISE_MATERJAL', 'TKV_MATERJAL', 'SORDIREGISTER', 'VAETAMISVIIS',
  'KULTUURI_TYYP', 'SAAGI_TYYP', 'SERTIFIKAAT', 'KASVUFAAS', 'LABOR', 'SEIRE_LIIK', 'SEIRE_TAIMEHAIGUSED', 'SEIRE_KAHJURID', 'SEIRE_UMBROHUD', 'SEIRE_SYNDMUSED'] as const;
const REFRESH_HOURS = 24;
export const CLASSIFIERS_EMPTY_ERROR = 'PRIA ei tagastanud ühtegi klassifikaatorit';

/** Värskendab grupid PRIA-st, kui viimasest õnnestumisest on üle 24 h. Tühja vastusega gruppi ei puututa.
 *  Kui kõik grupid tulid tühjad, salvestatakse viga (õnnestumise aega ei uuendata) ja visatakse erind. */
export async function refreshClassifiersFromPria(t: PriaTransport, u: PriaUser | null, now = new Date(), opts: { force?: boolean } = {}): Promise<number> {
  const prev = await prisma.priaRegistrySync.findUnique({ where: { source: 'CLASSIFIERS' } });
  if (!opts.force && prev?.lastSuccessAt && now.getTime() - prev.lastSuccessAt.getTime() < REFRESH_HOURS * 3_600_000) return 0;
  let count = 0;
  for (const group of PRIA_CLASSIFIER_GROUPS) {
    const items = await t.classifier(u, group);
    if (!items.length) continue;
    await prisma.$transaction([
      ...items.map((i) => prisma.priaClassifier.upsert({
        where: { group_code: { group, code: i.kood } },
        update: { name: i.nimetus, extra: i.lyhend ? { lyhend: i.lyhend } : undefined, source: 'PRIA' },
        create: { group, code: i.kood, name: i.nimetus, extra: i.lyhend ? { lyhend: i.lyhend } : undefined, source: 'PRIA' }
      })),
      prisma.priaClassifier.deleteMany({ where: { group, source: 'SEED', code: { notIn: items.map((i) => i.kood) } } })
    ]);
    count += items.length;
  }
  if (count === 0) {
    await prisma.priaRegistrySync.upsert({ where: { source: 'CLASSIFIERS' }, update: { lastAttemptAt: now, lastError: CLASSIFIERS_EMPTY_ERROR }, create: { source: 'CLASSIFIERS', lastAttemptAt: now, lastError: CLASSIFIERS_EMPTY_ERROR } });
    throw new Error(CLASSIFIERS_EMPTY_ERROR);
  }
  await prisma.priaRegistrySync.upsert({ where: { source: 'CLASSIFIERS' }, update: { lastAttemptAt: now, lastSuccessAt: now, rowCount: count, lastError: null }, create: { source: 'CLASSIFIERS', lastAttemptAt: now, lastSuccessAt: now, rowCount: count } });
  return count;
}
