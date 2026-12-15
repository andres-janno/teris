# Taimekaitsevahendi kontroll — tööplaan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Taimekaitsekande ja -plaani juures kontrollitakse riigi taimekaitsevahendite registri nõudeid (luba, kultuur, kulunorm, töötluskordade arv ja vahe, ooteaeg, puhvervöönd pinnaveekogust, tolmeldajate pritsimisaeg); teated on kandevormil, plaanil, nimekirjas, kultuuri ja artikli vormil ning AI ühenduses. Kontroll hoiatab, ei keela.

**Architecture:** Registri kasutusalad (kultuur, norm, kordi, vahe, ooteaeg, puhver, tolmeldajad) laeb öine registrilaadija uude platvormi tabelisse `pria_plant_protection_uses`. Kontroll on üks puhas funktsioon `checkPlantProtection` (`src/server/ppp/checkEngine.ts`), mida serveri kontekstilaadur toidab andmebaasist; arvutatakse iga kord, ei salvestata. Kandevorm, plaanivorm, nimekiri ja MCP kasutavad sama serverikihti (`/api/ppp/*`, `checkPppForSeasons`).

**Tech Stack:** Node 22, Prisma 6 (PostgreSQL, RLS), `fast-xml-parser`, React + Tailwind + `src/components/ui/`, Vitest, MCP (`zod`, `defineTool`).

**Spec:** `docs/superpowers/specs/2026-12-15-taimekaitse-kontroll-design.md`

## Global Constraints

- Kõik käsud serveris: `ssh debian@uvn-243-120.tll07.zonevs.eu 'cd /home/debian/teris && <käsk>'` (allpool lühidalt `SSH '<käsk>'`). Kohalik kaust on sshfs-mount — faile võib muuta kohalikult, käske mitte; kohalik git on vana, commit tehakse serveris.
- Enne testide käivitust: `SSH 'find src .gemini -name "._*" -delete'`. Testid: `SSH 'npx vitest run <failid>'`, kogu komplekt `SSH 'npx vitest run'`, tüübikontroll `SSH 'npx tsc -b'` (mälu otsa saamisel `NODE_OPTIONS=--max-old-space-size=4096`).
- Serveri ja jagatud koodi (`src/server`, `src/services`, `src/types`) importides on `.ts` laiend (tsc -b lõks); testifailides ilma laiendita.
- Kontroll **hoiatab, ei keela**: salvestamine ja PRIA-sse saatmine jäävad lubatuks. Rikkumine = punane (`error`) või kollane (`warning`) teade `{ severity, code, productName, message, basis }`.
- Register: `https://avaandmed.agri.ee/avaandmed/taimekaitse/Taimekaitsevahendid.xml` (sama, mida `src/server/pria/registries.ts` juba laadib tooteteks; ~5,9 MB, 550 toodet, 6252 kasutusala rida, kontrollitud 15.12.2026). Arvesse lähevad ainult `place = 'Avamaa'` read.
- Kontroll käib taimekaitsekande (PRIA tegevus „Taimekaitsevahendi kasutamine“, `PRIA_ACTIVITY.PLANT_PROTECTION`) igal materjalireal, mille artikkel on seotud taimekaitsevahendite registri kirjega (`Article.priaPlantProtectionId`). Registrivälised tooted ei lähe kontrolli.
- Kontroll ainult loeb: ettevõtte andmed RLS-iga (`prisma` + `runAsTenant`), registri tabelid on platvormi ühised (ilma `tenant_id`-ta, nagu `pria_plant_protection_products`). Kultuurivaste muutmine käib kultuuri muutmise õigusega (`POST /api/crops`).
- Andmebaasi skeem: `npx prisma db push` **ilma** `--accept-data-loss` — kui Prisma seda küsib, peatu ja teata. Enne `db push`-i varukoopia `pg_dump`-iga `PLATFORM_DATABASE_URL`-ist kausta `~/backups/` (RLS tõttu ainult sellega).
- Uued platvormi tabelid järgivad olemasolevaid `pria_*` tabelite õigusi (vaikeõigused `02-rls.sql` read 24–27; `pria_*` pole `04-privileges.sql` REVOKE-loendis ega `02-rls.sql` RLS-loendis).
- UI: tekst eesti keeles, identifikaatorid (URL-id, id/class, CSS, staatused, koodid) inglise keeles, kommentaarid eesti keeles. Kuupäevad `pp.kk.aaaa HH:MM` Tallinna ajas (ära kasuta natiivset `type=date`), numbrid paremale joondatud (`className="num"` / `numeric`), kogused `formatQty` (2 komakohta), kõik filtrid mähitud `FilterClear`-i. UI nimed on koodinime tõlge. shadcn + Tailwind `src/components/ui/` komponendid; `npm run ui-audit` ei tohi anda uusi rikkumisi.
- UI ülesannete lõpus ekraanipildid `scripts/shot.mts`-iga (heledas ja tumedas teemas): `SSH 'npx tsx scripts/shot.mts --user andresj --out /tmp/shots-ppp --width 1440 --height 900 --do "click:.main-view-switch >> text=Põllutööd" --do wait:2500 … /'`.
- Release note (kliendile nähtav muudatus): `npm run note -- --type feature --area "Põllutööd" "<tekst>"` — tehakse üks kord viimases ülesandes.
- Pärast kõiki ülesandeid: `SSH 'npm run release'`.
- Commiti lõppu: `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

---

## Failide kaart

| Fail | Vastutus |
|---|---|
| `prisma/schema.prisma` | `PriaPlantProtectionUse`, toote `authorizationEndsAt` / `inactiveSince`, `Crop.pppCropLabels`, `PriaRegistrySync.unreadFields` |
| `src/types/ppp.ts` | jagatud tüübid: teated, päring, vastused |
| `src/server/pria/pppUses.ts` | registri XML-i kasutusalade parser |
| `src/server/pria/registries.ts` | kasutusalade kirjutamine (delete + insert), `inactiveSince`, lugemata väljade loendur |
| `src/server/pria/__fixtures__/taimekaitse-kasutusalad.xml` | päris registri väljavõte parseri testidele |
| `src/server/ppp/cropMatch.ts` | kultuuri vaste registri kultuuridega |
| `src/server/ppp/checkEngine.ts` | puhas kontrollifunktsioon |
| `src/server/ppp/context.ts` | hooaja andmed andmebaasist, `evaluateDraft` |
| `src/server/ppp/check.ts` | ühe kande/plaani kontroll (`runPppCheck`) |
| `src/server/ppp/batch.ts` | nimekirja kontroll (`checkPppForSeasons`, `checkPppForYear`, MCP abid) |
| `src/server/ppp/pppApi.ts` | `/api/ppp/check`, `/checks`, `/uses`, `/crop-labels` |
| `src/server/ppp/pppTestData.ts` | testandmed (ajutine ettevõte + platvormi toode) |
| `src/server/apiHandler.ts`, `src/server/license.ts` | marsruudi ühendus; kontroll lubatud ka lugemisrežiimis |
| `src/services/pppFormat.ts` | teadete esitus (järjestus, rühmitus, tooltip, kokkuvõte) |
| `src/services/api.ts` | kliendi kutsed |
| `src/components/ppp/*` | `usePppCheck`, `PppCheckPanel`, `PppUsesDialog`, `PppCropLabelsSelect` |
| `src/components/FieldWorkEntryDialog.tsx`, `FieldWorkPlanForm.tsx` | kontrolliplokk |
| `src/components/FieldWorksBoard.tsx` | märk töökaardil, filter „Taimekaitse: hoiatusega“ |
| `src/components/CropRegisterModal.tsx`, `ArticleFormDialog.tsx`, `src/types/crop.ts` | kultuuri väli, artikli „Kasutusalad“ |
| `src/admin/PriaAdminView.tsx`, `src/admin/platformApi.ts`, `src/server/platformApi.ts` | lugemata väljade arv registrite real |
| `src/server/mcp/tools/plantProtection.ts` + `works.ts`, `fieldWorkEdit.ts`, `server.ts`, `instructions.ts` | AI ühendus |
| `src/help/helpRegistry.ts`, `docs/juhend/spots/works.ppp-check.html` | `?`-ikoon ja kohtjuhend |

---

### Task 1: Andmebaasi skeem ja jagatud tüübid

**Files:**
- Modify: `prisma/schema.prisma` (`Crop` ~711, `PriaPlantProtectionProduct` ~2093, `PriaRegistrySync` ~2151)
- Create: `src/types/ppp.ts`
- Test: `src/server/tenantScope.test.ts`

**Interfaces:**
- Produces: Prisma `prisma.priaPlantProtectionUse` (väljad `productId, cropLabel, eppoCode, pests, doseMin, doseMax, unit, place, maxApplications, minIntervalDays, phiDays, restrictions, waterBufferM, pollinatorNightOnly`), `PriaPlantProtectionProduct.authorizationEndsAt: Date | null` (`@db.Date`), `.inactiveSince: Date | null`, `.uses`, `Crop.pppCropLabels: string[]`, `PriaRegistrySync.unreadFields: number`.
- Produces (TS, `src/types/ppp.ts`): `PppSeverity`, `PPP_CODES`, `PppCode`, `PPP_CODE_LABEL`, `PppMessage`, `PppCheckResult`, `PppCheckRequest`, `PppBatchChecks`, `PppUseDto`, `PppProductUsesDto`, `PppCropLabelsDto`.

- [ ] **Step 1: Varukoopia**

```bash
SSH 'set -a && . ./.env && set +a && mkdir -p ~/backups && pg_dump -Fc -d "${PLATFORM_DATABASE_URL%%\?*}" -f ~/backups/teris-$(date +%F-%H%M)-taimekaitse.dump && chmod 600 ~/backups/*.dump && ls -la ~/backups | tail -2'
```
Oodatud: uus `.dump` fail, suurus > 0.

- [ ] **Step 2: Skeem**

`Crop` mudelisse `priaNameWithLegumeUndersowing` rea järele:

```prisma
  pppCropLabels                 String[]  @default([]) // käsitsi valitud taimekaitseregistri kultuurid (pria_plant_protection_uses.crop_label); tühi = automaatne vaste (src/server/ppp/cropMatch.ts)
```

`PriaPlantProtectionProduct` mudelisse `activeInRegister` rea järele ja relatsioonide hulka (`articles` järele):

```prisma
  authorizationEndsAt DateTime? @map("authorization_ends_at") @db.Date // TurulelaskmiseLoaLopptahtaeg
  inactiveSince       DateTime? @map("inactive_since") // millal register toote viimati välja jättis; NULL = aktiivne (vanadel kirjetel updated_at)
```

```prisma
  uses     PriaPlantProtectionUse[]
```

Uus mudel `PriaPlantProtectionProduct` järele:

```prisma
// Taimekaitsevahendi kasutusala registris (Kasutusalad/Kasutusala); platvormi tabel ilma tenant_id-ta.
// Laadija kirjutab toote read uuesti (delete + insert ühes transaktsioonis), src/server/pria/registries.ts
model PriaPlantProtectionUse {
  id                  String  @id @default(cuid())
  productId           String  @map("product_id")
  cropLabel           String  @map("crop_label") // „Suvinisu“ (EPPO kood sulgudest eraldatud)
  eppoCode            String? @map("eppo_code") // „TRZAS“; võib puududa
  pests               String // kahjustajad, tekstina
  doseMin             Float?  @map("dose_min") // Kulunorm1, kui Kulunorm2 on olemas
  doseMax             Float?  @map("dose_max") // Kulunorm2 (või ainus Kulunorm1)
  unit                String // „l/ha“, „kg/ha“, „l/t“, …
  place               String // Avamaa | Kasvuhoone | Siseruumid
  maxApplications     Int?    @map("max_applications") // TootlemiskordiKasvuperioodil vahemikust suurem
  minIntervalDays     Int?    @map("min_interval_days") // TootlemisteIntervall vahemikust väiksem
  phiDays             Int?    @map("phi_days") // Ooteaeg
  restrictions        String // Piirangud toorelt
  waterBufferM        Int?    @map("water_buffer_m") // suurim pinnaveekogu puhver lausetest
  pollinatorNightOnly Boolean @default(false) @map("pollinator_night_only") // lubatud ainult 22:00–05:00

  product PriaPlantProtectionProduct @relation(fields: [productId], references: [id], onDelete: Cascade)

  @@index([productId])
  @@index([place, cropLabel])
  @@map("pria_plant_protection_uses")
}
```

`PriaRegistrySync` mudelisse `lastError` rea järele:

```prisma
  unreadFields  Int       @default(0) @map("unread_fields") // viimasel laadimisel lugemata jäänud väljad (taimekaitse kasutusalad)
```

- [ ] **Step 3: Rakenda**

```bash
SSH 'set -a && . ./.env && set +a && npx prisma db push && npx prisma generate'
SSH 'set -a && . ./.env && set +a && psql "${MIGRATE_DATABASE_URL%%\?*}" -v ON_ERROR_STOP=1 -c "UPDATE pria_plant_protection_products SET inactive_since = updated_at WHERE active_in_register = false AND inactive_since IS NULL"'
```
Oodatud: `db push` ainult lisab veerge ja tabeli (andmekao hoiatust pole; kui Prisma küsib `--accept-data-loss` → **peatu**). Backfill: registrist juba väljas toodetel on `inactive_since` = viimane muutmise aeg (läheb kasutusele, kui laadimine neid esimest korda uuesti puudutab).

- [ ] **Step 4: Õiguste ja RLS-i kontroll**

```bash
SSH 'set -a && . ./.env && set +a && psql "${MIGRATE_DATABASE_URL%%\?*}" -c "select c.relname, c.relrowsecurity, has_table_privilege('"'"'teris_app'"'"', c.oid, '"'"'SELECT,INSERT,UPDATE,DELETE'"'"') as app_ok, has_table_privilege('"'"'teris_platform'"'"', c.oid, '"'"'SELECT,INSERT,UPDATE,DELETE'"'"') as platform_ok from pg_class c where c.relname in ('"'"'pria_plant_protection_products'"'"', '"'"'pria_plant_protection_uses'"'"') order by 1"'
```
Oodatud: mõlemal real `relrowsecurity = f`, `app_ok = t`, `platform_ok = t` (uus tabel käitub nagu toodete tabel). Kui `app_ok = f`: `psql … -f scripts/tenancy/02-rls.sql` (annab vaikeõigused uuesti) ja korda.

- [ ] **Step 5: Jagatud tüübid** — `src/types/ppp.ts`:

```ts
// src/types/ppp.ts — taimekaitsevahendi kontrolli tüübid (server ja klient).
export type PppSeverity = 'error' | 'warning';

export const PPP_CODES = [
  'LICENSE_INACTIVE', 'LICENSE_EXPIRED', 'LICENSE_ENDING', 'CROP_NOT_ALLOWED', 'CROP_UNLINKED',
  'DOSE_ABOVE_MAX', 'DOSE_BELOW_MIN', 'UNIT_INCOMPARABLE', 'APPLICATIONS_EXCEEDED', 'INTERVAL_TOO_SHORT',
  'PHI_VIOLATED', 'PHI_HARVEST_PLANNED', 'WATER_BUFFER', 'POLLINATOR_TIME', 'POLLINATOR_TIME_MISSING', 'REGISTRY_STALE'
] as const;
export type PppCode = (typeof PPP_CODES)[number];

/** Põhjuse lühinimi (kokkuvõtted, nimekirjade tooltip). */
export const PPP_CODE_LABEL: Record<PppCode, string> = {
  LICENSE_INACTIVE: 'Toode pole registris',
  LICENSE_EXPIRED: 'Müügiluba aegunud',
  LICENSE_ENDING: 'Müügiluba lõppemas',
  CROP_NOT_ALLOWED: 'Kultuur pole lubatud',
  CROP_UNLINKED: 'Kultuur pole registriga seotud',
  DOSE_ABOVE_MAX: 'Kulunorm üle lubatu',
  DOSE_BELOW_MIN: 'Kulunorm alla soovitatu',
  UNIT_INCOMPARABLE: 'Ühikut ei saa võrrelda',
  APPLICATIONS_EXCEEDED: 'Töötluskordi liiga palju',
  INTERVAL_TOO_SHORT: 'Töötluste vahe liiga lühike',
  PHI_VIOLATED: 'Ooteaeg rikutud',
  PHI_HARVEST_PLANNED: 'Planeeritud koristus ooteajal',
  WATER_BUFFER: 'Puhver pinnaveekogust',
  POLLINATOR_TIME: 'Pritsimine tolmeldajate ajal',
  POLLINATOR_TIME_MISSING: 'Kellaaeg puudub',
  REGISTRY_STALE: 'Register aegunud'
};

export interface PppMessage {
  severity: PppSeverity;
  code: PppCode;
  productId: string | null;   // null = kultuuri- või registritasandi teade
  productName: string | null;
  message: string;
  basis: string | null;       // registri põhjendus, nt 'Registri järgi Kaer: 0,2–0,4 l/ha'
}

export interface PppCheckResult {
  messages: PppMessage[];     // punased enne kollaseid
  checkedProducts: number;    // registriga seotud tooteridade arv
  registryAsOf: string | null; // ISO: registri viimane õnnestunud laadimine
}

export interface PppCheckRequest {
  mode: 'entry' | 'plan';
  fieldSeasonId: number;
  fieldWorkId: string | null;
  entryId: string | null;
  date: string | null;        // YYYY-MM-DD (kanne) või plaani algus
  dateTo: string | null;
  startTime: string | null;   // HH:MM
  endTime: string | null;
  areaHa: number | null;
  lines: { articleId: string; ratePerHa: number | null; quantity: number | null }[];
}

/** Nimekirja kontroll: kandeid ja kandeta plaane, mille kohta kontroll jooksis (teateid võib olla 0). */
export interface PppBatchChecks {
  entries: Record<string, PppMessage[]>;
  works: Record<string, PppMessage[]>;
}

export interface PppUseDto {
  cropLabel: string; eppoCode: string | null; pests: string;
  doseMin: number | null; doseMax: number | null; unit: string; place: string;
  maxApplications: number | null; minIntervalDays: number | null; phiDays: number | null;
  restrictions: string; waterBufferM: number | null; pollinatorNightOnly: boolean;
}

export interface PppProductUsesDto {
  product: { id: string; name: string; regNo: string; activeInRegister: boolean; authorizationEndsAt: string | null };
  uses: PppUseDto[];
  registryAsOf: string | null;
}

export interface PppCropLabelsDto { auto: string[]; all: string[] }
```

- [ ] **Step 6: Platvormi mudelite test**

`src/server/tenantScope.test.ts`, testi `platvormimudelid eksisteerivad skeemis …` ette:

```ts
  it('taimekaitseregistri tabelid on platvormi omad (ilma tenantId-ta, ettevõttefiltrita)', () => {
    expect(TENANT_MODELS.has('PriaPlantProtectionProduct')).toBe(false);
    expect(TENANT_MODELS.has('PriaPlantProtectionUse')).toBe(false);
  });
```

- [ ] **Step 7: Kontroll ja commit**

```bash
SSH 'find src .gemini -name "._*" -delete; npx vitest run src/server/tenantScope.test.ts && npx tsc -b'
```
Oodatud: PASS (`TENANT_MODELS.size` jääb 45), tsc vigadeta.

```bash
SSH 'git add prisma/schema.prisma src/types/ppp.ts src/server/tenantScope.test.ts && git commit -m "feat(ppp): andmemudel taimekaitse kasutusaladele ja kultuurivastele

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"'
```

---

### Task 2: Registri kasutusalade parser ja laadimine

**Files:**
- Create: `src/server/pria/pppUses.ts`, `src/server/pria/pppUses.test.ts`, `scripts/mkfix-ppp.py` (ühekordne fikstuuri tegija), `src/server/pria/__fixtures__/taimekaitse-kasutusalad.xml`
- Modify: `src/server/pria/registries.ts` (`syncRegistrySource` PLANT_PROTECTION haru, `runRegistryLoad`, `registryStatus`), `src/server/pria/registries.test.ts`, `src/admin/platformApi.ts`, `src/admin/PriaAdminView.tsx`

**Interfaces:**
- Consumes: Task 1 mudelid.
- Produces: `parsePppUses(xml: string): { products: { regNo: string; authorizationEndsAt: Date | null; uses: PppUseRow[] }[]; unreadFields: number }`, `splitCropLabel`, `waterBufferM`, `pollinatorNightOnly` (eksporditud testimiseks); `syncRegistrySource(source, xml, opts: { onlyIds?; now?: Date; onUnread?: (n: number) => void })`; `registryStatus()` rida saab `unreadFields: number`.
- Olemasolev `parsePlantProtection` jääb **muutmata** (selle `toEqual` test jääb roheliseks).

Registri tegelikud tähelepanekud (kontrollitud 15.12.2026 kogu failil): 550 toodet, 6252 kasutusala rida; `Kulunorm1` ilma `Kulunorm2`-ta 198 real (ainus norm), mõlemad 2847, ainult `Kulunorm2` 3207; `TootlemiskordiKasvuperioodil` tühi 27 real; kõigil toodetel on `TurulelaskmiseLoaLopptahtaeg` kujul `YYYY-MM-DD`; tundmatu silt `Toooode` 403 real (kirjeldamata väli → loendatakse „lugemata väljaks“); veepuhvri väärtused 3/5/10/15/20/25/30/40/50 m; tolmeldajate piirang 486 real.

- [ ] **Step 1: Fikstuur päris registrist**

`scripts/mkfix-ppp.py` (ainult fikstuuri tegemiseks, ei kuulu käitusse):

```python
import xml.etree.ElementTree as ET, sys
NS = "http://agri.ee/avaandmed/Taimekaitsevahendid.xsd"
N = "{" + NS + "}"
KEEP = {"383", "883", "206", "513", "795", "704"}
DROP = {"OhutuslausedHoiatuslaused", "RiskilausedOhulaused", "OhumargidPiktogrammidJaTunnussona", "OhtlikudAinedEtiketil", "VabamuugisOlevadPakendid", "LoaValdajaAadress", "TaimekaitsevahendiTootjaAadress", "TaimekaitsevahendiPakendaja", "PakendiSuurus", "ELKombineeritudNomenklatuur"}
ET.register_namespace("", NS)
root = ET.parse(sys.argv[1]).getroot()
for p in list(root):
    if p.tag == N + "Taimekaitsevahend":
        if p.findtext(N + "RegistreerimiseNumber") not in KEEP:
            root.remove(p)
            continue
        for c in list(p):
            if c.tag.replace(N, "") in DROP: p.remove(c)
        # Kärbi pikad kahjustajate loendid
        for u in p.iter(N + "Kahjustaja"):
            u.text = (u.text or "").split(";")[0]
