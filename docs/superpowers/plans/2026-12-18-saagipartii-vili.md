# Saagipartii vili — tööplaan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Mitu kultuuri (nt Talioder + Suvioder) saavad ühise saagipartii hooaja kohta; vilja määramine liidab sama hooaja lahtised partiid.

**Architecture:** Kultuuril on `harvestGrain` (tühi = kultuuri nimi). Partii võti on hooaeg + `grainName`; partii `cropId` jääb juhtkultuuriks, punkriartikkel salvestub partiile (`bunkerArticleId`) ja punkrite laoseis leitakse selle järgi. Liitmine on eraldi teenus (`harvestGrainMerge.ts`), mida kutsub kultuuri salvestus ja AI tööriist.

**Tech Stack:** TypeScript, Prisma 6 + Postgres RLS (`tenantTransaction`, `runAsTenant`), vitest (live-andmebaas, ajutine ettevõte), React + oma `src/components/ui`, MCP (zod).

**Spec:** `docs/superpowers/specs/2026-12-18-saagipartii-vili-design.md`

## Global Constraints

- Kood serveris `/home/debian/teris`; käsud `ssh … 'cd /home/debian/teris && …'`.
- Identifikaatorid inglise keeles, UI-tekst ja kommentaarid eesti keeles; UI nimi = koodinime tõlge („Saagipartii vili“).
- Numbrid paremale (`className="num"`), kogused `formatQty`.
- Kliendile nähtav muudatus → `npm run note -- --type … --area "Laoarvestus"|"Kultuurid"|"AI ühendus" "…"`.
- AI juhis: iga uus tööriista nimi peab olema `src/server/mcp/instructions.ts` vaiketekstis (test nõuab).
- `prisma db push` ainult lisab veerge; `--accept-data-loss` vajab kasutaja luba (siin pole vaja).
- Pärast muudatust: commit (lõpus `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`) → push → `NODE_OPTIONS=--max-old-space-size=2048 npm run release` → changelogi commit.
- Testid: `npx vitest run <fail>`; tüübid `NODE_OPTIONS=--max-old-space-size=2048 npx tsc -b`.

---

### Task 1: Andmemudel, vilja abifunktsioonid ja täitmisskript

**Files:**
- Modify: `prisma/schema.prisma` (model Crop, model HarvestLot, model Article)
- Create: `src/services/harvestGrain.ts`, `src/services/harvestGrain.test.ts`
- Create: `scripts/harvest-grain-init.mts`
- Modify: `src/types/crop.ts` (Crop.harvestGrain)

**Interfaces:**
- Produces: `grainOf(crop: { name: string; harvestGrain?: string | null }): string`, `sameGrain(a: string, b: string): boolean`, `grainArticleName(grain: string, kind: 'GRAIN' | 'BUNKERS'): string`; Prisma väljad `Crop.harvestGrain String?`, `HarvestLot.grainName String?`, `HarvestLot.bunkerArticleId String?` (+ seos `bunkerArticle`).

- [ ] **Step 1: Test**

```ts
// src/services/harvestGrain.test.ts
import { describe, it, expect } from 'vitest';
import { grainOf, sameGrain, grainArticleName } from './harvestGrain';
describe('saagipartii vili', () => {
  it('tühi vili = kultuuri nimi; tühikud ja suurtähed ei loe', () => {
    expect(grainOf({ name: 'Talioder', harvestGrain: null })).toBe('Talioder');
    expect(grainOf({ name: 'Talioder', harvestGrain: '  Oder ' })).toBe('Oder');
    expect(grainOf({ name: 'Talioder', harvestGrain: '  ' })).toBe('Talioder');
    expect(sameGrain('Oder', ' oder')).toBe(true);
    expect(sameGrain('Oder', 'Nisu')).toBe(false);
    expect(grainArticleName('Oder', 'GRAIN')).toBe('Oder terad');
    expect(grainArticleName('Oder', 'BUNKERS')).toBe('Oder punkrid');
  });
});
```

- [ ] **Step 2:** `npx vitest run src/services/harvestGrain.test.ts` → FAIL (moodul puudub).

- [ ] **Step 3: Teostus**

```ts
// src/services/harvestGrain.ts — saagipartii vili: mitu kultuuri (nt talioder ja suvioder) ühes partiis
/** Kultuuri vili saagipartiis; tühi tunnus = kultuuri enda nimi */
export const grainOf = (crop: { name: string; harvestGrain?: string | null }): string => crop.harvestGrain?.trim() || crop.name;
const norm = (s: string) => s.trim().toLocaleLowerCase('et');
export const sameGrain = (a: string, b: string): boolean => norm(a) === norm(b);
/** Vilja tera- või punkriartikli vaikenimi */
export const grainArticleName = (grain: string, kind: 'GRAIN' | 'BUNKERS') => `${grain.trim()} ${kind === 'GRAIN' ? 'terad' : 'punkrid'}`;
```

Skeemis:

