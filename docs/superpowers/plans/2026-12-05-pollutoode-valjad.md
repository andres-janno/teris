# Põllutööde plaani ja kande väljad — tööplaan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Plaan muutub lihtsaks töökorralduseks, kanne PRIA jaoks täielikuks; materjali PRIA andmed elavad ainult artiklil.

**Architecture:** PRIA ehitaja loeb materjali registri artiklilt (vanade ridade väärtus ainult varuna). Uus puhas abifunktsioon `articlePriaGaps` ütleb, mis artiklil PRIA jaoks puudub — kasutab kande rida (UI) ja selle reeglid kontrollitakse ehitaja vastu ühe testitabeliga. Plaani ja kande API ei salvesta enam materjalirea PRIA tekstivälju; koristuse vaikeväärtused tulevad serveri funktsioonist `harvestTypeDefaults`.

**Tech Stack:** React + TypeScript + Tailwind (shadcn `ui/`), Node server (`src/server`), Prisma + PostgreSQL (RLS), Vitest, MCP tööriistad (`src/server/mcp/tools`).

**Spec:** `docs/superpowers/specs/2026-12-05-pollutoode-valjad-design.md`

## Global Constraints

- Kood ja käsud jooksevad serveris: `ssh debian@uvn-243-120.tll07.zonevs.eu 'cd /home/debian/teris && …'`. Kohalik kaust on sshfs-mount (failide muutmine kohalikult on OK).
- Testid: `npx vitest run <fail>`; tüübid: `npx tsc --noEmit -p tsconfig.app.json`. Server testid kirjutavad live-DB-sse ja koristavad ise.
- Identifikaatorid inglise keeles, kommentaarid ja UI tekst eesti keeles; UI nimi = koodinime tõlge (worker → „Töötaja“).
- Kuupäevad UI-s pp.kk.aaaa Tallinna ajas; numbrid paremale (`className="num"` / `numeric`), kogused `formatQty`.
- Filtrid mähi `FilterClear`-i.
- Andmebaasi veerge **ei kustutata** (ei `db push --accept-data-loss`). Vanad väärtused jäävad, neid lihtsalt ei kirjutata uutele ridadele.
- Imporditud mitmepäevaseid kandeid (`dateTo` ≠ `date`) ei muudeta.
- Iga kliendile nähtav muudatus: `npm run note -- --type <feature|improvement|fix> --area "Põllutööd" "<tekst>"` (vajadusel `--area "Laoarvestus"` / `"AI ühendus"`).
- Commit sõnum lõppeb: `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Live-DB-d muutvad käsud (task 1 `--apply`) ainult kasutaja „jah“ järel.

## Failid

| Fail | Muutus |
|---|---|
| `scripts/backfill-article-pria.mts` | uus: artiklite PRIA registri täitmine kanderidadelt, vastuolude nimekiri |
| `src/services/priaArticleCheck.ts` (+ `.test.ts`) | uus: `articlePriaGaps(activity, article)` |
| `src/server/pria/buildActivity.ts` (+ test) | register artiklilt; sertifikaadi varuväärtus artikli `priaSpec` |
| `src/server/pria/context.ts` | laeb artikli `priaRegister`, `priaSpec` |
| `src/server/harvestDefaults.ts` (+ test) | uus: `harvestTypeDefaults(fieldSeasonId)` |
| `src/server/fieldWorks.ts` (+ test) | plaani ja kande sisend: PRIA tekstiväljad välja, N/P/K artiklilt, koristuse vaikeväärtused, uus GET-teekond |
| `src/server/fieldBookImport.ts` (+ test) | artikkel täidetakse, rida mitte; plaanile ei teki saagirida |
| `src/components/PriaLinesEditor.tsx` | režiim `plan` / `entry`, veerud kahandatud, artikli hoiatus |
| `src/components/FieldWorkPlanForm.tsx` | töötaja kõigil, saagiplokk ära |
| `src/components/FieldWorkEntryDialog.tsx` | vahemik ainult lugemiseks, artikli avamine, koristuse vaikeväärtused |
| `src/App.tsx`, `src/components/FieldWorksBoard.tsx` | dialoogile `canManageFinance`, `onArticlesChanged` |
| `src/server/mcp/tools/works.ts`, `fieldWorkEdit.ts` (+ `mcp.test.ts`) | `plannedHarvest` / plaani saak ära, koristuse vaikeväärtused, juhis |

---

### Task 1: Artiklite PRIA registri korrastus (skript)

**Files:**
- Create: `scripts/backfill-article-pria.mts`

**Interfaces:**
- Produces: käsurea tööriist; ei ekspordi midagi.

Skript arvutab iga artikli kohta materjali-kanderidade `priaRegister` väärtused (`kind = 'MATERIAL'`, `priaRegister IS NOT NULL`).
- Artiklil register tühi ja ridadel **üks** väärtus → „täida“.
- Artiklil register tühi, ridadel mitu väärtust → „vastuolu“.
- Artiklil register olemas ja ridadel mõni teine väärtus → „vastuolu“.
- `--dry-run` (vaikimisi) prindib mõlemad nimekirjad; `--apply` kirjutab ainult „täida“ read; `--set "<artikli nimi>=<register>"` (korduv) kirjutab kasutaja valitud väärtuse vastuolulisele artiklile.

- [ ] **Step 1: Kirjuta skript**

```ts
// scripts/backfill-article-pria.mts — artikli PRIA register kanderidade põhjal (üks kord, live). Kasutus (serveris):
//   npx tsx scripts/backfill-article-pria.mts                   # kuiv jooks: täidetavad + vastuolud
//   npx tsx scripts/backfill-article-pria.mts --apply           # täidab ainult tühjad, ühe väärtusega
//   npx tsx scripts/backfill-article-pria.mts --apply --set "Stabilan 750 SL=Kasvuinhibiitor"
// Kasutab PLATFORM_DATABASE_URL-i (RLS-ist mööda, kõik ettevõtted).
import 'dotenv/config';
import pg from 'pg';