ET.indent(root, space="  ")
ET.ElementTree(root).write(sys.argv[2], encoding="utf-8", xml_declaration=True)
```

```bash
SSH 'test -s /tmp/tkv.xml || curl -fsSL -o /tmp/tkv.xml https://avaandmed.agri.ee/avaandmed/taimekaitse/Taimekaitsevahendid.xml; python3 scripts/mkfix-ppp.py /tmp/tkv.xml src/server/pria/__fixtures__/taimekaitse-kasutusalad.xml && wc -c src/server/pria/__fixtures__/taimekaitse-kasutusalad.xml'
```
Oodatud: ~20 KB, 6 toodet (regNo 383, 883, 206, 513, 795, 704), 24 kasutusala rida (383: 5, 513: 5 sh 2 Kasvuhoone, 704: 4, 883: 5, 206: 4 `Toooode`-ga, 795: 1).

- [ ] **Step 2: Parseri test (kirjuta enne)** — `src/server/pria/pppUses.test.ts`:

```ts
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { parsePppUses, splitCropLabel, waterBufferM, pollinatorNightOnly } from './pppUses';

const xml = readFileSync(new URL('./__fixtures__/taimekaitse-kasutusalad.xml', import.meta.url), 'utf8');
const parsed = parsePppUses(xml);
const by = (regNo: string) => parsed.products.find((p) => p.regNo === regNo)!;

describe('parsePppUses (päris registri väljavõte)', () => {
  it('Comet Pro: loa lõpp, norm ainult Kulunorm2 → max, kordi ja vahe', () => {
    const p = by('383');
    expect(p.authorizationEndsAt).toEqual(new Date('2027-09-15T00:00:00Z'));
    expect(p.uses).toHaveLength(5);
    expect(p.uses[0]).toMatchObject({
      cropLabel: 'Suvinisu', eppoCode: 'TRZAS', doseMin: null, doseMax: 1.25, unit: 'l/ha', place: 'Avamaa',
      maxApplications: 2, minIntervalDays: 21, phiDays: 35, waterBufferM: null, pollinatorNightOnly: false
    });
  });
  it('Goltix: Kulunorm1+2, vahemikud (suurem kordi, väiksem vahe), puuduv ooteaeg', () => {
    const u = by('206').uses;
    expect(u[0]).toMatchObject({ cropLabel: 'Harilik kuusk', doseMin: null, doseMax: 1, maxApplications: 3, minIntervalDays: null, phiDays: null });
    expect(u[1]).toMatchObject({ cropLabel: 'Söödapeet', doseMin: 0.5, doseMax: 1.5, maxApplications: 4, minIntervalDays: 7 });
    expect(u[3]).toMatchObject({ cropLabel: 'Söögipeet', doseMin: 0.75, doseMax: 1.5, maxApplications: 4, minIntervalDays: 7 });
  });
  it('tolmeldajate märge (Revydas 22:00–05:00)', () => {
    expect(by('883').uses.every((u) => u.pollinatorNightOnly)).toBe(true);
    expect(by('383').uses.some((u) => u.pollinatorNightOnly)).toBe(false);
  });
  it('puhver: pinnaveekogust 10/20 m, põllumajanduses mittekasutatav 15 m ja 5 m ei lähe arvesse', () => {
    expect(by('795').uses[0]).toMatchObject({ waterBufferM: 10, maxApplications: 2, minIntervalDays: 8, phiDays: 90, doseMin: 0.5, doseMax: 1.2 });
    expect(by('704').uses.every((u) => u.waterBufferM === 20)).toBe(true);
  });
  it('kasvuhoone read jäävad kirja place-väärtusega; EPPO kood võib puududa', () => {
    const rows = by('513').uses;
    expect(rows.filter((u) => u.place === 'Kasvuhoone')).toHaveLength(2);
    expect(rows.filter((u) => u.place === 'Avamaa')).toHaveLength(3);
    expect(rows[0]).toMatchObject({ cropLabel: 'Mittepõllumajanduslikud alad', eppoCode: 'YNKKX', doseMin: 6, doseMax: 25, unit: 'kg/ha', maxApplications: 4 });
    expect(rows[1]).toMatchObject({ cropLabel: 'Söödavad kultuurid', eppoCode: null, place: 'Kasvuhoone' });
  });
  it('lugemata väli (Goltixi tundmatu silt) läheb loendurisse', () => {
    expect(parsed.unreadFields).toBe(4);
  });
  it('üksik Kulunorm1 ja vigased väärtused', () => {
    const x = `<Taimekaitsevahendid><Taimekaitsevahend><RegistreerimiseNumber>9</RegistreerimiseNumber><TaimekaitsevahendiNimi>X</TaimekaitsevahendiNimi><TurulelaskmiseLoaLopptahtaeg>kunagi</TurulelaskmiseLoaLopptahtaeg><Kasutusalad><Kasutusala><Kasutusala>Kaer(AVESA)</Kasutusala><Kulunorm1>2.5</Kulunorm1><Uhik>l/ha</Uhik><KasutamiseKoht>Avamaa</KasutamiseKoht><Piirangud></Piirangud><Ooteaeg>kaks</Ooteaeg><TootlemiskordiKasvuperioodil>1</TootlemiskordiKasvuperioodil><TootlemisteIntervall></TootlemisteIntervall></Kasutusala></Kasutusalad></Taimekaitsevahend></Taimekaitsevahendid>`;
    const r = parsePppUses(x);
    expect(r.products[0].authorizationEndsAt).toBeNull();
    expect(r.products[0].uses[0]).toMatchObject({ doseMin: null, doseMax: 2.5, phiDays: null });
    expect(r.unreadFields).toBe(2); // loa kuupäev + ooteaeg
  });
});

describe('abifunktsioonid', () => {
  it('splitCropLabel', () => {
    expect(splitCropLabel('Talinisu(TRZAW)')).toEqual({ cropLabel: 'Talinisu', eppoCode: 'TRZAW' });
    expect(splitCropLabel('Brokoli (spargelkapsas)(BRSOK)')).toEqual({ cropLabel: 'Brokoli (spargelkapsas)', eppoCode: 'BRSOK' });
    expect(splitCropLabel('Dekoratiivtaimed (NNNZZ)')).toEqual({ cropLabel: 'Dekoratiivtaimed', eppoCode: 'NNNZZ' });
    expect(splitCropLabel('Söödavad kultuurid')).toEqual({ cropLabel: 'Söödavad kultuurid', eppoCode: null });
  });
  it('waterBufferM', () => {
    expect(waterBufferM('Veeorganismide kaitsmiseks pidada kinni mittepritsitavast puhvervööndist 10 m pinnaveekogudest.')).toBe(10);
    expect(waterBufferM('Pidada kinni mittepritsitavast puhvervööndist 15 m põllumajanduses mittekasutatavast maast või 5m kombineeritult 50% triivi vähendavate otsikutega.')).toBeNull();
    expect(waterBufferM('Veeorganismide kaitsmiseks pidada kinni mittepritsitavast puhvervööndist 20 m pinnaveekogudest või puhvervööndist 10 m koos 50 % triivi vähendavate otsakutega')).toBe(20);
    expect(waterBufferM('Mittepritsitav puhvertsoon 30 m veepiirist veeorganismide kaitseks')).toBe(30);
    expect(waterBufferM('Kulunormiga 0,5 l/ha ei tohi pritsida veekogudele lähemal kui 5 m')).toBe(5);
    expect(waterBufferM('Veeorganismide kaitsmiseks pidada kinni mittepritsitavast puhvervööndist 10 m pinnaveekogudest. Mittesihtmärktaimede kaitsmiseks pidada kinni mittepritsitavast puhvervööndist 5 m põllumajanduses mittekasutatavast maast.')).toBe(10);
    expect(waterBufferM('')).toBeNull();
  });
  it('pollinatorNightOnly', () => {
    expect(pollinatorNightOnly('Mesilastele ja teistele tolmeldajatele ohtlik, lubatud pritsida ajavahemikus 22:00-05:00')).toBe(true);
    expect(pollinatorNightOnly('Keelatud kasutada õitsvatel põllumajanduskultuuridel. Kui ei esine õitsvaid taimi, siis on lubatud kasutada ajavahemikus 22:00-05:00')).toBe(false);
    expect(pollinatorNightOnly('')).toBe(false);
  });
});
```

```bash
SSH 'npx vitest run src/server/pria/pppUses.test.ts'
```
Oodatud: FAIL (`./pppUses` puudub).

- [ ] **Step 3: Parser** — `src/server/pria/pppUses.ts`:

```ts
// src/server/pria/pppUses.ts — taimekaitsevahendite registri kasutusalade parser (Kasutusalad/Kasutusala read).
// Sama XML, mida registries.ts laeb tooteteks. Lugemata väli (tundmatu silt või vigane väärtus) ei peata laadimist, vaid läheb loendurisse.
import { XMLParser } from 'fast-xml-parser';

const parser = new XMLParser({ ignoreAttributes: true, removeNSPrefix: true, parseTagValue: false, trimValues: true, htmlEntities: true,
  isArray: (name) => ['Taimekaitsevahend', 'Kasutusala'].includes(name) });

export interface PppUseRow {
  cropLabel: string; eppoCode: string | null; pests: string;
  doseMin: number | null; doseMax: number | null; unit: string; place: string;
  maxApplications: number | null; minIntervalDays: number | null; phiDays: number | null;
  restrictions: string; waterBufferM: number | null; pollinatorNightOnly: boolean;
}
export interface PppProductUses { regNo: string; authorizationEndsAt: Date | null; uses: PppUseRow[] }

const KNOWN = new Set(['Kasutusala', 'Kahjustaja', 'Kulunorm1', 'Kulunorm2', 'Uhik', 'KasutamiseKoht', 'Piirangud', 'Ooteaeg', 'TootlemiskordiKasvuperioodil', 'TootlemisteIntervall']);
const first = (v: unknown): unknown => (Array.isArray(v) ? v[0] : v);
const text = (v: unknown): string => { const f = first(v); return typeof f === 'string' ? f.trim() : ''; };

/** 'Talinisu(TRZAW)' → kultuur + EPPO kood; koodita ('Söödavad kultuurid') → kood null. */
export function splitCropLabel(s: string): { cropLabel: string; eppoCode: string | null } {
  const m = /^(.*?)\s*\(([A-Z0-9]{4,6})\)\s*$/.exec(s.trim());
  return m ? { cropLabel: m[1].trim(), eppoCode: m[2] } : { cropLabel: s.trim(), eppoCode: null };
}

const SENTENCE_SPLIT = /;|\.(?=\s+[A-ZÄÖÜÕŠŽ])/;

/** Suurim meetrite arv lausetest, mis räägivad pinnaveekogust / veekogust / veepiirist (põllumajanduses mittekasutatav maa ei lähe arvesse). */
export function waterBufferM(restrictions: string): number | null {
  let best: number | null = null;
  for (const s of restrictions.split(SENTENCE_SPLIT)) {
    if (!/veekogu|veepiir/i.test(s) || /mittekasutatav/i.test(s)) continue;
    for (const m of s.matchAll(/(\d+(?:[.,]\d+)?)\s*m(?![\p{L}\d])/gu)) {
      const n = Number(m[1].replace(',', '.'));
      if (best === null || n > best) best = n;
    }
  }
  return best;
}

/** Tekst lubab pritsida ainult 22:00–05:00 (tingimuslik „kui õitsvaid taimi pole“ lause ei loe). */
export function pollinatorNightOnly(restrictions: string): boolean {
  return restrictions.split(SENTENCE_SPLIT).some((s) => /22[:.]00\s*[-–]\s*0?5[:.]00/.test(s) && !/kui\s+ei\s+esine/i.test(s));
}

type Range = { min: number | null; max: number | null; bad: boolean };
/** '7' → 7..7, '5-15' → 5..15, tühi → null..null; muu → bad. */
function range(v: string): Range {
  if (!v) return { min: null, max: null, bad: false };
  const m = /^(\d+)(?:\s*-\s*(\d+))?$/.exec(v);
  return m ? { min: Number(m[1]), max: Number(m[2] ?? m[1]), bad: false } : { min: null, max: null, bad: true };
}
function decimal(v: string): { n: number | null; bad: boolean } {
  if (!v) return { n: null, bad: false };
  const n = Number(v.replace(',', '.'));
  return Number.isFinite(n) ? { n, bad: false } : { n: null, bad: true };
}

export function parsePppUses(xml: string): { products: PppProductUses[]; unreadFields: number } {
  const doc = parser.parse(xml);
  const list: any[] = doc.Taimekaitsevahendid?.Taimekaitsevahend ?? [];
  let unreadFields = 0;
  const products: PppProductUses[] = [];
  for (const t of list) {
    const regNo = text(t.RegistreerimiseNumber);
    if (!regNo) continue;
    const endsRaw = text(t.TurulelaskmiseLoaLopptahtaeg);
    const ends = /^\d{4}-\d{2}-\d{2}$/.test(endsRaw) ? new Date(`${endsRaw}T00:00:00Z`) : null;
    if (endsRaw && !ends) unreadFields++;
    const uses: PppUseRow[] = [];
    for (const u of (t.Kasutusalad?.Kasutusala ?? []) as any[]) {
      for (const k of Object.keys(u)) if (!KNOWN.has(k) && text(u[k])) unreadFields++;
      const label = splitCropLabel(text(u.Kasutusala));
      if (!label.cropLabel) { unreadFields++; continue; }
      // Üksik Kulunorm1 (ilma Kulunorm2-ta) loetakse ainsaks normiks ehk ülempiiriks
      const k1 = decimal(text(u.Kulunorm1)), k2 = decimal(text(u.Kulunorm2));
      const apps = range(text(u.TootlemiskordiKasvuperioodil)), gap = range(text(u.TootlemisteIntervall));
      const phi = decimal(text(u.Ooteaeg));
      unreadFields += [k1.bad, k2.bad, apps.bad, gap.bad, phi.bad].filter(Boolean).length;
      const restrictions = text(u.Piirangud);
      uses.push({
        ...label,
        pests: text(u.Kahjustaja),
        doseMin: k2.n !== null ? k1.n : null,
        doseMax: k2.n ?? k1.n,
        unit: text(u.Uhik),
        place: text(u.KasutamiseKoht),
        maxApplications: apps.max,
        minIntervalDays: gap.min,
        phiDays: phi.n === null ? null : Math.round(phi.n),
        restrictions,
        waterBufferM: waterBufferM(restrictions),
        pollinatorNightOnly: pollinatorNightOnly(restrictions)
      });
    }
    products.push({ regNo, authorizationEndsAt: ends, uses });
  }
  return { products, unreadFields };
}
```

```bash
SSH 'npx vitest run src/server/pria/pppUses.test.ts'
```
Oodatud: PASS. Kontroll kogu failil (peab andma 550 toodet, 6252 kasutust, `unreadFields` 403): `SSH 'npx tsx -e "import {readFileSync} from \"fs\"; import {parsePppUses} from \"./src/server/pria/pppUses.ts\"; const r=parsePppUses(readFileSync(\"/tmp/tkv.xml\",\"utf8\")); console.log(r.products.length, r.products.reduce((n,p)=>n+p.uses.length,0), r.unreadFields)"'` — ära commiti ajutisi faile.

- [ ] **Step 4: Sünkroniseerimise testid (kirjuta enne)**

`src/server/pria/registries.test.ts` lõppu (import `syncRegistrySource` on juba olemas; lisa `parsePppUses` pole vaja):

```ts
describe('syncRegistrySource: taimekaitse kasutusalad', () => {
  const P = `zz-ppp-${process.pid}-`;
  const use = (crop: string, extra = '') => `<Kasutusala><Kultuur><Kasutusala>${crop} (AVESA)</Kasutusala></Kultuur><Kahjustaja>Umbrohi</Kahjustaja><Kulunorm1>0.2</Kulunorm1><Kulunorm2>0.4</Kulunorm2><Uhik>l/ha</Uhik><KasutuskohaTyyp>Avamaa</KasutuskohaTyyp><TootlemiskordiKasvuperioodil>1</TootlemiskordiKasvuperioodil><TootlemisteIntervall>14</TootlemisteIntervall><Ooteaeg>35</Ooteaeg><Piirangud>x</Piirangud>${extra}</Kasutusala>`;
  const product = (regNo: string, uses: string[]) => `<Taimekaitsevahend><RegistreerimiseNumber>${regNo}</RegistreerimiseNumber><TaimekaitsevahendiNimi>${P}${regNo}</TaimekaitsevahendiNimi><TaimekaitsevahendiLiik>Herbitsiid</TaimekaitsevahendiLiik><TurulelaskmiseLoaLopptahtaeg>2030-01-31</TurulelaskmiseLoaLopptahtaeg><Kasutusalad>${uses.join('')}</Kasutusalad></Taimekaitsevahend>`;
  const xml = (...ps: string[]) => `<Taimekaitsevahendid>${ps.join('')}</Taimekaitsevahendid>`;
  const ids = [`${P}1`, `${P}2`];
  afterAll(async () => { await prisma.priaPlantProtectionProduct.deleteMany({ where: { regNo: { startsWith: P } } }); });

  it('kirjutab load ja kasutusalad, asendab need uuel laadimisel', async () => {
    await syncRegistrySource('PLANT_PROTECTION', xml(product(`${P}1`, [use('Kaer'), use('Oder')]), product(`${P}2`, [use('Nisu')])), { onlyIds: ids });
    const p1 = await prisma.priaPlantProtectionProduct.findUnique({ where: { regNo: `${P}1` }, include: { uses: true } });
    expect(p1!.authorizationEndsAt!.toISOString().slice(0, 10)).toBe('2030-01-31');
    expect(p1!.uses.map((u) => u.cropLabel).sort()).toEqual(['Kaer', 'Oder']);
    expect(p1!.uses[0]).toMatchObject({ doseMin: 0.2, doseMax: 0.4, unit: 'l/ha', place: 'Avamaa', maxApplications: 1, minIntervalDays: 14, phiDays: 35 });
    await syncRegistrySource('PLANT_PROTECTION', xml(product(`${P}1`, [use('Rukis')]), product(`${P}2`, [use('Nisu')])), { onlyIds: ids });
    const again = await prisma.priaPlantProtectionProduct.findUnique({ where: { regNo: `${P}1` }, include: { uses: true } });
    expect(again!.uses.map((u) => u.cropLabel)).toEqual(['Rukis']);
  });

  it('registrist kadunud toode: inactiveSince seatakse, kasutusalad kustuvad; tagasi tulles nullitakse', async () => {
    const now = new Date('2026-12-01T03:00:00Z');
    await syncRegistrySource('PLANT_PROTECTION', xml(product(`${P}2`, [use('Nisu')])), { onlyIds: ids, now });
    const gone = await prisma.priaPlantProtectionProduct.findUnique({ where: { regNo: `${P}1` }, include: { uses: true } });
    expect(gone).toMatchObject({ activeInRegister: false });
    expect(gone!.inactiveSince!.toISOString()).toBe(now.toISOString());
    expect(gone!.uses).toHaveLength(0);
    await syncRegistrySource('PLANT_PROTECTION', xml(product(`${P}1`, [use('Kaer')]), product(`${P}2`, [use('Nisu')])), { onlyIds: ids });
    const back = await prisma.priaPlantProtectionProduct.findUnique({ where: { regNo: `${P}1` }, include: { uses: true } });
    expect(back).toMatchObject({ activeInRegister: true, inactiveSince: null });
    expect(back!.uses).toHaveLength(1);
  });

  it('kaitse: allikas ilma ühegi kasutusalata ei muuda midagi', async () => {
    await expect(syncRegistrySource('PLANT_PROTECTION', xml(product(`${P}2`, [])), { onlyIds: ids })).rejects.toThrow(/kasutusala/);
    const p = await prisma.priaPlantProtectionProduct.findUnique({ where: { regNo: `${P}2` }, include: { uses: true } });
    expect(p!.uses).toHaveLength(1);
  });

  it('tundmatu väli loendatakse lugemata väljaks', async () => {
    let unread = -1;
    await syncRegistrySource('PLANT_PROTECTION', xml(product(`${P}1`, [use('Kaer', '<Toooode>5</Toooode>')]), product(`${P}2`, [use('Nisu')])), { onlyIds: ids, onUnread: (n) => { unread = n; } });
    expect(unread).toBe(1);
  });
});
```

```bash
SSH 'npx vitest run src/server/pria/registries.test.ts'
```
Oodatud: uued testid FAIL.

- [ ] **Step 5: `registries.ts` muudatused**

(a) Importide juurde: `import { parsePppUses } from './pppUses.ts';` ja konstandi `EMPTY_SOURCE` järele:

```ts
const NO_USES_SOURCE = 'Allikas ei sisaldanud ühtegi kasutusala — kirjeid ei muudetud';
```

(b) `syncRegistrySource` signatuur:

```ts
export async function syncRegistrySource(source: RegistrySource, xml: string, opts: { onlyIds?: (string | number)[]; now?: Date; onUnread?: (n: number) => void } = {}): Promise<number> {
```

(c) PLANT_PROTECTION haru (alates `const rows = parsePlantProtection(xml);` kuni funktsiooni lõpuni) asendatakse:

```ts
  const rows = parsePlantProtection(xml);
  if (!rows.length) throw new Error(EMPTY_SOURCE);
  const parsed = parsePppUses(xml);
  // kaitse: kui register tuleb ilma ühegi kasutusalata (formaat muutunud), ära kustuta vanu
  if (!parsed.products.some((p) => p.uses.length)) throw new Error(NO_USES_SOURCE);
  const extra = new Map(parsed.products.map((p) => [p.regNo, p]));
  const now = opts.now ?? new Date();
  for (let i = 0; i < rows.length; i += CHUNK) {
    const chunk = rows.slice(i, i + CHUNK);
    await prisma.$transaction(chunk.map((r) => {
      const authorizationEndsAt = extra.get(r.regNo)?.authorizationEndsAt ?? null;
      return prisma.priaPlantProtectionProduct.upsert({ where: { regNo: r.regNo },
        update: { ...r, authorizationEndsAt, activeInRegister: true, inactiveSince: null },
        create: { ...r, authorizationEndsAt } });
    }));
    const products = await prisma.priaPlantProtectionProduct.findMany({ where: { regNo: { in: chunk.map((r) => r.regNo) } }, select: { id: true, regNo: true } });
    const idByReg = new Map(products.map((p) => [p.regNo, p.id]));
    const data = chunk.flatMap((r) => (extra.get(r.regNo)?.uses ?? []).map((u) => ({ ...u, productId: idByReg.get(r.regNo)! })));
    await prisma.$transaction([
      prisma.priaPlantProtectionUse.deleteMany({ where: { productId: { in: products.map((p) => p.id) } } }),
      prisma.priaPlantProtectionUse.createMany({ data })
    ]);
  }
  const gone = await prisma.priaPlantProtectionProduct.findMany({
    where: { regNo: { notIn: rows.map((r) => r.regNo), ...(opts.onlyIds ? { in: opts.onlyIds as string[] } : {}) }, activeInRegister: true }, select: { id: true } });
  if (gone.length) await prisma.$transaction([
    prisma.priaPlantProtectionProduct.updateMany({ where: { id: { in: gone.map((g) => g.id) } }, data: { activeInRegister: false, inactiveSince: now } }),
    prisma.priaPlantProtectionUse.deleteMany({ where: { productId: { in: gone.map((g) => g.id) } } })
  ]);
  opts.onUnread?.(parsed.unreadFields);
  return rows.length;
}
```

(d) `runRegistryLoad` — asenda `try { … }` sisu `syncRegistrySource` kutse ja `upsert`:

```ts
        let unread = 0;
        const count = await syncRegistrySource(source, await deps.fetchText(REGISTRY_URLS[source]), { now, onUnread: (n) => { unread = n; } });
        if (unread > 0) console.warn(`pria registry ${source}: ${unread} lugemata välja (tundmatu või vigane sisu)`);
        await prisma.priaRegistrySync.upsert({ where: { source }, update: { lastAttemptAt: now, lastSuccessAt: now, rowCount: count, lastError: null, unreadFields: unread }, create: { source, lastAttemptAt: now, lastSuccessAt: now, rowCount: count, unreadFields: unread } });