```prisma
// model Crop
  harvestGrain String? @map("harvest_grain") // saagipartii vili (nt "Oder" talioder + suvioder); tühi = kultuuri nimi
// model HarvestLot
  grainName       String? @map("grain_name") // partii vili; tühi (vanad read) = kultuuri nimi
  bunkerArticleId String? @map("bunker_article_id") // punkriartikkel; punkrite laoseis leitakse selle järgi
  bunkerArticle   Article? @relation("HarvestLotBunkerArticle", fields: [bunkerArticleId], references: [id], onDelete: Restrict)
  @@index([bunkerArticleId])
// model Article
  bunkerLots HarvestLot[] @relation("HarvestLotBunkerArticle")
```

`src/types/crop.ts` Crop: `harvestGrain?: string | null; // saagipartii vili`.

- [ ] **Step 4:** `npx prisma db push` (ilma `--accept-data-loss`; kui küsib andmekadu, peatu ja küsi kasutajalt), `npx prisma generate`, test → PASS, `tsc -b` puhas.

- [ ] **Step 5: Täitmisskript**

```ts
// scripts/harvest-grain-init.mts — vanad partiid: vili = kultuuri nimi, punkriartikkel = kultuuri punkriartikkel.
// Korduvkäivitatav. Käivita: npx tsx scripts/harvest-grain-init.mts
import { authDb, runAsTenant, tenantTransaction } from '../src/server/db.ts';
import { ensureBunkerArticle } from '../src/server/harvestLots.ts';
const tenants = await authDb().tenant.findMany({ select: { id: true, name: true } });
for (const t of tenants) {
  await runAsTenant(t.id, async () => {
    const n = await tenantTransaction(async (tx) => {
      const lots = await tx.harvestLot.findMany({ where: { OR: [{ grainName: null }, { bunkerArticleId: null }] }, select: { id: true, grainName: true, bunkerArticleId: true, crop: { select: { id: true, name: true } } } });
      for (const l of lots) {
        await tx.harvestLot.update({ where: { id: l.id }, data: { grainName: l.grainName ?? l.crop.name, bunkerArticleId: l.bunkerArticleId ?? await ensureBunkerArticle(tx, l.crop) } });
      }
      return lots.length;
    });
    console.log(`${t.name}: täidetud partiisid ${n}`);
  });
}
await authDb().$disconnect();
process.exit(0);
```