const args = process.argv.slice(2);
const apply = args.includes('--apply');
const sets = new Map<string, string>();
args.forEach((a, i) => { if (a === '--set' && args[i + 1]) { const [n, v] = args[i + 1].split('='); sets.set(n.trim(), v.trim()); } });

const db = new pg.Client({ connectionString: process.env.PLATFORM_DATABASE_URL });
await db.connect();
const { rows } = await db.query<{ id: string; tenant_id: string; name: string; reg: string | null; line_regs: string[] }>(`
  select a.id, a.tenant_id, a.name, a."priaRegister" as reg, array_agg(distinct l."priaRegister") as line_regs
  from articles a join work_entry_lines l on l."articleId" = a.id
  where l.kind = 'MATERIAL' and l."priaRegister" is not null
  group by a.id`);

const fill: typeof rows = [], conflicts: typeof rows = [];
for (const r of rows) {
  const others = r.line_regs.filter((v) => v !== r.reg);
  if (!r.reg && r.line_regs.length === 1) fill.push(r);
  else if (others.length > 0) conflicts.push(r);
}
console.log('Täidetakse (artiklil tühi, ridadel üks väärtus):');
for (const r of fill) console.log(`  ${r.name}  →  ${r.line_regs[0]}`);
console.log('\nVastuolud (vali --set "<nimi>=<register>"):');
for (const r of conflicts) console.log(`  ${r.name}: artiklil „${r.reg ?? '–'}“, ridadel ${r.line_regs.map((v) => `„${v}“`).join(', ')}`);