```

(e) `registryStatus` objekti lisa `unreadFields: r.unreadFields`.

(f) `src/admin/platformApi.ts` tüübis `PriaAdminStatus.registries` elemendile `unreadFields: number;`. `src/admin/PriaAdminView.tsx` registrite tabelisse veerg „Lugemata välju“ (ainult `source === 'PLANT_PROTECTION'`, muidu „—“), numbriline, paremale joondatud:

```tsx
<TableHead numeric>Lugemata välju</TableHead>
…
<TableCell numeric>{r.source === 'PLANT_PROTECTION' ? r.unreadFields : '—'}</TableCell>
```
(Kasuta samu `Table*` komponente, mida vaade juba kasutab; lisa vastav `<TableHead>`/`<TableCell>` olemasoleva rea struktuuri sisse.)

- [ ] **Step 6: Kontroll ja commit**

```bash
SSH 'find src .gemini -name "._*" -delete; npx vitest run src/server/pria && npx tsc -b'
SSH 'git add src/server/pria scripts/mkfix-ppp.py src/admin src/server/platformApi.ts && git commit -m "feat(ppp): registri kasutusalad, load ja lugemata väljade loendur

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"'
```
Päris laadimine (üks kord, pärast deploy'd): `SSH 'npx tsx -e "import \"dotenv/config\"; import {runRegistryLoad} from \"./src/server/pria/registries.ts\"; await runRegistryLoad(undefined,{force:true}); process.exit(0)"'` — kontrolli, et `pria_plant_protection_uses` sisaldab ~6252 rida (`select count(*)`); käivita see alles Task 11-s koos releasega, sest enne pole serveri kood live.

---

### Task 3: Kultuuri vaste registri kultuuridega

**Files:**
- Create: `src/server/ppp/cropMatch.ts`, `src/server/ppp/cropMatch.test.ts`
- Modify: `src/types/crop.ts` (või kus `Crop` tüüp elab — `grep -rn "priaName" src/types`), `src/server/apiHandler.ts` (`cropPriaFields` ~272)

**Interfaces:**
- Produces: `matchCropLabels(crop: PppCropRef, registryLabels: string[]): { labels: string[]; manual: boolean }`, `normalizePppLabels(v: unknown): string[]`, `PPP_GROUP_LABELS`, `PPP_NAME_ALIASES`, `PppCropRef`.
- `Crop.pppCropLabels?: string[]` kliendi tüübis; kultuuri `POST /api/crops` salvestab selle.

Reegel: käsitsi valitud `pppCropLabels` võidavad. Muidu automaatne: kultuuri nimi / PRIA nimetus / nime esimene sõna sobib registri kultuuri nimega (tähesuuruseta, täpne või „algab sõnaga“), aliased (tritikale), ning kultuurigrupp → üldised registrisildid (Teravili/Teraviljad, talikultuuridel Taliteraviljad, suvikultuuridel Suviteraviljad; Rohumaad/Kõrrelised heintaimed; Kaunviljad; Kesad). Registris puudub silt „Teraviljad“ selles sõnastuses, seetõttu on tabel spetsiifilisem kui spec näide.

- [ ] **Step 1: Test** — `src/server/ppp/cropMatch.test.ts`:

```ts
import { describe, it, expect } from 'vitest';
import { matchCropLabels, normalizePppLabels, type PppCropRef } from './cropMatch';

const labels = ['Kaer', 'Suvinisu', 'Talinisu', 'Teravili', 'Taliteraviljad', 'Suviteraviljad', 'Rohumaad', 'Kõrrelised heintaimed', 'Tritikale', 'Taliraps', 'Suviraps', 'Hernes'];
const crop = (o: Partial<PppCropRef>): PppCropRef => ({ name: 'Kummel', priaName: null, group: 'OTHER', isWinterCrop: false, pppCropLabels: [], ...o });
const m = (o: Partial<PppCropRef>) => matchCropLabels(crop(o), labels);

describe('matchCropLabels', () => {
  it('nime järgi (tõstutundetu, tühikud normaliseeritud) ja rühma järgi', () => {
    expect(m({ name: 'Kaer', group: 'CEREAL' })).toEqual({ labels: ['Kaer', 'Teravili', 'Suviteraviljad'], manual: false });
    expect(m({ name: ' talinisu  ', group: 'OTHER' }).labels).toEqual(['Talinisu']);
  });
  it('esimene sõna ja PRIA nimi', () => {
    expect(m({ name: 'Suvinisu Ilmar' }).labels).toEqual(['Suvinisu']);
    expect(m({ name: 'Põlduba', priaName: 'Hernes' }).labels).toEqual(['Hernes']);
  });
  it('rühm: talivili ja rohumaa', () => {
    expect(m({ name: 'Rukis', group: 'CEREAL', isWinterCrop: true }).labels).toEqual(['Teravili', 'Taliteraviljad']);
    expect(m({ name: 'Karjamaa', group: 'FORAGE_GRASS' }).labels).toEqual(['Rohumaad', 'Kõrrelised heintaimed']);
  });
  it('tritikale nimelisele lisandub „Tritikale“', () => {
    expect(m({ name: 'Talitritikale', group: 'CEREAL', isWinterCrop: true }).labels).toEqual(['Tritikale', 'Teravili', 'Taliteraviljad']);
  });
  it('käsitsi valik võidab automaatse', () => {
    expect(m({ name: 'Kaer', group: 'CEREAL', pppCropLabels: ['Hernes'] })).toEqual({ labels: ['Hernes'], manual: true });
  });
  it('vaste puudub → tühi loend', () => {
    expect(m({ name: 'Kummel' })).toEqual({ labels: [], manual: false });
  });
});

describe('normalizePppLabels', () => {
  it('kärbib, eemaldab kordused ja tühjad', () => {
    expect(normalizePppLabels([' Kaer ', 'Kaer', '', 5, 'Hernes'])).toEqual(['Kaer', 'Hernes']);
    expect(normalizePppLabels(undefined)).toEqual([]);
  });
});
```

```bash
SSH 'npx vitest run src/server/ppp/cropMatch.test.ts'
```
Oodatud: FAIL (moodul puudub).

- [ ] **Step 2: Implementatsioon** — `src/server/ppp/cropMatch.ts`:

```ts
// src/server/ppp/cropMatch.ts — kultuuri vaste taimekaitseregistri kultuuridega (kasutusala cropLabel).
// Käsitsi valik (Crop.pppCropLabels) võidab; muidu nime / PRIA nime / esimese sõna järgi ja kultuurirühma tabeli järgi.
import { nameKey } from '../../services/pria.ts';

export interface PppCropRef {
  name: string;
  priaName: string | null;
  group: string | null;        // Prisma CropGroup
  isWinterCrop: boolean;
  pppCropLabels: string[];
}

/** Kultuurirühm → registri üldkultuurid (kõik / talikultuur / suvikultuur). Täienda, kui päris andmetes jääb vaste puudu. */
export const PPP_GROUP_LABELS: Record<string, { all: string[]; winter?: string[]; summer?: string[] }> = {
  CEREAL: { all: ['Teravili', 'Teraviljad'], winter: ['Taliteraviljad'], summer: ['Suviteraviljad'] },
  FORAGE_GRASS: { all: ['Rohumaad', 'Kõrrelised heintaimed'] },
  LEGUME: { all: ['Kaunviljad'] },
  FALLOW: { all: ['Kesad'] }
};

/** Nime järgi lisanduvad registri kultuurid (nt tritikale kõigi vormide jaoks). */
export const PPP_NAME_ALIASES: { test: RegExp; labels: string[] }[] = [
  { test: /tritikale/i, labels: ['Tritikale'] }
];

export function matchCropLabels(crop: PppCropRef, registryLabels: readonly string[]): { labels: string[]; manual: boolean } {
  if (crop.pppCropLabels.length) return { labels: [...crop.pppCropLabels], manual: true };
  const byKey = new Map<string, string>();
  for (const l of registryLabels) if (!byKey.has(nameKey(l))) byKey.set(nameKey(l), l);
  const out: string[] = [];
  const add = (k: string) => { const l = byKey.get(nameKey(k)); if (l && !out.includes(l)) out.push(l); };
  for (const s of [crop.name, crop.priaName]) {
    if (!s?.trim()) continue;
    add(s);
    add(s.trim().split(/\s+/)[0]);
  }
  for (const a of PPP_NAME_ALIASES) if (a.test.test(crop.name)) a.labels.forEach(add);
  const g = PPP_GROUP_LABELS[crop.group ?? ''];
  if (g) {
    g.all.forEach(add);
    (crop.isWinterCrop ? g.winter : g.summer)?.forEach(add);
  }
  return { labels: out, manual: false };
}

/** Kultuuri vormi sisend → puhas loend (kordused ja tühjad välja, kuni 50). */
export function normalizePppLabels(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  return [...new Set(v.filter((x): x is string => typeof x === 'string').map((x) => x.trim()).filter((x) => x && x.length <= 120))].slice(0, 50);
}
```

```bash
SSH 'npx vitest run src/server/ppp/cropMatch.test.ts'
```
Oodatud: PASS.

- [ ] **Step 3: Kultuuri salvestus**

`src/server/apiHandler.ts`: impordi `import { normalizePppLabels } from './ppp/cropMatch.ts';` ja laienda `cropPriaFields(crop)` tagastust (spread mõlemas, `update` ja `create`, on juba olemas):

```ts
  ...('pppCropLabels' in crop ? { pppCropLabels: normalizePppLabels(crop.pppCropLabels) } : {})
```
(Kui `cropPriaFields` tagastab objekti literaali, lisa rida selle lõppu; kui see on `return { … }`, samamoodi.) Kliendi `Crop` tüübile: `pppCropLabels?: string[];`.

Test `src/server/ppp/cropMatch.test.ts`-i lõppu (normaliseerija käitumine on juba kaetud). Käsitsi kontroll puudub; kontrolli tsc-ga.

- [ ] **Step 4: Kontroll ja commit**

```bash
SSH 'find src .gemini -name "._*" -delete; npx vitest run src/server/ppp/cropMatch.test.ts && npx tsc -b'
SSH 'git add src/server/ppp/cropMatch.ts src/server/ppp/cropMatch.test.ts src/server/apiHandler.ts src/types && git commit -m "feat(ppp): kultuuri vaste registri kultuuridega ja käsitsi valik

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"'
```

---

### Task 4: Kontrollimootor (puhas loogika)

**Files:**
- Create: `src/server/ppp/checkEngine.ts`, `src/server/ppp/checkEngine.test.ts`

**Interfaces:**
- Consumes: `PppCheckResult`, `PppMessage`, `PppCode` (Task 1); `convertQty` (`src/services/units.ts`); `matchCropLabels` (Task 3).
- Produces: `checkPlantProtection(self: PppCheckSelf, ctx: PppCheckContext): PppCheckResult`; tüübid `PppUse`, `PppProduct`, `PppHistoryItem`, `PppCheckSelf`, `PppCheckContext`.

Reeglid (spec ja lahendatud ebaselgused):
1. **Luba:** toode registrist väljas (`activeInRegister=false`) → punane `LICENSE_INACTIVE` (kui `inactiveSince` puudub või `inactiveSince <= kande kuupäev`; kui kande kuupäev on enne väljajäämist, siis ei ole viga); `authorizationEndsAt < kuupäev` → punane `LICENSE_EXPIRED`; luba lõpeb ≤ 60 päeva → kollane `LICENSE_ENDING`. Kuupäeva puudumisel (plaan) kasutatakse `today`.
2. **Kultuur:** kasutusalad `place='Avamaa'`; ühtegi vastavat rida kultuurile → punane `CROP_NOT_ALLOWED`; kultuur siduma ei õnnestu → kollane `CROP_UNLINKED` (üks kord).
3. **Kulunorm:** kõrgeim rida (leebeim) — viga ainult kui kõik teisendatavad read on ületatud; ühikud `l/ha`↔`ml/ha`, `kg/ha`↔`g/ha`; võrreldamatu ühik → kollane `UNIT_INCOMPARABLE`; alla miinimumi → kollane `DOSE_BELOW_MIN`.
4. **Kordade arv ja vahe:** ajalugu (sama toode, sama hooaeg) järjestatakse `(date, key)`; kordi üle maksimumi → punane `APPLICATIONS_EXCEEDED`; vahe eelmisest lühem kui `minIntervalDays` → punane `INTERVAL_TOO_SHORT`. Mõõdetakse eelmise töö viimasest päevast (`dateTo ?? date`) praeguse alguseni. Plaanireal loevad plaanid ainult siis, kui töö kandeid pole.
5. **Ooteaeg:** koristus ≥ viimane pritsimispäev ja < viimane päev + `phiDays` → punane `PHI_VIOLATED` (tehtud koristus) või kollane `PHI_HARVEST_PLANNED` (planeeritud); võrdsus ooteaja lõpuga on korras.
6. **Puhver ja tolmeldajad:** kui põllul on pinnaveekogu piirang (`waterBuffer`) → kollane `WATER_BUFFER` (puhver m, kui kõigil ridadel on); tolmeldajaid ohustavad tooted, kus kõik ridad nõuavad 22:00–05:00 → punane `POLLINATOR_TIME` kui kellaaeg väljaspool, kollane `POLLINATOR_TIME_MISSING` kui kellaaeg puudub. Plaani režiimis neid kontrolle ei tehta.
7. **Registri värskus:** `registryAsOf` puudub või > 14 päeva vana → kollane `REGISTRY_STALE`.

- [ ] **Step 1: Testid** — `src/server/ppp/checkEngine.test.ts`:

```ts
import { describe, it, expect } from 'vitest';
import { checkPlantProtection, type PppCheckContext, type PppCheckSelf, type PppProduct, type PppUse } from './checkEngine';
import type { PppCheckResult } from '../../types/ppp';

const use = (o: Partial<PppUse> = {}): PppUse => ({
  cropLabel: 'Kaer', eppoCode: 'AVESA', doseMin: 0.2, doseMax: 0.4, unit: 'l/ha', place: 'Avamaa',
  maxApplications: 2, minIntervalDays: 14, phiDays: 35, waterBufferM: null, pollinatorNightOnly: false, ...o
});
const product = (o: Partial<PppProduct> = {}): PppProduct => ({
  id: 'p1', regNo: '383', name: 'Comet Pro', activeInRegister: true, inactiveSince: null, authorizationEndsAt: '2027-09-15', uses: [use()], ...o
});
const ctx = (o: Partial<PppCheckContext> = {}): PppCheckContext => ({
  cropName: 'Kaer', cropLabels: ['Kaer'], history: [], harvest: { doneFrom: null, plannedFrom: null }, waterBuffer: null,
  registryAsOf: '2026-12-14T04:10:00.000Z', today: '2026-12-15', ...o
});
const self = (o: Partial<PppCheckSelf> = {}): PppCheckSelf => ({
  mode: 'entry', key: '~', date: '2026-06-10', dateTo: null, startTime: '09:00', endTime: '10:00',
  lines: [{ product: product(), ratePerHa: 0.3, unit: 'l' }], ...o
});
const codes = (r: PppCheckResult) => r.messages.map((m) => `${m.severity}:${m.code}`);
const withLine = (p: PppProduct, ratePerHa: number | null, unit = 'l') => ({ lines: [{ product: p, ratePerHa, unit }] });
const hist = (key: string, date: string, dateTo: string | null = null, regNos = ['383']) => ({ key, date, dateTo, regNos });

describe('puhas kontroll', () => {
  it('kõik korras: teateid pole', () => {
    const r = checkPlantProtection(self(), ctx());
    expect(r.messages).toEqual([]);
    expect(r.checkedProducts).toBe(1);
  });
  it('ilma materjaliridadeta pole midagi kontrollida', () => {
    expect(checkPlantProtection(self({ lines: [] }), ctx({ registryAsOf: null }))).toMatchObject({ messages: [], checkedProducts: 0 });
  });
});

describe('luba', () => {
  it('registrist väljas: punane alates inactiveSince kuupäevast, vanem kanne mitte', () => {
    const p = product({ activeInRegister: false, inactiveSince: '2026-03-01' });
    expect(codes(checkPlantProtection(self(withLine(p, 0.3)), ctx()))).toEqual(['error:LICENSE_INACTIVE']);
    expect(codes(checkPlantProtection(self({ date: '2026-02-28', ...withLine(p, 0.3) }), ctx()))).toEqual([]);
  });
  it('registrist väljas ilma kuupäevata: alati punane', () => {
    const p = product({ activeInRegister: false, inactiveSince: null });
    expect(codes(checkPlantProtection(self({ date: '2020-01-01', ...withLine(p, 0.3) }), ctx()))).toContain('error:LICENSE_INACTIVE');
  });
  it('aegunud müügiluba: punane järgmisest päevast, lõpupäev ise on korras', () => {
    const p = product({ authorizationEndsAt: '2026-06-09' });
    expect(codes(checkPlantProtection(self(withLine(p, 0.3)), ctx()))).toEqual(['error:LICENSE_EXPIRED']);
    expect(codes(checkPlantProtection(self({ date: '2026-06-09', ...withLine(p, 0.3) }), ctx()))).toEqual(['warning:LICENSE_ENDING']);
  });
  it('loa lõpp ≤ 60 päeva: kollane; 61 päeva: teadet pole', () => {
    expect(codes(checkPlantProtection(self(withLine(product({ authorizationEndsAt: '2026-08-09' }), 0.3)), ctx()))).toEqual(['warning:LICENSE_ENDING']);
    expect(codes(checkPlantProtection(self(withLine(product({ authorizationEndsAt: '2026-08-10' }), 0.3)), ctx()))).toEqual([]);
  });
});

describe('kultuur', () => {
  it('kultuuril pole avamaa kasutusala: punane põhjendusega ja muid kultuurist sõltuvaid kontrolle ei tehta', () => {
    const r = checkPlantProtection(self(withLine(product({ uses: [use({ cropLabel: 'Hernes' })] }), 5)), ctx());
    expect(codes(r)).toEqual(['error:CROP_NOT_ALLOWED']);
    expect(r.messages[0].basis).toContain('Hernes');
  });
  it('kasvuhoone rida ei lähe arvesse', () => {
    expect(codes(checkPlantProtection(self(withLine(product({ uses: [use({ place: 'Kasvuhoone' })] }), 0.3)), ctx()))).toEqual(['error:CROP_NOT_ALLOWED']);
  });
  it('kultuur pole registriga seotud: üks kollane teade, luba kontrollitakse ikka', () => {
    const two = { lines: [{ product: product(), ratePerHa: 5, unit: 'l' }, { product: product({ id: 'p2', regNo: '9', authorizationEndsAt: '2026-01-01' }), ratePerHa: 5, unit: 'l' }] };
    const r = checkPlantProtection(self(two), ctx({ cropLabels: [] }));
    expect(codes(r)).toEqual(['error:LICENSE_EXPIRED', 'warning:CROP_UNLINKED']);
    expect(r.messages[1].productId).toBeNull();
  });
  it('hooajal kultuuri pole: kollane', () => {
    expect(codes(checkPlantProtection(self(), ctx({ cropName: null, cropLabels: null })))).toEqual(['warning:CROP_UNLINKED']);
  });
  it('kasutusalad puuduvad (toode registrist kadunud): kultuuri ei kontrollita', () => {
    const p = product({ activeInRegister: false, inactiveSince: '2026-01-01', uses: [] });
    expect(codes(checkPlantProtection(self(withLine(p, 0.3)), ctx()))).toEqual(['error:LICENSE_INACTIVE']);
  });
});