(NB: `ensureBunkerArticle` signatuur muutub Task 2-s; skript käivitatakse live'is alles Task 8-s ja kasutab siis uut signatuuri `ensureBunkerArticle(tx, l.crop.name, l.crop)`.)

- [ ] **Step 6: Commit** `feat(stock): saagipartii vilja andmeväljad`

---

### Task 2: Partii loomine ja artiklid vilja järgi

**Files:**
- Modify: `src/server/harvestLots.ts` (ensureGrainArticle, ensureBunkerArticle, lotBunkerArticleIds, lotKeyOf, findOrCreateLot, applyEntryHarvest requestedLotId kontroll)
- Modify: `src/server/harvestLotOps.ts:34-44` (saveLot)
- Test: `src/server/harvestLots.test.ts`

**Interfaces:**
- Consumes: `grainOf`, `sameGrain`, `grainArticleName` (Task 1).
- Produces: `ensureGrainArticle(tx, grain: string, crop: {id,name}): Promise<string>`, `ensureBunkerArticle(tx, grain: string, crop: {id,name}): Promise<string>`, `lotBunkerArticleIds(tx, lotIds)` (loeb `bunkerArticleId`, puudumisel loob ja salvestab), `lotGrain(lot: { grainName: string | null; crop: { name: string } }): string`.

- [ ] **Step 1: Testid** (lisa `harvestLots.test.ts` lõppu; beforeAll-is loo lisaks kultuurid `Talioder` ja `Suvioder` vilja `Oder`-ga ning kaks põllu hooaega 2026 nende kultuuridega ja koristustööd)

```ts
describe('saagipartii vili', () => {
  it('kaks kultuuri sama viljaga → üks partii „Oder 2026“, artiklid „Oder terad“ ja „Oder punkrid“', async () => {
    const a = await tx((t) => applyEntryHarvest(t, draft(), input({ fieldSeasonId: fsWinterBarley })));
    const b = await tx((t) => applyEntryHarvest(t, draft(), input({ fieldSeasonId: fsSpringBarley })));
    expect(b).toBe(a);
    const lot = await run(() => prisma.harvestLot.findUniqueOrThrow({ where: { id: a! }, include: { article: true, bunkerArticle: true } }));
    expect(lot).toMatchObject({ name: 'Oder 2026', grainName: 'Oder' });
    expect(lot.article.name).toBe('Oder terad');
    expect(lot.bunkerArticle!.name).toBe('Oder punkrid');
  });
  it('vilja muutmata kultuur saab oma partii ja kultuuri artikli', async () => {
    const lot = await run(() => prisma.harvestLot.findFirstOrThrow({ where: { grainName: 'Talinisu' }, include: { article: true } }));
    expect(lot.article.name).toBe('Talinisu terad');
  });
});
```

- [ ] **Step 2:** `npx vitest run src/server/harvestLots.test.ts` → FAIL.

- [ ] **Step 3: Teostus** (`harvestLots.ts`)

```ts
import { grainOf, sameGrain, grainArticleName } from '../services/harvestGrain.ts';

export const lotGrain = (lot: { grainName: string | null; crop: { name: string } }) => lot.grainName || lot.crop.name;

/** Vilja artikkel: kultuuri enda vilja korral kultuuri artikkel (cropId järgi), muidu „‹vili› terad/punkrid“ nime järgi */
async function ensureLotArticle(tx: TxClient, kind: 'GRAIN' | 'BUNKERS', grain: string, crop: { id: string; name: string }): Promise<string> {
  const own = sameGrain(grain, crop.name);
  if (own) {
    const found = await tx.article.findFirst({ where: { cropId: crop.id, category: { systemKind: kind } }, orderBy: [{ isActive: 'desc' }, { createdAt: 'asc' }], select: { id: true } });
    if (found) return found.id;
  }
  const categoryId = await systemCategoryId(tx, kind);
  const name = grainArticleName(own ? crop.name : grain, kind);
  const byName = await tx.article.findFirst({ where: { categoryId, name: { equals: name, mode: 'insensitive' } }, orderBy: [{ isActive: 'desc' }, { createdAt: 'asc' }], select: { id: true } });
  if (byName) return byName.id;
  const data = kind === 'GRAIN'
    ? { name, categoryId, unit: 't', cropId: crop.id, defaultWarehouseId: await getDefaultWarehouseId(tx) }
    : { name, categoryId, unit: 'punker', cropId: crop.id };
  return (await tx.article.create({ data })).id;
}
export const ensureGrainArticle = (tx: TxClient, grain: string, crop: { id: string; name: string }) => ensureLotArticle(tx, 'GRAIN', grain, crop);
export const ensureBunkerArticle = (tx: TxClient, grain: string, crop: { id: string; name: string }) => ensureLotArticle(tx, 'BUNKERS', grain, crop);

export async function lotBunkerArticleIds(tx: TxClient, lotIds: (string | null | undefined)[]): Promise<string[]> {
  const ids = [...new Set(lotIds.filter((x): x is string => !!x))];
  if (!ids.length) return [];
  const lots = await tx.harvestLot.findMany({ where: { id: { in: ids } }, select: { id: true, grainName: true, bunkerArticleId: true, crop: { select: { id: true, name: true } } } });
  const out = new Set<string>();
  for (const l of lots) {
    let id = l.bunkerArticleId;
    if (!id) {
      id = await ensureBunkerArticle(tx, lotGrain(l), l.crop);
      await tx.harvestLot.update({ where: { id: l.id }, data: { bunkerArticleId: id } });
    }
    out.add(id);
  }
  return [...out];
}
```

`lotKeyOf`: `crops` päring valib ka `harvestGrain`; tagastab `{ seasonId, year, crop, grain: grainOf(crop) }`.

`findOrCreateLot`:

```ts
  const lots = await tx.harvestLot.findMany({ where: { seasonId: key.seasonId }, orderBy: [{ status: 'asc' }, { createdAt: 'desc' }], select: { id: true, grainName: true, crop: { select: { name: true } } } });
  const existing = lots.find((l) => sameGrain(lotGrain(l), key.grain));
  if (existing) return existing.id;
  const taken = (await tx.harvestLot.findMany({ select: { name: true } })).map((l) => l.name);
  return (await tx.harvestLot.create({
    data: {
      name: defaultLotName(key.grain, key.year, taken), seasonId: key.seasonId, cropId: key.crop.id, grainName: key.grain,
      articleId: await ensureGrainArticle(tx, key.grain, key.crop), bunkerArticleId: await ensureBunkerArticle(tx, key.grain, key.crop),
      warehouseId: await getDefaultWarehouseId(tx)
    }
  })).id;
```

`applyEntryHarvest` requestedLotId: vali `grainName: true, crop: { select: { name: true } }` ja kontrolli `!key || key.seasonId !== req.seasonId || !sameGrain(key.grain, lotGrain(req))` → viga `'Valitud partii ei ole selle põllu hooaja ja vilja partii'`.

`harvestLotOps.saveLot` (uus partii): `crop` valib `harvestGrain`; `const grain = grainOf(crop)`; duplikaadikontroll `lots.find((l) => sameGrain(lotGrain(l), grain))` sama hooaja partiide seast → viga ``Viljal „${grain}“ on hooajal ${year} juba partii „${same.name}“``; create lisab `grainName: grain`, `articleId: await ensureGrainArticle(tx, grain, crop)`, `bunkerArticleId: await ensureBunkerArticle(tx, grain, crop)`.

Uuenda teised `ensureGrainArticle`/`ensureBunkerArticle` kutsujad (`grep -rn "ensureGrainArticle\|ensureBunkerArticle" src scripts`) uue signatuuriga.

- [ ] **Step 4:** `npx vitest run src/server/harvestLots.test.ts src/server/harvestLotApi.test.ts src/server/harvestLotsApi.test.ts src/server/harvestYield.test.ts` → PASS; `tsc -b` puhas.
- [ ] **Step 5: Commit** `feat(stock): saagipartii vilja järgi`

---

### Task 3: Punkrite laoseis partii punkriartikli järgi

**Files:**
- Modify: `src/server/stock.ts:131,186-232` (loadBunkerMovements)
- Test: `src/server/harvestLotStock.test.ts`

**Interfaces:** Consumes `HarvestLot.bunkerArticleId` (Task 1–2).

- [ ] **Step 1: Test** — `harvestLotStock.test.ts`-i lisa juhtum: vili „Oder“, kaks kultuuri, kaks põldu (punkrid 4 ja 6), üks partii; `recomputeArticleStock` → „Oder punkrid“ põllu ladudes 4 ja 6; pärast `closeLot` (kaalumisega 50 t) mõlemas 0.

```ts
it('vilja partii: mõlema kultuuri punkrid on vilja punkriartiklil ja sulgemisel kantakse maha', async () => {
  const lot = await oderLot(); // loob kanded põldudele A (Talioder, 4) ja B (Suvioder, 6)
  expect(await bunkerQty(lot.bunkerArticleId, fieldWhA)).toBe(4);
  expect(await bunkerQty(lot.bunkerArticleId, fieldWhB)).toBe(6);
  await addWeighingAndClose(lot.id, 50);
  expect(await bunkerQty(lot.bunkerArticleId, fieldWhA)).toBe(0);
  expect(await bunkerQty(lot.bunkerArticleId, fieldWhB)).toBe(0);
});
```

(`oderLot`, `bunkerQty`, `addWeighingAndClose` kirjuta faili olemasolevate abifunktsioonide eeskujul samas failis.)

- [ ] **Step 2:** test → FAIL (punkrid loetakse kultuuri järgi).
- [ ] **Step 3: Teostus**

```ts
// rida 131
const bunkers = await loadBunkerMovements(tx, articles.filter((a) => a.category.systemKind === 'BUNKERS').map((a) => a.id));
// loadBunkerMovements(tx, articleIds: string[])
  const lots = await tx.harvestLot.findMany({ where: { bunkerArticleId: { in: articleIds } }, select: { id: true, bunkerArticleId: true, /* senised väljad */ } });
  for (const id of articleIds) { … for (const lot of lots.filter((l) => l.bunkerArticleId === id)) { …senine sisu… } out.set(id, list); }
```

`transfers` filtreeri `articleId: { in: articleIds }` ja tsüklis `t.articleId === id`.

- [ ] **Step 4:** `npx vitest run src/server/harvestLotStock.test.ts src/server/stock.test.ts` → PASS.
- [ ] **Step 5: Commit** `feat(stock): punkrite laoseis partii punkriartikli järgi`

---

### Task 4: Partiide liitmine

**Files:**
- Create: `src/server/harvestGrainMerge.ts`, `src/server/harvestGrainMerge.test.ts`

**Interfaces:**
- Consumes: `lotGrain`, `ensureGrainArticle`, `ensureBunkerArticle`, `lockLots` (Task 2), `recomputeArticleStock` (`stock.ts`), `recomputeWeighedFields` (`harvestYield.ts`), `defaultLotName` (`services/harvestLotRules.ts`).
- Produces:
  ```ts
  export interface GrainMergePlan { year: number; target: { id: string; name: string }; merged: { id: string; name: string }[]; newName: string }
  export interface GrainMergePreview { merges: GrainMergePlan[]; closedLeft: string[] } // closedLeft = suletud partiide nimed, mis jäävad eraldi
  export async function previewGrainMerge(tx: TxClient, cropId: string, newGrain: string | null): Promise<GrainMergePreview>
  export async function applyGrainMerge(tx: TxClient, cropId: string, newGrain: string | null): Promise<GrainMergePreview>
  ```

- [ ] **Step 1: Testid** (ajutine ettevõte nagu `harvestLots.test.ts`; kultuurid Talioder ja Suvioder ilma viljata; kummalgi 2026 partii läbi `applyEntryHarvest`; Talioder partiile kaalumine 10 t ja kulu; Suvioder partii lisaks 2025 suletud)

```ts
it('eelvaade: Talioder vili „Oder“ ei liida veel midagi; Suvioder sama viljaga liidab 2026 partiid', async () => {
  expect((await tx((t) => previewGrainMerge(t, talioder, 'Oder'))).merges).toEqual([]);
  await tx((t) => applyGrainMerge(t, talioder, 'Oder')); // ainult vilja nimi ja partii nimi muutuvad
  const p = await tx((t) => previewGrainMerge(t, suvioder, 'oder'));
  expect(p.merges).toEqual([{ year: 2026, target: { id: lotTali, name: 'Oder 2026' }, merged: [{ id: lotSuvi, name: 'Suvioder 2026' }], newName: 'Oder 2026' }]);
  expect(p.closedLeft).toEqual(['Suvioder 2025']);
});
it('liitmine tõstab kanded, kaalumised, kulud ja märked; artiklid ümber nimetatud, vanad mitteaktiivsed', async () => {
  await tx((t) => applyGrainMerge(t, suvioder, 'Oder'));
  const lot = await run(() => prisma.harvestLot.findUniqueOrThrow({ where: { id: lotTali }, include: { entries: true, weighings: true, costs: true, article: true, bunkerArticle: true } }));
  expect(lot).toMatchObject({ name: 'Oder 2026', grainName: 'Oder' });
  expect(lot.entries).toHaveLength(2);
  expect(lot.weighings).toHaveLength(1);
  expect(lot.article.name).toBe('Oder terad');
  expect(lot.bunkerArticle!.name).toBe('Oder punkrid');
  expect(await run(() => prisma.harvestLot.count({ where: { id: lotSuvi } }))).toBe(0);
  expect((await run(() => prisma.article.findFirstOrThrow({ where: { name: 'Suvioder terad' } }))).isActive).toBe(false);
  expect(await run(() => prisma.harvestLot.count({ where: { name: 'Suvioder 2025' } }))).toBe(1); // suletud jäi
});
it('uus Suvioder kanne läheb ühisesse partiisse; viljast eemaldamisel uus kanne läheb kultuuri enda partiisse', async () => {
  expect(await tx((t) => applyEntryHarvest(t, draft(), input({ fieldSeasonId: fsSuvi })))).toBe(lotTali);
  await run(() => prisma.crop.update({ where: { id: suvioder }, data: { harvestGrain: null } }));
  expect(await tx((t) => applyEntryHarvest(t, draft(), input({ fieldSeasonId: fsSuvi })))).not.toBe(lotTali);
});
```

- [ ] **Step 2:** test → FAIL.

- [ ] **Step 3: Teostus**

```ts
// src/server/harvestGrainMerge.ts — kultuuri vilja muutmine: sama hooaja lahtised sama vilja partiid liidetakse üheks.
// Suletud partiid jäävad puutumata. Reeglid: docs/superpowers/specs/2026-12-18-saagipartii-vili-design.md
import type { TxClient } from './db.ts';
import { grainOf, sameGrain, grainArticleName } from '../services/harvestGrain.ts';
import { defaultLotName } from '../services/harvestLotRules.ts';
import { lockLots, lotGrain } from './harvestLots.ts';
import { recomputeArticleStock } from './stock.ts';
import { recomputeWeighedFields } from './harvestYield.ts';

const LOT = { id: true, name: true, status: true, seasonId: true, cropId: true, grainName: true, articleId: true, bunkerArticleId: true, createdAt: true,
  season: { select: { year: true } }, crop: { select: { name: true } }, article: { select: { name: true } }, bunkerArticle: { select: { name: true } }, _count: { select: { weighings: true } } } as const;

async function plan(tx: TxClient, cropId: string, newGrain: string | null) {
  const crop = await tx.crop.findUnique({ where: { id: cropId }, select: { id: true, name: true } });
  if (!crop) throw new Error('Kultuuri ei leitud');
  const grain = grainOf({ name: crop.name, harvestGrain: newGrain });
  const lots = await tx.harvestLot.findMany({ select: LOT, orderBy: { createdAt: 'asc' } });
  // Puudutatud: kultuuri enda partiid (juhtkultuur) ja uue vilja partiid
  const touched = lots.filter((l) => l.cropId === crop.id || sameGrain(lotGrain(l), grain));
  const merges = [] as { year: number; target: typeof lots[number]; merged: typeof lots }[];
  for (const seasonId of new Set(touched.map((l) => l.seasonId))) {
    const open = touched.filter((l) => l.seasonId === seasonId && l.status === 'OPEN')
      .sort((a, b) => b._count.weighings - a._count.weighings || a.createdAt.getTime() - b.createdAt.getTime());
    if (!open.length) continue;
    merges.push({ year: open[0].season.year, target: open[0], merged: open.slice(1) });
  }
  const closedLeft = touched.filter((l) => l.status === 'CLOSED').map((l) => l.name);
  return { crop, grain, lots, merges, closedLeft };
}

const isDefaultName = (name: string, cropName: string, year: number) => name === `${cropName} ${year}` || name.startsWith(`${cropName} ${year} `);

export async function previewGrainMerge(tx: TxClient, cropId: string, newGrain: string | null) {
  const p = await plan(tx, cropId, newGrain);
  const taken = p.lots.map((l) => l.name);
  return {
    merges: p.merges.filter((m) => m.merged.length).map((m) => ({
      year: m.year, target: { id: m.target.id, name: m.target.name }, merged: m.merged.map((l) => ({ id: l.id, name: l.name })),
      newName: isDefaultName(m.target.name, m.target.crop.name, m.year) ? defaultLotName(p.grain, m.year, taken.filter((n) => n !== m.target.name)) : m.target.name
    })),
    closedLeft: p.closedLeft
  };
}

/** Salvestab kultuuri vilja ja liidab partiid (kutsuja tehingus). */
export async function applyGrainMerge(tx: TxClient, cropId: string, newGrain: string | null) {
  await lockLots(tx);
  const preview = await previewGrainMerge(tx, cropId, newGrain);
  await tx.crop.update({ where: { id: cropId }, data: { harvestGrain: newGrain?.trim() || null } });
  const p = await plan(tx, cropId, newGrain);
  const articles = new Set<string>();
  for (const m of p.merges) {
    const t = m.target;
    const ids = m.merged.map((l) => l.id);
    if (ids.length) {
      await tx.workEntry.updateMany({ where: { harvestLotId: { in: ids } }, data: { harvestLotId: t.id } });
      await tx.harvestLotWeighing.updateMany({ where: { lotId: { in: ids } }, data: { lotId: t.id } });
      await tx.harvestLotCost.updateMany({ where: { lotId: { in: ids } }, data: { lotId: t.id } });
      const have = new Set((await tx.harvestLotField.findMany({ where: { lotId: t.id }, select: { fieldSeasonId: true } })).map((f) => f.fieldSeasonId));
      for (const f of await tx.harvestLotField.findMany({ where: { lotId: { in: ids } } })) {
        if (have.has(f.fieldSeasonId)) await tx.harvestLotField.delete({ where: { id: f.id } });
        else await tx.harvestLotField.update({ where: { id: f.id }, data: { lotId: t.id } });
      }
      for (const l of m.merged) { articles.add(l.articleId); if (l.bunkerArticleId) articles.add(l.bunkerArticleId); }
      await tx.harvestLot.deleteMany({ where: { id: { in: ids } } });
    }
    const planned = preview.merges.find((x) => x.target.id === t.id);
    const name = planned?.newName ?? (isDefaultName(t.name, t.crop.name, m.year) ? defaultLotName(p.grain, m.year, p.lots.filter((l) => l.id !== t.id).map((l) => l.name)) : t.name);
    await tx.harvestLot.update({ where: { id: t.id }, data: { grainName: p.grain, name } });
    // Kultuuri vaikenimega artiklid saavad vilja nime (kui seda nime veel pole)
    for (const [id, cur, kind] of [[t.articleId, t.article.name, 'GRAIN'], [t.bunkerArticleId, t.bunkerArticle?.name, 'BUNKERS']] as const) {
      if (!id || !cur) continue;
      articles.add(id);
      const want = grainArticleName(p.grain, kind);
      if (cur === grainArticleName(t.crop.name, kind) && cur !== want && !(await tx.article.findFirst({ where: { name: want }, select: { id: true } }))) {
        await tx.article.update({ where: { id }, data: { name: want } });
      }
    }
    await recomputeWeighedFields(tx, t.id);
  }
  await recomputeArticleStock(tx, [...articles]);
  // Liidetud partiide artiklid, mida ükski partii ei kasuta ja mille laoseis on 0 → mitteaktiivseks
  for (const id of articles) {
    const used = await tx.harvestLot.count({ where: { OR: [{ articleId: id }, { bunkerArticleId: id }] } });
    const qty = (await tx.articleStock.aggregate({ where: { articleId: id }, _sum: { qty: true } }))._sum.qty ?? 0;
    if (!used && Math.abs(qty) < 1e-9) await tx.article.update({ where: { id }, data: { isActive: false } });
  }
  return preview;
}
```

- [ ] **Step 4:** `npx vitest run src/server/harvestGrainMerge.test.ts` → PASS; `tsc -b`.
- [ ] **Step 5: Commit** `feat(stock): kultuuri vilja muutmine liidab lahtised partiid`

---

### Task 5: Kultuuride register (API + vorm)

**Files:**
- Modify: `src/server/apiHandler.ts:1681-1765` (POST /api/crops), lisa `POST /api/crops/grain-preview`
- Modify: `src/services/api.ts:764` (saveCrop vea tekst; uus `previewCropGrain`)
- Modify: `src/components/CropRegisterModal.tsx` (väli „Saagipartii vili“ + valikud + kinnitus)
- Test: `src/server/harvestGrainMerge.test.ts` (API juhtum) või olemasolev kultuuri API test (`grep -rln "/api/crops" src/server/*.test.ts`)

**Interfaces:**
- Consumes: `previewGrainMerge`, `applyGrainMerge` (Task 4).
- Produces: `api.previewCropGrain(cropId: string, harvestGrain: string | null): Promise<GrainMergePreview>`; POST /api/crops keha väli `harvestGrain`, `confirmGrainMerge?: boolean`; vastus 409 `{ error, grainMerge: GrainMergePreview }`, kui liitmine vajab kinnitust.

- [ ] **Step 1: Test** — POST /api/crops olemasolevale kultuurile uue `harvestGrain`-iga, mis liidaks partiid, ilma `confirmGrainMerge` → 409 ja `grainMerge.merges.length === 1`; `confirmGrainMerge: true` → 200 ja partiid liidetud; uus kultuur `harvestGrain`-iga → salvestub.
- [ ] **Step 2:** FAIL.
- [ ] **Step 3: Teostus (server)** — upsert `update`/`create` lisa `harvestGrain: optText(crop.harvestGrain)`; enne upserti olemasoleval kultuuril, kui `optText(crop.harvestGrain) !== previous.harvestGrain`:

```ts
const grainChanged = !!previous && (optText(crop.harvestGrain) ?? null) !== (previous.harvestGrain ?? null);
if (grainChanged) {
  const preview = await tenantTransaction((tx) => previewGrainMerge(tx, previous.id, optText(crop.harvestGrain)));
  if (preview.merges.length && crop.confirmGrainMerge !== true) return json(res, { error: 'Kinnita saagipartiide liitmine', grainMerge: preview }, 409);
}
// … upsert ilma harvestGrain-ita olemasoleval kultuuril (vilja salvestab applyGrainMerge) …
if (grainChanged) await tenantTransaction((tx) => applyGrainMerge(tx, saved.id, optText(crop.harvestGrain)));
```

(Uuel kultuuril pane `harvestGrain` otse `create`-i; partiisid tal pole.) `POST /api/crops/grain-preview` kehaga `{ cropId, harvestGrain }` → `json(res, await tenantTransaction((tx) => previewGrainMerge(tx, cropId, optText(harvestGrain))))`.

- [ ] **Step 4: Teostus (klient)** — `api.saveCrop`: kui `!res.ok`, loe `(await res.json()).error` ja viska `new Error(error ?? 'Kultuuri salvestamine ebaõnnestus')`; lisa `previewCropGrain`. `CropRegisterModal`: olek `editCropGrain`, `Field label="Saagipartii vili"` tekstisisend `list`-iga (`<datalist>` olemasolevatest `grainOf(c)` väärtustest, kus vili ≠ nimi) ja abitekst „Kultuurid sama viljaga on ühes saagipartiis (nt talioder ja suvioder → Oder). Tühi = kultuur ise.“; salvestusel, kui olemasoleval kultuuril vili muutus: `const p = await api.previewCropGrain(id, grain)`; kui `p.merges.length`, `confirmDialog` tekstiga
  `Liidetakse saagipartiid:\n${p.merges.map((m) => `${m.year}: ${[m.target.name, ...m.merged.map((x) => x.name)].join(' + ')} → ${m.newName}`).join('\n')}${p.closedLeft.length ? `\n\nSuletud partiid jäävad eraldi: ${p.closedLeft.join(', ')}` : ''}\n\nKoristuskanded, kaalumised ja kulud tõstetakse ühte partiisse.`
  ja eemaldamisel (vili tühjaks, varem oli) hoiatus „Senised kanded jäävad ühisesse partiisse; uued kanded lähevad kultuuri enda partiisse.“; kinnitusel `updatedCrop.confirmGrainMerge = true`. `Crop` tüüpi lisa `confirmGrainMerge?: boolean`.
- [ ] **Step 5:** testid PASS, `tsc -b`, ekraanipilt `scripts/shot.mts` (Kultuurid → kultuuri muutmine) hele + tume.
- [ ] **Step 6:** `npm run note -- --type feature --area "Kultuurid" "Kultuurile saab määrata saagipartii vilja: nt talioder ja suvioder lähevad ühte partiisse „Oder“."` ; commit `feat(crops): saagipartii vili kultuuri registris`

---

### Task 6: Partii vaated, sulgemise hoiatus ja Kevili import

**Files:**
- Modify: `src/server/harvestLotApi.ts:69-90` (summary: `grainName`, `cropNames`)
- Modify: `src/server/harvestYield.ts:178-190` (missingFields vilja järgi)
- Modify: `src/server/grainLoads.ts:44-110` (sobitamine vilja ja kultuuride järgi)
- Modify: `src/components/HarvestLotDialog.tsx` (päises kultuurid), tüübid `src/types/harvestLot.ts` (või kus `HarvestLotSummary` on: `grep -rn "interface HarvestLotSummary" src/types`)
- Test: `src/server/grainLoads.test.ts`, `src/server/harvestYield.test.ts`

**Interfaces:**
- Consumes: `grainOf`, `sameGrain`, `lotGrain`.
- Produces: summary väljad `grainName: string`, `cropNames: string[]`.

- [ ] **Step 1: Testid** — grainLoads: kultuurid Talinisu ja Suvinisu vilja „Nisu“-ga, üks partii; eelvaade pakub „00NISU“ koormale ainult seda partiid. harvestYield: `lotOverview(...).missingFields` sisaldab mõlema kultuuri koristamata põlde.
- [ ] **Step 2:** FAIL.
- [ ] **Step 3: Teostus**

```ts
// abifunktsioon grainLoads.ts-is
const lotCropNames = (lot: { grainName: string | null; crop: { name: string } }, crops: { name: string; harvestGrain: string | null }[]) =>
  [lotGrain(lot), ...crops.filter((c) => sameGrain(grainOf(c), lotGrain(lot))).map((c) => c.name)];
const lotMatches = (goods: string, names: string[]) => names.some((n) => matchesGoods(goods, n));
```

`previewGrainLoads` ja `importGrainLoads` loevad `tx.crop.findMany({ select: { name: true, harvestGrain: true } })` ja asendavad `matchesGoods(goods, lot.crop.name)` → `lotMatches(goods, lotCropNames(lot, crops))`; partii päringud valivad `grainName`. Veatekst: ``partii „${lot.name}“ vili ei sobi kaubaga ${r.goods}``.

harvestYield missingFields: crops valib `harvestGrain`; tingimus `const c = s.cropId ? crops.find((x) => x.id === s.cropId) : matchCrop(s.crop, crops); c && sameGrain(grainOf(c), lotGrain(lot))` (lot loadLot valib `grainName`, `crop.name`).

harvestLotApi summary: `grainName: lotGrain(l)`, `cropNames` (summary päringu järel loe registri kultuurid üks kord ja filtreeri `sameGrain(grainOf(c), lotGrain(l))`). HarvestLotDialog päis: `${lot.cropNames.join(', ')} · ${lot.seasonYear} · …` senise kultuuri nime asemel.

- [ ] **Step 4:** `npx vitest run src/server/grainLoads.test.ts src/server/harvestYield.test.ts src/server/harvestLotApi.test.ts` → PASS; ekraanipilt partii aknast.
- [ ] **Step 5:** note `--area "Laoarvestus" "Saagipartii näitab oma kultuure ja Kevili import leiab koormale vilja partii (nt söödaoder → Oder)."`; commit `feat(stock): partii kultuurid ja Kevili vilja järgi`

---

### Task 7: AI ühendus

**Files:**
- Modify: `src/server/mcp/tools/registers.ts:133-165` (list_crops: `harvestGrain`)
- Modify: `src/server/mcp/tools/harvest.ts` (lot read: `grain`, `crops`; uus `set_crop_harvest_grain` kirjutustööriistades)
- Modify: `src/server/mcp/instructions.ts` (tööriista nimi ja lühike reegel)
- Test: `src/server/mcp/mcp.test.ts` või `grainLoads.test.ts` AI plokk

**Interfaces:** Consumes `previewGrainMerge`, `applyGrainMerge`.

- [ ] **Step 1: Test** — `set_crop_harvest_grain` `{ crop: 'Suvioder', grain: 'Oder', dryRun: true }` tagastab `merges`; ilma dryRun liidab; töötaja (finantsõiguseta) ei näe tööriista.
- [ ] **Step 2:** FAIL.
- [ ] **Step 3: Teostus**

```ts
defineTool({
  name: 'set_crop_harvest_grain',
  title: 'Määra kultuuri saagipartii vili',
  description: 'Määrab kultuurile saagipartii vilja (nt talioder ja suvioder → „Oder“): sama viljaga kultuuridel on hooajal üks saagipartii. Tühi grain = kultuur ise. Sama hooaja lahtised partiid liidetakse (kanded, kaalumised, kulud); suletud jäävad eraldi. Kasuta enne dryRun = true ja salvesta kasutaja kinnituse järel. Nõuab finantsõigust.',
  readOnly: false,
  when: canWriteLots,
  input: { crop: z.string().describe('Kultuuri nimi (list_crops)'), grain: z.string().max(80).nullable().describe('Vili, nt "Oder"; null = kultuur ise'), dryRun: z.boolean().optional() },
  run: async (a) => {
    const crops = await prisma.crop.findMany({ select: { id: true, name: true } });
    const crop = pickOne('Kultuur', a.crop, crops.map((c) => ({ id: c.id, label: c.name, keys: [c.name] })));
    const r = await lotWrite(() => tenantTransaction((tx) => (a.dryRun ? previewGrainMerge(tx, crop.id, a.grain) : applyGrainMerge(tx, crop.id, a.grain))));
    return { crop: crop.label, grain: a.grain?.trim() || crop.label, saved: !a.dryRun, ...r };
  }
})
```

(`pickOne` impordi samast kohast kui `registers.ts`.) Partii lugemistööriistades lisa `grain: lotGrain(l)` ja `crops` (nagu Task 6 `cropNames`). `instructions.ts` saagipartiide lõiku: „Saagipartii on hooaja ja vilja kohta; vilja määrab kultuurile set_crop_harvest_grain (enne dryRun).“
- [ ] **Step 4:** `npx vitest run src/server/mcp` → PASS.
- [ ] **Step 5:** note `--area "AI ühendus" "AI saab kultuurile saagipartii vilja määrata ja näeb partii kultuure."`; commit `feat(mcp): saagipartii vili`

---

### Task 8: Väljalase ja live-andmed

- [ ] **Step 1:** Täielik testikomplekt `npm test` ja `tsc -b` puhtad.
- [ ] **Step 2:** `npx prisma db push` live-andmebaasis (sama mis arenduses; kontrolli, et ei küsi andmekadu).
- [ ] **Step 3:** `npx tsx scripts/harvest-grain-init.mts` (signatuur `ensureBunkerArticle(tx, l.crop.name, l.crop)`); kontrolli SQL-iga, et kõigil partiidel on `grain_name` ja `bunker_article_id`.
- [ ] **Step 4:** `NODE_OPTIONS=--max-old-space-size=2048 npm run release`; changelogi commit.
- [ ] **Step 5:** Kontroll: partiide laoseis enne ja pärast väljalaset sama (Talioder terad 103,90 t, punkrid 18 / 22,5 / 4,5).
- [ ] **Step 6:** Kasutaja teeb registris: Talioder ja Suvioder → „Oder“, Talinisu ja Suvinisu → „Nisu“ (liitmise kinnitus aknas). Andmeid käsitsi ei muudeta.
- [ ] **Step 7:** Mälu: uuenda `saagi-kaalumine-kevili.md` (vili, liitmine).