if (apply) {
  for (const r of fill) await db.query(`update articles set "priaRegister" = $1, "updatedBy" = 'pria-korrastus' where id = $2 and "priaRegister" is null`, [r.line_regs[0], r.id]);
  for (const r of conflicts) {
    const v = sets.get(r.name);
    if (v) await db.query(`update articles set "priaRegister" = $1, "updatedBy" = 'pria-korrastus' where id = $2`, [v, r.id]);
  }
  console.log(`\nKirjutatud: ${fill.length} täidetud, ${conflicts.filter((r) => sets.has(r.name)).length} vastuolu lahendatud.`);
} else console.log('\nKuiv jooks — midagi ei kirjutatud.');
await db.end();
```

- [ ] **Step 2: Kuiv jooks serveris**

Run: `ssh … 'cd /home/debian/teris && npx tsx scripts/backfill-article-pria.mts'`
Expected: 5 täidetavat (AN 33,5, Agil 100 EC, NPK 7-20-30+S, Sopimetsa II lubiväetis, Yara Tera Krstalin plus 20-20-20) ja vastuolud (AN 34,4, Apollon, Boor, Onerva, Stabilan 750 SL, WPB Troy). Kui `articles` tabelil pole veergu `updatedBy`, eemalda see `update`-ist.

- [ ] **Step 3: Näita nimekirja kasutajale, oota valikut.** `--apply` ainult pärast vastust. (Onerva vastuolu on kodeeringuviga ridadel — lahendus: jäta artikli väärtus, `--set "Onerva=EL ühtne sordileht"`.)

- [ ] **Step 4: Commit** (skript; DB muutus logitakse commiti sõnumis pärast `--apply`-d)

```bash
git add scripts/backfill-article-pria.mts
git commit -m "chore(pria): artiklite PRIA registri korrastusskript"
```

---

### Task 2: PRIA ehitaja võtab registri artiklilt

**Files:**
- Modify: `src/server/pria/buildActivity.ts` (tüüp `BuildLine.article`, funktsioon `material`, külvi sertifikaat)
- Modify: `src/server/pria/context.ts:30-34`
- Test: `src/server/pria/buildActivity.test.ts`

**Interfaces:**
- Produces: `BuildLine['article']` = `{ name; offRegister; plantProtectionRegNo; fertilizerRegNo; priaRegister: string | null; priaSpec: string | null; variety }`.

- [ ] **Step 1: Testid (ebaõnnestuvad)** — `buildActivity.test.ts` lõppu; uuenda ka `line()` abilise vaikeartikkel: `article: { name: 'Toode', offRegister: false, plantProtectionRegNo: null, fertilizerRegNo: null, priaRegister: null, priaSpec: null, variety: null }`.

```ts
describe('buildActivity — register artiklilt', () => {
  const tkv = (over: Partial<BuildLine>) => base({ activityName: 'Taimekaitsevahendi kasutamine', entry: { ...base().entry, workerName: 'Mari' }, lines: [line(over)] });
  it('artikli register võidab rea vana väärtuse', () => {
    const r = buildActivity(tkv({ priaRegister: 'Kasvuinhibiitor', article: { ...line().article!, priaRegister: 'Taimekaitsevahendid registrist', plantProtectionRegNo: '0123' } }), cls);
    const m = (parts(r)[0].lisaomadused as any).taimekaitsevahendiKasutamine[0].materjalid[0];
    expect(m).toMatchObject({ materjal: 'TKV_REGISTRIST', klfId: '0123' });
  });
  it('artiklil tühi → vana rea väärtus jääb varuks', () => {
    const r = buildActivity(tkv({ priaRegister: 'Taimekaitsevahendid registrist', article: { ...line().article!, plantProtectionRegNo: '0123' } }), cls);
    expect(blockers(r)).toEqual([]);
  });
  it('külv: sertifikaat realt, muidu rea vana kategooria, muidu artikli kategooria', () => {
    const seed = (l: Partial<BuildLine>) => base({ activityName: 'Külvamine/istutamine', lines: [line({ unit: 'kg', quantity: 2000, ratePerHa: 200, ...l })] });
    const art = { ...line().article!, priaRegister: 'Eesti sordiregister', priaSpec: 'C1' };
    const sordid = (r: ReturnType<typeof buildActivity>) => (parts(r)[0].lisaomadused as any).kulvamine[0].sordid;
    expect(sordid(buildActivity(seed({ article: art }), cls))[0].seemneSertifikaat).toBe('C1');
  });
});
```

- [ ] **Step 2:** `npx vitest run src/server/pria/buildActivity.test.ts` → FAIL (`priaRegister` puudub tüübist / vale materjal).

- [ ] **Step 3: Muuda ehitajat**

`BuildLine.article` tüüpi lisa `priaRegister: string | null; priaSpec: string | null;`. Funktsioonis `material`:

```ts
    // Register tuleb artiklilt; rea väärtus ainult vanadel ridadel, kui artiklil puudub
    const register = l.article?.priaRegister ?? l.priaRegister;
    const code = register ? cls.code(group, register) : registryCode;
    if (!code) { block(`${name}: materjali PRIA liik „${register}“ on tundmatu`, 'ARTICLE', l.articleId ?? undefined); return null; }