describe('kulunorm', () => {
  const run = (rate: number | null, unit: string, u: Partial<PppUse> = {}) => checkPlantProtection(self(withLine(product({ uses: [use(u)] }), rate, unit)), ctx());
  it('norm = max on korras, üle max punane põhjendusega', () => {
    expect(codes(run(0.4, 'l'))).toEqual([]);
    const r = run(0.41, 'l');
    expect(codes(r)).toEqual(['error:DOSE_ABOVE_MAX']);
    expect(r.messages[0].basis).toBe('Registri järgi Kaer: 0,2–0,4 l/ha');
  });
  it('alla min on kollane', () => expect(codes(run(0.1, 'l'))).toEqual(['warning:DOSE_BELOW_MIN']));
  it('ml ↔ l ja g ↔ kg teisendatakse', () => {
    expect(codes(run(300, 'ml'))).toEqual([]);
    expect(codes(run(500, 'ml'))).toEqual(['error:DOSE_ABOVE_MAX']);
    expect(codes(run(2400, 'g', { unit: 'kg/ha', doseMin: null, doseMax: 2.4 }))).toEqual([]);
    expect(codes(run(2500, 'g', { unit: 'kg/ha', doseMin: null, doseMax: 2.4 }))).toEqual(['error:DOSE_ABOVE_MAX']);
    expect(codes(run(0.3, 'l', { unit: 'ml/ha', doseMin: 100, doseMax: 400 }))).toEqual([]);
  });
  it('teisendamatu ühik (l vs kg/ha) on kollane', () => expect(codes(run(0.3, 'l', { unit: 'kg/ha' }))).toEqual(['warning:UNIT_INCOMPARABLE']));
  it('registri ühik pole /ha (l/t) → normi ei kontrollita; kogus puudub → samuti mitte', () => {
    expect(codes(run(50, 'l', { unit: 'l/t' }))).toEqual([]);
    expect(codes(run(null, 'l'))).toEqual([]);
  });
  it('mitu rida samale kultuurile: leebeim (suurim max)', () => {
    const p = product({ uses: [use({ doseMax: 0.4 }), use({ doseMax: 0.6 })] });
    expect(codes(checkPlantProtection(self(withLine(p, 0.5)), ctx()))).toEqual([]);
    const r = checkPlantProtection(self(withLine(p, 0.7)), ctx());
    expect(codes(r)).toEqual(['error:DOSE_ABOVE_MAX']);
    expect(r.messages[0].basis).toBe('Registri järgi Kaer: 0,2–0,6 l/ha');
  });
});

describe('töötluskorrad ja vahe', () => {
  it('järjekorranumber üle piiri → punane ainult sellel kandel', () => {
    const two = [hist('e:1', '2026-04-01'), hist('e:2', '2026-05-01')];
    expect(codes(checkPlantProtection(self(), ctx({ history: two })))).toEqual(['error:APPLICATIONS_EXCEEDED']);
    expect(codes(checkPlantProtection(self(), ctx({ history: [two[0]] })))).toEqual([]);
  });
  it('hilisemad kanded ja teise toote kanded ei lähe arvesse; sama päeva kanded järjestab võti', () => {
    const h = [hist('e:1', '2026-07-01'), hist('e:2', '2026-04-01', null, ['999']), hist('e:3', '2026-05-01')];
    expect(codes(checkPlantProtection(self(), ctx({ history: h })))).toEqual([]);
    const free = product({ uses: [use({ minIntervalDays: null })] });
    const sameDay = [hist('e:1', '2026-06-10'), hist('e:2', '2026-06-10')];
    expect(codes(checkPlantProtection(self({ key: 'e:3', ...withLine(free, 0.3) }), ctx({ history: sameDay })))).toEqual(['error:APPLICATIONS_EXCEEDED']);
    expect(codes(checkPlantProtection(self({ key: 'e:0', ...withLine(free, 0.3) }), ctx({ history: sameDay })))).toEqual([]);
  });
  it('vahe < minIntervalDays → punane; piisav vahe → korras', () => {
    expect(codes(checkPlantProtection(self(), ctx({ history: [hist('e:1', '2026-06-01')] })))).toEqual(['error:INTERVAL_TOO_SHORT']);
    expect(codes(checkPlantProtection(self(), ctx({ history: [hist('e:1', '2026-05-27')] })))).toEqual([]);
  });
  it('mitmepäevane eelmine kanne: vahe tema viimasest päevast; kattuv kanne on liiga lühike', () => {
    expect(codes(checkPlantProtection(self(), ctx({ history: [hist('e:1', '2026-05-20', '2026-06-05')] })))).toEqual(['error:INTERVAL_TOO_SHORT']);
    expect(codes(checkPlantProtection(self(), ctx({ history: [hist('e:1', '2026-06-08', '2026-06-12')] })))).toEqual(['error:INTERVAL_TOO_SHORT']);
  });
  it('piirangut pole (tühi väli) → ei kontrollita', () => {
    const p = product({ uses: [use({ maxApplications: null, minIntervalDays: null })] });
    expect(codes(checkPlantProtection(self(withLine(p, 0.3)), ctx({ history: [hist('e:1', '2026-06-09'), hist('e:2', '2026-06-09')] })))).toEqual([]);
  });
});

describe('ooteaeg', () => {
  const h = (o: Partial<PppCheckContext['harvest']>): Partial<PppCheckContext> => ({ harvest: { doneFrom: null, plannedFrom: null, ...o } });
  it('koristus enne kuupäev + ooteaeg → punane; täpselt ooteaja lõpus → korras', () => {
    expect(codes(checkPlantProtection(self(), ctx(h({ doneFrom: '2026-07-14' }))))).toEqual(['error:PHI_VIOLATED']);
    expect(codes(checkPlantProtection(self(), ctx(h({ doneFrom: '2026-07-15' }))))).toEqual([]);
  });
  it('mitmepäevane kanne: ooteaeg viimasest päevast', () => {
    expect(codes(checkPlantProtection(self({ dateTo: '2026-06-12' }), ctx(h({ doneFrom: '2026-07-15' }))))).toEqual(['error:PHI_VIOLATED']);
  });
  it('koristust pole, aga planeeritud ooteajal → kollane; kumbagi pole → teadet pole', () => {
    expect(codes(checkPlantProtection(self(), ctx(h({ plannedFrom: '2026-07-01' }))))).toEqual(['warning:PHI_HARVEST_PLANNED']);
    expect(codes(checkPlantProtection(self(), ctx(h({}))))).toEqual([]);
  });
  it('tehtud koristus läheb planeeritust ette; koristus enne pritsimist (kõrrepõld) ei loe', () => {
    expect(codes(checkPlantProtection(self(), ctx(h({ doneFrom: '2026-09-01', plannedFrom: '2026-07-01' }))))).toEqual([]);
    expect(codes(checkPlantProtection(self(), ctx(h({ doneFrom: '2026-06-01' }))))).toEqual([]);
  });
  it('ooteaeg puudub (null) → piirangut pole', () => {
    const p = product({ uses: [use({ phiDays: null })] });
    expect(codes(checkPlantProtection(self(withLine(p, 0.3)), ctx(h({ doneFrom: '2026-06-11' }))))).toEqual([]);
  });
});

describe('puhver ja kellaaeg', () => {
  const buf = product({ uses: [use({ waterBufferM: 10 })] });
  it('veekaitsevöönd või kraav ja registri puhver → kollane teade nimedega', () => {
    const r = checkPlantProtection(self(withLine(buf, 0.3)), ctx({ waterBuffer: { names: ['Vooru oja', 'kraav'] } }));
    expect(codes(r)).toEqual(['warning:WATER_BUFFER']);
    expect(r.messages[0].message).toBe('Jäta 10 m pritsimata puhver (Vooru oja / kraav)');
  });
  it('hooaeg arvutamata või puhvrit pole → teadet pole; plaanil puhvrit ei kontrollita', () => {
    expect(codes(checkPlantProtection(self(withLine(buf, 0.3)), ctx({ waterBuffer: null })))).toEqual([]);
    expect(codes(checkPlantProtection(self({ mode: 'plan', ...withLine(buf, 0.3) }), ctx({ waterBuffer: { names: ['kraav'] } })))).toEqual([]);
  });
  const night = product({ uses: [use({ pollinatorNightOnly: true })] });
  const at = (start: string | null, end: string | null, mode: 'entry' | 'plan' = 'entry') =>
    codes(checkPlantProtection(self({ mode, startTime: start, endTime: end, ...withLine(night, 0.3) }), ctx()));
  it('rangelt 05:00 ja 22:00 vahel on punane; 22:00 ja 05:00 on lubatud', () => {
    expect(at('14:00', '15:00')).toEqual(['error:POLLINATOR_TIME']);
    expect(at('22:00', '23:30')).toEqual([]);
    expect(at('23:00', '05:00')).toEqual([]);
    expect(at('23:00', '05:01')).toEqual(['error:POLLINATOR_TIME']);
    expect(at('21:59', '23:00')).toEqual(['error:POLLINATOR_TIME']);
    expect(at('22:00', '24:00')).toEqual([]);
  });
  it('kellaaeg puudub → kollane; üks aeg olemas ja korras → korras; plaanil ei kontrollita', () => {
    expect(at(null, null)).toEqual(['warning:POLLINATOR_TIME_MISSING']);
    expect(at('23:00', null)).toEqual([]);
    expect(at('14:00', '15:00', 'plan')).toEqual([]);
  });
  it('mitu rida: leebeim (üks rida ilma piiranguta → kontrolli pole)', () => {
    const mixed = product({ uses: [use({ pollinatorNightOnly: true }), use({ pollinatorNightOnly: false })] });
    expect(codes(checkPlantProtection(self({ startTime: '14:00', ...withLine(mixed, 0.3) }), ctx()))).toEqual([]);
  });
});

describe('plaan, register ja järjestus', () => {
  it('plaan ilma kuupäevata: ainult kultuur ja norm', () => {
    const p = product({ authorizationEndsAt: '2020-01-01' });
    expect(codes(checkPlantProtection(self({ mode: 'plan', date: null, ...withLine(p, 0.5) }), ctx()))).toEqual(['error:DOSE_ABOVE_MAX']);
  });
  it('plaani kuupäev + teised plaanid loevad kordade hulka', () => {
    const h = [hist('w:1', '2026-04-01'), hist('e:2', '2026-05-01')];
    expect(codes(checkPlantProtection(self({ mode: 'plan', key: 'w:9' }), ctx({ history: h })))).toEqual(['error:APPLICATIONS_EXCEEDED']);
  });
  it('register vanem kui 14 päeva või laadimata → kollane', () => {
    expect(codes(checkPlantProtection(self(), ctx({ registryAsOf: '2026-11-30T04:00:00.000Z' })))).toEqual(['warning:REGISTRY_STALE']);
    expect(codes(checkPlantProtection(self(), ctx({ registryAsOf: '2026-12-01T04:00:00.000Z' })))).toEqual([]);
    expect(codes(checkPlantProtection(self(), ctx({ registryAsOf: null })))).toEqual(['warning:REGISTRY_STALE']);
  });
  it('punased enne kollaseid', () => {
    const p = product({ uses: [use({ waterBufferM: 10 })], authorizationEndsAt: '2026-06-20' });
    const r = checkPlantProtection(self(withLine(p, 0.5)), ctx({ waterBuffer: { names: ['kraav'] } }));
    expect(codes(r)).toEqual(['error:DOSE_ABOVE_MAX', 'warning:LICENSE_ENDING', 'warning:WATER_BUFFER']);
  });
});
```

```bash
SSH 'npx vitest run src/server/ppp/checkEngine.test.ts'
```
Oodatud: FAIL (moodul puudub).

- [ ] **Step 2: Mootor** — `src/server/ppp/checkEngine.ts`:

```ts
// src/server/ppp/checkEngine.ts — taimekaitsevahendi kontroll: puhas funktsioon (andmebaasi ei puuduta).
// Hoiatab, ei keela. Reeglid: docs/superpowers/specs/2026-12-15-taimekaitse-kontroll-design.md
import { convertQty } from '../../services/units.ts';
import { baseUnit, nameKey } from '../../services/pria.ts';
import type { PppCheckResult, PppCode, PppMessage, PppSeverity } from '../../types/ppp.ts';

export interface PppUse {
  cropLabel: string; eppoCode: string | null;
  doseMin: number | null; doseMax: number | null; unit: string; place: string;
  maxApplications: number | null; minIntervalDays: number | null; phiDays: number | null;
  waterBufferM: number | null; pollinatorNightOnly: boolean;
}
export interface PppProduct {
  id: string; regNo: string; name: string;
  activeInRegister: boolean;
  inactiveSince: string | null;       // YYYY-MM-DD: millal register toote välja jättis
  authorizationEndsAt: string | null; // YYYY-MM-DD: müügiloa lõpptähtaeg
  uses: PppUse[];
}
/** Sama hooaja ja põllu teine taimekaitsekanne või kandeta plaan (kordade ja vahe loenduseks). */
export interface PppHistoryItem { key: string; date: string; dateTo: string | null; regNos: string[] }
export interface PppCheckSelf {
  mode: 'entry' | 'plan';
  key: string;                        // järjestuse viigilahendus: 'e:<id>', 'w:<id>', uuel '~'
  date: string | null;                // kande kuupäev / plaani algus (YYYY-MM-DD); null = kuupäevast sõltuvaid reegleid ei kontrollita
  dateTo: string | null;
  startTime: string | null;           // HH:MM
  endTime: string | null;
  lines: { product: PppProduct; ratePerHa: number | null; unit: string }[];
}
export interface PppCheckContext {
  cropName: string | null;
  cropLabels: string[] | null;        // null = hooajal kultuuri pole; [] = kultuur pole registriga seotud
  history: PppHistoryItem[];          // ilma kontrollitava endata
  harvest: { doneFrom: string | null; plannedFrom: string | null };
  waterBuffer: { names: string[] } | null; // null = puhvriandmeid pole (hooaeg arvutamata või veekaitset pole)
  registryAsOf: string | null;        // ISO
  today: string;                      // YYYY-MM-DD Tallinna ajas
}

const EPS = 1e-6;
const DAY = 86_400_000;
const LICENSE_WARN_DAYS = 60;
const STALE_DAYS = 14;
const dayNo = (iso: string) => Math.round(Date.parse(`${iso.slice(0, 10)}T00:00:00Z`) / DAY);
const addDays = (iso: string, n: number) => new Date((dayNo(iso) + n) * DAY).toISOString().slice(0, 10);
const fmtDate = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`;
const fmtN = (n: number) => String(Math.round(n * 1000) / 1000).replace('.', ',');
const toMin = (t: string) => { const [h, m] = t.split(':').map(Number); return h * 60 + (m || 0); };
const isPerHa = (u: string) => /\/\s*ha$/i.test(u.trim());
const perHaBase = (u: string) => u.trim().replace(/\s*\/\s*ha$/i, '');
const doseBasis = (r: PppUse) => {
  const { doseMin: lo, doseMax: hi } = r;
  const range = lo != null && hi != null && lo !== hi ? `${fmtN(lo)}–${fmtN(hi)}` : fmtN((hi ?? lo)!);
  return `Registri järgi ${r.cropLabel}: ${range} ${r.unit}`;
};

export function checkPlantProtection(self: PppCheckSelf, ctx: PppCheckContext): PppCheckResult {
  const out: PppMessage[] = [];
  const add = (severity: PppSeverity, code: PppCode, product: PppProduct | null, message: string, basis: string | null = null) =>
    out.push({ severity, code, productId: product?.id ?? null, productName: product?.name ?? null, message, basis });
  const { date } = self;
  const labelSet = ctx.cropLabels && ctx.cropLabels.length ? new Set(ctx.cropLabels.map(nameKey)) : null;
  const isBefore = (h: PppHistoryItem) => !!date && (h.date < date || (h.date === date && h.key < self.key));
  let unlinkedReported = false;

  for (const { product, ratePerHa, unit } of self.lines) {
    // Luba
    if (date) {
      const inactive = !product.activeInRegister && (!product.inactiveSince || date >= product.inactiveSince);
      if (inactive) {
        add("error", "LICENSE_INACTIVE", product, `„${product.name}“ pole taimekaitsevahendite registris`,
          product.inactiveSince ? `Registrist väljas alates ${fmtDate(product.inactiveSince)}` : "Registrist väljas");
      } else if (product.authorizationEndsAt) {
        const end = product.authorizationEndsAt;
        if (date > end) add("error", "LICENSE_EXPIRED", product, `„${product.name}“ müügiluba oli ${fmtDate(date)} lõppenud`, `Müügiloa lõpptähtaeg ${fmtDate(end)}`);
        else if (dayNo(end) - dayNo(date) <= LICENSE_WARN_DAYS) add("warning", "LICENSE_ENDING", product, `„${product.name}“ müügiluba lõpeb ${fmtDate(end)}`, `${dayNo(end) - dayNo(date)} päeva pärast ${fmtDate(date)}`);
      }
    }

    // Kultuur
    const open = product.uses.filter((u) => u.place === 'Avamaa');
    const rows = labelSet ? open.filter((u) => labelSet.has(nameKey(u.cropLabel))) : [];
    let cropKnown = false;
    if (!labelSet) {
      if (!unlinkedReported) {
        unlinkedReported = true;
        add('warning', 'CROP_UNLINKED', null,
          ctx.cropName ? `Kultuur „${ctx.cropName}“ pole taimekaitseregistriga seotud — kultuuri nõudeid ei kontrollita` : "Põllu kultuur on valimata — kultuuri nõudeid ei kontrollita",
          ctx.cropName ? 'Seo kultuur registriga kultuuri vormil (Taimekaitseregistri kultuurid)' : null);
      }
    } else if (product.uses.length > 0 && rows.length === 0) {
      const labels = [...new Set(open.map((u) => u.cropLabel))];
      add("error", "CROP_NOT_ALLOWED", product, `„${product.name}“ pole registri järgi avamaal kultuurile „${ctx.cropName}“ lubatud`,
        labels.length ? `Registri järgi avamaal: ${labels.slice(0, 6).join(", ")}${labels.length > 6 ? ` ja veel ${labels.length - 6}` : ""}` : "Registris on ainult kasvuhoone- või siseruumide kasutus");
    } else cropKnown = rows.length > 0;
    const ruleRows = rows.length ? rows : open; // kultuurist sõltumatud piirangud (puhver, kellaaeg)

    if (cropKnown) {
      // Kulunorm (kogus ha kohta registri ühikusse)
      const perHa = rows.filter((r) => isPerHa(r.unit) && (r.doseMax != null || r.doseMin != null));
      if (perHa.length && ratePerHa != null) {
        const conv = perHa.map((r) => ({ r, rate: convertQty(ratePerHa, baseUnit(unit), perHaBase(r.unit)) })).filter((x): x is { r: PppUse; rate: number } => x.rate !== null);
        if (!conv.length) {
          add("warning", "UNIT_INCOMPARABLE", product, `Ühikut „${baseUnit(unit)}“ ei saa registri normiga (${perHa[0].unit}) võrrelda`, doseBasis(perHa[0]));
        } else if (conv.every((x) => x.r.doseMax != null && x.rate > x.r.doseMax + EPS)) {
          const ref = conv.reduce((a, b) => (b.r.doseMax! > a.r.doseMax! ? b : a));
          add("error", "DOSE_ABOVE_MAX", product, `Kogus ${fmtN(ref.rate)} ${ref.r.unit} ületab registri lubatud normi`, doseBasis(ref.r));
        } else if (conv.every((x) => x.r.doseMin != null && x.rate < x.r.doseMin - EPS)) {
          const ref = conv.reduce((a, b) => (b.r.doseMin! < a.r.doseMin! ? b : a));
          add("warning", "DOSE_BELOW_MIN", product, `Kogus ${fmtN(ref.rate)} ${ref.r.unit} on registri normist väiksem`, doseBasis(ref.r));
        }
      }
      if (date) {
        // Töötluskorrad ja vahe (leebeim rida: null = piirangut pole)
        const maxApp = rows.some((r) => r.maxApplications == null) ? null : Math.max(...rows.map((r) => r.maxApplications!));
        const sameBefore = ctx.history.filter((h) => h.regNos.includes(product.regNo) && isBefore(h));
        const nth = sameBefore.length + 1;
        if (maxApp != null && nth > maxApp) {
          add("error", "APPLICATIONS_EXCEEDED", product, `${nth}. töötlus sellel hooajal samal põllul, lubatud kuni ${maxApp}`, `Registri järgi kuni ${maxApp} töötlust kasvuperioodil (${rows[0].cropLabel})`);
        }
        const minGap = rows.some((r) => r.minIntervalDays == null) ? null : Math.min(...rows.map((r) => r.minIntervalDays!));
        const prevEnd = sameBefore.map((h) => h.dateTo ?? h.date).sort().at(-1);
        if (minGap && prevEnd) {
          const gap = dayNo(date) - dayNo(prevEnd);
          if (gap < minGap) add("error", "INTERVAL_TOO_SHORT", product, `Eelmine töötlus ${fmtDate(prevEnd)}: vahe ${gap} päeva, registri järgi vähemalt ${minGap}`, `Registri järgi töötluste vahe vähemalt ${minGap} päeva`);
        }
        // Ooteaeg (leebeim = lühim; puudub = piirangut pole)
        const phi = rows.some((r) => r.phiDays == null) ? null : Math.min(...rows.map((r) => r.phiDays!));
        if (phi) {
          const last = self.dateTo ?? date;
          const safeFrom = addDays(last, phi);
          const { doneFrom, plannedFrom } = ctx.harvest;
          const basis = `Ooteaeg ${phi} päeva pärast viimast töötlust ${fmtDate(last)}`;
          if (doneFrom) {
            if (doneFrom >= last && doneFrom < safeFrom) add("error", "PHI_VIOLATED", product, `Koristus ${fmtDate(doneFrom)} on enne ooteaja lõppu (${fmtDate(safeFrom)})`, basis);
          } else if (plannedFrom && plannedFrom >= last && plannedFrom < safeFrom) {
            add("warning", "PHI_HARVEST_PLANNED", product, `Planeeritud koristus ${fmtDate(plannedFrom)} on enne ooteaja lõppu (${fmtDate(safeFrom)})`, basis);
          }
        }
      }
    }

    if (self.mode === 'entry') {
      // Puhvervöönd pinnaveekogust (ainult hoiatus, hooaja piirangute arvutusest)
      if (ctx.waterBuffer && ruleRows.length && ruleRows.every((r) => r.waterBufferM != null)) {
        const m = Math.min(...ruleRows.map((r) => r.waterBufferM!));
        add("warning", "WATER_BUFFER", product, `Jäta ${m} m pritsimata puhver (${ctx.waterBuffer.names.join(" / ")})`, `Registri järgi mittepritsitav puhvervöönd pinnaveekogust ${m} m`);
      }
      // Tolmeldajad: lubatud ainult 22:00–05:00
      if (ruleRows.length && ruleRows.every((r) => r.pollinatorNightOnly)) {
        const basis = 'Registri järgi tohib tolmeldajate kaitseks pritsida ainult kella 22:00–05:00';
        const times = [self.startTime, self.endTime].filter((t): t is string => !!t);
        if (!times.length) add('warning', 'POLLINATOR_TIME_MISSING', product, 'Kellaaeg puudub — tolmeldajate kaitseks tohib pritsida ainult 22:00–05:00', basis);
        else {
          const bad = times.find((t) => toMin(t) > 300 && toMin(t) < 1320);
          if (bad) add("error", "POLLINATOR_TIME", product, `Pritsimine kell ${bad} — tolmeldajate kaitseks lubatud ainult 22:00–05:00`, basis);
        }
      }
    }
  }

  if (self.lines.length) {
    const age = ctx.registryAsOf ? dayNo(ctx.today) - dayNo(ctx.registryAsOf) : null;
    if (age === null || age > STALE_DAYS) {
      add("warning", "REGISTRY_STALE", null, age === null ? "Taimekaitseregistrit pole veel laaditud" : `Taimekaitseregistri andmed on aegunud (uuendatud ${fmtDate(ctx.registryAsOf!)})`);
    }
  }
  out.sort((a, b) => (a.severity === b.severity ? 0 : a.severity === 'error' ? -1 : 1));
  return { messages: out, checkedProducts: self.lines.length, registryAsOf: ctx.registryAsOf };
}
```

```bash
SSH 'npx vitest run src/server/ppp/checkEngine.test.ts'
```
Oodatud: PASS (36 testi).

- [ ] **Step 3: Commit**

```bash
SSH 'find src -name "._*" -delete; npx tsc -b'
SSH 'git add src/server/ppp/checkEngine.ts src/server/ppp/checkEngine.test.ts && git commit -m "feat(ppp): taimekaitse kontrollimootor

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"'
```

---

### Task 5: Serveri kontekst, ühe kande/plaani kontroll ja `/api/ppp/check`

**Files:**
- Create: `src/server/ppp/context.ts`, `src/server/ppp/check.ts`, `src/server/ppp/pppApi.ts`, `src/server/ppp/pppTestData.ts`, `src/server/ppp/ppp.test.ts`
- Modify: `src/server/apiHandler.ts` (~485), `src/server/license.ts`, `src/server/license.test.ts`, `src/server/licenseGate.test.ts`, `src/server/supportSession.test.ts`

**Interfaces:**
- Consumes: `checkPlantProtection` (Task 4), `matchCropLabels` (Task 3), `isUndeterminedCrop` (`src/server/fieldWorkRules.ts`), `tallinnToday`, `PRIA_ACTIVITY`, `convertQty`.
- Produces: `loadPppEnv(now)`, `loadSeasonPppData(seasonIds, env)`, `evaluateDraft(data, self, env)`, `PppItem`; `parseCheckRequest(body): PppCheckRequest`, `runPppCheck(body: unknown): Promise<PppCheckResult>`, `PppRequestError(message, status)`; `handlePpp(req, res, pathname, method, url): Promise<boolean>`; HTTP `POST /api/ppp/check` (lubatud ka lugemisrežiimis ja tugiseansil).

- [ ] **Step 1: Kontekstilaadur** — `src/server/ppp/context.ts`:

```ts
// src/server/ppp/context.ts — taimekaitse kontrolli sisend andmebaasist (hooaja töökanded, plaanid, koristus, veepiirangud, register)
import { prisma } from '../db.ts';
import { tallinnToday } from '../license.ts';
import { isUndeterminedCrop } from '../fieldWorkRules.ts';
import { PRIA_ACTIVITY } from '../../services/pria.ts';
import { convertQty } from '../../services/units.ts';
import { checkPlantProtection } from './checkEngine.ts';
import type { PppProduct, PppUse, PppHistoryItem, PppCheckSelf, PppCheckContext } from './checkEngine.ts';
import type { PppCropRef } from './cropMatch.ts';
import type { PppCheckResult } from '../../types/ppp.ts';

export const PRODUCT_SELECT = {
  id: true, regNo: true, name: true, activeInRegister: true, authorizationEndsAt: true, inactiveSince: true,
  uses: { where: { place: 'Avamaa' }, select: { cropLabel: true, eppoCode: true, doseMin: true, doseMax: true, unit: true, maxApplications: true, minIntervalDays: true, phiDays: true, waterBufferM: true, pollinatorNightOnly: true, restrictions: true, pests: true, place: true } }
} as const;

export type PppProductRow = {
  id: string; regNo: string; name: string; activeInRegister: boolean; authorizationEndsAt: Date | null; inactiveSince: Date | null;
  uses: PppUse[];
};

export function toPppProduct(p: PppProductRow, today: string): PppProduct {
  return {
    id: p.id, regNo: p.regNo, name: p.name, activeInRegister: p.activeInRegister,
    inactiveSince: p.inactiveSince ? tallinnToday(p.inactiveSince) : null,
    authorizationEndsAt: p.authorizationEndsAt ? p.authorizationEndsAt.toISOString().slice(0, 10) : null,
    uses: p.uses
  } as PppProduct;
}

export type PppEnv = { labels: string[]; registryAsOf: string | null; today: string };

export async function loadPppEnv(now = new Date()): Promise<PppEnv> {
  const [labels, sync] = await Promise.all([
    prisma.priaPlantProtectionUse.findMany({ where: { place: 'Avamaa' }, distinct: ['cropLabel'], select: { cropLabel: true } }),
    prisma.priaRegistrySync.findUnique({ where: { source: 'PLANT_PROTECTION' } })
  ]);
  return { labels: labels.map((l) => l.cropLabel), registryAsOf: sync?.lastSuccessAt?.toISOString() ?? null, today: tallinnToday(now) };
}

export type PppItem = {
  key: string; kind: 'entry' | 'plan'; id: number; workId: number;
  date: string | null; dateTo: string | null; startTime: string | null; endTime: string | null;
  lines: { productId: string; ratePerHa: number | null; unit: string }[];
};

export type SeasonPppData = {
  cropRef: PppCropRef | null;
  items: PppItem[];
  harvest: { doneFrom: string | null; plannedFrom: string | null };
  waterBuffer: { names: string[] } | null;
};

const iso = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

/** Laeb mitme hooaja taimekaitse- ja koristustööd. Ettevõtte kontekst (runAsTenant) peab olema seatud. */
export async function loadSeasonPppData(seasonIds: number[], _env: PppEnv): Promise<Map<number, SeasonPppData>> {
  const out = new Map<number, SeasonPppData>();
  if (!seasonIds.length) return out;
  const seasons = await prisma.fieldSeason.findMany({
    where: { id: { in: seasonIds } },
    select: { id: true, crop: true, priaCropName: true, cropEntity: { select: { name: true, group: true, isWinterCrop: true, priaName: true, pppCropLabels: true } },
      restrictionsComputedAt: true, restrictions: { select: { kind: true, areaHa: true, lengthM: true, sources: true } } }
  });
  const works = await prisma.fieldWork.findMany({
    where: { fieldSeasonId: { in: seasonIds }, workType: { priaCode: { in: [PRIA_ACTIVITY.PLANT_PROTECTION, PRIA_ACTIVITY.HARVEST] } } },
    select: { id: true, fieldSeasonId: true, plannedDateFrom: true, plannedDateTo: true, workType: { select: { priaCode: true } },
      lines: { where: { kind: 'MATERIAL' }, select: { articleId: true, ratePerHa: true, unit: true, article: { select: { priaPlantProtectionId: true } } } },
      entries: { select: { id: true, date: true, dateTo: true, startTime: true, endTime: true, areaHa: true,
        lines: { where: { kind: 'MATERIAL' }, select: { quantity: true, unit: true, ratePerHa: true, article: { select: { priaPlantProtectionId: true } } } } } } }
  });
  for (const s of seasons) {
    const c = s.cropEntity;
    const cropRef: PppCropRef | null = c ? { name: c.name, priaName: c.priaName ?? s.priaCropName ?? null, group: c.group, isWinterCrop: c.isWinterCrop, manualLabels: c.pppCropLabels }
      : (s.crop && !isUndeterminedCrop(s.crop) ? { name: s.crop, priaName: s.priaCropName ?? null, group: null, isWinterCrop: false, manualLabels: [] } : null);
    const water = s.restrictionsComputedAt ? s.restrictions.filter((r) => (r.kind === 'WATER_PROTECTION' && (r.areaHa ?? 0) > 0) || (r.kind === 'DITCH' && (r.lengthM ?? 0) > 0)) : [];
    let waterBuffer: SeasonPppData['waterBuffer'] = null;
    if (water.length) {
      const names = new Set<string>();
      for (const r of water) {
        if (r.kind === 'DITCH') { names.add('kraav'); continue; }
        for (const src of (Array.isArray(r.sources) ? r.sources : []) as { name?: string }[]) if (src?.name) names.add(src.name);
      }
      if (!names.size) names.add('veekaitsevöönd');
      waterBuffer = { names: [...names] };
    }
    out.set(s.id, { cropRef, items: [], harvest: { doneFrom: null, plannedFrom: null }, waterBuffer });
  }
  for (const w of works) {
    const d = out.get(w.fieldSeasonId);
    if (!d) continue;
    if (w.workType?.priaCode === PRIA_ACTIVITY.HARVEST) {
      for (const e of w.entries) { const dt = iso(e.date); if (dt && (!d.harvest.doneFrom || dt < d.harvest.doneFrom)) d.harvest.doneFrom = dt; }
      const pf = iso(w.plannedDateFrom);
      if (!w.entries.length && pf && (!d.harvest.plannedFrom || pf < d.harvest.plannedFrom)) d.harvest.plannedFrom = pf;
      continue;
    }
    for (const e of w.entries) {
      d.items.push({ key: `e:${e.id}`, kind: 'entry', id: e.id, workId: w.id, date: iso(e.date), dateTo: iso(e.dateTo), startTime: e.startTime, endTime: e.endTime,
        lines: e.lines.filter((l) => l.article?.priaPlantProtectionId).map((l) => ({ productId: l.article!.priaPlantProtectionId!, unit: l.unit,
          ratePerHa: l.ratePerHa ?? (l.quantity != null && e.areaHa ? l.quantity / e.areaHa : null) })) });
    }
    if (!w.entries.length) {
      d.items.push({ key: `w:${w.id}`, kind: 'plan', id: w.id, workId: w.id, date: iso(w.plannedDateFrom), dateTo: iso(w.plannedDateTo), startTime: null, endTime: null,
        lines: w.lines.filter((l) => l.article?.priaPlantProtectionId).map((l) => ({ productId: l.article!.priaPlantProtectionId!, unit: l.unit ?? '', ratePerHa: l.ratePerHa })) });
    }
  }
  return out;
}

export type PppDraft = Omit<PppCheckSelf, 'lines'> & { excludePlanKey: string | null; lines: { productId: string; ratePerHa: number | null; unit: string }[] };

/** Kontrollib ühte (salvestatud või mustandi) kannet/plaani hooaja ajaloo vastu. */
export async function evaluateDraft(data: SeasonPppData, self: PppDraft, env: PppEnv): Promise<PppCheckResult> {
  const ids = new Set<string>([...self.lines.map((l) => l.productId), ...data.items.flatMap((i) => i.lines.map((l) => l.productId))]);
  const rows = await prisma.priaPlantProtectionProduct.findMany({ where: { id: { in: [...ids] } }, select: PRODUCT_SELECT });
  const products = new Map(rows.map((r) => [r.id, toPppProduct(r as unknown as PppProductRow, env.today)]));
  const history: PppHistoryItem[] = data.items
    .filter((i) => i.key !== self.key && i.key !== self.excludePlanKey && i.date && i.lines.length)
    .map((i) => ({ key: i.key, date: i.date!, dateTo: i.dateTo, regNos: i.lines.map((l) => products.get(l.productId)?.regNo).filter((x): x is string => !!x) }));
  const ctx: PppCheckContext = {
    cropName: data.cropRef?.name ?? null,
    cropLabels: data.cropRef ? matchLabels(data.cropRef, env.labels) : null,
    history, harvest: data.harvest, waterBuffer: data.waterBuffer, registryAsOf: env.registryAsOf, today: env.today
  } as PppCheckContext;
  return checkPlantProtection({ mode: self.mode, key: self.key, date: self.date, dateTo: self.dateTo, startTime: self.startTime, endTime: self.endTime,
    lines: self.lines.flatMap((l) => { const product = products.get(l.productId); return product ? [{ product, ratePerHa: l.ratePerHa, unit: l.unit }] : []; }) }, ctx);
}

import { matchCropLabels } from './cropMatch.ts';
const matchLabels = (c: PppCropRef, labels: string[]) => matchCropLabels(c, labels).labels;
void convertQty;
```

NB: enne kirjutamist ava `src/server/ppp/checkEngine.ts` (Task 4) ja ühilda `PppCheckContext`/`PppProduct` tegelikud väljanimed (`cropName`, `cropLabels`, `history`, `harvest`, `waterBuffer`, `registryAsOf`, `today`; toode: `id, regNo, name, activeInRegister, inactiveSince, authorizationEndsAt, uses`). `tsc -b` annab mittevastavuse kohe märku; ära kasuta `as`-i, kui tüübid klapivad. Kasutamata `convertQty` import ja `void` rida kustuta, kui ei kasuta.

- [ ] **Step 2: Päringu kontroll** — `src/server/ppp/check.ts`:

```ts
// src/server/ppp/check.ts — POST /api/ppp/check: ühe kande või plaani kontroll (mustand või salvestatud)
import { prisma } from '../db.ts';
import { evaluateDraft, loadPppEnv, loadSeasonPppData } from './context.ts';
import type { PppCheckRequest, PppCheckResult } from '../../types/ppp.ts';

export class PppRequestError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const optDate = (v: unknown, name: string): string | null => {
  if (v == null || v === '') return null;
  if (typeof v !== 'string' || !ISO.test(v) || Number.isNaN(Date.parse(v))) throw new PppRequestError(`Vigane kuupäev: ${name}`);
  return v;
};
const optTime = (v: unknown, name: string): string | null => {
  if (v == null || v === '') return null;
  if (typeof v !== 'string' || !HHMM.test(v)) throw new PppRequestError(`Vigane kellaaeg: ${name}`);
  return v;
};
const optInt = (v: unknown): number | null => (Number.isInteger(v) ? (v as number) : null);
const optNum = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

export function parseCheckRequest(body: unknown): PppCheckRequest {
  const b = (body ?? {}) as Record<string, unknown>;
  if (b.mode !== 'entry' && b.mode !== 'plan') throw new PppRequestError('Vigane režiim');
  if (!Number.isInteger(b.fieldSeasonId)) throw new PppRequestError('Hooaeg puudub');
  const lines = Array.isArray(b.lines) ? b.lines : [];
  return {
    mode: b.mode, fieldSeasonId: b.fieldSeasonId as number, fieldWorkId: optInt(b.fieldWorkId), entryId: optInt(b.entryId),
    date: optDate(b.date, 'date'), dateTo: optDate(b.dateTo, 'dateTo'), startTime: optTime(b.startTime, 'startTime'), endTime: optTime(b.endTime, 'endTime'),
    areaHa: optNum(b.areaHa),
    lines: lines.map((l: any) => ({ articleId: optInt(l?.articleId) as number, ratePerHa: optNum(l?.ratePerHa), quantity: optNum(l?.quantity) })).filter((l) => l.articleId != null)
  };
}

export async function runPppCheck(body: unknown, now = new Date()): Promise<PppCheckResult> {
  const req = parseCheckRequest(body);
  const season = await prisma.fieldSeason.findUnique({ where: { id: req.fieldSeasonId }, select: { id: true } });
  if (!season) throw new PppRequestError('Hooaega ei leitud', 404);
  const env = await loadPppEnv(now);
  const data = (await loadSeasonPppData([season.id], env)).get(season.id)!;
  const articles = await prisma.article.findMany({ where: { id: { in: req.lines.map((l) => l.articleId) } }, select: { id: true, unit: true, priaPlantProtectionId: true } });
  const byId = new Map(articles.map((a) => [a.id, a]));
  const lines = req.lines.flatMap((l) => {
    const a = byId.get(l.articleId);
    if (!a?.priaPlantProtectionId) return [];
    const ratePerHa = l.ratePerHa ?? (l.quantity != null && req.areaHa ? l.quantity / req.areaHa : null);
    return [{ productId: a.priaPlantProtectionId, ratePerHa, unit: a.unit }];
  });
  const key = req.mode === 'plan' ? `w:${req.fieldWorkId ?? '~'}` : req.entryId ? `e:${req.entryId}` : '~';
  return evaluateDraft(data, {
    mode: req.mode, key, excludePlanKey: req.mode === 'entry' && req.fieldWorkId ? `w:${req.fieldWorkId}` : null,
    date: req.date, dateTo: req.dateTo, startTime: req.startTime, endTime: req.endTime, lines
  }, env);
}
```

NB: `Article` mudelis on ühikuväli — kontrolli täpne nimi (`grep -n "model Article " -A30 prisma/schema.prisma`; kui see on `unit`/`baseUnit`, kasuta seda) ja sama tee kandelehtede ühikuga (`WorkEntryLine.unit`). Kui rea ühik on kandes teisest ühikust (nt `ml`), eelista rea ühikut — mustandis tuleb see artiklist.

- [ ] **Step 3: HTTP marsruut** — `src/server/ppp/pppApi.ts`:

```ts
// src/server/ppp/pppApi.ts — /api/ppp/* marsruudid
import type { IncomingMessage, ServerResponse } from 'node:http';
import { json, parseBody } from '../http.ts';
import { PppRequestError, runPppCheck } from './check.ts';

export async function handlePpp(req: IncomingMessage, res: ServerResponse, pathname: string, method: string, _url: URL): Promise<boolean> {
  if (!pathname.startsWith('/api/ppp/')) return false;
  try {
    if (pathname === '/api/ppp/check' && method === 'POST') {
      json(res, 200, await runPppCheck(await parseBody(req)));
      return true;
    }
  } catch (e) {
    if (e instanceof PppRequestError) { json(res, e.status, { error: e.message }); return true; }
    throw e;
  }
  return false;
}
```
Kontrolli `json(res, status, body)` ja `parseBody(req)` allkirju (`src/server/http.ts`) ja kohanda; samuti kuidas teised käsitlejad (`handleRestrictions`) autentimist/RLS-i kontekstis saavad (nad töötavad juba `runAsTenant` sees, `apiHandler` seab selle enne alamkäsitlejaid).

`src/server/apiHandler.ts`: impordi `handlePpp` ja lisa rea `if (await handleRestrictions(req, res, pathname, method)) return;` järele:

```ts
  if (await handlePpp(req, res, pathname, method, url)) return;
```
(`url` muutuja nimi on sama, mida `handleRestrictions` naabruses kasutatakse; kui seal pole, loo `new URL(req.url!, 'http://x')`.)

- [ ] **Step 4: Lugemisrežiim ja tugiseanss**

`src/server/license.ts`: lisa `'/api/ppp/check'` hulka `READ_ONLY_POSTS` (praegu `['/api/satellite/cloud-check']`). Uuenda `license.test.ts` ja `licenseGate.test.ts` ootusi samas stiilis, kus `cloud-check` on (grep: `grep -n "cloud-check" src/server/*.test.ts`): `POST /api/ppp/check` on lugemisrežiimis lubatud. `src/server/supportSession.test.ts`: lisa `'POST /api/ppp/check'` hulka `SUPPORT_ALLOWED_MUTATIONS` (test skaneerib `method === 'POST'` literaale) ja `src/server/supportSession.ts` lubatud POST-ide loendisse sama tee (vaata, kuidas `cloud-check` seal on).

- [ ] **Step 5: Testandmed** — `src/server/ppp/pppTestData.ts` (kasutab `createTestTenant` mustrit `src/server/mcp/testTenant.ts`; ava see enne ja kasuta samu abistajaid):