```

Külvis:

```ts
        const register = l.article?.priaRegister ?? l.priaRegister;
        const reg = cls.code('SORDIREGISTER', register) ?? (l.article?.variety?.srid ? 'SORT_EST' : null);
        if (!reg) block(`${name}: sordiregister puudub`, 'ARTICLE', l.articleId ?? undefined);
        const cert = cls.code('SERTIFIKAAT', l.priaSeedCertificate ?? l.priaSpec ?? l.article?.priaSpec ?? null);
```

`context.ts` artikli objekti lisa `priaRegister: l.article.priaRegister, priaSpec: l.article.priaSpec,`.

- [ ] **Step 4:** testid PASS; `npx vitest run src/server/pria` PASS.

- [ ] **Step 5: Commit** `feat(pria): materjali register ja seemne kategooria artiklilt`

---

### Task 3: `articlePriaGaps` — mis artiklil PRIA jaoks puudub

**Files:**
- Create: `src/services/priaArticleCheck.ts`, `src/services/priaArticleCheck.test.ts`

**Interfaces:**
- Produces:
```ts
export type PriaArticleInfo = { priaRegister?: string | null; priaPlantProtectionId?: string | null; priaFertilizerId?: string | null; priaOffRegister?: boolean; cropVarietyId?: string | null };
export function articlePriaGaps(activity: string, a: PriaArticleInfo): string[];
```

Reeglid (peegeldavad `buildActivity` materjalireegleid):
- Taimekaitse: register tühi või „Taimekaitsevahendid registrist“ → vaja `priaPlantProtectionId` või `priaOffRegister` (siis register ≠ registritoode). Puudumisel: „Artiklil puudub PRIA registrinumber (või märgi registriväliseks)“.
- Väetamine: register tühi või „Väetis registrist“ → vaja `priaFertilizerId` (registriväline ei sobi väetisele — ehitaja `offCode = null`): „Artiklil puudub PRIA registrinumber“; `priaOffRegister` ja register = registritoode: „Registriväline väetis — vali artiklil väetise liik“.
- Lupjamine: register tühi või „Lubiväetis registrist“ → vaja `priaFertilizerId`, sama tekst.
- Külv: register tühi ja `cropVarietyId` tühi → „Artiklil puudub sordiregister“.
- Muud tegevused → `[]`.

- [ ] **Step 1: Test (FAIL)**

```ts
import { describe, it, expect } from 'vitest';
import { articlePriaGaps } from './priaArticleCheck';