```ts
// src/server/ppp/pppTestData.ts — ajutine ettevõte + platvormi toode taimekaitse testideks
import { prisma, runAsTenant } from '../db.ts';
import { PRIA_ACTIVITY } from '../../services/pria.ts';
import type { TestTenant } from '../mcp/testTenant.ts';

export type PppSeed = { productId: string; regNo: string; articleId: number; seasonId: number; w1: number; w2: number; plan: number; e1: number; e2: number; harvestWork: number };

/** Kaer, ühe kasutusalaga toode: 0,2–0,4 l/ha, 1 kord, vahe 14 p, ooteaeg 35 p, puhver 10 m, tolmeldajad ainult 22–05. */
export async function seedPpp(t: TestTenant): Promise<PppSeed> {
  const regNo = `zz-ppp-${process.pid}-${Date.now()}`;
  const product = await prisma.priaPlantProtectionProduct.create({ data: { regNo, name: `zz-ppp ${regNo}`, kind: 'Herbitsiid', authorizationEndsAt: new Date('2030-01-31'),
    uses: { create: [{ cropLabel: 'Kaer', eppoCode: 'AVESA', pests: 'Umbrohi', doseMin: 0.2, doseMax: 0.4, unit: 'l/ha', place: 'Avamaa', maxApplications: 1, minIntervalDays: 14, phiDays: 35, restrictions: '', waterBufferM: 10, pollinatorNightOnly: true }] } } });
  return runAsTenant(t.tenantId, async () => {
    const crop = await prisma.crop.create({ data: { name: 'Kaer', group: 'CEREAL', isWinterCrop: false } });
    await prisma.fieldSeason.update({ where: { id: t.ids.fieldSeasonId }, data: { cropId: crop.id, crop: 'Kaer', restrictionsComputedAt: new Date() } });
    await prisma.fieldSeasonRestriction.create({ data: { fieldSeasonId: t.ids.fieldSeasonId, kind: 'WATER_PROTECTION', areaHa: 1, geometry: {}, sources: [{ name: 'Vooru oja', code: 'x', widthM: 10, note: '' }], computedAt: new Date() } });
    await prisma.article.update({ where: { id: t.ids.articleId }, data: { priaPlantProtectionId: product.id } });
    const ppWt = await prisma.workType.create({ data: { name: 'zz-ppp pritsimine', priaCode: PRIA_ACTIVITY.PLANT_PROTECTION } });
    const hvWt = await prisma.workType.create({ data: { name: 'zz-ppp koristus', priaCode: PRIA_ACTIVITY.HARVEST } });
    const mk = (workTypeId: number, extra: Record<string, unknown> = {}) => prisma.fieldWork.create({ data: { fieldSeasonId: t.ids.fieldSeasonId, workTypeId, phase: 'DONE', ...extra } as any });
    const w1 = await mk(ppWt.id); const w2 = await mk(ppWt.id); const hw = await mk(hvWt.id);
    const plan = await mk(ppWt.id, { phase: 'PLANNED', plannedDateFrom: new Date('2026-08-01'), lines: { create: [{ kind: 'MATERIAL', articleId: t.ids.articleId, label: 'x', ratePerHa: 0.3, unit: 'l' }] } });
    const entry = (workId: number, date: string, qty: number, start: string, end: string, extra: Record<string, unknown> = {}) => prisma.workEntry.create({ data: { fieldWorkId: workId, date: new Date(date), startTime: start, endTime: end, areaHa: 10, ...extra, lines: { create: [{ kind: 'MATERIAL', articleId: t.ids.articleId, quantity: qty, unit: 'l' }] } } as any });
    const e1 = await entry(w1.id, '2026-06-10', 3, '23:00', '23:30');
    const e2 = await entry(w2.id, '2026-06-20', 5, '10:00', '11:00');
    await prisma.workEntry.create({ data: { fieldWorkId: hw.id, date: new Date('2026-07-15'), areaHa: 10 } as any });
    return { productId: product.id, regNo, articleId: t.ids.articleId, seasonId: t.ids.fieldSeasonId, w1: w1.id, w2: w2.id, plan: plan.id, e1: e1.id, e2: e2.id, harvestWork: hw.id };
  });
}

export async function cleanupPpp(regNo: string): Promise<void> {
  await prisma.priaPlantProtectionProduct.deleteMany({ where: { regNo } });
}
```
NB: täpsusta mudelite kohustuslikud väljad `prisma/schema.prisma` järgi (`WorkEntry`/`FieldWork`/`WorkType` võivad nõuda lisaväärtusi — vaata, kuidas `src/server/mcp/testTenant.ts` neid loob, ja kasuta sama). `runAsTenant` allkiri: kontrolli `src/server/db.ts`.

- [ ] **Step 6: Integratsioonitestid** — `src/server/ppp/ppp.test.ts`:

```ts
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { prisma, runAsTenant } from '../db';
import { createTestTenant, type TestTenant } from '../mcp/testTenant';
import { seedPpp, cleanupPpp, type PppSeed } from './pppTestData';
import { runPppCheck } from './check';

const codes = (r: { messages: { severity: string; code: string }[] }) => r.messages.filter((m) => m.code !== 'REGISTRY_STALE').map((m) => `${m.severity}:${m.code}`);

describe('taimekaitse kontroll (andmebaasiga)', () => {
  let t: TestTenant; let s: PppSeed; let other: TestTenant;
  beforeAll(async () => { t = await createTestTenant('ppp'); s = await seedPpp(t); other = await createTestTenant('pppx'); });
  afterAll(async () => { await cleanupPpp(s.regNo); await t.cleanup(); await other.cleanup(); });

  const run = (tenant: TestTenant, body: unknown) => runAsTenant(tenant.tenantId, () => runPppCheck(body), 'ppp-test');

  it('salvestatud kanne E1: ainult puhvri hoiatus (kellaaeg 23:00 on lubatud)', async () => {
    const r = await run(t, { mode: 'entry', fieldSeasonId: s.seasonId, fieldWorkId: s.w1, entryId: s.e1, date: '2026-06-10', startTime: '23:00', endTime: '23:30', areaHa: 10, lines: [{ articleId: s.articleId, quantity: 3 }] });
    expect(codes(r)).toEqual(['warning:WATER_BUFFER']);
  });

  it('salvestatud kanne E2: norm, kordade arv, vahe, ooteaeg, tolmeldajad', async () => {
    const r = await run(t, { mode: 'entry', fieldSeasonId: s.seasonId, fieldWorkId: s.w2, entryId: s.e2, date: '2026-06-20', startTime: '10:00', endTime: '11:00', areaHa: 10, lines: [{ articleId: s.articleId, quantity: 5 }] });
    expect(codes(r)).toEqual(['error:DOSE_ABOVE_MAX', 'error:APPLICATIONS_EXCEEDED', 'error:INTERVAL_TOO_SHORT', 'error:PHI_VIOLATED', 'error:POLLINATOR_TIME', 'warning:WATER_BUFFER']);
  });

  it('plaan: kordade arv ületatud', async () => {
    const r = await run(t, { mode: 'plan', fieldSeasonId: s.seasonId, fieldWorkId: s.plan, date: '2026-08-01', lines: [{ articleId: s.articleId, ratePerHa: 0.3 }] });
    expect(codes(r)).toEqual(['error:APPLICATIONS_EXCEEDED']);
  });

  it('uus kanne (mustand) 25.06 kell 10:00', async () => {
    const r = await run(t, { mode: 'entry', fieldSeasonId: s.seasonId, fieldWorkId: s.w2, date: '2026-06-25', startTime: '10:00', endTime: '11:00', areaHa: 10, lines: [{ articleId: s.articleId, ratePerHa: 0.5 }] });
    expect(codes(r)).toEqual(expect.arrayContaining(['error:DOSE_ABOVE_MAX', 'error:APPLICATIONS_EXCEEDED', 'error:INTERVAL_TOO_SHORT', 'error:PHI_VIOLATED', 'error:POLLINATOR_TIME', 'warning:WATER_BUFFER']));
  });

  it('teise ettevõtte hooaeg: „Hooaega ei leitud“', async () => {
    await expect(run(other, { mode: 'entry', fieldSeasonId: s.seasonId, date: '2026-06-25', lines: [] })).rejects.toThrow('Hooaega ei leitud');
  });

  it('vigane päring: puuduv hooaeg ja vale kuupäev', async () => {
    await expect(run(t, { mode: 'entry', date: '2026-06-25', lines: [] })).rejects.toThrow('Hooaeg puudub');
    await expect(run(t, { mode: 'entry', fieldSeasonId: s.seasonId, date: '25.06.2026', lines: [] })).rejects.toThrow('Vigane kuupäev');
  });

  it('platvormi tabelid pole ettevõttemudelid (kontroll näeb registrit teise ettevõtte alt)', async () => {
    const n = await runAsTenant(other.tenantId, () => prisma.priaPlantProtectionUse.count({ where: { productId: s.productId } }), 'ppp-test');
    expect(n).toBe(1);
  });
});
```

NB: `createTestTenant` ja `runAsTenant` tegelikud allkirjad tuleb kontrollida (`src/server/mcp/testTenant.ts`, `src/server/db.ts`); testis kasutatav `tenantId` väli ja `runAsTenant` kolmas argument (põhjus/märge) peavad klappima. Registri „vana“ (`REGISTRY_STALE`) on live-seisust sõltuv, seepärast filtreeritakse see testides.

```bash
SSH 'find src .gemini -name "._*" -delete; npx vitest run src/server/ppp src/server/license.test.ts src/server/licenseGate.test.ts src/server/supportSession.test.ts && npx tsc -b'
```
Oodatud: PASS.

- [ ] **Step 7: Commit**

```bash
SSH 'git add src/server/ppp src/server/apiHandler.ts src/server/license.ts src/server/license.test.ts src/server/licenseGate.test.ts src/server/supportSession.ts src/server/supportSession.test.ts && git commit -m "feat(ppp): kontrolli API ja serveri kontekst

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"'
```

---

### Task 6: Nimekirja kontroll ja abimarsruudid

**Files:**
- Create: `src/server/ppp/batch.ts`
- Modify: `src/server/ppp/pppApi.ts`, `src/server/ppp/ppp.test.ts`

**Interfaces:**
- Consumes: `loadPppEnv`, `loadSeasonPppData`, `evaluateDraft` (Task 5).
- Produces: `checkPppForSeasons(ids: number[], opts?: { keepStale?: boolean }): Promise<PppBatchChecks>`, `checkPppForYear(year: number): Promise<PppBatchChecks>`, `pppMessagesForEntry(entryId: number): Promise<PppMessage[] | undefined>`, `pppMessagesForWork(workId: number): Promise<PppMessage[] | undefined>`; HTTP `GET /api/ppp/checks?year=` (ainult mittetühjad), `GET /api/ppp/uses?productId=&crop=`, `GET /api/ppp/crop-labels?name=&priaName=&group=&winter=1` → `PppCropLabelsDto`.

- [ ] **Step 1: Testid (kirjuta enne)** — lisa `ppp.test.ts`-i uus `describe` sama seemnega:

```ts
import { checkPppForSeasons, pppMessagesForEntry, pppMessagesForWork } from './batch';

describe('nimekirja kontroll', () => {
  let t: TestTenant; let s: PppSeed; let other: TestTenant;
  beforeAll(async () => { t = await createTestTenant('pppb'); s = await seedPpp(t); other = await createTestTenant('pppbx'); });
  afterAll(async () => { await cleanupPpp(s.regNo); await t.cleanup(); await other.cleanup(); });
  const as = <T>(tenant: TestTenant, fn: () => Promise<T>) => runAsTenant(tenant.tenantId, fn, 'ppp-test');
  const key = (ms: { severity: string; code: string }[]) => ms.map((m) => `${m.severity}:${m.code}`);

  it('hooaja kõik kanded ja plaanid ühe päringuga', async () => {
    const b = await as(t, () => checkPppForSeasons([s.seasonId]));
    expect(key(b.entries[String(s.e1)])).toEqual(['warning:WATER_BUFFER']);
    expect(key(b.entries[String(s.e2)])).toContain('error:INTERVAL_TOO_SHORT');
    expect(key(b.works[String(s.plan)])).toEqual(['error:APPLICATIONS_EXCEEDED']);
  });
  it('ühe kande ja plaani abi', async () => {
    expect(key((await as(t, () => pppMessagesForEntry(s.e2)))!)).toContain('error:PHI_VIOLATED');
    expect(await as(t, () => pppMessagesForWork(s.w1))).toBeUndefined(); // töö, millel on kanded, ei ole plaan
    expect(key((await as(t, () => pppMessagesForWork(s.plan)))!)).toEqual(['error:APPLICATIONS_EXCEEDED']);
  });
  it('teine ettevõte ei näe midagi', async () => {
    const b = await as(other, () => checkPppForSeasons([s.seasonId]));
    expect(b).toEqual({ entries: {}, works: {} });
  });
});
```

- [ ] **Step 2: Implementatsioon** — `src/server/ppp/batch.ts`:

```ts
// src/server/ppp/batch.ts — taimekaitse kontroll nimekirjadele ja MCP-le (arvutatakse iga kord, ei salvestata)
import { prisma } from '../db.ts';
import { PRIA_ACTIVITY } from '../../services/pria.ts';
import { evaluateDraft, loadPppEnv, loadSeasonPppData } from './context.ts';
import type { PppBatchChecks, PppMessage } from '../../types/ppp.ts';

const notStale = (ms: PppMessage[], keepStale?: boolean) => (keepStale ? ms : ms.filter((m) => m.code !== 'REGISTRY_STALE'));

export async function checkPppForSeasons(seasonIds: number[], opts: { keepStale?: boolean } = {}): Promise<PppBatchChecks> {
  const out: PppBatchChecks = { entries: {}, works: {} };
  const env = await loadPppEnv();
  const data = await loadSeasonPppData(seasonIds, env);
  for (const d of data.values()) {
    for (const item of d.items) {
      if (!item.lines.length) continue;
      const r = await evaluateDraft(d, {
        mode: item.kind === 'plan' ? 'plan' : 'entry', key: item.key, excludePlanKey: item.kind === 'entry' ? `w:${item.workId}` : null,
        date: item.date, dateTo: item.dateTo, startTime: item.startTime, endTime: item.endTime, lines: item.lines
      }, env);
      (item.kind === 'plan' ? out.works : out.entries)[String(item.id)] = notStale(r.messages, opts.keepStale);
    }
  }
  return out;
}

export async function checkPppForYear(year: number): Promise<PppBatchChecks> {
  const seasons = await prisma.fieldSeason.findMany({
    where: { year, fieldWorks: { some: { workType: { priaCode: PRIA_ACTIVITY.PLANT_PROTECTION } } } }, select: { id: true } });
  return checkPppForSeasons(seasons.map((s) => s.id));
}

export async function pppMessagesForEntry(entryId: number): Promise<PppMessage[] | undefined> {
  const e = await prisma.workEntry.findUnique({ where: { id: entryId }, select: { fieldWork: { select: { fieldSeasonId: true, workType: { select: { priaCode: true } } } } } });
  if (!e || e.fieldWork.workType?.priaCode !== PRIA_ACTIVITY.PLANT_PROTECTION) return undefined;
  return (await checkPppForSeasons([e.fieldWork.fieldSeasonId])).entries[String(entryId)];
}

export async function pppMessagesForWork(workId: number): Promise<PppMessage[] | undefined> {
  const w = await prisma.fieldWork.findUnique({ where: { id: workId }, select: { fieldSeasonId: true, workType: { select: { priaCode: true } }, _count: { select: { entries: true } } } });
  if (!w || w.workType?.priaCode !== PRIA_ACTIVITY.PLANT_PROTECTION || w._count.entries > 0) return undefined;
  return (await checkPppForSeasons([w.fieldSeasonId])).works[String(workId)];
}
```
NB: kontrolli, et `FieldSeason`-il on relatsioon nimega `fieldWorks` (vajadusel `works`) ja `year` veerg; tsc ütleb.

- [ ] **Step 3: Marsruudid** — `pppApi.ts` try-plokki lisa:

```ts
    if (pathname === '/api/ppp/checks' && method === 'GET') {
      const year = Number(_url.searchParams.get('year'));
      if (!Number.isInteger(year)) throw new PppRequestError('Aasta puudub');
      const b = await checkPppForYear(year);
      const nonEmpty = (o: Record<string, PppMessage[]>) => Object.fromEntries(Object.entries(o).filter(([, v]) => v.length));
      json(res, 200, { entries: nonEmpty(b.entries), works: nonEmpty(b.works) });
      return true;
    }
    if (pathname === '/api/ppp/uses' && method === 'GET') {
      const productId = _url.searchParams.get('productId');
      if (!productId) throw new PppRequestError('Toode puudub');
      const p = await prisma.priaPlantProtectionProduct.findUnique({ where: { id: productId }, include: { uses: { orderBy: [{ place: 'asc' }, { cropLabel: 'asc' }] } } });
      if (!p) throw new PppRequestError('Toodet ei leitud', 404);
      const sync = await prisma.priaRegistrySync.findUnique({ where: { source: 'PLANT_PROTECTION' } });
      json(res, 200, { product: { id: p.id, name: p.name, regNo: p.regNo, activeInRegister: p.activeInRegister, authorizationEndsAt: p.authorizationEndsAt?.toISOString().slice(0, 10) ?? null },
        uses: p.uses.map(({ id: _id, productId: _pid, ...u }) => u), registryAsOf: sync?.lastSuccessAt?.toISOString() ?? null });
      return true;
    }
    if (pathname === '/api/ppp/crop-labels' && method === 'GET') {
      const env = await loadPppEnv();
      const q = _url.searchParams;
      const auto = matchCropLabels({ name: q.get('name') ?? '', priaName: q.get('priaName'), group: (q.get('group') as any) ?? null, isWinterCrop: q.get('winter') === '1', manualLabels: [] }, env.labels).labels;
      json(res, 200, { auto, all: [...env.labels].sort((a, b) => a.localeCompare(b, 'et')) });
      return true;
    }
```
Impordid: `prisma`, `checkPppForYear`, `loadPppEnv`, `matchCropLabels`, `PppMessage`. Kliendi `GET` marsruudid ei vaja litsentsiloendi muutmist.

Lisa test `ppp.test.ts`-i? Marsruute testitakse otse API-ga puudutuseta; selle asemel kontrolli käsitsi: `SSH 'npx tsc -b'` ja Task 7 ekraanipildid.

- [ ] **Step 4: Kontroll ja commit**

```bash
SSH 'find src .gemini -name "._*" -delete; npx vitest run src/server/ppp && npx tsc -b'
SSH 'git add src/server/ppp && git commit -m "feat(ppp): nimekirja kontroll ja kasutusalade marsruudid

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"'
```

### Task 7: UI — kontrolliplokk kande- ja plaaniaknas

**Files:**
- Create: `src/services/pppFormat.ts`, `src/services/pppFormat.test.ts`, `src/components/ppp/usePppCheck.ts`, `src/components/ppp/PppCheckPanel.tsx`, `src/components/ppp/PppUsesDialog.tsx`, `docs/juhend/spots/works.ppp-check.html`
- Modify: `src/services/api.ts`, `src/components/FieldWorkEntryDialog.tsx`, `src/components/FieldWorkPlanForm.tsx`, `src/help/helpRegistry.ts`

**Interfaces:**
- Consumes: `POST /api/ppp/check`, `GET /api/ppp/uses` (Task 5–6), tüübid `PppCheckRequest`/`PppCheckResult`/`PppProductUsesDto` (Task 1).
- Produces: `api.pppCheck(req)`, `api.pppUses(productId)`, `api.getPppChecks(year)`, `api.pppCropLabels(params)`; `pppCounts`, `pppHasError`, `sortPppMessages`, `groupPppMessages`, `pppTooltip`, `pppCodeCounts`; `usePppCheck(request | null)`; `<PppCheckPanel request compact? />`; `<PppUsesDialog productId productName crop? onClose />`.

- [ ] **Step 1: Esituse abid (test enne)** — `src/services/pppFormat.test.ts`:

```ts
import { describe, it, expect } from 'vitest';
import { pppCounts, groupPppMessages, pppTooltip, pppHasError, sortPppMessages, pppCodeCounts } from './pppFormat';
import type { PppMessage } from '../types/ppp';

const msg = (o: Partial<PppMessage>): PppMessage => ({ severity: 'warning', code: 'WATER_BUFFER', productId: 'p1', productName: 'Comet Pro', message: 'm', basis: null, ...o });

describe('pppFormat', () => {
  const ms = [msg({ message: 'a' }), msg({ severity: 'error', code: 'DOSE_ABOVE_MAX', message: 'b' }), msg({ productId: null, productName: null, code: 'CROP_UNLINKED', message: 'c' }), msg({ productId: 'p2', productName: 'Revydas', severity: 'error', code: 'POLLINATOR_TIME', message: 'd' })];
  it('loendurid ja punase tuvastus', () => {
    expect(pppCounts(ms)).toEqual({ errors: 2, warnings: 2 });
    expect(pppHasError(ms)).toBe(true);
    expect(pppHasError([msg({})])).toBe(false);
    expect(pppHasError(undefined)).toBe(false);
  });
  it('punased enne, stabiilselt', () => {
    expect(sortPppMessages(ms).map((m) => m.message)).toEqual(['b', 'd', 'a', 'c']);
  });
  it('rühmitus toote kaupa: üldised esimesena, punased grupis enne', () => {
    const g = groupPppMessages(ms);
    expect(g.map((x) => x.productName)).toEqual([null, 'Comet Pro', 'Revydas']);
    expect(g[1].messages.map((m) => m.message)).toEqual(['b', 'a']);
  });
  it('tooltip ja põhjuste kokkuvõte', () => {
    expect(pppTooltip([msg({ severity: 'error', message: 'x' }), msg({ message: 'y' })])).toBe('● Comet Pro: x\n○ Comet Pro: y');
    expect(pppCodeCounts(ms, 'error')).toEqual([{ code: 'DOSE_ABOVE_MAX', label: 'Kulunorm üle lubatu', count: 1 }, { code: 'POLLINATOR_TIME', label: 'Pritsimine tolmeldajate ajal', count: 1 }]);
  });
});
```

```bash
SSH 'npx vitest run src/services/pppFormat.test.ts'
```
Oodatud: FAIL.

- [ ] **Step 2: Abid** — `src/services/pppFormat.ts`:

```ts
// src/services/pppFormat.ts — taimekaitse kontrolli teadete esitus (klient): järjestus, rühmitus, loendurid, tooltip.
import { PPP_CODE_LABEL, type PppMessage } from '../types/ppp';

export const pppCounts = (ms: readonly PppMessage[]) => ({
  errors: ms.filter((m) => m.severity === 'error').length,
  warnings: ms.filter((m) => m.severity === 'warning').length
});

export const pppHasError = (ms: readonly PppMessage[] | undefined): boolean => !!ms?.some((m) => m.severity === 'error');

/** Punased enne kollaseid, muidu algne järjestus. */
export const sortPppMessages = (ms: readonly PppMessage[]): PppMessage[] =>
  [...ms].sort((a, b) => (a.severity === b.severity ? 0 : a.severity === 'error' ? -1 : 1));

export interface PppGroup { productId: string | null; productName: string | null; messages: PppMessage[] }

/** Teated toote kaupa (üldised teated ilma tootenimeta esimesena), igas grupis punased enne. */
export function groupPppMessages(ms: readonly PppMessage[]): PppGroup[] {
  const groups = new Map<string, PppGroup>();
  for (const m of sortPppMessages(ms)) {
    const key = m.productId ?? '';
    if (!groups.has(key)) groups.set(key, { productId: m.productId, productName: m.productName, messages: [] });
    groups.get(key)!.messages.push(m);
  }
  return [...groups.values()].sort((a, b) => (a.productId === null ? -1 : 0) - (b.productId === null ? -1 : 0));
}

/** Tooltipi tekst nimekirja märgile: üks rida teate kohta, tootenimega. */
export const pppTooltip = (ms: readonly PppMessage[]): string =>
  sortPppMessages(ms).map((m) => `${m.severity === "error" ? "●" : "○"} ${m.productName ? `${m.productName}: ` : ""}${m.message}`).join("\n");

/** Kokkuvõte põhjuste kaupa, nt 'Kultuur pole lubatud: 3' (kokkuvõtetele). */
export function pppCodeCounts(ms: readonly PppMessage[], severity: 'error' | 'warning'): { code: string; label: string; count: number }[] {
  const c = new Map<string, number>();
  for (const m of ms) if (m.severity === severity) c.set(m.code, (c.get(m.code) ?? 0) + 1);
  return [...c.entries()].map(([code, count]) => ({ code, label: PPP_CODE_LABEL[code as keyof typeof PPP_CODE_LABEL] ?? code, count })).sort((a, b) => b.count - a.count);
}
```

```bash
SSH 'npx vitest run src/services/pppFormat.test.ts'
```
Oodatud: PASS.

- [ ] **Step 3: API kliendi kutsed** — `src/services/api.ts` (`jsonOrThrow`/`jsonInit`/`apiFetch` on seal juba kasutusel; lisa sama stiili meetodid `api` objekti ja impordi tüübid):

```ts
  pppCheck: async (req: PppCheckRequest): Promise<PppCheckResult> =>
    jsonOrThrow(await apiFetch('/api/ppp/check', jsonInit('POST', req)), 'Taimekaitse kontroll ebaõnnestus'),
  getPppChecks: async (year: number): Promise<PppBatchChecks> =>
    jsonOrThrow(await apiFetch(`/api/ppp/checks?year=${year}`), 'Taimekaitse kontrolli laadimine ebaõnnestus'),
  pppUses: async (productId: string): Promise<PppProductUsesDto> =>
    jsonOrThrow(await apiFetch(`/api/ppp/uses?productId=${encodeURIComponent(productId)}`), 'Kasutusalade laadimine ebaõnnestus'),
  pppCropLabels: async (p: { name: string; priaName?: string | null; group?: string | null; winter?: boolean }): Promise<PppCropLabelsDto> =>
    jsonOrThrow(await apiFetch(`/api/ppp/crop-labels?${new URLSearchParams({ name: p.name, priaName: p.priaName ?? '', group: p.group ?? '', winter: p.winter ? '1' : '' })}`), 'Kultuuride laadimine ebaõnnestus'),
```
(Kui `jsonInit` on moodulikohalik funktsioon, kasuta seda otse; kui `apiFetch` võtab teise argumendina `RequestInit`, jäta kutsed samaks.)

- [ ] **Step 4: Hook** — `src/components/ppp/usePppCheck.ts`:

```ts
// src/components/ppp/usePppCheck.ts — kontrollib taimekaitset (viivitusega 500 ms), kui päring muutub
import { useEffect, useState } from 'react';
import { api } from '../../services/api';
import type { PppCheckRequest, PppCheckResult } from '../../types/ppp';

export type PppCheckState = { loading: boolean; error: string | null; result: PppCheckResult | null; retry: () => void };

/** request = null → kontrolli ei tehta (nt materjalirida puudub). Sõltuvus on päringu JSON, seega ainult sisu muutus käivitab uue kontrolli. */
export function usePppCheck(request: PppCheckRequest | null): PppCheckState {
  const [state, setState] = useState<{ loading: boolean; error: string | null; result: PppCheckResult | null }>({ loading: false, error: null, result: null });
  const [tick, setTick] = useState(0);
  const key = request ? JSON.stringify(request) : '';
  useEffect(() => {
    if (!key) { setState({ loading: false, error: null, result: null }); return; }
    let cancelled = false;
    setState((s) => ({ ...s, loading: true, error: null }));
    const timer = setTimeout(() => {
      api.pppCheck(JSON.parse(key) as PppCheckRequest)
        .then((result) => { if (!cancelled) setState({ loading: false, error: null, result }); })
        .catch((e: Error) => { if (!cancelled) setState((s) => ({ ...s, loading: false, error: e.message || 'Kontroll ebaõnnestus' })); });
    }, 500);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [key, tick]);
  return { ...state, retry: () => setTick((t) => t + 1) };
}
```

- [ ] **Step 5: Kasutusalade aken** — `src/components/ppp/PppUsesDialog.tsx`. Ava enne `src/components/ui/index.ts` ja ühilda `Dialog*`/`Table*` ekspordid (nt `Dialog, DialogContent, DialogHeader, DialogTitle`; mõni neist on teistes failides, nt `ArticleFormDialog.tsx`, juba kasutusel — kopeeri nende impordistiil):

```tsx
// src/components/ppp/PppUsesDialog.tsx — toote registrikaart: kõik kasutusalad (kultuur, norm, kordi, vahe, ooteaeg, piirangud)
import { useEffect, useMemo, useState } from 'react';
import { api } from '../../services/api';
import { formatQty } from '../../services/format';
import { formatDateTimeTallinn } from '../../services/dateFormat';
import type { PppProductUsesDto } from '../../types/ppp';
import { Alert, Badge, Dialog, DialogContent, DialogHeader, DialogTitle, SearchInput, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../ui';

type Props = { productId: string; productName: string; crop?: string | null; onClose: () => void };

export function PppUsesDialog({ productId, productName, crop, onClose }: Props) {
  const [data, setData] = useState<PppProductUsesDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState(crop ?? '');
  useEffect(() => { api.pppUses(productId).then(setData).catch((e: Error) => setError(e.message)); }, [productId]);
  const rows = useMemo(() => (data?.uses ?? []).filter((u) => !q.trim() || u.cropLabel.toLowerCase().includes(q.trim().toLowerCase())), [data, q]);
  const dose = (u: PppProductUsesDto['uses'][number]) => (u.doseMax == null ? '—' : `${u.doseMin != null ? `${formatQty(u.doseMin)}–` : ''}${formatQty(u.doseMax)} ${u.unit}`);
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-5xl">
        <DialogHeader><DialogTitle>Kasutusalad: {productName}</DialogTitle></DialogHeader>
        {error && <Alert tone="error">{error}</Alert>}
        {data && (
          <>
            <p className="text-sm text-muted-foreground">
              Reg nr {data.product.regNo}
              {data.product.activeInRegister ? '' : <> · <Badge tone="danger">Registrist väljas</Badge></>}
              {data.product.authorizationEndsAt && ` · luba kuni ${data.product.authorizationEndsAt.split('-').reverse().join('.')}`}
              {data.registryAsOf && ` · registri seis ${formatDateTimeTallinn(data.registryAsOf)}`}
            </p>
            <SearchInput value={q} onChange={setQ} placeholder="Filtreeri kultuuri järgi" />
            <div className="max-h-[60vh] overflow-auto">
              <Table>
                <TableHeader><TableRow>
                  <TableHead>Kultuur</TableHead><TableHead>Koht</TableHead><TableHead numeric>Norm</TableHead><TableHead numeric>Kordi</TableHead>
                  <TableHead numeric>Vahe, p</TableHead><TableHead numeric>Ooteaeg, p</TableHead><TableHead>Piirangud</TableHead>
                </TableRow></TableHeader>
                <TableBody>
                  {rows.map((u, i) => (
                    <TableRow key={i}>
                      <TableCell>{u.cropLabel}{u.eppoCode ? ` (${u.eppoCode})` : ''}</TableCell>
                      <TableCell>{u.place}</TableCell>
                      <TableCell numeric>{dose(u)}</TableCell>
                      <TableCell numeric>{u.maxApplications ?? '—'}</TableCell>
                      <TableCell numeric>{u.minIntervalDays ?? '—'}</TableCell>
                      <TableCell numeric>{u.phiDays ?? '—'}</TableCell>
                      <TableCell className="max-w-md whitespace-normal text-xs">{u.restrictions || '—'}</TableCell>
                    </TableRow>
                  ))}
                  {!rows.length && <TableRow><TableCell colSpan={7}>Sobivaid kasutusalasid ei leitud</TableCell></TableRow>}
                </TableBody>
              </Table>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
```
(`formatQty` import tee: `grep -rn "export.*formatQty" src` ja kasuta seda moodulit. `SearchInput` prop-nimed kontrolli `ui/` failist.)

- [ ] **Step 6: Paneel** — `src/components/ppp/PppCheckPanel.tsx`:

```tsx
// src/components/ppp/PppCheckPanel.tsx — „Taimekaitse kontroll“: registri nõuete kontrolli tulemus kande- ja plaaniaknas
import { useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { formatDateTimeTallinn } from '../../services/dateFormat';
import { groupPppMessages, pppCounts } from '../../services/pppFormat';
import type { PppCheckRequest } from '../../types/ppp';
import { Alert, Badge, Button, HelpHint, SectionTitle } from '../ui';
import { PppUsesDialog } from './PppUsesDialog';
import { usePppCheck } from './usePppCheck';

type Props = { request: PppCheckRequest | null; compact?: boolean; cropName?: string | null };

export function PppCheckPanel({ request, compact, cropName }: Props) {
  const { loading, error, result, retry } = usePppCheck(request);
  const [uses, setUses] = useState<{ id: string; name: string } | null>(null);
  if (!request) return null; // materjalirida pole seotud registriga → plokki ei näidata
  const counts = result ? pppCounts(result.messages) : null;
  const groups = result ? groupPppMessages(result.messages) : [];
  return (
    <section className="grid gap-2 rounded-md border p-3" aria-live="polite">
      <SectionTitle><ShieldCheck className="size-4" /> Taimekaitse kontroll <HelpHint helpKey="works.ppp-check" inline /></SectionTitle>
      {error && <Alert tone="warning">Kontroll ei õnnestunud. <Button type="button" variant="link" size="sm" onClick={retry}>Proovi uuesti</Button></Alert>}
      {loading && !result && <p className="text-sm text-muted-foreground">Kontrollin…</p>}
      {result && counts && !counts.error && !counts.warning && <p className="text-sm text-emerald-700 dark:text-emerald-400">Registri nõuded täidetud ({result.checkedProducts} {result.checkedProducts === 1 ? 'toode' : 'toodet'})</p>}
      {groups.map((g) => (
        <div key={g.productId ?? 'general'} className="grid gap-1">
          {g.productName && (
            <div className="flex items-center gap-2 text-sm font-medium">
              {g.productName}
              {g.productId && <Button type="button" variant="link" size="sm" onClick={() => setUses({ id: g.productId!, name: g.productName! })}>Kasutusalad</Button>}
            </div>
          )}
          {g.messages.map((m, i) => (
            <div key={i} className="grid gap-0.5 text-sm">
              <div className="flex items-start gap-2">
                <Badge tone={m.severity === 'error' ? 'danger' : 'warning'} variant="soft">{m.severity === 'error' ? 'Rikkumine' : 'Hoiatus'}</Badge>
                <span>{m.message}</span>
              </div>
              {!compact && m.basis && <p className="pl-1 text-xs text-muted-foreground">{m.basis}</p>}
            </div>
          ))}
        </div>
      ))}
      {result?.registryAsOf && <p className="text-xs text-muted-foreground">Registri seis: {formatDateTimeTallinn(result.registryAsOf).slice(0, 10)}. Kontroll on abivahend, mitte ametlik otsus.</p>}
      {uses && <PppUsesDialog productId={uses.id} productName={uses.name} crop={cropName} onClose={() => setUses(null)} />}
    </section>
  );
}
```
NB: `pppCounts` tagastab `{ error, warning }` — kontrolli `src/services/pppFormat.ts` tegelikku kuju (Step 2 kood) ja kohanda; `groupPppMessages` elementide väljanimed samuti (`productId`, `productName`, `messages`).

- [ ] **Step 7: Kandeaken** — `src/components/FieldWorkEntryDialog.tsx`: impordid `PppCheckPanel`, `PppCheckRequest`; lisa pärast `const [busy, setBusy] = useState(false);\n  const [error, setError] = useState<string | null>(null);` memo:

```tsx
  // taimekaitse kontrolli päring: ainult taimekaitsetöö, ainult registriga seotud materjalidega; muud read lähevad kaasa, et ühikud ja normid klapiksid
  const pppRequest = useMemo<PppCheckRequest | null>(() => {
    if (activity !== PRIA_ACTIVITY.PLANT_PROTECTION || !date) return null;
    const lines = rows.filter((r) => r.articleId).map((r) => ({ articleId: Number(r.articleId), ratePerHa: parseNum(r.ratePerHa), quantity: parseNum(r.total) }));
    if (!lines.length) return null;
    return { mode: 'entry', fieldSeasonId: work.fieldSeasonId, fieldWorkId: work.id, entryId: entry?.id ?? null, date: isoDate(date), dateTo: null,
      startTime: startTime || null, endTime: endTime || null, areaHa: parseNum(areaHa), lines };
  }, [activity, date, startTime, endTime, areaHa, rows, work.fieldSeasonId, work.id, entry?.id]);
```
ja paneeli joonistus enne `{isHarvest && (\n              <section className={workFormSectionClass}>\n                <h4>Saak</h4>`:

```tsx
            <PppCheckPanel request={pppRequest} cropName={work.cropName} />
```
Kohanda: `date` hoitakse selles aknas sõnena (`pp.kk.aaaa` või ISO) — kasuta sama teisendust, mida salvestuspäring kasutab (otsi `handleSave`/`save` funktsioonist, kuidas `date` serveri formaati muudetakse, ja korda; `parseNum` tagastab `number | null`; kui `PRIA_ACTIVITY` pole imporditud, impordi `src/services/pria`). Paneel ei blokeeri salvestamist.

- [ ] **Step 8: Plaanivorm** — `src/components/FieldWorkPlanForm.tsx`: samamoodi memo (`mode: 'plan'`, `fieldWorkId: work?.id ?? null`, `date: dateFrom` ISO-na, `dateTo`, `startTime/endTime: null`, `areaHa`, `lines` = `rows` kus `articleId` on) ja paneel pärast „Planeeritud materjalid“ sektsiooni, enne `<Field label="Märkused" htmlFor="wp-notes">`:

```tsx
            <PppCheckPanel request={pppRequest} compact />
```
Tegevuse tingimus: `activity === PRIA_ACTIVITY.PLANT_PROTECTION && usesMaterials`. Kuupäevata plaan: `date: null` (server kontrollib ainult kultuuri ja normi).

- [ ] **Step 9: Kohtjuhend** — `src/help/helpRegistry.ts` `HELP_SPOTS`:

```ts
  'works.ppp-check': { area: 'Põllutööd', label: 'Taimekaitse kontroll', where: 'Põllutööd → kande/plaani aken → Taimekaitse kontroll', guideLink: 'guide.works' },
```
`docs/juhend/spots/works.ppp-check.html`:

```html
<p>Terise kontroll võrdleb taimekaitsekannet registri nõuetega (kultuur, norm, kordade arv, ooteaeg, puhver, kellaaeg). See on abivahend, mitte ametlik otsus, ega takista salvestamist.</p>
```

- [ ] **Step 10: Kontroll, ekraanipildid, commit**

```bash
SSH 'find src docs .gemini -name "._*" -delete; npx vitest run src/services src/help && npx tsc -b && npm run ui-audit'
SSH 'npx tsx scripts/shot.mts --user andresj --out /tmp/shots-ppp --do "click:.main-view-switch >> text=Põllutööd" --do wait:2500 /'
```
Ava taimekaitsekande muutmise aken ja plaani aken (lisa `--do` sammud nupu klikiks) ning vaata heledas ja tumedas teemas: punased/kollased teated loetavad, „Kasutusalad“ nupp avab akna, numbrid paremal. Paranda enne commiti.

```bash
SSH 'git add src docs && git commit -m "feat(ppp): taimekaitse kontroll kande- ja plaaniaknas

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"'
```

---

### Task 8: UI — märgid töölaual ja filter

**Files:**
- Modify: `src/components/FieldWorksBoard.tsx`

**Interfaces:**
- Consumes: `api.getPppChecks(year)` (Task 7), `pppTooltip`, `pppHasError`, `pppCounts`.
- Produces: kaardil iga kande ja plaani juures hoiatusmärk (punane kui rikkumine, muidu kollane) koos tooltipiga; töö tasemel märk, kui mõni kanne on punane; filter „Taimekaitse: hoiatusega“.

- [ ] **Step 1: Laadimine** — `FieldWorksBoard.tsx` olekusse:

```tsx
  const [ppp, setPpp] = useState<PppBatchChecks>({ entries: {}, works: {} });
```
`reload` funktsioonis laadi paralleelselt `api.getFieldWorks(year)` kõrval; viga ei tohi tööde laadimist peatada:

```tsx
    const [works, checks] = await Promise.all([
      api.getFieldWorks(year),
      api.getPppChecks(year).catch((e) => { console.error('Taimekaitse kontroll ebaõnnestus', e); return { entries: {}, works: {} } as PppBatchChecks; })
    ]);
    setPpp(checks);
```
(Kohanda olemasoleva `reload` struktuuriga: seal on `setWorks`/laadimisolekud juba; lisa ainult paralleelne kutse ja `setPpp`.)

- [ ] **Step 2: Märk** — väike abikomponent faili alguses:

```tsx
function PppMark({ messages }: { messages: PppMessage[] | undefined }) {
  if (!messages?.length) return null;
  const red = pppHasError(messages);
  return (
    <Tooltip content={<span className="whitespace-pre-line">{pppTooltip(messages)}</span>}>
      <TriangleAlert aria-label="Taimekaitse kontrolli märkus" className={`size-4 ${red ? 'text-red-600 dark:text-red-400' : 'text-amber-600 dark:text-amber-400'}`} />
    </Tooltip>
  );
}
```
`WorkCard`-is: iga `sortedEntries` rea lõppu `<PppMark messages={ppp.entries[String(entry.id)]} />`, plaanirea (töö ilma kanneteta) juures `<PppMark messages={ppp.works[String(work.id)]} />`, töö päisesse märk, kui ükski selle kanne ei ole tühi ja vähemalt üks on punane. Kasuta `Tooltip` komponendi tegelikke prop-e (`grep -rn "<Tooltip" src/components | head -3`).

- [ ] **Step 3: Filter** — olek `const [pppFilter, setPppFilter] = useState<'all' | 'warn'>('all');`. Filtririba juurde (olemasolevate `FilterClear`+`FilterSelect` kõrvale, sama mustriga):

```tsx
        <FilterClear active={pppFilter !== 'all'} onClear={() => setPppFilter('all')}>
          <FilterSelect value={pppFilter} onChange={(v) => setPppFilter(v as 'all' | 'warn')} label="Taimekaitse"
            options={[{ value: 'all', label: 'Taimekaitse: kõik' }, { value: 'warn', label: 'Taimekaitse: hoiatusega' }]} />
        </FilterClear>
```
`workMatches` (~472) lõppu:

```tsx
    if (pppFilter === 'warn') {
      const hasWarn = (ppp.works[String(w.id)]?.length ?? 0) > 0 || w.entries.some((e) => (ppp.entries[String(e.id)]?.length ?? 0) > 0);
      if (!hasWarn) return false;
    }
```
(`FilterClear`/`FilterSelect` prop-nimed kopeeri olemasolevatest kasutustest samas failis.) „Filtri tühistus“ (kõikide filtrite nullimine, kui see on olemas) lisa `setPppFilter('all')`.

- [ ] **Step 4: Kontroll, ekraanipildid, commit**

```bash
SSH 'find src -name "._*" -delete; npx tsc -b && npm run ui-audit'
SSH 'npx tsx scripts/shot.mts --user andresj --out /tmp/shots-ppp --do "click:.main-view-switch >> text=Põllutööd" --do wait:2500 /'
```
Vaata heledas ja tumedas: märgid kaardil, tooltip, filter töötab (ainult hoiatusega tööd).

```bash
SSH 'git add src/components/FieldWorksBoard.tsx && git commit -m "feat(ppp): taimekaitse märgid ja filter põllutööde nimekirjas

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"'
```

---

### Task 9: UI — kultuuri registrivaste ja artikli „Kasutusalad“

**Files:**
- Create: `src/components/ppp/PppCropLabelsSelect.tsx`
- Modify: `src/components/CropRegisterModal.tsx`, `src/components/ArticleFormDialog.tsx`

**Interfaces:**
- Consumes: `api.pppCropLabels`, `PppUsesDialog` (Task 7), `Crop.pppCropLabels` (Task 3).
- Produces: `<PppCropLabelsSelect value onChange auto all />` (mitmikvalik); kultuuri vormis väli „Taimekaitse registri kultuurid“; artikli vormis nupp „Kasutusalad“.

- [ ] **Step 1: Mitmikvalik** — `src/components/ppp/PppCropLabelsSelect.tsx`:

```tsx
// src/components/ppp/PppCropLabelsSelect.tsx — kultuuri vaste taimekaitseregistri kultuuridega (tühi = automaatne)
import { useMemo, useState } from 'react';
import { X } from 'lucide-react';
import { Badge, SearchInput } from '../ui';

type Props = { value: string[]; onChange: (v: string[]) => void; auto: string[]; all: string[] };

export function PppCropLabelsSelect({ value, onChange, auto, all }: Props) {
  const [q, setQ] = useState('');
  const options = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const pool = all.filter((l) => !value.includes(l) && (!needle || l.toLowerCase().includes(needle)));
    // automaatsed soovitused ülal
    return [...pool.filter((l) => auto.includes(l)), ...pool.filter((l) => !auto.includes(l))].slice(0, 30);
  }, [all, auto, value, q]);
  return (
    <div className="grid gap-2">
      <div className="flex flex-wrap gap-1">
        {value.map((l) => (
          <Badge key={l} tone="info" variant="soft" className="gap-1">
            {l}
            <button type="button" aria-label={`Eemalda ${l}`} onClick={() => onChange(value.filter((x) => x !== l))}><X className="size-3" /></button>
          </Badge>
        ))}
        {!value.length && <span className="text-sm text-muted-foreground">Automaatne: {auto.length ? auto.join(', ') : 'vaste puudub'}</span>}
      </div>
      <SearchInput value={q} onChange={setQ} placeholder="Otsi registri kultuuri" />
      {q.trim() && (
        <ul className="max-h-40 overflow-auto rounded-md border text-sm">
          {options.map((l) => (
            <li key={l}><button type="button" className="w-full px-2 py-1 text-left hover:bg-muted" onClick={() => { onChange([...value, l]); setQ(''); }}>{l}{auto.includes(l) ? ' · soovitus' : ''}</button></li>
          ))}
          {!options.length && <li className="px-2 py-1 text-muted-foreground">Midagi ei leitud</li>}
        </ul>
      )}
    </div>
  );
}
```