describe('articlePriaGaps', () => {
  it.each([
    ['Taimekaitsevahendi kasutamine', {}, ['Artiklil puudub PRIA registrinumber (või märgi registriväliseks)']],
    ['Taimekaitsevahendi kasutamine', { priaPlantProtectionId: 'x' }, []],
    ['Taimekaitsevahendi kasutamine', { priaRegister: 'Kasvuinhibiitor' }, []],
    ['Väetamine', {}, ['Artiklil puudub PRIA registrinumber']],
    ['Väetamine', { priaRegister: 'EL väetisetooted ja muud' }, []],
    ['Väetamine', { priaOffRegister: true }, ['Registriväline väetis — vali artiklil väetise liik']],
    ['Lupjamine', { priaFertilizerId: 'f' }, []],
    ['Külvamine/istutamine', {}, ['Artiklil puudub sordiregister']],
    ['Külvamine/istutamine', { cropVarietyId: 'v' }, []],
    ['Kündmine', {}, []]
  ])('%s %j', (activity, art, expected) => expect(articlePriaGaps(activity, art)).toEqual(expected));
});
```

Lisa samasse faili kooskõlatest ehitajaga: iga ülaltoodud juhtumi kohta (v.a seemne `cropVarietyId`, mida ehitaja näeb `variety.srid`-ina) ehita `buildActivity` sisend (`src/server/pria/buildActivity.test.ts` `base`/`line` mustri järgi, impordi `CLASSIFIER_SEED`) ja kontrolli: `articlePriaGaps(...).length > 0` ⇔ ehitajal on `target: 'ARTICLE'` takistus.

- [ ] **Step 2:** FAIL. **Step 3:** kirjuta funktsioon (`PRIA_ACTIVITY` konstandid `src/services/pria.ts`-st). **Step 4:** PASS.
- [ ] **Step 5: Commit** `feat(pria): artikli PRIA puuduste kontroll`

---

### Task 4: Server — plaani ja kande sisend, koristuse vaikeväärtused

**Files:**
- Create: `src/server/harvestDefaults.ts`, `src/server/harvestDefaults.test.ts`
- Modify: `src/server/fieldWorks.ts` (`planInput` ~l.300, `resolveEntryInput` ~l.128-200, uus GET)
- Test: `src/server/fieldWorks.test.ts` (olemasolevate kõrval)

**Interfaces:**
- Consumes: `npkKgHa(art, ratePerHa, unit)` (`src/server/fieldWorkPlan.ts:18`).
- Produces:
```ts
export async function harvestTypeDefaults(fieldSeasonId: number): Promise<{ priaSpec: string; priaKind: string }>;
// GET /api/field-seasons/:id/harvest-defaults → { priaSpec, priaKind }
```

Reeglid:
- `harvestTypeDefaults`: `priaSpec = 'Põhikultuur'`; `priaKind` = viimase (kuupäev desc) `HARVEST` kanderea `priaKind`, mille töö põllu hooaja `cropId` on sama mis antud hooajal (kui `cropId` null, siis sama `crop` nimi); puudumisel `'Terad'`.
- `planInput`: read ainult `kind = 'MATERIAL'` (HARVEST read jäetakse välja); reale ainult `articleId, label, unit, ratePerHa, sortOrder` + `npkKgHa` artiklilt; `priaRegister/priaKind/priaSpec/activeIngredient` = null. Kui `lines` kehas on, asendatakse ka olemasolevad HARVEST plaaniread (st kaovad) — see on soovitud.
- `resolveEntryInput`: materjalireal `pria` = `{ priaRegister: null, priaKind: null, priaSpec: null, activeIngredient: null, ...npkKgHa(artikkel, ratePerHa, unit) }`; seemneväljad (`seedAttrsIn`) jäävad. Artikli päringusse lisa `nPct, pPct, kPct`.
- Koristuskanne: kui `harvest` on kehas ja `priaKind` või `priaSpec` on tühi, täida `harvestTypeDefaults(fieldSeasonId)`-ga (töö `fieldSeasonId` on `resolveEntryInput` kutsujal teada — anna parameetrina).

- [ ] **Step 1: Testid (FAIL)** — `harvestDefaults.test.ts`: loo live-DB-sse testiettevõtte kontekstis (vaata `src/server/fieldWorks.test.ts` seadistuse mustrit) kaks hooaega sama kultuuriga, vanemale koristuskanne `priaKind: 'Pallisilo'`; ootus uuel: `{ priaSpec: 'Põhikultuur', priaKind: 'Pallisilo' }`; kultuurita põllul `'Terad'`. `fieldWorks.test.ts`: POST plaan ridadega `{ kind: 'HARVEST', … }` ja materjal `priaKind: 'Herbitsiid'` → salvestub ainult materjal, `priaKind` null; kande POST materjaliga, mille artiklil `nPct: 30` ja `ratePerHa: 100` → rea `nKgHa` = 30, `priaRegister` null.
- [ ] **Step 2:** FAIL. **Step 3:** implementeeri (teekond `if (pathname.match(/^\/api\/field-seasons\/(\d+)\/harvest-defaults$/) && method === 'GET')` `handleFieldWorks`-is). **Step 4:** PASS, `npx tsc --noEmit -p tsconfig.app.json` puhas.
- [ ] **Step 5: Commit** `feat(field-works): plaani ja kande read ilma PRIA tekstiväljadeta, koristuse vaikeväärtused`

---

### Task 5: Plaani vorm

**Files:**
- Modify: `src/components/PriaLinesEditor.tsx` (prop `mode: 'plan' | 'entry'` asendab `entryFields`)
- Modify: `src/components/FieldWorkPlanForm.tsx`

**Interfaces:**
- Produces: `PriaLinesEditor` props: `mode: 'plan' | 'entry'`; `onOpenArticle?: (articleId: string) => void` (kasutab task 6).

Plaanirežiimi veerud: **Toode/Sort**, **Kogus/ha**, **Kokku**, eemaldusnupp (ladu plaanis ei ole). Kõik muud veerud (Register/materjal, Liik, Kategooria, Sertifikaat, Toimeaine, N/P/K) ja seemne märkeruudud ainult `mode === 'entry'` korral, kus Register/Liik/Kategooria/Toimeaine kaovad samuti (task 6). `pickArticle` ei kopeeri enam `priaRegister/priaKind/priaSpec/activeIngredient`.

`FieldWorkPlanForm`:
- Väli „Teostaja“ → „Töötaja“, näidatakse **kõigil** tegevustel (eemalda `activity === PRIA_ACTIVITY.PLANT_PROTECTION` tingimus nii redaktoris kui vaates `FieldWorkPlanView` l.54).
- Eemalda `HarvestEditor` plaanist ja `harvest` olek; salvestusel `lines` = ainult materjalid (`rowToPlanLine` ilma PRIA tekstiväljadeta).
- Vaates (`FieldWorkPlanView`) eemalda PRIA veerud (liik, toimeaine, N/P/K) ja saak.

- [ ] **Step 1:** muuda komponendid. **Step 2:** `npx tsc --noEmit -p tsconfig.app.json` puhas, `npx vitest run src/components` PASS (uuenda `PriaLinesEditor.test.ts`, kui see eeldab vanu veerge).
- [ ] **Step 3: Ekraanipildid** (`scripts/shot.mts`, hele + tume): plaani vorm külvi, väetamise, taimekaitse ja koristuse tegevusega. Kontrolli: ainult toode/kogus, töötaja kõigil, koristusel saagiplokki pole.
- [ ] **Step 4:** `npm run note -- --type improvement --area "Põllutööd" "Töö plaan on lihtsam: materjali juures ainult toode ja kogus, töötaja saab määrata igale tööle."`
- [ ] **Step 5: Commit** `feat(field-works): lihtsustatud plaani vorm, töötaja igale tööle`

---

### Task 6: Kande aken

**Files:**
- Modify: `src/components/PriaLinesEditor.tsx` (entry-režiim), `src/components/FieldWorkEntryDialog.tsx`, `src/App.tsx:2251`, `src/components/FieldWorksBoard.tsx:1402`

**Interfaces:**
- Consumes: `articlePriaGaps` (task 3); `GET /api/field-seasons/:id/harvest-defaults` (task 4); `ArticleFormDialog` props `{ initial, onClose, onSaved, canManageFinance }`.
- Produces: `FieldWorkEntryDialogProps` lisab `canManageFinance: boolean; onArticlesChanged: () => void`.

Muudatused:
1. **Read (entry):** veerud Toode/Sort, Sertifikaat (külv), Ladu (kui ladusid > 1), Kogus/ha, Kokku, N/P/K (väetamine/lupjamine, **ainult loetav** tekst, arvutatud `npkFor(artikkel, ratePerHa)`), eemaldus. Seemne märkeruudud jäävad. Sertifikaadi algväärtus uuel real = artikli `priaSpec`, kui see on sertifikaadi loendis.
2. **Artikli hoiatus:** iga rea all, kui `articlePriaGaps(activity, artikkel)` pole tühi: `<Alert tone="warning">` tekstidega ja nupp „Ava artikkel“ → `onOpenArticle(articleId)`. Dialoog avab `ArticleFormDialog`-i (`initial` = artikkel), `onSaved` → `onArticlesChanged()` (vanem laeb artiklid uuesti, hoiatus uueneb).
3. **Kuupäev:** kui `entry?.dateTo` ja see ≠ `entry.date`, näita kuupäeva välja asemel ainult lugemiseks teksti `pp.kk.aaaa – pp.kk.aaaa (PRIA-st)` (`formatDate` Tallinna ajas). Salvestus ei saada `dateTo`-d (server jätab alles — `fieldWorks.ts:186`).
4. **Koristus:** uue koristuskande avamisel lae `harvest-defaults` ja pane `harvest.priaSpec/priaKind`, kui tühjad. Plaani saagirida enam eeltäiteks ei kasutata.
5. Silt „Töötaja“ jääb; vaikimisi plaani töötaja (olemas, l.112).
6. `App.tsx` ja `FieldWorksBoard.tsx`: anna `canManageFinance` ja `onArticlesChanged` (sama artiklite uuesti laadimise funktsioon, mida kasutab laoarvestus).

- [ ] **Step 1:** implementeeri. **Step 2:** tsc + `npx vitest run src/components` PASS.
- [ ] **Step 3: Ekraanipildid** hele + tume: väetamise kanne (N/P/K loetav, artikli hoiatus registrinumbrita artiklil), külv (sertifikaat, märkeruudud), taimekaitse, koristus (vaikeväärtused), imporditud mitmepäevane kanne (vahemik ainult lugemiseks).
- [ ] **Step 4:** `npm run note -- --type improvement --area "Põllutööd" "Kande aknas näed kohe, kui materjalil on PRIA jaoks midagi puudu, ja saad artikli sealt parandada; materjali PRIA andmed tulevad artiklilt."`
- [ ] **Step 5: Commit** `feat(field-works): kande materjaliread artiklilt, PRIA puuduste hoiatus, koristuse vaikeväärtused`

---

### Task 7: Põlluraamatu import

**Files:**
- Modify: `src/server/fieldBookImport.ts` (`articleFor` l.43, `planLine` l.60, `entryData` l.72)
- Test: `src/services/fieldBookImport.test.ts` / `src/server/fieldBookImport*.test.ts` (olemasolev)

Muudatused:
- `articleFor`: pärast artikli leidmist/loomist: kui artiklil on `priaRegister`/`priaKind`/`priaSpec`/`activeIngredient` tühi ja real on väärtus, kirjuta need artiklile (`tx.article.update` ainult tühjadele väljadele). Olemasolevat väärtust ei muuda.
- `planLine`: ainult `MATERIAL` read; PRIA tekstiväljad null. HARVEST ridu plaanile ei looda.
- `entryData`: `MATERIAL` real PRIA tekstiväljad null; `HARVEST` real `priaKind/priaSpec` jäävad (kande saagi tüübid). `dateTo` jääb.

- [ ] **Step 1: Test (FAIL):** import, kus artikkel on uus → artiklil `priaRegister` = PRIA väärtus, kanderidal null; olemasolev artikkel teise registriga → artikkel muutumata; plaanil pole HARVEST rida, kandel on.
- [ ] **Step 2–4:** FAIL → implementeeri → PASS.
- [ ] **Step 5: Commit** `feat(field-book): PRIA materjaliandmed artiklile, mitte kande reale`

---

### Task 8: AI ühendus

**Files:**
- Modify: `src/server/mcp/tools/works.ts` (create_field_work `plannedHarvest` l.151-213, väljund l.264-274, create_work_entry l.393-434)
- Modify: `src/server/mcp/tools/fieldWorkEdit.ts` (`harvest` l.118-195, väljund l.65-69)
- Modify: MCP juhis (fail, kus on `get_user_guide`/juhise tekst — `grep -rn "plannedHarvest\|Teostaja" src/server/mcp`)
- Test: `src/server/mcp/mcp.test.ts`

Muudatused:
- Eemalda `plannedHarvest` (create) ja `harvest` (update) sisendist; väljundist plaani `activeIngredient`, `priaKind`, `priaSpec`.
- `create_work_entry`: materjali `pria` = null-väljad + `npkKgHa`; koristusel `priaKind/priaSpec` = `harvestTypeDefaults(fieldSeasonId)`.
- `plannedWorker` kirjeldus: „Töötaja (seotud isik), kellele töö on suunatud; kõik tegevused“.
- Juhis: plaan = tegevus, vahemik, pindala, töötaja, materjal + kogus/ha; kanne = üks kuupäev; PRIA materjaliandmed artiklil.
- Juhise test (MCP test nõuab iga tööriista nime juhises) peab läbima.

- [ ] **Step 1:** uuenda `mcp.test.ts` ootused (plannedHarvest puudub skeemist; koristuskande saagi tüübid vaikeväärtusest) → FAIL.
- [ ] **Step 2–3:** implementeeri → PASS.
- [ ] **Step 4:** `npm run note -- --type improvement --area "AI ühendus" "AI ühendus järgib lihtsustatud tööplaani: töötaja igale tööle, koristuskandel saagi tüüp vaikimisi."`
- [ ] **Step 5: Commit** `feat(mcp): põllutööde tööriistad lihtsustatud plaani ja kande järgi`

---

### Task 9: Lõppkontroll ja release

- [ ] **Step 1:** `ssh … 'cd /home/debian/teris && npx tsc --noEmit -p tsconfig.app.json && npm test'` — kõik roheline.
- [ ] **Step 2:** PRIA kuivkontroll: PRIA vaates (režiim off/mock) aasta 2026 kannete staatused — uusi `BLOCKED` põhjuseid võrreldes enne muudatust ei tohi tekkida (v.a artiklid, mis on tõesti puudulikud). Võrdle `loadEntryContexts(2026)` + `buildActivity` takistuste arvu enne/pärast väikese skriptiga `.superpowers/tmp/pria-blockers.mts`.
- [ ] **Step 3:** `npm run release` serveris.
- [ ] **Step 4:** Uuenda mälu (`pollutoode-valjad.md`): mis tehtud, mis jäi (DB veergude kustutus, juhendi peatükk).

---

### Task 10 (eraldi, pärast release'i): juhendi peatükk „Põllutööd“

Kirjuta `docs/juhend/07-guide.works.html` uue vormi järgi (ekraanipildid task 5–6 põhjal), laadimine `npx tsx scripts/load-guide-drafts.mts --update-drafts` ainult kasutaja loal.