- [ ] **Step 2: Kultuuri vorm** — `CropRegisterModal.tsx`: olek `const [editPppLabels, setEditPppLabels] = useState<string[]>([]);` (algväärtus kultuuri avamisel `crop.pppCropLabels ?? []`, samas kohas, kus `editCropPria` seatakse), `const [pppRef, setPppRef] = useState<PppCropLabelsDto>({ auto: [], all: [] });` ja efekt, mis laeb `api.pppCropLabels({ name: editCropName, priaName: editCropPria, group: editCropGroup, winter: editCropIsWinter })` (viivitus 400 ms; vigade korral jäta tühi). Väli enne `<Field label="PRIA nimetus" htmlFor="crop-pria-name" span="full">`:

```tsx
            <Field label="Taimekaitse registri kultuurid" htmlFor="crop-ppp-labels" span="full">
              <PppCropLabelsSelect value={editPppLabels} onChange={setEditPppLabels} auto={pppRef.auto} all={pppRef.all} />
            </Field>
```
Salvestusel (`updatedCrop` ~249) lisa `pppCropLabels: editPppLabels`.

- [ ] **Step 3: Artikli vorm** — `ArticleFormDialog.tsx` ~259 `PriaRegistrySelect`-i (registryKind `PLANT_PROTECTION`) kõrvale, kui `registry` on valitud (`registry.id` = toote id):

```tsx
            {registry?.id && <Button type="button" variant="outline" size="sm" onClick={() => setPppUses({ id: String(registry.id), name: registry.name })}>Kasutusalad</Button>}
            {pppUses && <PppUsesDialog productId={pppUses.id} productName={pppUses.name} onClose={() => setPppUses(null)} />}
```
koos olekuga `const [pppUses, setPppUses] = useState<{ id: string; name: string } | null>(null);` ja impordiga. Muutuja nimed (`registry`) kohanda faili tegeliku nimega.

- [ ] **Step 4: Kontroll, ekraanipildid, commit**

```bash
SSH 'find src -name "._*" -delete; npx tsc -b && npm run ui-audit'
```
Ekraanipildid kultuuride registri ja artikli aknast (heledas ja tumedas): chipid, soovitused, „Automaatne: …“ tekst.

```bash
SSH 'git add src/components && git commit -m "feat(ppp): kultuuri registrivaste valik ja artikli kasutusalad

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"'
```

---

### Task 10: AI ühendus (MCP)

**Files:**
- Create: `src/server/mcp/tools/plantProtection.ts`, `src/server/mcp/tools/plantProtection.test.ts`
- Modify: `src/server/mcp/server.ts`, `src/server/mcp/instructions.ts`, `src/server/mcp/tools/works.ts`, `src/server/mcp/tools/fieldWorkEdit.ts`

**Interfaces:**
- Consumes: `checkPppForSeasons`, `pppMessagesForEntry`, `pppMessagesForWork`, `runPppCheck` (Task 5–6); `defineTool`, `pickOne`, `resolveFieldSeason`, `parseDateInput`, `fmtDate`, `ToolInputError`.
- Produces: tööriistad `check_plant_protection` (väli, aasta, kuupäev, plaan?, kellaajad, tooted `[{article, ratePerHa}]`) ja `get_plant_protection_uses` (toode nime/reg nr järgi, kultuuri filter); `pppResponseField(load)`; `create_work_entry`, `create_field_work`, `update_field_work` vastustes `plantProtectionChecks`; `list_work_entries` ridades `plantProtection: { errors, warnings }` (+ `includeChecks`).

- [ ] **Step 1: Test (kirjuta enne)** — `src/server/mcp/tools/plantProtection.test.ts`; kopeeri `connect`/`call` abid ja `createTestTenant` kasutus failist `src/server/mcp/mcp.test.ts` ning kasuta Task 5 seemet:

```ts
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
// connect/call: kopeeri mcp.test.ts algusest (handleMcpRequest + juhuslik port)
import { createTestTenant, type TestTenant } from '../testTenant';
import { seedPpp, cleanupPpp, type PppSeed } from '../../ppp/pppTestData';

describe('taimekaitse MCP tööriistad', () => {
  let t: TestTenant; let s: PppSeed;
  beforeAll(async () => { t = await createTestTenant('pppm'); s = await seedPpp(t); });
  afterAll(async () => { await cleanupPpp(s.regNo); await t.cleanup(); });

  it('check_plant_protection tagastab punased ja kollased teated', async () => {
    const r = await call(t.plainKey, 'check_plant_protection', { field: t.fieldName, year: 2026, date: '2026-06-25', startTime: '10:00', endTime: '11:00', products: [{ article: t.articleName, ratePerHa: 0.5 }] });
    expect(r.counts.errors).toBeGreaterThanOrEqual(4);
    expect(r.messages.map((m: any) => m.code)).toEqual(expect.arrayContaining(['DOSE_ABOVE_MAX', 'POLLINATOR_TIME', 'WATER_BUFFER']));
  });
  it('artikkel ilma registriseoseta annab selge vea', async () => {
    const r = await call(t.plainKey, 'check_plant_protection', { field: t.fieldName, year: 2026, date: '2026-06-25', products: [{ article: 'zz-tundmatu', ratePerHa: 1 }] }, true);
    expect(JSON.stringify(r)).toMatch(/Artikkel|artikkel/);
  });
  it('get_plant_protection_uses annab kasutusalad', async () => {
    const r = await call(t.plainKey, 'get_plant_protection_uses', { product: s.regNo, crop: 'Kaer' });
    expect(r.uses[0]).toMatchObject({ cropLabel: 'Kaer', unit: 'l/ha', phiDays: 35 });
  });
});
```
(`call(..., expectError)` allkiri ja `t.fieldName`/`t.articleName` väljad kohanda `mcp.test.ts`/`testTenant.ts` tegelikule kujule; kui nime-välju pole, loe need `prisma`-st.) Käivita: `SSH 'npx vitest run src/server/mcp/tools/plantProtection.test.ts'` → FAIL.

- [ ] **Step 2: Tööriistad** — `src/server/mcp/tools/plantProtection.ts` (muster: `defineTool({ name, title, description, input, readOnly, when, run })`, ava lähedane fail nt `tools/fields.ts` ja kopeeri `when` väärtus lugemistööriistadele):

```ts
// src/server/mcp/tools/plantProtection.ts — taimekaitse registri kontroll AI ühenduses
import { z } from 'zod';
import { prisma } from '../../db.ts';
import { defineTool } from '../defineTool.ts';
import { fmtDate, parseDateInput, pickOne, ToolInputError, tallinnYear } from '../format.ts';
import { resolveFieldSeason } from './fields.ts';
import { runPppCheck } from '../../ppp/check.ts';
import type { PppMessage } from '../../../types/ppp.ts';

const counts = (ms: PppMessage[]) => ({ errors: ms.filter((m) => m.severity === 'error').length, warnings: ms.filter((m) => m.severity === 'warning').length });

/** Lisab kirjutavate tööriistade vastusesse `plantProtectionChecks`, kui see on kasutatav; kontrolli viga ei tohi salvestust ebaõnnestuda. */
export async function pppResponseField(load: () => Promise<PppMessage[] | undefined>): Promise<{ plantProtectionChecks?: PppMessage[] }> {
  try { const ms = await load(); return ms ? { plantProtectionChecks: ms } : {}; } catch { return {}; }
}

export const plantProtectionTools = [
  defineTool({
    name: 'check_plant_protection',
    title: 'Kontrolli taimekaitset',
    description: 'Kontrollib kavandatavat või tehtud taimekaitsekannet registri nõuete vastu (luba, kultuur, kulunorm, kordade arv ja vahe, ooteaeg, puhver veekogust, tolmeldajate pritsimisaeg). Tagastab punased (rikkumine) ja kollased (hoiatus) teated koos aluse tekstiga. Kontroll on abivahend, mitte ametlik otsus.',
    input: z.object({
      field: z.string().describe('Põllu nimi või number'),
      year: z.number().int().optional(),
      date: z.string().describe('Kuupäev (YYYY-MM-DD)'),
      plan: z.boolean().optional().describe('true = planeeritav töö (kellaaja ja puhvri kontrolli ei tehta)'),
      startTime: z.string().optional(), endTime: z.string().optional(),
      products: z.array(z.object({ article: z.string(), ratePerHa: z.number() })).min(1)
    }),
    readOnly: true,
    run: async (i) => {
      const year = i.year ?? tallinnYear();
      const season = await resolveFieldSeason(i.field, year);
      const date = parseDateInput(i.date);
      const lines: { articleId: number; ratePerHa: number }[] = [];
      for (const p of i.products) {
        const arts = await prisma.article.findMany({ where: { name: { contains: p.article, mode: 'insensitive' } }, select: { id: true, name: true, code: true, priaPlantProtectionId: true }, take: 20 });
        const a = pickOne('artikkel', p.article, arts.map((x) => ({ id: x.id, label: x.name, keys: [x.name, x.code ?? ''] })));
        const full = arts.find((x) => x.id === a.id)!;
        if (!full.priaPlantProtectionId) throw new ToolInputError(`Artikkel „${full.name}“ pole taimekaitsevahendite registriga seotud`);
        lines.push({ articleId: full.id, ratePerHa: p.ratePerHa });
      }
      const r = await runPppCheck({ mode: i.plan ? 'plan' : 'entry', fieldSeasonId: Number(season.id), date: date.toISOString().slice(0, 10), startTime: i.startTime ?? null, endTime: i.endTime ?? null, areaHa: null, lines });
      return { field: season.label, date: fmtDate(date), messages: r.messages, checkedProducts: r.checkedProducts, registryAsOf: r.registryAsOf, counts: counts(r.messages), note: 'Kontroll on abivahend, mitte ametlik otsus.' };
    }
  }),
  defineTool({
    name: 'get_plant_protection_uses',
    title: 'Taimekaitsevahendi kasutusalad',
    description: 'Taimekaitsevahendi registrikaart: kultuurid, normid, kordade arv, vahe, ooteaeg ja piirangud. Toode nime või registreerimisnumbri järgi; valikuline kultuuri filter.',
    input: z.object({ product: z.string(), crop: z.string().optional() }),
    readOnly: true,
    run: async (i) => {
      const cands = await prisma.priaPlantProtectionProduct.findMany({ where: { OR: [{ name: { contains: i.product, mode: 'insensitive' } }, { regNo: i.product }] }, take: 20 });
      const pick = pickOne('toode', i.product, cands.map((p) => ({ id: p.id, label: p.name, keys: [p.name, p.regNo] })));
      const p = await prisma.priaPlantProtectionProduct.findUnique({ where: { id: String(pick.id) }, include: { uses: { orderBy: [{ place: 'asc' }, { cropLabel: 'asc' }] } } });
      const uses = p!.uses.filter((u) => !i.crop || u.cropLabel.toLowerCase().includes(i.crop.toLowerCase()));
      return { product: p!.name, regNo: p!.regNo, activeInRegister: p!.activeInRegister, authorizationEndsAt: p!.authorizationEndsAt?.toISOString().slice(0, 10) ?? null,
        uses: uses.map(({ id: _id, productId: _pid, ...u }) => u) };
    }
  })
];
```
NB: `defineTool` import-tee, `pickOne` tegelik allkiri ja `resolveFieldSeason` tagastus (`{id,label}`) kontrolli failidest `src/server/mcp/format.ts`, `tools/fields.ts` ja olemasolevast tööriistast; `tsc -b` annab vigadest teada.

- [ ] **Step 3: Registreerimine ja juhis**

`src/server/mcp/server.ts`: `import { plantProtectionTools } from './tools/plantProtection.ts';` ja lisa `...plantProtectionTools` massiivi `ALL_TOOLS`. `src/server/mcp/instructions.ts` `DEFAULT_MCP_INSTRUCTIONS`: enne rida `- Artikkel (list_articles, create_article)`:

```
- Taimekaitse kontroll (check_plant_protection, get_plant_protection_uses): kontrollib taimekaitsekannet ja -plaani registri nõuete vastu (luba, kultuur, kulunorm, kordade arv, ooteaeg, puhver, tolmeldajad); kande/plaani loomise ja muutmise vastuses on väli plantProtectionChecks.
```
ja enne rida `- Mullaproovid: laborite`, kriitilise reeglina:

```
- Taimekaitsekande hoiatused (plantProtectionChecks) näita kasutajale alati, punased enne, koos basis tekstiga; kontroll on abivahend, mitte ametlik otsus.
```
(Kui juhise tekst on rakenduses adminis muudetav ja vana tekst salvestatud, vaata, kuidas olemasolevad lisandused on uuendatud — tavaliselt piisab vaikeväärtuse muutmisest.)

- [ ] **Step 4: Vastuste integratsioon**

`works.ts`: `import { pppResponseField } from './plantProtection.ts'; import { pppMessagesForEntry, pppMessagesForWork } from '../../ppp/batch.ts';`

- `create_work_entry` tagastus: pärast `id: saved.id,\n        fieldWorkId: saved.fieldWork.id,` lisa `...(await pppResponseField(() => pppMessagesForEntry(saved.id))),`.
- `create_field_work` tagastus: pärast `id: saved.id,\n        year: y,` lisa `...(await pppResponseField(() => pppMessagesForWork(saved.id))),`.
- `list_work_entries`: `select`-i lisa `fieldWork: { select: { fieldSeasonId: true, … } }` (kui valik juba on, lisa ainult `fieldSeasonId`); sisend `includeChecks: z.boolean().optional()`; pärast ridade lugemist `const batch = await checkPppForSeasons([...new Set(rows.map((r) => r.fieldWork.fieldSeasonId))])` ning igale taimekaitseraktile `plantProtection: { errors, warnings, ...(i.includeChecks ? { messages } : {}) }` (võtmeks `batch.entries[String(r.id)]`; ridu, mida batchis ei ole, ei märgita).
`fieldWorkEdit.ts` `update_field_work`: asenda tagastus

```ts
      const out = workOut((await loadWork(id))!, await loadClassifierIndex());
      return { ...out, ...(await pppResponseField(() => pppMessagesForWork(id))) };
```

- [ ] **Step 5: Kontroll ja commit**

```bash
SSH 'find src .gemini -name "._*" -delete; npx vitest run src/server/mcp && npx tsc -b'
```
Oodatud: PASS, sh juhise test (iga tööriista nimi esineb juhises; mainitud `check_*`/`get_*` nimed on olemas).

```bash
SSH 'git add src/server/mcp && git commit -m "feat(ppp): taimekaitse kontroll AI ühenduses

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"'
```

---

### Task 11: Release note, täiskontroll, release ja Loisu kontroll

**Files:**
- Create (ajutine, ei commiti): `.superpowers/tmp/ppp-loisu-check.mts`
- Modify: `changelog/unreleased.jsonl` (käsuga), vajadusel `src/server/ppp/cropMatch.ts`

- [ ] **Step 1: Release note**

```bash
SSH 'npm run note -- --type feature --area "Põllutööd" "Taimekaitsekande juures kontrollitakse registri nõudeid"'
SSH 'git add changelog/unreleased.jsonl && git commit -m "docs: taimekaitse kontrolli release note

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"'
```

- [ ] **Step 2: Täiskontroll**

```bash
SSH 'find src docs .gemini -name "._*" -delete; npx vitest run'
SSH 'npx tsc -b && npm run ui-audit'
```
Oodatud: kõik testid rohelised, tsc vigadeta, `ui-audit` ilma uute rikkumisteta (OOM korral `NODE_OPTIONS=--max-old-space-size=4096`).

- [ ] **Step 3: Release** (pika kestusega, käivita taustal)

```bash
SSH 'npm run release'
```
Pärast releasei: esimene päris registri laadimine (kasutusalad):

```bash
SSH 'npx tsx -e "import \"dotenv/config\"; import {runRegistryLoad} from \"./src/server/pria/registries.ts\"; await runRegistryLoad(undefined,{force:true}); process.exit(0)"'
SSH 'set -a && . ./.env && set +a && psql "${MIGRATE_DATABASE_URL%%\?*}" -tc "select count(*) from pria_plant_protection_uses; select source,row_count,unread_fields,last_error from pria_registry_syncs where source='"'"'PLANT_PROTECTION'"'"'"'
```
Oodatud: ~6252 rida, `unread_fields` ≈ 403, `last_error` tühi.

- [ ] **Step 4: Loisu 2026 kontroll (ainult lugemine)** — `.superpowers/tmp/ppp-loisu-check.mts`:

```ts
import 'dotenv/config';
import { prisma, runAsTenant } from '../../src/server/db.ts';
import { PRIA_ACTIVITY } from '../../src/services/pria.ts';
import { checkPppForSeasons } from '../../src/server/ppp/batch.ts';
import { PPP_CODE_LABEL } from '../../src/types/ppp.ts';

await runAsTenant('tenant-loisu-agro', async () => {
  const seasons = await prisma.fieldSeason.findMany({
    where: { year: 2026, fieldWorks: { some: { workType: { priaCode: PRIA_ACTIVITY.PLANT_PROTECTION } } } },
    select: { id: true, crop: true, field: { select: { name: true } },
      fieldWorks: { where: { workType: { priaCode: PRIA_ACTIVITY.PLANT_PROTECTION } }, select: { id: true, entries: { select: { id: true, date: true } } } } }
  });
  const b = await checkPppForSeasons(seasons.map((s) => s.id));
  const red: Record<string, number> = {}; const yellow: Record<string, number> = {}; const examples: string[] = []; const cropMiss: Record<string, number> = {};
  for (const s of seasons) for (const w of s.fieldWorks) for (const e of w.entries) {
    for (const m of b.entries[String(e.id)] ?? []) {
      const bag = m.severity === 'error' ? red : yellow;
      bag[m.code] = (bag[m.code] ?? 0) + 1;
      if (m.code === 'CROP_NOT_ALLOWED') cropMiss[`${s.crop} → ${m.productName}`] = (cropMiss[`${s.crop} → ${m.productName}`] ?? 0) + 1;
      if (m.severity === 'error' && examples.length < 5) examples.push(`${s.field?.name} ${e.date.toISOString().slice(0, 10)} ${m.productName ?? ''}: ${m.message}`);
    }
  }
  console.log('kandeid:', seasons.flatMap((s) => s.fieldWorks.flatMap((w) => w.entries)).length);
  console.log('PUNASED', Object.entries(red).map(([c, n]) => `${PPP_CODE_LABEL[c as keyof typeof PPP_CODE_LABEL] ?? c}: ${n}`));
  console.log('KOLLASED', Object.entries(yellow).map(([c, n]) => `${PPP_CODE_LABEL[c as keyof typeof PPP_CODE_LABEL] ?? c}: ${n}`));
  console.log('5 näidet:\n' + examples.join('\n'));
  console.log('Kultuur ei sobi (kultuur → toode):', Object.entries(cropMiss).sort((a, b) => b[1] - a[1]).slice(0, 15));
}, 'ppp-check-script');
process.exit(0);
```
(Põllu nime väli ja `runAsTenant` argumendid kontrolli skeemist ja `src/server/db.ts`-st.) Käivita: `SSH 'npx tsx .superpowers/tmp/ppp-loisu-check.mts'`. Oodatud: kokkuvõte (punaste/kollaste arvud koodide kaupa + 5 näidet).

- [ ] **Step 5: Põhjuste analüüs**

Kui paljud punased jagavad ühe põhjuse — eriti `CROP_NOT_ALLOWED` sama kultuuriga (nt „Talinisu“, „Suvioder“, „Kaer“ ei leia registris vastet) — **paranda vaste enne valmisoleku kinnitamist**: lisa `PPP_GROUP_LABELS`/`PPP_NAME_ALIASES` kirjed `src/server/ppp/cropMatch.ts`-i, lisa vastav test `cropMatch.test.ts`-i, käivita `npx vitest run src/server/ppp`, commit, `npm run release` uuesti ja korda Step 4. Kui punased on päriselt tõesed (norm, ooteaeg), jäta need aruandesse.

- [ ] **Step 6: Lõpparuanne**

Aruande sisu: kontrollitud kannete arv, punased/kollased koodide kaupa, 5 näidet, tehtud vastekorrektsioonid, release'i versioon. Ajutist skripti (`.superpowers/tmp`) ei commiti.

---

## Eneseülevaatus spec'i vastu

- **Neli kontrollirühma** (luba, kultuur+norm, kordade arv/vahe/ooteaeg, puhver+tolmeldajad): Task 4 reeglid 1–7, testid sama failis.
- **Tabelid ja veerud, laadija:** Task 1 (skeem, backfill) ja Task 2 (parser, delete+insert, `inactiveSince`, `unreadFields`, admin veerg, kaitse tühja allika vastu).
- **Kultuuri vaste:** Task 3 (automaatne + käsitsi `pppCropLabels`), UI Task 9.
- **Kontrolli arvutus ja API:** Task 5 (üksik) ja Task 6 (nimekiri, kasutusalad, kultuurisildid); lugemisrežiim ja tugiseanss Task 5 Step 4.
- **UI:** kandeaken ja plaanivorm Task 7; nimekiri ja filter Task 8; kultuur ja artikkel Task 9; kohtjuhend Task 7 Step 9.
- **MCP ja juhise test:** Task 10.
- **Release note, kontrollid, Loisu käsitsi kontroll:** Task 11.
- **Väljas (spec'i järgi):** salvestamise blokeerimine, PRIA-sse saatmise piirang, ajalooline kontrolli salvestus, registri väliste toodete kontroll, kasvuhoone/siseruumide kasutusalade kontroll — ei ole plaanis.
- **Ebaselgused ja valikud** on loetletud aruandes (kasvuhoonerea hoidmine, Kulunorm1-ainult, tolmeldajate tingimuslause, veepuhvri lausete tuvastus, „leebeim“ reegel nullidega, ooteaja mõõtmine, ajaloo järjestus, kuupäevata plaan, registri vanuse hoiatus).
