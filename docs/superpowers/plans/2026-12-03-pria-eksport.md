# PRIA e-põlluraamatusse eksport (1. etapp: tegevused) — teostusplaan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Terise põllutööde kanded saab koondvaatest saata PRIA e-põlluraamatusse tegevustena (lisada, üle kirjutada, kustutada) X-tee REST teenuste kaudu; kuni X-tee ligipääsuni töötab kõik PRIA aseaine (mock) vastu.

**Architecture:** Kogu PRIA loogika on kaustas `src/server/pria/`: vahetatav ühenduskiht (`PriaTransport`: X-tee või mock), puhas sisu ehitaja (kanne → PRIA tegevus(ed) või takistused), räsi, puhas saatmisplaan ja selle täitja, põldude/tegevuste sidumine. Saatmise seis on tabelis `pria_activity_syncs` (üks rida kande osa kohta); kuvatav staatus arvutatakse jooksvalt ehitaja + räsi põhjal. Registrid (taimekaitsevahendid, väetised, sordid, klassifikaatorid) on platvormi tasemel tabelid, avaandmete XML-id laetakse öösel.

**Tech Stack:** Node 22 + TypeScript, Prisma 6 (Postgres, RLS), vitest (päris andmebaas, ajutine ettevõte), React 19 + Vite + Tailwind/shadcn (`src/components/ui`), proj4, @turf/turf, uus sõltuvus `fast-xml-parser`.

**Spec:** `docs/superpowers/specs/2026-12-03-pria-eksport-design.md` (loe enne alustamist läbi). PRIA juhend: „E-põlluraamatu X-tee teenused“ v0.12 (PDF on kasutaja käes). Kõik vajalikud väljanimed, koodid ja reeglid on selles plaanis koodina kirjas.

## Global Constraints

- Kood asub serveris: kõik käsud `ssh debian@uvn-243-120.tll07.zonevs.eu 'cd /home/debian/teris && …'`. Kohalik `/Users/andresj/Progemine/teris` on sshfs-mount — faile võib muuta kohapeal, käske (npm, npx, git, psql) jooksuta ssh kaudu.
- Identifikaatorid (failid, tabelid, väljad, URL-id, CSS) inglise keeles; kommentaarid ja UI tekst eesti keeles. PRIA JSON-väljad jäävad PRIA nimedega (`andmevahetuseId`, `pindala` …).
- UI: kuupäevad `pp.kk.aaaa` (ja `HH:MM`) Tallinna ajas, mitte natiivne `type=date`; numbrid paremale (`className="num"`), kogused `formatQty`; iga filter `FilterClear` sees; komponendid `src/components/ui/` alt.
- Testid: vitest, kõrvuti failiga `*.test.ts`; andmebaasi testid loovad ajutise ettevõtte (`test-tenant-<nimi>-${process.pid}`) ja kustutavad selle `afterAll`-is. Käivitus: `ssh … 'cd /home/debian/teris && npx vitest run <failid>'`.
- Skeemimuudatus: `npx prisma db push` (ilma `--accept-data-loss`; kui Prisma küsib andmekao kinnitust, PEATU ja küsi kasutajalt). Uued ettevõttepõhised tabelid lisa `scripts/tenancy/02-rls.sql` loendisse ja käivita see ning `05-tenant-fk-triggers.mts`.
- `Tenant` ja `platform_settings` loetakse/kirjutatakse ainult `authDb()` kaudu (rakenduse rollil pole neile õigust).
- PRIA kuupäevaaken: hooaja `aasta` korral `aasta-1-07-01 … aasta+1-02-09`. Pindala ≤ 2× põllu pindala. Märkused ≤ 1500 märki. Tooteni vabatekst ≤ 256 märki.
- `X-Road-UserId` = 2-täheline riigikood (`EST→EE`, `FIN→FI`, `LVA→LV`, `LTU→LT`) + isikukood. `X-Road-Client` = `INSTANCE/CLASS/MEMBER/SUBSYSTEM`.
- Saatmisõigus: kliendil `onSisestamiseOigus || onEsitamineOigus || onTaielikVolitus`. Õiguse päringu tulemus kehtib 1 h.
- Commit iga ülesande lõpus; sõnumi lõpus rida `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Kliendile nähtav muudatus → rida `changelog/unreleased.jsonl` käsuga `npm run note -- --type <feature|improvement|fix> --area "<Valdkond>" "<tekst>"` (valdkonnad: `Põllutööd`, `Laoarvestus`, `Kultuurid`, `Kasutajaliides` …). Sisemisi muudatusi ära lisa.
- Lõpus: `npm run release` serveris (Task 12).
- Alamagendid: plaanid/ülevaatused `sonnet`, lihtsad parandused `haiku`; Opust mitte.

## Teadaolevad ebakindlused (kontrollitakse ee-testis, Task 12 kontrollskript)

PRIA juhend jätab mõne vormingu lahtiseks. Iga otsus on koondatud ühte kohta, et ee-testi tulemuse järgi muuta üht faili:

| Küsimus | Valik selles plaanis | Ainus muutmiskoht |
|---|---|---|
| Otspunktide teed (`/esindatavad`, `/pollud`, `/tegevus`) | `paths.ts` konstandid; juhend nimetab ainult `/klassifikaator`, `/yhik`, `/tegevus` | `src/server/pria/paths.ts` |
| `algus`/`lopp` sisendvorming („Timestamp“) | millisekundid alates 1970 UTC (sama mis vastuses) | `toPriaTime()` failis `paths.ts` |
| `lisaomadused` kuju (juhendis „Array“, alamväljad nimega) | objekt: `{ vaetamine: [...] }` | `wrapExtras()` failis `buildActivity.ts` |
| Külvi sortide võti (`Sordid` vs `sordid`) | `sordid` | `buildActivity.ts` konstant `SOWING_VARIETIES_KEY` |
| Kustutamise ID-de edastus | päringuparameeter korduvana `andmevahetuseId=a&andmevahetuseId=b` | `XRoadTransport.deleteActivities` |
| Tegevuse POST olemasoleva `andmevahetuseId`-ga | ei looda duplikaati: enne korduskatset GET + PUT | `sync.ts` (`resolveUncertain`) |
| `TEGEVUS` koodid peale 7 juhendis nimetatu (künd jms) | tulevad `/klassifikaator?kood=TEGEVUS`-ist esimesel X-tee toomisel; kuni selleni annab ehitaja takistuse „PRIA tegevuse kood puudub“ | `classifierSeed.ts` |

## Kõrvalekalded spetsifikatsioonist (teadlikud)

- `PriaSyncStatus` saab lisaks väärtuse `SENDING` (rida salvestatakse enne POST-i), et kaotsi läinud vastuse korral oleks `exchangeId` teada. Spetsifikatsiooni korduskatse loogika vajab seda.
- Platvormi režiim on `off | mock | xroad` (vaikimisi `off`): tootmises ei tohi PRIA nupud enne seadistamist midagi teha.
- Lisatabel `PriaYearState` (ettevõte + aasta): viimane toomine ja „Ainult PRIA-s“ loend. Asendab „vähemalt üks toomine“ kontrolli.
- Külvirida saab lisaks välja `priaUndersown Boolean?` (allakülv), sest hooaja `undersowing` ei ütle, milline rida on allakülv.
- Ümberkülv (`priaResown = true`) annab 1. etapis takistuse „Ümberkülvi põhjus (seire) tuleb PRIA-s märkida käsitsi“ — seiretulemust kandel ei hoita.
- Koondvaate rida = kanne (osade arv näidatakse reas), mitte osa.
- Kande kustutamine märgib saatmise read `PENDING_DELETE` andmebaasi trigeriga (katab ka kaskaadkustutused).

## Failide kaart

**Uued (server, `src/server/pria/`):**
- `types.ts` — PRIA JSON tüübid (DTO-d), `PriaUser`, vead `PriaUnavailableError`, `PriaRequestError`.
- `paths.ts` — otspunktid, `toPriaTime()`, `countryCode2()`.
- `settings.ts` — platvormi seaded (`pria.*` võtmed `platform_settings`-is).
- `transport.ts` — liides `PriaTransport`, `XRoadTransport`, `getTransport()`.
- `mockTransport.ts` — `MockPriaTransport` (juhendi kontrollid), demo-seemne funktsioon.
- `geometry.ts` — EPSG:3301 ↔ WGS84.
- `classifierSeed.ts` — juhendist teadaolevad koodid (`source = SEED`).
- `classifiers.ts` — klassifikaatorite indeks (`code(group, nimiVõiKood)`), PRIA-st värskendamine.
- `registries.ts` — avaandmete XML parserid, sünkroniseerimine, öine ajasti.
- `time.ts` — Tallinna päeva alguse/lõpu millisekundid, kuupäevaakna kontroll.
- `buildActivity.ts` — puhas sisu ehitaja.
- `hash.ts` — stabiilne räsi PRIA-sse minevatest väljadest.
- `context.ts` — andmebaasist ehitaja sisendite laadimine.
- `fieldMatch.ts` — puhas põldude sidumine.
- `activityMatch.ts` — puhas PRIA tegevuste ↔ kannete sidumine.
- `fetchPria.ts` — „Too PRIA andmed“.
- `plan.ts` — puhas saatmisplaan + kande staatus.
- `sync.ts` — saatmise täitja.
- `access.ts` — isikukood, esindatavad, õigus, kliendi valik, 1 h vahemälu.
- `priaApi.ts` — `/api/pria/*` teekonnad.
- `registryMatch.ts` — artiklite/sortide nimevasted registritega.
- `__fixtures__/` — XML näidised.

**Uued (klient):**
- `src/types/pria.ts` — API tüübid.
- `src/services/personalCode.ts` — isikukoodi kontroll.
- `src/components/WorksTabs.tsx` — Põllutööd: „Tööd“ | „PRIA“.
- `src/components/pria/PriaExportView.tsx`, `PriaFieldLinkDialog.tsx`, `PriaStatusBadge.tsx`, `ShapePreview.tsx`, `PriaRegistrySelect.tsx`, `PriaArticleMatchDialog.tsx`, `PersonalCodeDialog.tsx`.
- `src/admin/PriaAdminView.tsx`.

**Uued (skriptid):** `scripts/pria/01-entry-delete-trigger.sql`, `scripts/pria/eetest-check.mts`.

**Muudetavad:** `prisma/schema.prisma`, `scripts/tenancy/02-rls.sql`, `package.json`, `src/server/apiHandler.ts`, `src/server/platformApi.ts`, `src/server/prod.ts`, `src/server/authGate.ts`, `src/server/fieldWorks.ts` (kande salvestus: uued väljad), `src/services/api.ts`, `src/types/fieldWork.ts`, `src/types/auth.ts`, `src/App.tsx`, `src/components/FieldWorkEntryDialog.tsx`, `src/components/ArticleFormDialog.tsx`, `src/components/ArticlesView.tsx`, `src/components/CropRegisterModal.tsx`, `src/components/UserMenu.tsx`, `src/admin/AdminApp.tsx`, `src/admin/platformApi.ts`.

---

### Task 1: Andmemudel, RLS ja kustutamise triger

**Files:**
- Modify: `prisma/schema.prisma` (mudelid `User`, `Tenant`, `FieldSeason`, `WorkEntry`, `WorkEntryLine`, `Article`, `CropVariety` + uued mudelid faili lõppu)
- Modify: `scripts/tenancy/02-rls.sql` (tabelite loend)
- Create: `scripts/pria/01-entry-delete-trigger.sql`
- Test: `src/server/pria/schema.test.ts`

**Interfaces:**
- Produces: Prisma mudelid `PriaField`, `PriaActivitySync`, `PriaYearState`, `PriaPlantProtectionProduct`, `PriaFertilizer`, `PriaVariety`, `PriaClassifier`, `PriaRegistrySync`; enumid `PriaLinkMode { AUTO CONFIRMED MANUAL }`, `PriaSyncStatus { SENDING SENT ERROR PENDING_DELETE DELETED }`, `PriaClassifierSource { SEED PRIA }`; uued väljad allpool.

- [ ] **Step 1: Lisa väljad olemasolevatele mudelitele**

`User` (enne `createdAt`):
```prisma
  personalCode        String?   @map("personal_code") // PRIA saatja isikukood (X-Road-UserId); teistele ei kuvata
  personalCodeCountry String    @default("EST") @map("personal_code_country") // EST | FIN | LVA | LTU
```
`Tenant` (enne `createdAt`):
```prisma
  priaClientId   BigInt?      @map("pria_client_id") // PRIA KHM ID (esindatavate päringust)
```
`FieldSeason` (enne `createdAt`) ja relatsioon:
```prisma
  priaFieldId         String?       @map("pria_field_id") // seotud PRIA põld (pria_fields)
  priaLinkMode        PriaLinkMode? @map("pria_link_mode")
  ...
  priaField        PriaField?             @relation(fields: [priaFieldId], references: [id], onDelete: SetNull)
```
+ `@@index([priaFieldId])`.

`WorkEntry` (enne `source`) ja relatsioon:
```prisma
  priaExcluded          Boolean   @default(false) @map("pria_excluded") // „Ära saada PRIA-sse“
  priaGrowthStage       String?   @map("pria_growth_stage") // taimekaitse kasvufaas (PRIA KASVUFAAS kood)
  priaHighPhosphorus    Boolean?  @map("pria_high_phosphorus") // väetamine: suur fosfori kogus
  priaPhosphorusContent Float?    @map("pria_phosphorus_content") // mulla fosforisisaldus (kohustuslik, kui suur fosfori kogus)
  priaSoilSampleYear    Int?      @map("pria_soil_sample_year") // mullaproovi aasta (kohustuslik, kui suur fosfori kogus)
  ...
  priaSyncs          PriaActivitySync[]
```
`WorkEntryLine` (enne `sortOrder`):
```prisma
  priaSeedCertificate String?  @map("pria_seed_certificate") // külv: seemne sertifikaat (PRIA SERTIFIKAAT kood)
  priaTreated         Boolean? @map("pria_treated") // külv: puhitud seeme
  priaResown          Boolean? @map("pria_resown") // külv: ümberkülv
  priaCatchCrop       Boolean? @map("pria_catch_crop") // külv: vahekultuur
  priaUndersown       Boolean? @map("pria_undersown") // külv: allakülv
```
`Article` (PRIA vaikeväärtuste juurde) ja relatsioonid:
```prisma
  priaPlantProtectionId String?  @map("pria_plant_protection_id") // taimekaitsevahendite registri kirje
  priaFertilizerId      String?  @map("pria_fertilizer_id") // väetiste registri kirje (ka lubiväetis)
  priaOffRegister       Boolean  @default(false) @map("pria_off_register") // registriväline toode
  ...
  priaPlantProtection PriaPlantProtectionProduct? @relation(fields: [priaPlantProtectionId], references: [id], onDelete: SetNull)
  priaFertilizer      PriaFertilizer?             @relation(fields: [priaFertilizerId], references: [id], onDelete: SetNull)
```
`CropVariety`:
```prisma
  priaVarietyId           String?  @map("pria_variety_id") // sordiregistri kirje (srid)
  ...
  priaVariety  PriaVariety?  @relation(fields: [priaVarietyId], references: [id], onDelete: SetNull)
```

- [ ] **Step 2: Lisa uued mudelid faili lõppu**

```prisma
// ============================================================================
// PRIA E-PÕLLURAAMAT (X-tee eksport) — vt docs/superpowers/specs/2026-12-03-pria-eksport-design.md
// ============================================================================
enum PriaLinkMode {
  AUTO      // massiiv + number + kuju kattuvad
  CONFIRMED // pakutud vaste kinnitatud
  MANUAL    // käsitsi valitud
}

enum PriaSyncStatus {
  SENDING        // POST tehtud/tegemisel, vastust pole salvestatud (korduskatse kontrollib PRIA-st)
  SENT
  ERROR
  PENDING_DELETE // kanne kustutatud/välja jäetud, PRIA-st veel kustutamata
  DELETED
}

enum PriaClassifierSource {
  SEED // juhendist, kuni X-tee päringuni
  PRIA
}

// PRIA põld (ettevõtte ja aasta kaupa), toodud põldude päringust
model PriaField {
  id         String   @id @default(cuid())
  tenantId   String   @default(dbgenerated("current_setting('app.tenant_id')")) @map("tenant_id")
  year       Int
  exchangeId String   @map("exchange_id") // PRIA andmevahetuseId (UUID)
  fieldNo    String   @map("field_no") // poldNr
  blockId    String?  @map("block_id") // massiivXyId
  areaHa     Float    @map("area_ha") // poldPindala
  cropCode   String?  @map("crop_code") // pollukultuur
  geometry   Json // GeoJSON WGS84 (teisendatud EPSG:3301-st)
  raw        Json // PRIA vastuse objekt
  fetchedAt  DateTime @map("fetched_at")
  createdAt  DateTime @default(now())
  updatedAt  DateTime @updatedAt

  fieldSeasons FieldSeason[]

  @@unique([tenantId, year, exchangeId])
  @@index([tenantId])
  @@map("pria_fields")
}

// Kande osa saatmise seis (osa = väetamise/lupjamise materjal; muidu 0)
model PriaActivitySync {
  id                  String         @id @default(cuid())
  tenantId            String         @default(dbgenerated("current_setting('app.tenant_id')")) @map("tenant_id")
  workEntryId         String?        @map("work_entry_id") // kustutatud kandel null
  partNo              Int            @default(0) @map("part_no")
  exchangeId          String         @map("exchange_id") // Terise genereeritud UUID v4 (või PRIA oma, kui seoti olemasolevaga)
  year                Int
  priaFieldExchangeId String?        @map("pria_field_exchange_id") // põld, kuhu viimati saadeti
  status              PriaSyncStatus
  sentPayload         Json?          @map("sent_payload")
  sentHash            String?        @map("sent_hash") // null = PRIA pole seda kunagi vastu võtnud
  sentAt              DateTime?      @map("sent_at")
  sentById            String?        @map("sent_by_id")
  lastResponse        Json?          @map("last_response")
  lastErrors          Json?          @map("last_errors")
  createdAt           DateTime       @default(now())
  updatedAt           DateTime       @updatedAt

  workEntry WorkEntry? @relation(fields: [workEntryId], references: [id], onDelete: SetNull)

  @@unique([workEntryId, partNo])
  @@index([tenantId, year])
  @@map("pria_activity_syncs")
}

// Ettevõtte PRIA aasta seis: viimane toomine ja tegevused, mis on ainult PRIA-s
model PriaYearState {
  id        String   @id @default(cuid())
  tenantId  String   @default(dbgenerated("current_setting('app.tenant_id')")) @map("tenant_id")
  year      Int
  fetchedAt DateTime @map("fetched_at")
  fetchedBy String?  @map("fetched_by")
  priaOnly  Json     @default("[]") @map("pria_only") // PriaOnlyActivity[]
  updatedAt DateTime @updatedAt

  @@unique([tenantId, year])
  @@map("pria_year_states")
}

// Platvormi registrid (ilma tenantId-ta, nagu weather_points). Registrist kadunud kirje: activeInRegister=false.
model PriaPlantProtectionProduct {
  id                String   @id @default(cuid())
  regNo             String   @unique @map("reg_no") // RegistreerimiseNumber → klfId
  name              String // TaimekaitsevahendiNimi
  kind              String? // TaimekaitsevahendiLiik
  activeIngredients String?  @map("active_ingredients") // „Mefentriflukonasool 100 g/l; …“
  activeInRegister  Boolean  @default(true) @map("active_in_register")
  updatedAt         DateTime @updatedAt

  articles Article[]

  @@map("pria_plant_protection_products")
}

model PriaFertilizer {
  id               String   @id @default(cuid())
  regNo            String   @unique @map("reg_no") // register_nr → klfId
  name             String // kaubandus_nimi
  kind             String? // liik_nimi
  registerType     String?  @map("register_type") // PMA_REGISTER_VAETIS | PMA_REGISTER_EL_VAETISTOODE
  nPct             Float?   @map("n_pct")
  pPct             Float?   @map("p_pct")
  kPct             Float?   @map("k_pct")
  activeInRegister Boolean  @default(true) @map("active_in_register")
  updatedAt        DateTime @updatedAt

  articles Article[]

  @@map("pria_fertilizers")
}

model PriaVariety {
  id               String   @id @default(cuid())
  srid             Int      @unique // → klfSortId
  name             String // sordinimi
  species          String? // liiginimi
  status           String? // sordilehestaatus
  activeInRegister Boolean  @default(true) @map("active_in_register")
  updatedAt        DateTime @updatedAt

  cropVarieties CropVariety[]

  @@map("pria_varieties")
}

model PriaClassifier {
  id        String               @id @default(cuid())
  group     String // TEGEVUS, VAETAMISE_MATERJAL, …
  code      String
  name      String
  extra     Json?
  source    PriaClassifierSource
  updatedAt DateTime             @updatedAt

  @@unique([group, code])
  @@map("pria_classifiers")
}

model PriaRegistrySync {
  source        String    @id // PLANT_PROTECTION | FERTILIZER | VARIETY | CLASSIFIERS
  lastAttemptAt DateTime? @map("last_attempt_at")
  lastSuccessAt DateTime? @map("last_success_at")
  rowCount      Int       @default(0) @map("row_count")
  lastError     String?   @map("last_error")

  @@map("pria_registry_syncs")
}
```

- [ ] **Step 3: RLS loend ja kustutamise triger**

`scripts/tenancy/02-rls.sql` massiivi lõppu (pärast `'attachments'`): `,'pria_fields','pria_activity_syncs','pria_year_states'`.

`scripts/pria/01-entry-delete-trigger.sql`:
```sql
-- Käivita omanikuna: set -a && . ./.env && set +a && psql "${MIGRATE_DATABASE_URL%%\?*}" -v ON_ERROR_STOP=1 -f scripts/pria/01-entry-delete-trigger.sql
-- Korduvkäivitatav. Kande kustutamisel (ka kaskaadiga töölt/hooajalt): PRIA-s olla võivad osad → PENDING_DELETE,
-- PRIA-le teadmata osad kustutatakse. Seejärel paneb FK (SetNull) work_entry_id = NULL.
CREATE OR REPLACE FUNCTION pria_sync_on_entry_delete() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  UPDATE pria_activity_syncs SET status = 'PENDING_DELETE', updated_at = now()
   WHERE work_entry_id = OLD.id AND status <> 'DELETED' AND (sent_hash IS NOT NULL OR status = 'SENDING');
  DELETE FROM pria_activity_syncs
   WHERE work_entry_id = OLD.id AND (status = 'DELETED' OR (sent_hash IS NULL AND status <> 'SENDING' AND status <> 'PENDING_DELETE'));
  RETURN OLD;
END $$;
DROP TRIGGER IF EXISTS pria_sync_on_entry_delete ON work_entries;
CREATE TRIGGER pria_sync_on_entry_delete BEFORE DELETE ON work_entries FOR EACH ROW EXECUTE FUNCTION pria_sync_on_entry_delete();
```

- [ ] **Step 4: Rakenda skeem ja skriptid serveris**

```bash
ssh debian@uvn-243-120.tll07.zonevs.eu 'cd /home/debian/teris && npx prisma db push && npx prisma generate'
ssh debian@uvn-243-120.tll07.zonevs.eu 'cd /home/debian/teris && set -a && . ./.env && set +a && psql "${MIGRATE_DATABASE_URL%%\?*}" -v ON_ERROR_STOP=1 -f scripts/tenancy/02-rls.sql && psql "${MIGRATE_DATABASE_URL%%\?*}" -v ON_ERROR_STOP=1 -f scripts/pria/01-entry-delete-trigger.sql && npx tsx scripts/tenancy/05-tenant-fk-triggers.mts'
```
Expected: `db push` ütleb „Your database is now in sync“ ilma andmekao hoiatuseta (kõik väljad on nullable või vaikeväärtusega). Kui tuleb andmekao küsimus — PEATU, küsi kasutajalt.

- [ ] **Step 5: Kirjuta test triggeri ja RLS-i kohta**

`src/server/pria/schema.test.ts`:
```ts
// PRIA tabelid: ettevõtte eraldus ja kande kustutamise triger (päris andmebaas, ajutine ettevõte).
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { prisma, authDb, runAsTenant } from '../db';

const T = `test-tenant-priaschema-${process.pid}`;
const T2 = `test-tenant-priaschema2-${process.pid}`;
const run = <R>(t: string, fn: () => Promise<R>) => runAsTenant(t, fn);
let entryId = '';

beforeAll(async () => {
  await authDb().tenant.createMany({ data: [{ id: T, name: 'PRIA skeem' }, { id: T2, name: 'PRIA skeem 2' }] });
  await run(T, async () => {
    const field = await prisma.field.create({ data: { num: '1', name: 'P', fieldCode: '64812345678' } });
    const fs = await prisma.fieldSeason.create({ data: { fieldId: field.id, year: 2026, areaHa: 10, crop: 'Nisu', geometry: {} } });
    const wt = await prisma.workType.create({ data: { name: 'Künd', phase: 'PREPARATION', priaCode: 'Kündmine' } });
    const fw = await prisma.fieldWork.create({ data: { fieldSeasonId: fs.id, workTypeId: wt.id, phase: 'PREPARATION' } });
    entryId = (await prisma.workEntry.create({ data: { fieldWorkId: fw.id, date: new Date('2026-04-10T00:00:00Z') } })).id;
  });
});

afterAll(async () => {
  for (const t of [T, T2]) await run(t, async () => {
    await prisma.priaActivitySync.deleteMany({});
    await prisma.workEntry.deleteMany({});
    await prisma.fieldWork.deleteMany({});
    await prisma.workType.deleteMany({});
    await prisma.fieldSeason.deleteMany({});
    await prisma.field.deleteMany({});
  });
  await authDb().tenant.deleteMany({ where: { id: { in: [T, T2] } } });
});

describe('pria_activity_syncs', () => {
  it('teine ettevõte ei näe ridu', async () => {
    await run(T, () => prisma.priaActivitySync.create({ data: { workEntryId: entryId, partNo: 0, exchangeId: crypto.randomUUID(), year: 2026, status: 'SENT', sentHash: 'h' } }));
    expect(await run(T2, () => prisma.priaActivitySync.count())).toBe(0);
  });

  it('kande kustutamine: saadetud osa → PENDING_DELETE, saatmata osa kustub', async () => {
    await run(T, () => prisma.priaActivitySync.create({ data: { workEntryId: entryId, partNo: 1, exchangeId: crypto.randomUUID(), year: 2026, status: 'ERROR' } }));
    await run(T, () => prisma.workEntry.delete({ where: { id: entryId } }));
    const rows = await run(T, () => prisma.priaActivitySync.findMany({ orderBy: { partNo: 'asc' } }));
    expect(rows.map((r) => [r.partNo, r.status, r.workEntryId])).toEqual([[0, 'PENDING_DELETE', null]]);
  });
});
```

- [ ] **Step 6: Käivita test**

Run: `ssh … 'cd /home/debian/teris && npx vitest run src/server/pria/schema.test.ts'`
Expected: PASS (2 testi). Kui esimene kukub (teine ettevõte näeb ridu), pole 02-rls.sql käivitatud.

- [ ] **Step 7: Commit**

```bash
ssh … 'cd /home/debian/teris && git add prisma/schema.prisma scripts/tenancy/02-rls.sql scripts/pria/01-entry-delete-trigger.sql src/server/pria/schema.test.ts && git commit -m "feat(pria): andmemudel PRIA ekspordiks (põllud, saatmise seis, registrid)

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"'
```

---

### Task 2: Ühenduskiht — tüübid, seaded, X-tee transport ja PRIA aseaine

**Files:**
- Create: `src/server/pria/types.ts`, `src/server/pria/paths.ts`, `src/server/pria/settings.ts`, `src/server/pria/transport.ts`, `src/server/pria/mockTransport.ts`, `src/server/pria/time.ts`, `src/server/pria/geometry.ts`
- Test: `src/server/pria/transport.test.ts`, `src/server/pria/mockTransport.test.ts`, `src/server/pria/time.test.ts`, `src/server/pria/geometry.test.ts`

**Interfaces:**
- Consumes: `authDb().platformSetting` (Task 1 olemasolev mudel).
- Produces:
  - `PriaUser = { country: string; personalCode: string }`
  - DTO-d `PriaRepresented`, `PriaFieldDto`, `PriaActivityDto`, `PriaExtras`, `PriaSaveResponse`, `PriaDeleteResponse`, `PriaClassifierItem`, `PriaError`
  - `class PriaUnavailableError extends Error`, `class PriaRequestError extends Error { errors: PriaError[] }`
  - `interface PriaTransport { represented(u); fields(u, clientId, year); activities(u, clientId, year, fieldExchangeId?); saveActivities(u, method, clientId, year, acts); deleteActivities(u, clientId, year, ids); classifier(u, group) }`
  - `getPriaSettings(): Promise<PriaSettings>`, `savePriaSettings(s, by)`, `type PriaMode = 'off' | 'mock' | 'xroad'`
  - `getTransport(tenantId: string): Promise<PriaTransport | null>` (null kui `off`)
  - `toPriaTime(ms: number): number`, `countryCode2(c: string): string`, `PRIA_PATHS`
  - `lestToWgs(geom)`: EPSG:3301 GeoJSON → WGS84 GeoJSON
  - `tallinnMs(day, hour, minute): number`, `dayOf(d: Date): string`, `activityWindow(year): { fromDay; toDay; fromMs; toMs }`
  - `MockPriaTransport` (avalikud väljad `representedList`, `fieldsByYear`, `stored`, `classifiers`, `closed`, `dropNextResponse`, `geomIsWgs84`), `demoTransportFor(tenantId)`, `stableUuid(seed)`

- [ ] **Step 1: Tüübid**

`src/server/pria/types.ts`:
```ts
// src/server/pria/types.ts — PRIA e-põlluraamatu X-tee teenuste JSON (juhend v0.12). Väljanimed PRIA omad.
export type PriaUser = { country: string; personalCode: string }; // country: EST | FIN | LVA | LTU
export type PriaError = { kood: string; kirjeldus: string };

export type PriaRepresented = {
  id: number; nimi: string | null; registrikood: string | null; isikukood: string | null;
  onVaatamiseOigus: boolean; onSisestamiseOigus: boolean; onEsitamineOigus: boolean; onTaielikVolitus: boolean;
};

export type PriaFieldDto = {
  aasta: number; andmevahetuseId: string; geom: GeoJSON.Geometry; massiivXyId: string | null;
  poldNr: string; poldPindala: number; pollukultuur: string | null; muutmisAeg?: number;
};

/** Lisaomadused töötüübi kaupa; iga väärtus on PRIA objektide massiiv. */
export type PriaExtras = Partial<Record<
  'kulvamine' | 'lupjamine' | 'mullaprooviVotmine' | 'saagikoristus' | 'seire' | 'taimekaitsevahendiKasutamine' | 'vaetamine',
  Record<string, unknown>[]
>>;

export type PriaActivityDto = {
  poldAndmevahetuseId: string;
  andmevahetuseId: string;
  algus: number; // ms 1970 UTC
  lopp: number;
  pindala: number;
  tegevus: string;
  markused?: string;
  lisaomadused?: PriaExtras;
  olek?: string; // ainult PRIA vastuses
  aasta?: number; // ainult PRIA vastuses
};

export type PriaFailedActivity = PriaActivityDto & { veateated?: PriaError[] };
export type PriaSaveResponse = { success: boolean; veateated?: PriaError[]; salvestatudTegevused?: PriaActivityDto[]; vigasedTegevused?: PriaFailedActivity[] };
export type PriaDeleteResponse = { success: boolean; veateated?: PriaError[]; kustutatudTegevused?: string[]; vigasedTegevused?: { tegevus: string; veateated?: PriaError[] }[] };
export type PriaClassifierItem = { kood: string; nimetus: string; lyhend?: string | null; klassifikaatorKood?: string };

/** PRIA ei võta praegu vastu (VIGA_037, võrgu- või HTTP 5xx viga) — kogu saatmine katkestatakse. */
export class PriaUnavailableError extends Error {
  constructor(message = 'PRIA ei võta praegu vastu, proovi hiljem') { super(message); this.name = 'PriaUnavailableError'; }
}

/** Päring lükati tervikuna tagasi (nt VIGA_001 õigused) — kogu saatmine katkestatakse PRIA teatega. */
export class PriaRequestError extends Error {
  constructor(public errors: PriaError[]) {
    super(errors.map((e) => `${e.kood}: ${e.kirjeldus}`).join('; ') || 'PRIA lükkas päringu tagasi');
    this.name = 'PriaRequestError';
  }
}
```

- [ ] **Step 2: Teed ja ajavorming**

`src/server/pria/paths.ts`:
```ts
// src/server/pria/paths.ts — PRIA teenuse otspunktid ja vormingud. Juhend nimetab /klassifikaator, /yhik, /tegevus;
// ülejäänud teed kinnitatakse ee-testis (scripts/pria/eetest-check.mts). Muuda ainult siin.
export const PRIA_PATHS = {
  represented: 'esindatavad',
  fields: 'pollud',
  activities: 'tegevus',
  classifier: 'klassifikaator',
  units: 'yhik'
} as const;

const COUNTRY2: Record<string, string> = { EST: 'EE', FIN: 'FI', LVA: 'LV', LTU: 'LT' };
export function countryCode2(c: string): string {
  const v = COUNTRY2[c];
  if (!v) throw new Error(`Tundmatu isikukoodi riik: ${c}`);
  return v;
}

/** Tegevuse algus/lõpp: millisekundid alates 1970 UTC (PRIA vastuse vorming). */
export const toPriaTime = (ms: number): number => ms;
```

- [ ] **Step 3: Seaded**

`src/server/pria/settings.ts`:
```ts
// src/server/pria/settings.ts — PRIA ühenduse platvormi seaded (platform_settings, ainult authDb()).
import { authDb } from '../db.ts';

export type PriaMode = 'off' | 'mock' | 'xroad';
export type PriaSettings = { mode: PriaMode; securityServerUrl: string; xroadClient: string; serviceId: string };

const KEYS = { mode: 'pria.mode', securityServerUrl: 'pria.securityServerUrl', xroadClient: 'pria.xroadClient', serviceId: 'pria.serviceId' } as const;
const MODES: PriaMode[] = ['off', 'mock', 'xroad'];

export async function getPriaSettings(): Promise<PriaSettings> {
  const rows = await authDb().platformSetting.findMany({ where: { key: { in: Object.values(KEYS) } } });
  const v = (k: string) => rows.find((r) => r.key === k)?.value ?? '';
  const mode = v(KEYS.mode) as PriaMode;
  return { mode: MODES.includes(mode) ? mode : 'off', securityServerUrl: v(KEYS.securityServerUrl), xroadClient: v(KEYS.xroadClient), serviceId: v(KEYS.serviceId) };
}

export function settingsProblem(s: PriaSettings): string | null {
  if (s.mode !== 'xroad') return null;
  if (!/^https?:\/\//.test(s.securityServerUrl)) return 'Turvaserveri URL puudub või on vigane';
  if (s.xroadClient.split('/').length !== 4) return 'X-tee klient peab olema kujul INSTANCE/CLASS/MEMBER/SUBSYSTEM';
  if (!s.serviceId) return 'PRIA teenuse ID puudub';
  return null;
}

export async function savePriaSettings(s: PriaSettings, updatedBy: string): Promise<void> {
  if (!MODES.includes(s.mode)) throw Object.assign(new Error('Tundmatu režiim'), { status: 400 });
  const problem = settingsProblem(s);
  if (problem) throw Object.assign(new Error(problem), { status: 400 });
  await authDb().$transaction(Object.entries(KEYS).map(([field, key]) => authDb().platformSetting.upsert({
    where: { key }, update: { value: s[field as keyof PriaSettings], updatedBy }, create: { key, value: s[field as keyof PriaSettings], updatedBy }
  })));
}
```

- [ ] **Step 4: Kirjuta X-tee transpordi test (võltsitud fetch)**

`src/server/pria/transport.test.ts`:
```ts
import { describe, it, expect } from 'vitest';
import { XRoadTransport } from './transport';
import { PriaUnavailableError, PriaRequestError } from './types';

const cfg = { mode: 'xroad' as const, securityServerUrl: 'https://ss.example/', xroadClient: 'ee-test/COM/12345678/teris', serviceId: 'ee-test/GOV/70000536/toetusteRegister' };
const user = { country: 'EST', personalCode: '38001010000' };

function fakeFetch(status: number, body: unknown, seen: { url?: string; init?: RequestInit } = {}) {
  return (async (url: string, init?: RequestInit) => {
    seen.url = url; seen.init = init;
    return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  }) as unknown as typeof fetch;
}

describe('XRoadTransport', () => {
  it('saadab X-tee päised ja päringuparameetrid', async () => {
    const seen: { url?: string; init?: RequestInit } = {};
    const t = new XRoadTransport(cfg, fakeFetch(200, { success: true, pollud: [] }, seen));
    await t.fields(user, 123, 2026);
    expect(seen.url).toBe('https://ss.example/r1/ee-test/GOV/70000536/toetusteRegister/pollud?klientId=123&aasta=2026');
    const h = new Headers(seen.init!.headers);
    expect(h.get('X-Road-Client')).toBe('ee-test/COM/12345678/teris');
    expect(h.get('X-Road-UserId')).toBe('EE38001010000');
  });

  it('kustutamine kordab andmevahetuseId parameetrit', async () => {
    const seen: { url?: string } = {};
    const t = new XRoadTransport(cfg, fakeFetch(200, { success: true, kustutatudTegevused: ['a', 'b'] }, seen));
    await t.deleteActivities(user, 1, 2026, ['a', 'b']);
    expect(seen.url).toContain('andmevahetuseId=a&andmevahetuseId=b');
  });

  it('VIGA_037 → PriaUnavailableError', async () => {
    const t = new XRoadTransport(cfg, fakeFetch(200, { success: false, veateated: [{ kood: 'VIGA_037', kirjeldus: 'suletud' }] }));
    await expect(t.fields(user, 1, 2026)).rejects.toBeInstanceOf(PriaUnavailableError);
  });

  it('HTTP 503 ja võrguviga → PriaUnavailableError', async () => {
    await expect(new XRoadTransport(cfg, fakeFetch(503, {})).fields(user, 1, 2026)).rejects.toBeInstanceOf(PriaUnavailableError);
    const broken = (async () => { throw new TypeError('fetch failed'); }) as unknown as typeof fetch;
    await expect(new XRoadTransport(cfg, broken).fields(user, 1, 2026)).rejects.toBeInstanceOf(PriaUnavailableError);
  });

  it('pärimine success=false → PriaRequestError PRIA teatega', async () => {
    const t = new XRoadTransport(cfg, fakeFetch(200, { success: false, veateated: [{ kood: 'VIGA_001', kirjeldus: 'Pärijal puuduvad piisavad esindusõigused' }] }));
    await expect(t.fields(user, 1, 2026)).rejects.toThrow(PriaRequestError);
  });

  it('salvestamine tagastab osalise vastuse, ei viska', async () => {
    const body = { success: false, salvestatudTegevused: [], vigasedTegevused: [{ andmevahetuseId: 'x', veateated: [{ kood: 'VIGA_038', kirjeldus: 'puudu' }] }] };
    const r = await new XRoadTransport(cfg, fakeFetch(200, body)).saveActivities(user, 'POST', 1, 2026, []);
    expect(r.vigasedTegevused).toHaveLength(1);
  });
});
```

- [ ] **Step 5: Käivita — peab kukkuma**

Run: `ssh … 'cd /home/debian/teris && npx vitest run src/server/pria/transport.test.ts'`
Expected: FAIL „Cannot find module './transport'“.

- [ ] **Step 6: Transport**

`src/server/pria/transport.ts`:
```ts
// src/server/pria/transport.ts — PRIA e-põlluraamatu ühenduskiht. XRoadTransport = REST turvaserverile,
// MockPriaTransport (mockTransport.ts) = kohalik aseaine. Režiim platvormi seadetest (settings.ts).
import { countryCode2, PRIA_PATHS } from './paths.ts';
import { getPriaSettings, settingsProblem, type PriaSettings } from './settings.ts';
import { PriaRequestError, PriaUnavailableError, type PriaActivityDto, type PriaClassifierItem, type PriaDeleteResponse,
  type PriaError, type PriaFieldDto, type PriaRepresented, type PriaSaveResponse, type PriaUser } from './types.ts';
import { demoTransportFor } from './mockTransport.ts';

export interface PriaTransport {
  represented(u: PriaUser): Promise<PriaRepresented[]>;
  fields(u: PriaUser, clientId: number, year: number): Promise<PriaFieldDto[]>;
  activities(u: PriaUser, clientId: number, year: number, fieldExchangeId?: string): Promise<PriaActivityDto[]>;
  saveActivities(u: PriaUser, method: 'POST' | 'PUT', clientId: number, year: number, acts: PriaActivityDto[]): Promise<PriaSaveResponse>;
  deleteActivities(u: PriaUser, clientId: number, year: number, ids: string[]): Promise<PriaDeleteResponse>;
  classifier(u: PriaUser, group: string): Promise<PriaClassifierItem[]>;
}

const TIMEOUT_MS = 60_000;
type Query = Record<string, string | number | string[] | undefined>;

function queryString(q: Query): string {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(q)) {
    if (v === undefined) continue;
    for (const one of Array.isArray(v) ? v : [v]) p.append(k, String(one));
  }
  const s = p.toString();
  return s ? `?${s}` : '';
}

const isClosed = (errs: PriaError[] | undefined) => !!errs?.some((e) => e.kood === 'VIGA_037');

export class XRoadTransport implements PriaTransport {
  constructor(private cfg: PriaSettings, private fetchImpl: typeof fetch = fetch) {}

  private async call<T extends { success?: boolean; veateated?: PriaError[] }>(
    method: string, path: string, u: PriaUser, q: Query, body?: unknown, opts: { throwOnFailure?: boolean } = { throwOnFailure: true }
  ): Promise<T> {
    const url = `${this.cfg.securityServerUrl.replace(/\/+$/, '')}/r1/${this.cfg.serviceId}/${path}${queryString(q)}`;
    let res: Response;
    try {
      res = await this.fetchImpl(url, {
        method,
        headers: {
          'X-Road-Client': this.cfg.xroadClient,
          'X-Road-UserId': `${countryCode2(u.country)}${u.personalCode}`,
          accept: 'application/json',
          ...(body === undefined ? {} : { 'content-type': 'application/json' })
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(TIMEOUT_MS)
      });
    } catch {
      throw new PriaUnavailableError();
    }
    if (res.status >= 500) throw new PriaUnavailableError();
    let data: T;
    try { data = (await res.json()) as T; } catch { throw new PriaUnavailableError('PRIA vastus oli loetamatu, proovi hiljem'); }
    if (isClosed(data.veateated)) throw new PriaUnavailableError();
    if (res.status >= 400 && !data.veateated?.length) throw new PriaRequestError([{ kood: `HTTP_${res.status}`, kirjeldus: 'PRIA lükkas päringu tagasi' }]);
    if (opts.throwOnFailure && data.success === false) throw new PriaRequestError(data.veateated ?? []);
    return data;
  }

  async represented(u: PriaUser) {
    const r = await this.call<{ success?: boolean; veateated?: PriaError[]; esindatavad?: PriaRepresented[] } & Partial<{ length: number }>>(
      'GET', PRIA_PATHS.represented, u, { registrikoodRiik: u.country, registrikood: u.personalCode });
    // Juhendi järgi on väljund list; toeta nii paljast massiivi kui ümbrist
    return (Array.isArray(r) ? r : r.esindatavad ?? []) as PriaRepresented[];
  }
  async fields(u: PriaUser, clientId: number, year: number) {
    return (await this.call<{ pollud?: PriaFieldDto[] }>('GET', PRIA_PATHS.fields, u, { klientId: clientId, aasta: year })).pollud ?? [];
  }
  async activities(u: PriaUser, clientId: number, year: number, fieldExchangeId?: string) {
    return (await this.call<{ tegevused?: PriaActivityDto[] }>('GET', PRIA_PATHS.activities, u, { klientId: clientId, aasta: year, poldAndmevahetuseId: fieldExchangeId })).tegevused ?? [];
  }
  async saveActivities(u: PriaUser, method: 'POST' | 'PUT', clientId: number, year: number, acts: PriaActivityDto[]) {
    return this.call<PriaSaveResponse>(method, PRIA_PATHS.activities, u, {}, { klientId: clientId, aasta: year, tegevused: acts }, { throwOnFailure: false });
  }
  async deleteActivities(u: PriaUser, clientId: number, year: number, ids: string[]) {
    return this.call<PriaDeleteResponse>('DELETE', PRIA_PATHS.activities, u, { klientId: clientId, aasta: year, andmevahetuseId: ids }, undefined, { throwOnFailure: false });
  }
  async classifier(u: PriaUser, group: string) {
    return (await this.call<{ klassifikaatorid?: PriaClassifierItem[] }>('GET', PRIA_PATHS.classifier, u, { kood: group })).klassifikaatorid ?? [];
  }
}

/** Ettevõtte transport; null = PRIA ühendus välja lülitatud või seadistamata. */
export async function getTransport(tenantId: string): Promise<PriaTransport | null> {
  const s = await getPriaSettings();
  if (s.mode === 'off') return null;
  if (s.mode === 'mock') return demoTransportFor(tenantId);
  if (settingsProblem(s)) return null;
  return new XRoadTransport(s);
}
```
Märkus `represented`: `call` tüüp lubab massiivi; kui PRIA tagastab paljast massiivi, puudub `success`, seega `throwOnFailure` ei viska.

- [ ] **Step 7: Kirjuta aseaine test**

`src/server/pria/mockTransport.test.ts`:
```ts
import { describe, it, expect } from 'vitest';
import { MockPriaTransport } from './mockTransport';
import { PriaUnavailableError } from './types';

const u = { country: 'EST', personalCode: '38001010000' };
const FIELD = '11111111-1111-4111-8111-111111111111';
const day = (s: string) => Date.parse(`${s}T00:00:00Z`);

function mock() {
  const m = new MockPriaTransport();
  m.representedList = [{ id: 7, nimi: 'Talu OÜ', registrikood: '12345678', isikukood: null, onVaatamiseOigus: true, onSisestamiseOigus: true, onEsitamineOigus: false, onTaielikVolitus: false }];
  m.fieldsByYear.set(2026, [{ aasta: 2026, andmevahetuseId: FIELD, geom: { type: 'Polygon', coordinates: [] }, massiivXyId: '64812345678', poldNr: '1', poldPindala: 10, pollukultuur: null }]);
  return m;
}
const act = (over: Record<string, unknown> = {}) => ({ poldAndmevahetuseId: FIELD, andmevahetuseId: crypto.randomUUID(), algus: day('2026-04-10'), lopp: day('2026-04-10') + 86_340_000, pindala: 10, tegevus: 'KULVAMINE', ...over });

describe('MockPriaTransport', () => {
  it('lisab, kirjutab üle ja kustutab', async () => {
    const m = mock();
    const a = act();
    expect((await m.saveActivities(u, 'POST', 7, 2026, [a])).salvestatudTegevused).toHaveLength(1);
    expect((await m.saveActivities(u, 'PUT', 7, 2026, [{ ...a, pindala: 5 }])).salvestatudTegevused?.[0].pindala).toBe(5);
    expect((await m.activities(u, 7, 2026, FIELD)).map((x) => x.pindala)).toEqual([5]);
    expect((await m.deleteActivities(u, 7, 2026, [a.andmevahetuseId])).kustutatudTegevused).toEqual([a.andmevahetuseId]);
    expect(await m.activities(u, 7, 2026)).toEqual([]);
  });

  it('rakendab juhendi kontrolle', async () => {
    const m = mock();
    const r = await m.saveActivities(u, 'POST', 7, 2026, [
      act({ algus: day('2025-06-30'), lopp: day('2025-06-30') }), // aknast väljas
      act({ pindala: 21 }), // > 2× põld
      act({ poldAndmevahetuseId: '22222222-2222-4222-8222-222222222222' }), // VIGA_014
      act({ andmevahetuseId: 'pole-uuid' }), // VIGA_007
      act({ tegevus: '' }) // VIGA_038
    ]);
    expect(r.salvestatudTegevused).toEqual([]);
    expect(r.vigasedTegevused!.map((v) => v.veateated![0].kood)).toEqual(['VIGA_009', 'VIGA_013', 'VIGA_014', 'VIGA_007', 'VIGA_038']);
    const put = await m.saveActivities(u, 'PUT', 7, 2026, [act()]);
    expect(put.vigasedTegevused![0].veateated![0].kood).toBe('VIGA_018');
  });

  it('suletud teenus ja kadunud vastus', async () => {
    const m = mock();
    m.closed = true;
    await expect(m.fields(u, 7, 2026)).rejects.toBeInstanceOf(PriaUnavailableError);
    m.closed = false;
    m.dropNextResponse = true;
    const a = act();
    await expect(m.saveActivities(u, 'POST', 7, 2026, [a])).rejects.toBeInstanceOf(PriaUnavailableError);
    expect((await m.activities(u, 7, 2026)).map((x) => x.andmevahetuseId)).toEqual([a.andmevahetuseId]); // PRIA lõi siiski
  });

  it('POST olemasoleva ID-ga loob duplikaadi (halvim juhtum, mida sync peab vältima)', async () => {
    const m = mock();
    const a = act();
    await m.saveActivities(u, 'POST', 7, 2026, [a]);
    await m.saveActivities(u, 'POST', 7, 2026, [a]);
    expect(await m.activities(u, 7, 2026)).toHaveLength(2);
  });
});
```
(Veakoodid `VIGA_009` kuupäev ja `VIGA_013` pindala on aseaine valik; ee-testis kontrollskript logib PRIA tegelikud koodid. Teris kuvab alati PRIA `kirjeldus` teksti, mitte koodi järgi tõlget, seega koodide täpsus ei mõjuta kasutajat.)

- [ ] **Step 8: Aseaine ja geomeetria**

`src/server/pria/mockTransport.ts`:
```ts
// src/server/pria/mockTransport.ts — PRIA aseaine: mälus põllud/tegevused/esindatavad, juhendi kontrollid.
// Testides otse; platvormi režiimil „mock“ ettevõtte demo (põllud Terise hooaegadest), et vaadet saaks enne X-teed läbi klõpsida.
import { createHash } from 'crypto';
import { prisma, authDb } from '../db.ts';
import { PriaUnavailableError, type PriaActivityDto, type PriaClassifierItem, type PriaDeleteResponse, type PriaError,
  type PriaFieldDto, type PriaRepresented, type PriaSaveResponse, type PriaUser } from './types.ts';
import type { PriaTransport } from './transport.ts';
import { activityWindow } from './time.ts';

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const err = (kood: string, kirjeldus: string): PriaError => ({ kood, kirjeldus });

export class MockPriaTransport implements PriaTransport {
  representedList: PriaRepresented[] = [];
  fieldsByYear = new Map<number, PriaFieldDto[]>();
  stored: (PriaActivityDto & { aasta: number })[] = [];
  classifiers = new Map<string, PriaClassifierItem[]>();
  closed = false;
  dropNextResponse = false;
  /** true = fields() geom on juba WGS84 (demo Terise hooaegadest); PRIA päris vastus on EPSG:3301. */
  geomIsWgs84 = false;
  /** Kutsutakse esimesel aasta põldude päringul (demo täidab Terise hooaegadest). */
  onFirstFields?: (year: number) => Promise<PriaFieldDto[]>;

  private guard() { if (this.closed) throw new PriaUnavailableError(); }
  private drop() { if (this.dropNextResponse) { this.dropNextResponse = false; throw new PriaUnavailableError('Ühendus katkes'); } }

  async represented(_u: PriaUser) { this.guard(); return this.representedList; }
  async fields(_u: PriaUser, _c: number, year: number) {
    this.guard();
    if (!this.fieldsByYear.has(year) && this.onFirstFields) this.fieldsByYear.set(year, await this.onFirstFields(year));
    return this.fieldsByYear.get(year) ?? [];
  }
  async activities(_u: PriaUser, _c: number, year: number, fieldExchangeId?: string) {
    this.guard();
    return this.stored.filter((a) => a.aasta === year && (!fieldExchangeId || a.poldAndmevahetuseId === fieldExchangeId)).map((a) => ({ ...a }));
  }
  async classifier(_u: PriaUser, group: string) { this.guard(); return this.classifiers.get(group) ?? []; }

  private validate(a: PriaActivityDto, year: number, method: 'POST' | 'PUT'): PriaError | null {
    const field = (this.fieldsByYear.get(year) ?? []).find((f) => f.andmevahetuseId === a.poldAndmevahetuseId);
    if (a.pindala == null || !a.tegevus) return err('VIGA_038', 'Sisendis puuduvad kohustuslikud väljad');
    if (a.andmevahetuseId && !UUID_V4.test(a.andmevahetuseId)) return err('VIGA_007', 'Sisendiks antud UUID on vigane, palun kontrollige andmeid');
    if (!field) return err('VIGA_014', 'Sisendiks antud andmevahetuse ID-ga põldu ei leitud');
    const w = activityWindow(year);
    if (a.algus < w.fromMs || a.lopp > w.toMs || a.algus > a.lopp) return err('VIGA_009', 'Tegevuse kuupäev ei sobi valitud hooajaga');
    if (a.pindala > 2 * field.poldPindala) return err('VIGA_013', 'Tegevuse pindala ei tohi olla üle kahe korra suurem kui põllu pindala');
    if (method === 'PUT' && !this.stored.some((s) => s.andmevahetuseId === a.andmevahetuseId)) return err('VIGA_018', 'Ülekirjutatavat kirjet ei leitud');
    return null;
  }

  async saveActivities(_u: PriaUser, method: 'POST' | 'PUT', _c: number, year: number, acts: PriaActivityDto[]): Promise<PriaSaveResponse> {
    this.guard();
    const saved: PriaActivityDto[] = [];
    const failed: PriaSaveResponse['vigasedTegevused'] = [];
    for (const a of acts) {
      const e = this.validate(a, year, method);
      if (e) { failed.push({ ...a, veateated: [e] }); continue; }
      const row = { ...a, andmevahetuseId: a.andmevahetuseId || crypto.randomUUID(), aasta: year, olek: 'SISESTATUD' };
      if (method === 'PUT') this.stored = this.stored.map((s) => (s.andmevahetuseId === row.andmevahetuseId ? row : s));
      else this.stored.push(row);
      saved.push({ ...row });
    }
    this.drop();
    return { success: failed.length === 0, salvestatudTegevused: saved, vigasedTegevused: failed };
  }

  async deleteActivities(_u: PriaUser, _c: number, year: number, ids: string[]): Promise<PriaDeleteResponse> {
    this.guard();
    const done: string[] = [];
    const failed: NonNullable<PriaDeleteResponse['vigasedTegevused']> = [];
    for (const id of ids) {
      if (this.stored.some((s) => s.andmevahetuseId === id && s.aasta === year)) { this.stored = this.stored.filter((s) => s.andmevahetuseId !== id); done.push(id); }
      else failed.push({ tegevus: id, veateated: [err('VIGA_035', 'Sellise andmevahetuse ID ja klient ID-ga kirjet ei leitud')] });
    }
    this.drop();
    return { success: failed.length === 0, kustutatudTegevused: done, vigasedTegevused: failed };
  }
}

/** Sama sisend → sama UUID v4 kuju (demo põldude stabiilne andmevahetuseId). */
export function stableUuid(seed: string): string {
  const h = createHash('sha256').update(seed).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-${'89ab'[parseInt(h[16], 16) % 4]}${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

const demos = new Map<string, MockPriaTransport>();

/** Režiim „mock“: ettevõtte demo-PRIA (protsessi mälus; taaskäivitus tühjendab tegevused). */
export async function demoTransportFor(tenantId: string): Promise<MockPriaTransport> {
  let m = demos.get(tenantId);
  if (m) return m;
  m = new MockPriaTransport();
  m.geomIsWgs84 = true;
  const tenant = await authDb().tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { name: true, registryCode: true } });
  m.representedList = [{ id: 1, nimi: tenant.name, registrikood: tenant.registryCode, isikukood: null, onVaatamiseOigus: true, onSisestamiseOigus: true, onEsitamineOigus: true, onTaielikVolitus: true }];
  m.onFirstFields = async (year) => {
    const seasons = await prisma.fieldSeason.findMany({ where: { year }, include: { field: { select: { fieldCode: true } } } });
    return seasons.map((s) => ({
      aasta: year, andmevahetuseId: stableUuid(`${tenantId}:${s.id}`), geom: s.geometry as unknown as GeoJSON.Geometry,
      massiivXyId: s.field.fieldCode, poldNr: s.num ?? String(s.id), poldPindala: s.areaHa, pollukultuur: null
    }));
  };
  demos.set(tenantId, m);
  return m;
}
```

`src/server/pria/time.ts`:
```ts
// src/server/pria/time.ts — Tallinna päeva piirid millisekundites ja PRIA hooaja kuupäevaaken.
const FMT = new Intl.DateTimeFormat('en-US', { timeZone: 'Europe/Tallinn', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });

function offsetMinutes(at: number): number {
  const p = Object.fromEntries(FMT.formatToParts(new Date(at)).map((x) => [x.type, x.value]));
  return Math.round((Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute) - at) / 60_000);
}

/** Tallinna kohalik aeg (päev 'YYYY-MM-DD', tund, minut) → ms UTC. */
export function tallinnMs(day: string, hour: number, minute: number): number {
  const guess = Date.UTC(+day.slice(0, 4), +day.slice(5, 7) - 1, +day.slice(8, 10), hour, minute);
  return guess - offsetMinutes(guess) * 60_000; // Tallinna kellakeeramine on kell 03/04, päeva algus ja lõpp pole kunagi selle sees
}

export const dayOf = (d: Date): string => d.toISOString().slice(0, 10); // kande kuupäev on salvestatud UTC keskööna

/** PRIA: algus/lõpp vahemikus hooajale eelneva aasta 1. juuli 00:00 … järgneva aasta 9. veebruar 23:59 (Tallinn). */
export function activityWindow(year: number) {
  return { fromDay: `${year - 1}-07-01`, toDay: `${year + 1}-02-09`, fromMs: tallinnMs(`${year - 1}-07-01`, 0, 0), toMs: tallinnMs(`${year + 1}-02-09`, 23, 59) };
}
```
Lisa `src/server/pria/time.test.ts`:
```ts
import { describe, it, expect } from 'vitest';
import { tallinnMs, activityWindow } from './time';

describe('tallinnMs', () => {
  it('suveaeg UTC+3, talveaeg UTC+2', () => {
    expect(new Date(tallinnMs('2026-07-01', 0, 0)).toISOString()).toBe('2026-06-30T21:00:00.000Z');
    expect(new Date(tallinnMs('2026-01-15', 23, 59)).toISOString()).toBe('2026-01-15T21:59:00.000Z');
  });
  it('aken', () => {
    const w = activityWindow(2026);
    expect([w.fromDay, w.toDay]).toEqual(['2025-07-01', '2027-02-09']);
  });
});
```

`src/server/pria/geometry.ts`:
```ts
// src/server/pria/geometry.ts — PRIA põldude geomeetria EPSG:3301 (L-EST97) → WGS84 (Terise koordinaadid).
import proj4 from 'proj4';

proj4.defs('EPSG:3301', '+proj=lcc +lat_1=59.33333333333334 +lat_2=58 +lat_0=57.51755393055556 +lon_0=24 +x_0=500000 +y_0=6375000 +ellps=GRS80 +towgs84=0,0,0,0,0,0,0 +units=m +no_defs');
const toWgs = proj4('EPSG:3301', 'EPSG:4326');

const mapCoords = (c: unknown): unknown =>
  Array.isArray(c) && typeof c[0] === 'number' ? toWgs.forward([c[0] as number, c[1] as number]) : (c as unknown[]).map(mapCoords);

export function lestToWgs(g: GeoJSON.Geometry): GeoJSON.Geometry {
  if (g.type === 'GeometryCollection') return { ...g, geometries: g.geometries.map(lestToWgs) };
  return { ...g, coordinates: mapCoords(g.coordinates) } as GeoJSON.Geometry;
}
```
Lisa `geometry.test.ts`: punkt `[500000, 6375000]` → `[24, 57.5175…]` (`toBeCloseTo(24, 6)`, `toBeCloseTo(57.51755393055556, 6)`).

- [ ] **Step 9: Käivita kõik Task 2 testid**

Run: `ssh … 'cd /home/debian/teris && npx vitest run src/server/pria/transport.test.ts src/server/pria/mockTransport.test.ts src/server/pria/time.test.ts src/server/pria/geometry.test.ts'`
Expected: PASS.

- [ ] **Step 10: Commit**

```bash
ssh … 'cd /home/debian/teris && git add src/server/pria && git commit -m "feat(pria): X-tee ühenduskiht, PRIA aseaine ja seaded

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"'
```

---
### Task 3: Klassifikaatorid, avaandmete registrid, öine laadimine ja admin vaade

**Files:**
- Modify: `package.json` (sõltuvus `fast-xml-parser`)
- Create: `src/server/pria/classifierSeed.ts`, `src/server/pria/classifiers.ts`, `src/server/pria/registries.ts`
- Create: `src/server/pria/__fixtures__/taimekaitsevahendid.xml`, `vaetised.xml`, `sordid.xml`
- Modify: `src/server/prod.ts` (ajasti käivitus), `src/server/platformApi.ts` (teekonnad), `src/admin/platformApi.ts`, `src/admin/AdminApp.tsx`
- Create: `src/admin/PriaAdminView.tsx`
- Test: `src/server/pria/registries.test.ts`, `src/server/pria/classifiers.test.ts`, `src/server/platformApi.test.ts` (lisa plokk)

**Interfaces:**
- Consumes: `PriaTransport.classifier`, `getPriaSettings`, `savePriaSettings` (Task 2); mudelid Task 1.
- Produces:
  - `CLASSIFIER_SEED: Record<string, { code: string; name: string }[]>`
  - `ensureClassifierSeed(): Promise<void>`; `refreshClassifiersFromPria(t: PriaTransport, u: PriaUser): Promise<number>`
  - `loadClassifierIndex(): Promise<ClassifierIndex>`; `type ClassifierIndex = { code(group: string, nameOrCode: string | null | undefined): string | null; name(group: string, code: string): string | null; list(group: string): { code: string; name: string }[] }`
  - `parsePlantProtection(xml)`, `parseFertilizers(xml)`, `parseVarieties(xml)`, `syncRegistrySource(source, xml)`, `runRegistryLoad(deps?)`, `startPriaRegistryScheduler()`, `registryStatus()`
  - API: `GET /api/platform/pria`, `PUT /api/platform/pria/settings`, `POST /api/platform/pria/registries/reload`

- [ ] **Step 1: Lisa sõltuvus**

Run: `ssh … 'cd /home/debian/teris && npm install fast-xml-parser@^5'`
Expected: `package.json` `dependencies` alla `"fast-xml-parser": "^5.x"`.

- [ ] **Step 2: Fixture-failid (päris avaandmete kuju, lühendatud)**

`src/server/pria/__fixtures__/taimekaitsevahendid.xml`:
```xml
<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Taimekaitsevahendid xmlns="http://agri.ee/avaandmed/Taimekaitsevahendid.xsd">
    <GenereerimiseAeg>2026-12-03</GenereerimiseAeg>
    <Taimekaitsevahend>
        <TaimekaitsevahendiNimi>Balaya</TaimekaitsevahendiNimi>
        <TaimekaitsevahendiLiik>Fungitsiid</TaimekaitsevahendiLiik>
        <RegistreerimiseNumber>792</RegistreerimiseNumber>
        <Toimeained>
            <Toimeaine><Toimeaine>Mefentriflukonasool</Toimeaine><Sisaldus>100.0000</Sisaldus><Uhik>g/l</Uhik></Toimeaine>
            <Toimeaine><Toimeaine>Püraklostrobiin</Toimeaine><Sisaldus>100.0000</Sisaldus><Uhik>g/l</Uhik></Toimeaine>
        </Toimeained>
    </Taimekaitsevahend>
    <Taimekaitsevahend>
        <TaimekaitsevahendiNimi>Roundup Flex</TaimekaitsevahendiNimi>
        <TaimekaitsevahendiLiik>Herbitsiid</TaimekaitsevahendiLiik>
        <RegistreerimiseNumber>0412</RegistreerimiseNumber>
        <Toimeained>
            <Toimeaine><Toimeaine>Glüfosaat</Toimeaine><Sisaldus>480.0000</Sisaldus><Uhik>g/l</Uhik></Toimeaine>
        </Toimeained>
    </Taimekaitsevahend>
</Taimekaitsevahendid>
```
`src/server/pria/__fixtures__/vaetised.xml`:
```xml
<!--Genereerimise aeg: Thu Dec  3 05:00:01 EET 2026-->
<avaandmed_vaetised_v xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
<row>
  <register_nr>16</register_nr>
  <nimi>OÜ CE AGRO</nimi>
  <liik_nimi xsi:nil="true"/>
  <kaubandus_nimi>CroxX Kickstart</kaubandus_nimi>
  <register_tyyp>PMA_REGISTER_EL_VAETISTOODE</register_tyyp>
  <koostisosad><koostisosa>N</koostisosa><osakaal>10.0000</osakaal><koostisosa>P2O5</koostisosa><osakaal>45.0000</osakaal><koostisosa>P</koostisosa><osakaal>19.6200</osakaal></koostisosad>
</row>
<row>
  <register_nr>2001</register_nr>
  <nimi>AS Näide</nimi>
  <liik_nimi>Dolomiitlubjakivi (2521 00 00)</liik_nimi>
  <kaubandus_nimi>Dolokivi</kaubandus_nimi>
  <register_tyyp>PMA_REGISTER_VAETIS</register_tyyp>
  <koostisosad><koostisosa>CaO</koostisosa><osakaal>30.0000</osakaal></koostisosad>
</row>
</avaandmed_vaetised_v>
```
`src/server/pria/__fixtures__/sordid.xml`:
```xml
<?xml version="1.0"?>
<avaandmed_sordid_v xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
  <row>
    <srid>30</srid>
    <sordinimi>Daisy</sordinimi>
    <liiginimi>harilik lutsern</liiginimi>
    <sordilehestaatus>Sordilehes / Registered</sordilehestaatus>
  </row>
  <row>
    <srid>412</srid>
    <sordinimi>Sangaste</sordinimi>
    <liiginimi>rukis</liiginimi>
    <sordilehestaatus>Sordilehes / Registered</sordilehestaatus>
  </row>
</avaandmed_sordid_v>
```

- [ ] **Step 3: Kirjuta parserite ja sünkroniseerimise test**

`src/server/pria/registries.test.ts`:
```ts
import { describe, it, expect, afterAll } from 'vitest';
import { readFileSync } from 'fs';
import { prisma } from '../db';
import { parsePlantProtection, parseFertilizers, parseVarieties, syncRegistrySource } from './registries';

const fx = (f: string) => readFileSync(new URL(`./__fixtures__/${f}`, import.meta.url), 'utf8');
const PREFIX = `zz-test-${process.pid}-`;

describe('parserid', () => {
  it('taimekaitsevahendid', () => {
    expect(parsePlantProtection(fx('taimekaitsevahendid.xml'))).toEqual([
      { regNo: '792', name: 'Balaya', kind: 'Fungitsiid', activeIngredients: 'Mefentriflukonasool 100 g/l; Püraklostrobiin 100 g/l' },
      { regNo: '0412', name: 'Roundup Flex', kind: 'Herbitsiid', activeIngredients: 'Glüfosaat 480 g/l' }
    ]);
  });
  it('väetised: N/P/K ainult täpse koostisosa nimega', () => {
    expect(parseFertilizers(fx('vaetised.xml'))).toEqual([
      { regNo: '16', name: 'CroxX Kickstart', kind: null, registerType: 'PMA_REGISTER_EL_VAETISTOODE', nPct: 10, pPct: 19.62, kPct: null },
      { regNo: '2001', name: 'Dolokivi', kind: 'Dolomiitlubjakivi (2521 00 00)', registerType: 'PMA_REGISTER_VAETIS', nPct: null, pPct: null, kPct: null }
    ]);
  });
  it('sordid', () => {
    expect(parseVarieties(fx('sordid.xml'))[1]).toEqual({ srid: 412, name: 'Sangaste', species: 'rukis', status: 'Sordilehes / Registered' });
  });
});

describe('syncRegistrySource', () => {
  afterAll(async () => { await prisma.priaVariety.deleteMany({ where: { name: { startsWith: PREFIX } } }); });

  it('lisab, uuendab ja märgib kadunud kirjed mitteaktiivseks', async () => {
    const xml = (rows: [number, string][]) => `<avaandmed_sordid_v>${rows.map(([s, n]) => `<row><srid>${s}</srid><sordinimi>${PREFIX}${n}</sordinimi><liiginimi>rukis</liiginimi></row>`).join('')}</avaandmed_sordid_v>`;
    const base = 900_000_000 + (process.pid % 1000) * 10;
    await syncRegistrySource('VARIETY', xml([[base, 'A'], [base + 1, 'B']]), { onlyIds: [base, base + 1] });
    await syncRegistrySource('VARIETY', xml([[base, 'A2']]), { onlyIds: [base, base + 1] });
    const rows = await prisma.priaVariety.findMany({ where: { srid: { in: [base, base + 1] } }, orderBy: { srid: 'asc' } });
    expect(rows.map((r) => [r.name.replace(PREFIX, ''), r.activeInRegister])).toEqual([['A2', true], ['B', false]]);
  });
});
```
`onlyIds` piirab testis „kadunud“ märkimise testi enda kirjetega (päris andmebaasis võivad registrid juba olemas olla).

- [ ] **Step 4: Käivita — peab kukkuma**

Run: `ssh … 'cd /home/debian/teris && npx vitest run src/server/pria/registries.test.ts'`
Expected: FAIL „Cannot find module './registries'“.

- [ ] **Step 5: Registrite moodul**

`src/server/pria/registries.ts`:
```ts
// src/server/pria/registries.ts — PRIA avaandmete registrid (taimekaitsevahendid, väetised, sordid): parserid,
// sünkroniseerimine ja öine ajasti. Platvormi tabelid; registrist kadunud kirje jääb alles activeInRegister=false.
import { XMLParser } from 'fast-xml-parser';
import { prisma } from '../db.ts';

export const REGISTRY_URLS = {
  PLANT_PROTECTION: 'https://avaandmed.agri.ee/avaandmed/taimekaitse/Taimekaitsevahendid.xml',
  FERTILIZER: 'https://avaandmed.agri.ee/avaandmed/vaetised/vaetised.xml',
  VARIETY: 'https://avaandmed.agri.ee/avaandmed/sordid/sordid.xml'
} as const;
export type RegistrySource = keyof typeof REGISTRY_URLS;

const parser = new XMLParser({ ignoreAttributes: true, removeNSPrefix: true, parseTagValue: false, trimValues: true,
  isArray: (name) => ['Taimekaitsevahend', 'Toimeaine', 'row', 'koostisosa', 'osakaal'].includes(name) });
const arr = <T>(v: T | T[] | undefined): T[] => (v === undefined ? [] : Array.isArray(v) ? v : [v]);
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);
const num = (v: unknown): number | null => { const n = Number(str(v)); return str(v) !== null && Number.isFinite(n) ? n : null; };
const fmt = (n: number) => String(Math.round(n * 1000) / 1000);

export function parsePlantProtection(xml: string) {
  const doc = parser.parse(xml);
  return arr<any>(doc.Taimekaitsevahendid?.Taimekaitsevahend).map((t) => ({
    regNo: str(t.RegistreerimiseNumber)!,
    name: str(t.TaimekaitsevahendiNimi)!,
    kind: str(t.TaimekaitsevahendiLiik),
    activeIngredients: arr<any>(t.Toimeained?.Toimeaine).map((a) => [str(a.Toimeaine), num(a.Sisaldus) !== null ? `${fmt(num(a.Sisaldus)!)} ${str(a.Uhik) ?? ''}`.trim() : null].filter(Boolean).join(' ')).join('; ') || null
  })).filter((r) => r.regNo && r.name);
}

export function parseFertilizers(xml: string) {
  const doc = parser.parse(xml);
  return arr<any>(doc.avaandmed_vaetised_v?.row).map((r) => {
    const names = arr<unknown>(r.koostisosad?.koostisosa).map(str);
    const shares = arr<unknown>(r.koostisosad?.osakaal).map(num);
    const pct = (el: string) => { const i = names.indexOf(el); return i >= 0 ? shares[i] ?? null : null; };
    return { regNo: str(r.register_nr)!, name: str(r.kaubandus_nimi) ?? str(r.nimi)!, kind: str(r.liik_nimi), registerType: str(r.register_tyyp), nPct: pct('N'), pPct: pct('P'), kPct: pct('K') };
  }).filter((r) => r.regNo && r.name);
}

export function parseVarieties(xml: string) {
  const doc = parser.parse(xml);
  return arr<any>(doc.avaandmed_sordid_v?.row).map((r) => ({ srid: Number(str(r.srid)), name: str(r.sordinimi)!, species: str(r.liiginimi), status: str(r.sordilehestaatus) }))
    .filter((r) => Number.isInteger(r.srid) && r.name);
}

const CHUNK = 200;
const EMPTY_SOURCE = 'Allikas oli tühi — kirjeid ei muudetud';

/** Uuendab allika tabeli. opts.onlyIds piirab „kadunud“ märkimise (testid). Tagastab ridade arvu allikas. */
export async function syncRegistrySource(source: RegistrySource, xml: string, opts: { onlyIds?: (string | number)[] } = {}): Promise<number> {
  if (source === 'VARIETY') {
    const rows = parseVarieties(xml);
    if (!rows.length) throw new Error(EMPTY_SOURCE);
    for (let i = 0; i < rows.length; i += CHUNK) await prisma.$transaction(rows.slice(i, i + CHUNK).map((r) =>
      prisma.priaVariety.upsert({ where: { srid: r.srid }, update: { ...r, activeInRegister: true }, create: { ...r } })));
    await prisma.priaVariety.updateMany({ where: { srid: { notIn: rows.map((r) => r.srid), ...(opts.onlyIds ? { in: opts.onlyIds as number[] } : {}) }, activeInRegister: true }, data: { activeInRegister: false } });
    return rows.length;
  }
  if (source === 'FERTILIZER') {
    const rows = parseFertilizers(xml);
    if (!rows.length) throw new Error(EMPTY_SOURCE);
    for (let i = 0; i < rows.length; i += CHUNK) await prisma.$transaction(rows.slice(i, i + CHUNK).map((r) =>
      prisma.priaFertilizer.upsert({ where: { regNo: r.regNo }, update: { ...r, activeInRegister: true }, create: { ...r } })));
    await prisma.priaFertilizer.updateMany({ where: { regNo: { notIn: rows.map((r) => r.regNo), ...(opts.onlyIds ? { in: opts.onlyIds as string[] } : {}) }, activeInRegister: true }, data: { activeInRegister: false } });
    return rows.length;
  }
  const rows = parsePlantProtection(xml);
  if (!rows.length) throw new Error(EMPTY_SOURCE);
  for (let i = 0; i < rows.length; i += CHUNK) await prisma.$transaction(rows.slice(i, i + CHUNK).map((r) =>
    prisma.priaPlantProtectionProduct.upsert({ where: { regNo: r.regNo }, update: { ...r, activeInRegister: true }, create: { ...r } })));
  await prisma.priaPlantProtectionProduct.updateMany({ where: { regNo: { notIn: rows.map((r) => r.regNo), ...(opts.onlyIds ? { in: opts.onlyIds as string[] } : {}) }, activeInRegister: true }, data: { activeInRegister: false } });
  return rows.length;
}

export type RegistryDeps = { fetchText: (url: string) => Promise<string>; now: () => Date };
const defaultDeps: RegistryDeps = {
  fetchText: async (url) => { const r = await fetch(url, { signal: AbortSignal.timeout(120_000) }); if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.text(); },
  now: () => new Date()
};
const MIN_HOURS_BETWEEN_RUNS = 20;
let running = false;
export const isRegistryLoadRunning = () => running;

/** Laeb kõik kolm allikat; force=false jätab vahele allika, mis õnnestus viimase 20 h jooksul. Viga ei peata teisi allikaid. */
export async function runRegistryLoad(deps: RegistryDeps = defaultDeps, opts: { force?: boolean } = {}): Promise<void> {
  if (running) return;
  running = true;
  try {
    for (const source of Object.keys(REGISTRY_URLS) as RegistrySource[]) {
      const now = deps.now();
      const prev = await prisma.priaRegistrySync.findUnique({ where: { source } });
      if (!opts.force && prev?.lastSuccessAt && now.getTime() - prev.lastSuccessAt.getTime() < MIN_HOURS_BETWEEN_RUNS * 3_600_000) continue;
      try {
        const count = await syncRegistrySource(source, await deps.fetchText(REGISTRY_URLS[source]));
        await prisma.priaRegistrySync.upsert({ where: { source }, update: { lastAttemptAt: now, lastSuccessAt: now, rowCount: count, lastError: null }, create: { source, lastAttemptAt: now, lastSuccessAt: now, rowCount: count } });
      } catch (e) {
        const msg = String((e as Error).message ?? e).slice(0, 500);
        await prisma.priaRegistrySync.upsert({ where: { source }, update: { lastAttemptAt: now, lastError: msg }, create: { source, lastAttemptAt: now, lastError: msg } });
      }
    }
  } finally { running = false; }
}
```

Lõppu:
```ts
export function startPriaRegistryScheduler(): void {
  const tick = () => {
    const hour = Number(new Date().toLocaleString('en-US', { timeZone: 'Europe/Tallinn', hour: 'numeric', hour12: false }));
    if (hour < 4 || hour > 6) return;
    runRegistryLoad().catch((err) => console.error('pria registry load failed:', err));
  };
  setInterval(tick, 60 * 60_000).unref();
}

export async function registryStatus() {
  const rows = await prisma.priaRegistrySync.findMany({ orderBy: { source: 'asc' } });
  return rows.map((r) => ({ source: r.source, lastAttemptAt: r.lastAttemptAt?.toISOString() ?? null, lastSuccessAt: r.lastSuccessAt?.toISOString() ?? null, rowCount: r.rowCount, lastError: r.lastError }));
}
```
Lisa testi: `syncRegistrySource('VARIETY', '<avaandmed_sordid_v></avaandmed_sordid_v>')` → `rejects.toThrow('tühi')`.

- [ ] **Step 6: Klassifikaatorite algväärtused**

`src/server/pria/classifierSeed.ts` — nimed on Terise olemasolevad PRIA nimetused (`src/services/pria.ts`), koodid PRIA juhendist:
```ts
// src/server/pria/classifierSeed.ts — PRIA klassifikaatorite algväärtused juhendist (v0.12), kuni X-tee päring need asendab.
// Nimed = Terise PRIA nimetused (src/services/pria.ts), et ehitaja leiaks koodi nime järgi.
// TEGEVUS: juhendis on ainult lisaomadustega tegevuste koodid; ülejäänud (künd jms) tulevad /klassifikaator?kood=TEGEVUS.
type Item = { code: string; name: string };
const I = (code: string, name: string): Item => ({ code, name });

export const CLASSIFIER_SEED: Record<string, Item[]> = {
  TEGEVUS: [I('KULVAMINE', 'Külvamine/istutamine'), I('VAETAMINE', 'Väetamine'), I('LUPJAMINE', 'Lupjamine'),
    I('TAIMEKAITSEVAHENDI_KASUTAMINE', 'Taimekaitsevahendi kasutamine'), I('SEIRE', 'Seire'), I('SAAGIKORISTUS', 'Saagikoristus'), I('KARJATAMINE', 'Karjatamine')],
  VAETAMISE_MATERJAL: [I('VAETIS_REGISTRIST', 'Väetis registrist'), I('VAETIS_EL', 'EL väetisetooted ja muud'), I('VEDELSONNIK', 'Vedelsõnnik sh töödeldult'),
    I('POOLVEDELSONNIK', 'Poolvedelsõnnik sh töödeldult'), I('TAHESONNIK', 'Tahesõnnik sh töödeldult'), I('SUGAVALLAPANUSONNIK', 'Sügavallapanusõnnik sh töödeldult'),
    I('SILOMAHL', 'Silomahl'), I('KOMPOST', 'Kompost, mis ei sisalda sõnnikut'), I('DIGESTAAT', 'Digestaat mis ei sisalda sõnnikut'), I('VADAK', 'Vadak'), I('REOVEESETE', 'Reoveesete')],
  LUPJAMISE_MATERJAL: [I('LUBIVAETIS', 'Lubiväetis registrist'), I('LUBIAINE', 'EL väetisetooted ja muud'), I('TUHK', 'Tuhk'), I('KLINKRITOLM', 'Klinkritolm'),
    I('DOLOMIIDIJAHU', 'Dolomiidijahu'), I('LUBJAKIVIJAHU', 'Lubjakivijahu'), I('TOLMPOLEVKIVITUHK', 'Tolmpõlevkivituhk')],
  TKV_MATERJAL: [I('TKV_REGISTRIST', 'Taimekaitsevahendid registrist'), I('MARGAJA', 'Märgaja/kleepaine'), I('BIOSTIM', 'Biostimulaator'),
    I('KASVUINH', 'Kasvuinhibiitor'), I('DESIKANT', 'Desikant'), I('TKV_MUU', 'Muu taimekaitsevahend'), I('MUU_PUHIS', 'Muu puhis')],
  SORDIREGISTER: [I('SORT_EST', 'Eesti sordiregister'), I('SORT_EL', 'EL ühtne sordileht'), I('SORT_OTS', 'Muu')],
  VAETAMISVIIS: [I('PINDLAOTAMINE', 'Pindlaotamine'), I('PAISKLAOTAMINE', 'Paisklaotamine'), I('SISESTUSLAOTAMINE', 'Sisestuslaotamine'), I('PRITSIMINE', 'Pritsimine')],
  KULTUURI_TYYP: [I('POHIKULTUUR', 'Põhikultuur'), I('ALLAKULV', 'Allakülv'), I('VAHEKULTUUR', 'Vahekultuur'), I('KSM_VAHEKULTUUR', 'KSM vahekultuur')],
  SEIRE_LIIK: [I('TAIMEHAIGUSED', 'Taimehaigused'), I('KAHJURID', 'Kahjurid'), I('UMBROHUD', 'Umbrohud'), I('SUNDMUSED', 'Sündmused')],
  SEIRE_SYNDMUSED: [I('OSALINE_HAVING', 'Taimiku osaline häving'), I('TAIELIK_HAVING', 'Taimiku täielik häving')],
  LABOR: [I('METK', 'METK'), I('EMU', 'EMÜ'), I('EKUK', 'EKUK'), I('MUU', 'Muu labor')]
};
```
(`SERTIFIKAAT`, `KASVUFAAS`, `SAAGI_TYYP`, `SEIRE_TAIMEHAIGUSED`, `SEIRE_KAHJURID`, `SEIRE_UMBROHUD` koode juhend ei loetle — need tulevad ainult PRIA-st; seni annab ehitaja vastava takistuse.)

- [ ] **Step 7: Kirjuta klassifikaatorite indeksi test**

`src/server/pria/classifiers.test.ts`:
```ts
import { describe, it, expect } from 'vitest';
import { buildClassifierIndex } from './classifiers';

const idx = buildClassifierIndex([
  { group: 'TEGEVUS', code: 'KULVAMINE', name: 'Külvamine/istutamine' },
  { group: 'VAETAMISE_MATERJAL', code: 'KOMPOST', name: 'Kompost, mis ei sisalda sõnnikut' }
]);

describe('ClassifierIndex', () => {
  it('leiab koodi nime, koodi ja kirjapildi erinevuse järgi', () => {
    expect(idx.code('TEGEVUS', 'Külvamine/istutamine')).toBe('KULVAMINE');
    expect(idx.code('TEGEVUS', 'KULVAMINE')).toBe('KULVAMINE');
    expect(idx.code('VAETAMISE_MATERJAL', 'kompost mis ei sisalda sõnnikut')).toBe('KOMPOST');
    expect(idx.code('TEGEVUS', 'Kündmine')).toBeNull();
    expect(idx.code('TEGEVUS', null)).toBeNull();
    expect(idx.name('TEGEVUS', 'KULVAMINE')).toBe('Külvamine/istutamine');
  });
});
```

- [ ] **Step 8: Klassifikaatorite moodul**

`src/server/pria/classifiers.ts`:
```ts
// src/server/pria/classifiers.ts — PRIA klassifikaatorid: algväärtused, PRIA-st värskendamine, otsing nime või koodi järgi.
import { prisma } from '../db.ts';
import { CLASSIFIER_SEED } from './classifierSeed.ts';
import type { PriaTransport } from './transport.ts';
import type { PriaUser } from './types.ts';

export type ClassifierIndex = {
  code(group: string, nameOrCode: string | null | undefined): string | null;
  name(group: string, code: string): string | null;
  list(group: string): { code: string; name: string }[];
};

const key = (s: string) => s.toLocaleLowerCase('et').replace(/[^\p{L}\p{N}]/gu, '');

export function buildClassifierIndex(rows: { group: string; code: string; name: string }[]): ClassifierIndex {
  const byGroup = new Map<string, { code: string; name: string }[]>();
  for (const r of rows) (byGroup.get(r.group) ?? byGroup.set(r.group, []).get(r.group)!).push({ code: r.code, name: r.name });
  return {
    code(group, v) {
      if (!v) return null;
      const items = byGroup.get(group) ?? [];
      return items.find((i) => i.code === v)?.code ?? items.find((i) => key(i.name) === key(v))?.code ?? null;
    },
    name: (group, code) => byGroup.get(group)?.find((i) => i.code === code)?.name ?? null,
    list: (group) => [...(byGroup.get(group) ?? [])].sort((a, b) => a.name.localeCompare(b.name, 'et'))
  };
}

/** Lisab puuduvad algväärtused (ei kirjuta üle PRIA-st tulnud ridu). */
export async function ensureClassifierSeed(): Promise<void> {
  const data = Object.entries(CLASSIFIER_SEED).flatMap(([group, items]) => items.map((i) => ({ group, code: i.code, name: i.name, source: 'SEED' as const })));
  await prisma.priaClassifier.createMany({ data, skipDuplicates: true });
}

export async function loadClassifierIndex(): Promise<ClassifierIndex> {
  await ensureClassifierSeed();
  return buildClassifierIndex(await prisma.priaClassifier.findMany({ select: { group: true, code: true, name: true } }));
}

export const PRIA_CLASSIFIER_GROUPS = ['TEGEVUS', 'VAETAMISE_MATERJAL', 'LUPJAMISE_MATERJAL', 'TKV_MATERJAL', 'SORDIREGISTER', 'VAETAMISVIIS',
  'KULTUURI_TYYP', 'SAAGI_TYYP', 'SERTIFIKAAT', 'KASVUFAAS', 'LABOR', 'SEIRE_LIIK', 'SEIRE_TAIMEHAIGUSED', 'SEIRE_KAHJURID', 'SEIRE_UMBROHUD', 'SEIRE_SYNDMUSED'] as const;
const REFRESH_HOURS = 24;

/** Värskendab grupid PRIA-st, kui viimasest õnnestumisest on üle 24 h. Tühja vastusega gruppi ei puututa. */
export async function refreshClassifiersFromPria(t: PriaTransport, u: PriaUser, now = new Date()): Promise<number> {
  const prev = await prisma.priaRegistrySync.findUnique({ where: { source: 'CLASSIFIERS' } });
  if (prev?.lastSuccessAt && now.getTime() - prev.lastSuccessAt.getTime() < REFRESH_HOURS * 3_600_000) return 0;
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
  await prisma.priaRegistrySync.upsert({ where: { source: 'CLASSIFIERS' }, update: { lastAttemptAt: now, lastSuccessAt: now, rowCount: count, lastError: null }, create: { source: 'CLASSIFIERS', lastAttemptAt: now, lastSuccessAt: now, rowCount: count } });
  return count;
}
```

- [ ] **Step 9: Käivita testid**

Run: `ssh … 'cd /home/debian/teris && npx vitest run src/server/pria/registries.test.ts src/server/pria/classifiers.test.ts'`
Expected: PASS.

- [ ] **Step 10: Ajasti ja platvormi API**

`src/server/prod.ts`: import `startPriaRegistryScheduler` failist `./pria/registries` ja kutsu kohe pärast `startWeatherScheduler();`.

`src/server/platformApi.ts` (imporid faili algusesse; teekonnad `route()` sisse ilmateekondade järele):
```ts
import { getPriaSettings, savePriaSettings } from './pria/settings.ts';
import { registryStatus, runRegistryLoad, isRegistryLoadRunning } from './pria/registries.ts';
...
  if (pathname === '/api/platform/pria' && method === 'GET') return json(res, { settings: await getPriaSettings(), registries: await registryStatus(), running: isRegistryLoadRunning() });
  if (pathname === '/api/platform/pria/settings' && method === 'PUT') {
    await savePriaSettings(await readBody(req), pu.username);
    return json(res, { success: true });
  }
  if (pathname === '/api/platform/pria/registries/reload' && method === 'POST') {
    if (isRegistryLoadRunning()) return json(res, { error: 'Laadimine juba käib' }, 409);
    runRegistryLoad(undefined, { force: true }).catch((err) => console.error('pria registry reload failed:', err));
    return json(res, { started: true });
  }
```
Kui `savePriaSettings` viskab `{ status: 400 }` vea, peab route'i veakäsitlus selle edasi andma — kontrolli `handlePlatformRequest` catch-plokki (ilma-API kasutab sama mustrit `Object.assign(new Error(...), { status })`); kui ei toeta, tagasta `json(res, { error }, 400)` otse try/catch-iga.

Lisa `src/server/platformApi.test.ts` faili lõppu plokk (kasutab faili olemasolevat `call` abifunktsiooni):
```ts
describe('PRIA seaded', () => {
  it('GET annab seaded ja registrite seisu; PUT kontrollib X-tee kliendi kuju', async () => {
    const g = await call('GET', '/api/platform/pria');
    expect(g.status).toBe(200);
    expect(g.json.settings.mode).toMatch(/off|mock|xroad/);
    const bad = await call('PUT', '/api/platform/pria/settings', { mode: 'xroad', securityServerUrl: 'https://ss', xroadClient: 'vale', serviceId: 'x' });
    expect(bad.status).toBe(400);
    expect((await call('GET', '/api/platform/pria', undefined, { cookie: '' })).status).toBe(401);
  });
});
```
(Ära salvesta testis kehtivaid seadeid — see muudaks live-platvormi režiimi.)

- [ ] **Step 11: Admin vaade**

`src/admin/platformApi.ts` — lisa samas stiilis nagu ilma funktsioonid:
```ts
export type PriaAdminStatus = {
  settings: { mode: 'off' | 'mock' | 'xroad'; securityServerUrl: string; xroadClient: string; serviceId: string };
  registries: { source: string; lastAttemptAt: string | null; lastSuccessAt: string | null; rowCount: number; lastError: string | null }[];
  running: boolean;
};
export const getPriaAdmin = () => request<PriaAdminStatus>('GET', '/api/platform/pria');
export const savePriaAdminSettings = (s: PriaAdminStatus['settings']) => request<{ success: true }>('PUT', '/api/platform/pria/settings', s);
export const reloadPriaRegistries = () => request<{ started: true }>('POST', '/api/platform/pria/registries/reload');
```
(Kasuta faili olemasolevat päringu abifunktsiooni; kui selle nimi pole `request`, kasuta sama, mida `WeatherAdminView` kutsutavad funktsioonid kasutavad.)

`src/admin/PriaAdminView.tsx` — eeskujuks `WeatherAdminView.tsx` (sama päis, kaart, tabel):
- Kaart „PRIA ühendus“: `RadioGroup` režiim (`Väljas` / `Aseaine (demo)` / `X-tee`), väljad „Turvaserveri URL“, „X-tee klient (INSTANCE/CLASS/MEMBER/SUBSYSTEM)“, „PRIA teenuse ID“, nupp „Salvesta“; vea korral `Alert`.
- Kaart „PRIA registrid“: tabel Allikas | Viimati õnnestus | Ridu | Viga. Allikate nimed: `PLANT_PROTECTION` → „Taimekaitsevahendid“, `FERTILIZER` → „Väetised“, `VARIETY` → „Sordid“, `CLASSIFIERS` → „Klassifikaatorid (X-tee)“. Kuupäev `pp.kk.aaaa HH:MM` (kasuta sama vormindajat, mida `WeatherAdminView` kasutab), `Ridu` paremale (`num`). Nupp „Uuenda kohe“ (keelatud, kui `running`), pärast vajutust värskendus 5 s järel.

`src/admin/AdminApp.tsx`: lisa menüüpunkt/vaade „PRIA“ samamoodi nagu „Ilm“ on lisatud (sama navigatsiooni massiiv ja `switch`).

- [ ] **Step 12: Tüübikontroll ja kõik PRIA testid**

Run: `ssh … 'cd /home/debian/teris && npx tsc --noEmit -p tsconfig.app.json && npx vitest run src/server/pria src/server/platformApi.test.ts'`
Expected: vigu pole, testid PASS.

- [ ] **Step 13: Ekraanipilt admin vaatest**

Kasuta `scripts/shot.mts` (vt mälu „Ekraanipildid“) admin vaate kohta (light + dark) ja vaata pildid üle: tabeli numbrid paremal, kuupäevad `pp.kk.aaaa HH:MM`.

- [ ] **Step 14: Commit**

```bash
ssh … 'cd /home/debian/teris && git add package.json package-lock.json src/server/pria src/server/prod.ts src/server/platformApi.ts src/server/platformApi.test.ts src/admin && git commit -m "feat(pria): avaandmete registrid, klassifikaatorid, öine laadimine ja admin vaade

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"'
```

---

### Task 4: Sisu ehitaja ja räsi

**Files:**
- Create: `src/server/pria/buildActivity.ts`, `src/server/pria/hash.ts`
- Test: `src/server/pria/buildActivity.test.ts`, `src/server/pria/hash.test.ts`

**Interfaces:**
- Consumes: `ClassifierIndex`, `buildClassifierIndex` (Task 3), `tallinnMs`, `dayOf`, `activityWindow` (Task 2), `PriaActivityDto`, `PriaExtras` (Task 2).
- Produces:
  - `type BuildInput`, `type BuildLine`, `type Blocker = { message: string; target: 'ENTRY' | 'ARTICLE' | 'FIELD_LINK' | 'WORK_TYPE'; articleId?: string }`
  - `type PriaPayload = Omit<PriaActivityDto, 'andmevahetuseId' | 'olek' | 'aasta'>`
  - `buildActivity(input: BuildInput, cls: ClassifierIndex): { parts: PriaPayload[] } | { blockers: Blocker[] }`
  - `activityHash(a: PriaPayload | PriaActivityDto): string`
  - `SOWING_VARIETIES_KEY`, `wrapExtras()`

- [ ] **Step 1: Kirjuta ehitaja testid**

`src/server/pria/buildActivity.test.ts`:
```ts
import { describe, it, expect } from 'vitest';
import { buildActivity, type BuildInput, type BuildLine } from './buildActivity';
import { buildClassifierIndex } from './classifiers';
import { CLASSIFIER_SEED } from './classifierSeed';

const cls = buildClassifierIndex([
  ...Object.entries(CLASSIFIER_SEED).flatMap(([group, items]) => items.map((i) => ({ group, ...i }))),
  { group: 'TEGEVUS', code: 'KYNDMINE', name: 'Kündmine' },
  { group: 'SAAGI_TYYP', code: 'TERAD', name: 'Terad' },
  { group: 'SERTIFIKAAT', code: 'C1', name: 'C1' },
  { group: 'KASVUFAAS', code: 'BBCH_31', name: 'BBCH 31' },
  { group: 'SEIRE_UMBROHUD', code: 'RUKKILILL', name: 'Rukkilill' }
]);
const FIELD = '11111111-1111-4111-8111-111111111111';

const base = (over: Partial<BuildInput> = {}): BuildInput => ({
  entry: { id: 'e1', date: new Date('2026-04-10T00:00:00Z'), dateTo: null, areaHa: null, notes: null, method: null,
    priaGrowthStage: null, priaHighPhosphorus: null, priaPhosphorusContent: null, priaSoilSampleYear: null, workerName: null },
  activityName: 'Kündmine',
  season: { year: 2026, areaHa: 10 },
  priaField: { exchangeId: FIELD, areaHa: 10 },
  tenantName: 'Talu OÜ',
  lines: [],
  ...over
});
const line = (over: Partial<BuildLine> = {}): BuildLine => ({
  kind: 'MATERIAL', articleId: 'a1', label: 'Toode', quantity: 20, unit: 'l', ratePerHa: 2, priaRegister: null, priaKind: null, priaSpec: null,
  nKgHa: null, pKgHa: null, kKgHa: null, priaSeedCertificate: null, priaTreated: null, priaResown: null, priaCatchCrop: null, priaUndersown: null,
  article: { name: 'Toode', offRegister: false, plantProtectionRegNo: null, fertilizerRegNo: null, variety: null }, ...over
});
const parts = (r: ReturnType<typeof buildActivity>) => { if (!('parts' in r)) throw new Error(JSON.stringify(r.blockers)); return r.parts; };
const blockers = (r: ReturnType<typeof buildActivity>) => ('blockers' in r ? r.blockers.map((b) => b.message) : []);

describe('buildActivity — üldine', () => {
  it('lisaomadusteta tegevus: kood, aeg Tallinna päeva piiridena, pindala hooajast', () => {
    const [p] = parts(buildActivity(base({ entry: { ...base().entry, notes: 'märkus' } }), cls));
    expect(p).toEqual({ poldAndmevahetuseId: FIELD, tegevus: 'KYNDMINE', pindala: 10, algus: Date.parse('2026-04-09T21:00:00Z'), lopp: Date.parse('2026-04-10T20:59:00Z'), markused: 'märkus' });
  });
  it('kande pindala ja vahemik', () => {
    const [p] = parts(buildActivity(base({ entry: { ...base().entry, areaHa: 4.5, dateTo: new Date('2026-04-12T00:00:00Z') } }), cls));
    expect([p.pindala, new Date(p.lopp).toISOString()]).toEqual([4.5, '2026-04-12T20:59:00.000Z']);
  });
  it('takistused: põld sidumata, tundmatu tegevus, aknast väljas, pindala > 2×', () => {
    expect(blockers(buildActivity(base({ priaField: null }), cls))).toEqual(['Põld pole PRIA põlluga seotud']);
    expect(blockers(buildActivity(base({ activityName: 'Vagude moodustamine' }), cls))).toEqual(['PRIA tegevuse kood puudub: „Vagude moodustamine“ (PRIA klassifikaator laadimata)']);
    expect(blockers(buildActivity(base({ entry: { ...base().entry, date: new Date('2025-06-30T00:00:00Z') } }), cls))).toEqual(['Kuupäev 30.06.2025 jääb väljapoole PRIA hooaja 2026 vahemikku 01.07.2025–09.02.2027']);
    expect(blockers(buildActivity(base({ entry: { ...base().entry, areaHa: 21 } }), cls))).toEqual(['Pindala 21 ha on üle kahe korra suurem kui PRIA põld (10 ha)']);
  });
  it('märkused lühendatakse 1500 märgini', () => {
    const [p] = parts(buildActivity(base({ entry: { ...base().entry, notes: 'x'.repeat(1600) } }), cls));
    expect(p.markused).toHaveLength(1500);
  });
});

describe('buildActivity — taimekaitse', () => {
  const tkv = (over: Partial<BuildInput> = {}) => base({ activityName: 'Taimekaitsevahendi kasutamine', entry: { ...base().entry, workerName: 'Jaan Tamm', priaGrowthStage: 'BBCH_31' }, ...over });
  it('registritoode: TKV_REGISTRIST + klfId, ühikud, teostaja', () => {
    const [p] = parts(buildActivity(tkv({ lines: [line({ article: { ...line().article!, plantProtectionRegNo: '792' } })] }), cls));
    expect(p.lisaomadused).toEqual({ taimekaitsevahendiKasutamine: [{ kasvufaas: 'BBCH_31', teostaja: 'Jaan Tamm', materjalid: [
      { materjal: 'TKV_REGISTRIST', klfId: '792', tooteNimi: 'Toode', kogus: 2, kogusKokku: 20, yhik: 'LIITER_HA', yhikKokku: 'LIITER' }] }] });
  });
  it('registriväline → TKV_MUU vaba nimega; teostajata → ettevõtte nimi', () => {
    const r = buildActivity(tkv({ entry: { ...tkv().entry, workerName: null }, lines: [line({ label: 'Kodune segu', article: { ...line().article!, name: 'Kodune segu', offRegister: true } })] }), cls);
    const m = (parts(r)[0].lisaomadused!.taimekaitsevahendiKasutamine![0] as any);
    expect([m.teostaja, m.materjalid[0].materjal, m.materjalid[0].tooteNimi, m.materjalid[0].klfId]).toEqual(['Talu OÜ', 'TKV_MUU', 'Kodune segu', undefined]);
  });
  it('takistused: registrinumber puudub; kasvufaas alates 2027; ühik ei sobi', () => {
    expect(blockers(buildActivity(tkv({ lines: [line()] }), cls))).toEqual(['Toode: puudub PRIA registrinumber (või märgi registriväliseks)']);
    expect(blockers(buildActivity(tkv({ season: { year: 2027, areaHa: 10 }, entry: { ...tkv().entry, date: new Date('2027-05-01T00:00:00Z'), priaGrowthStage: null },
      lines: [line({ article: { ...line().article!, plantProtectionRegNo: '792' } })] }), cls))).toEqual(['Kasvufaas puudub (kohustuslik alates hooajast 2027)']);
    expect(blockers(buildActivity(tkv({ lines: [line({ unit: 't', article: { ...line().article!, plantProtectionRegNo: '792' } })] }), cls))).toEqual(['Toode: ühik „t“ ei sobi PRIA-sse (lubatud g, kg, l)']);
  });
  it('kogus ha kohta arvutatakse, kui ratePerHa puudub', () => {
    const [p] = parts(buildActivity(tkv({ entry: { ...tkv().entry, areaHa: 8 }, lines: [line({ ratePerHa: null, quantity: 20, article: { ...line().article!, plantProtectionRegNo: '792' } })] }), cls));
    expect((p.lisaomadused!.taimekaitsevahendiKasutamine![0] as any).materjalid[0].kogus).toBe(2.5);
  });
});

describe('buildActivity + räsi', () => {
  it('artikli registrinumbri muutus muudab räsi; kandeväline (finantsi) muutus ei puutu sisendisse', async () => {
    const { activityHash } = await import('./hash');
    const mk = (regNo: string) => parts(buildActivity(base({ activityName: 'Taimekaitsevahendi kasutamine', entry: { ...base().entry, priaGrowthStage: 'BBCH_31' },
      lines: [line({ article: { ...line().article!, plantProtectionRegNo: regNo } })] }), cls))[0];
    expect(activityHash(mk('792'))).toBe(activityHash(mk('792')));
    expect(activityHash(mk('793'))).not.toBe(activityHash(mk('792')));
  });
});

describe('buildActivity — väetamine ja lupjamine', () => {
  const fert = (over: Partial<BuildInput> = {}) => base({ activityName: 'Väetamine', entry: { ...base().entry, method: 'Pindlaotamine', priaHighPhosphorus: false }, ...over });
  it('kaks väetist → kaks osa, igaühes üks materjal ja oma N/P/K', () => {
    const r = buildActivity(fert({ lines: [
      line({ label: 'AN', unit: 'kg', ratePerHa: 200, quantity: 2000, nKgHa: 68, priaRegister: 'Väetis registrist', article: { ...line().article!, name: 'AN', fertilizerRegNo: '16' } }),
      line({ articleId: 'a2', label: 'Läga', unit: 't', ratePerHa: 30, quantity: 300, priaRegister: 'Vedelsõnnik sh töödeldult', article: { ...line().article!, name: 'Läga' } })
    ] }), cls);
    const ps = parts(r);
    expect(ps).toHaveLength(2);
    expect(ps[0].lisaomadused).toEqual({ vaetamine: [{ vaetamisviis: 'PINDLAOTAMINE', suurFosforiKogus: false,
      ained: [{ aine: 'N', kogus: 68, kogusKokku: 680, yhik: 'KG', yhikKokku: 'KG' }],
      materjalid: [{ materjal: 'VAETIS_REGISTRIST', klfId: '16', tooteNimi: 'AN', kogus: 200, kogusKokku: 2000, yhik: 'KG_HA', yhikKokku: 'KG' }] }] });
    expect((ps[1].lisaomadused!.vaetamine![0] as any).materjalid[0]).toEqual({ materjal: 'VEDELSONNIK', tooteNimi: 'Läga', kogus: 30, kogusKokku: 300, yhik: 'TONN_HA', yhikKokku: 'TONN' });
  });
  it('takistused: väetamisviis, suur fosfori kogus ja sellega seotud väljad', () => {
    const l = [line({ unit: 'kg', priaRegister: 'Tahesõnnik sh töödeldult' })];
    expect(blockers(buildActivity(fert({ entry: { ...fert().entry, method: null, priaHighPhosphorus: null }, lines: l }), cls)))
      .toEqual(['Väetamisviis puudub', 'Märgi, kas kasutati suure fosfori kogusega tooteid']);
    expect(blockers(buildActivity(fert({ entry: { ...fert().entry, priaHighPhosphorus: true }, lines: l }), cls)))
      .toEqual(['Suure fosfori koguse korral on vaja mulla fosforisisaldust ja mullaproovi aastat']);
  });
  it('lupjamine: kg teisendatakse tonnideks, materjal LUBIVAETIS registrist', () => {
    const [p] = parts(buildActivity(base({ activityName: 'Lupjamine', lines: [line({ unit: 'kg', ratePerHa: 3000, quantity: 30000, priaRegister: 'Lubiväetis registrist', article: { ...line().article!, name: 'Dolokivi', fertilizerRegNo: '2001' } })] }), cls));
    expect(p.lisaomadused).toEqual({ lupjamine: [{ materjalid: [{ materjal: 'LUBIVAETIS', klfId: '2001', tooteNimi: 'Dolokivi', kogus: 3, kogusKokku: 30, yhik: 'TONN_HA', yhikKokku: 'TONN' }] }] });
  });
  it('materjalideta väetamine on takistus', () => {
    expect(blockers(buildActivity(fert(), cls))).toEqual(['Kandel pole ühtegi materjali']);
  });
});

describe('buildActivity — külv, koristus, seire, mullaproov', () => {
  it('külv: sordiregistri sort, sertifikaat, täisarvuline kogus', () => {
    const [p] = parts(buildActivity(base({ activityName: 'Külvamine/istutamine', lines: [line({ unit: 'kg', ratePerHa: 180.4, quantity: 1804, priaRegister: 'Eesti sordiregister', priaSeedCertificate: 'C1', priaTreated: true,
      article: { ...line().article!, name: 'Rukis Sangaste', variety: { name: 'Sangaste', srid: 412 } } })] }), cls));
    expect(p.lisaomadused).toEqual({ kulvamine: [{ sordid: [{ sordiRegister: 'SORT_EST', klfSortId: 412, sordiNimi: 'Sangaste', seemneSertifikaat: 'C1',
      puhis: true, umberkulv: false, allakulv: false, vahekultuur: false, kogus: 180, kogusKokku: 1804, yhik: 'KG_HA', kogusKokkuYhik: 'KG' }] }] });
  });
  it('külv: ümberkülv ja sertifikaadita sort on takistused', () => {
    expect(blockers(buildActivity(base({ activityName: 'Külvamine/istutamine', lines: [line({ unit: 'kg', priaRegister: 'Muu', priaResown: true })] }), cls)))
      .toEqual(['Toode: seemne sertifikaat puudub', 'Toode: ümberkülvi põhjus (seire) tuleb PRIA-s märkida käsitsi']);
  });
  it('saagikoristus', () => {
    const [p] = parts(buildActivity(base({ activityName: 'Saagikoristus', lines: [line({ kind: 'HARVEST', label: 'Saak', unit: 't', ratePerHa: null, quantity: 55, priaRegister: 'Põhikultuur', priaKind: 'Terad', article: null })] }), cls));
    expect(p.lisaomadused).toEqual({ saagikoristus: [{ kultuuriTyyp: 'POHIKULTUUR', saagityyp: 'TERAD', kogus: 5.5, kogusKokku: 55, yhik: 'TONN_HA', yhikKokku: 'TONN' }] });
  });
  it('seire: umbrohu leid', () => {
    const [p] = parts(buildActivity(base({ activityName: 'Seire', lines: [line({ kind: 'OBSERVATION', label: 'Rukkilill', unit: 'taime/m2', quantity: 12, priaRegister: 'Umbrohud', article: null })] }), cls));
    expect(p.lisaomadused).toEqual({ seire: [{ tulemid: [{ seireLiik: 'UMBROHUD', umbroht: 'RUKKILILL', esinemine: 12, yhik: 'TAIME_RUUT_MEETER' }] }] });
  });
  it('mullaproovi võtmine: labor kande viisist', () => {
    const cls2 = buildClassifierIndex([{ group: 'TEGEVUS', code: 'MULLAPROOVI_VOTMINE', name: 'Mullaproovi võtmine' }, ...CLASSIFIER_SEED.LABOR.map((i) => ({ group: 'LABOR', ...i }))]);
    const [p] = parts(buildActivity(base({ activityName: 'Mullaproovi võtmine', entry: { ...base().entry, method: 'EMÜ', workerName: 'Mari' } }), cls2));
    expect(p.lisaomadused).toEqual({ mullaprooviVotmine: [{ labor: 'EMU', tooTeostaja: 'Mari' }] });
  });
});
```

- [ ] **Step 2: Kontrolli koristuse ridade PRIA väljade sisu päris andmetes**

Run:
```bash
ssh … 'cd /home/debian/teris && set -a && . ./.env && set +a && psql "${PLATFORM_DATABASE_URL%%\?*}" -c "select l.pria_register, l.pria_kind, l.pria_spec, count(*) from work_entry_lines l where l.kind = '"'"'HARVEST'"'"' group by 1,2,3 order by 4 desc limit 10"'
```
Expected: `pria_register` sisaldab kultuuri tüüpi (`Põhikultuur` …) ja `pria_kind` saagi tüüpi (`Terad` …). Kui väljad on teistpidi, vaheta ehitajas `harvestExtras` sees `priaRegister` ↔ `priaKind` ja testis samuti.

- [ ] **Step 3: Käivita — peab kukkuma**

Run: `ssh … 'cd /home/debian/teris && npx vitest run src/server/pria/buildActivity.test.ts'`
Expected: FAIL „Cannot find module './buildActivity'“.

- [ ] **Step 4: Ehitaja**

`src/server/pria/buildActivity.ts`:
```ts
// src/server/pria/buildActivity.ts — kanne → PRIA tegevus(ed) või takistused. Puhas funktsioon (andmed laeb context.ts).
// Väetamine ja lupjamine lubavad PRIA-s ühte materjali → iga materjal on eraldi osa (partNo = järjekord).
import type { ClassifierIndex } from './classifiers.ts';
import type { PriaActivityDto, PriaExtras } from './types.ts';
import { activityWindow, dayOf, tallinnMs } from './time.ts';
import { toPriaTime } from './paths.ts';
import { PRIA_ACTIVITY } from '../../services/pria.ts';

export type BuildLine = {
  kind: 'MATERIAL' | 'HARVEST' | 'OBSERVATION';
  articleId: string | null;
  label: string; quantity: number; unit: string; ratePerHa: number | null;
  priaRegister: string | null; priaKind: string | null; priaSpec: string | null;
  nKgHa: number | null; pKgHa: number | null; kKgHa: number | null;
  priaSeedCertificate: string | null; priaTreated: boolean | null; priaResown: boolean | null; priaCatchCrop: boolean | null; priaUndersown: boolean | null;
  article: { name: string; offRegister: boolean; plantProtectionRegNo: string | null; fertilizerRegNo: string | null; variety: { name: string; srid: number | null } | null } | null;
};
export type BuildInput = {
  entry: { id: string; date: Date; dateTo: Date | null; areaHa: number | null; notes: string | null; method: string | null;
    priaGrowthStage: string | null; priaHighPhosphorus: boolean | null; priaPhosphorusContent: number | null; priaSoilSampleYear: number | null; workerName: string | null };
  activityName: string; // WorkType.priaCode
  season: { year: number; areaHa: number };
  priaField: { exchangeId: string; areaHa: number } | null;
  tenantName: string;
  lines: BuildLine[];
};
export type Blocker = { message: string; target: 'ENTRY' | 'ARTICLE' | 'FIELD_LINK' | 'WORK_TYPE'; articleId?: string };
export type PriaPayload = Omit<PriaActivityDto, 'andmevahetuseId' | 'olek' | 'aasta'>;
export type BuildResult = { parts: PriaPayload[] } | { blockers: Blocker[] };

export const SOWING_VARIETIES_KEY = 'sordid';
/** Lisaomaduste ümbris — PRIA kuju kinnitatakse ee-testis; muuda ainult siin. */
export const wrapExtras = (type: keyof PriaExtras, items: Record<string, unknown>[]): PriaExtras => ({ [type]: items });

const MAX_NOTES = 1500;
const MAX_NAME = 256;
const r2 = (n: number) => Math.round(n * 100) / 100;
const fmtDay = (d: string) => `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}`;
const fmtNum = (n: number) => String(r2(n)).replace('.', ',');

// Terise ühik → [PRIA ühik ha kohta, PRIA ühik kokku]
const UNIT: Record<string, [string, string]> = { kg: ['KG_HA', 'KG'], l: ['LIITER_HA', 'LIITER'], t: ['TONN_HA', 'TONN'], g: ['G_HA', 'G'], tk: ['TK_HA', 'TK'] };
const ALLOWED: Record<string, string[]> = { tkv: ['g', 'kg', 'l'], fert: ['kg', 'l', 't'], seed: ['kg', 't', 'tk'] };
const OBS_UNIT: Record<string, string> = { TAIMEHAIGUSED: 'PROTSENT_LEHEPINNAST', KAHJURID: 'TK_TAIME_KOHTA', UMBROHUD: 'TAIME_RUUT_MEETER' };
const OBS_FIELD: Record<string, [string, string]> = { TAIMEHAIGUSED: ['taimeHaigus', 'SEIRE_TAIMEHAIGUSED'], KAHJURID: ['kahjur', 'SEIRE_KAHJURID'], UMBROHUD: ['umbroht', 'SEIRE_UMBROHUD'], SUNDMUSED: ['syndmus', 'SEIRE_SYNDMUSED'] };

export function buildActivity(input: BuildInput, cls: ClassifierIndex): BuildResult {
  const { entry, season } = input;
  const blockers: Blocker[] = [];
  const block = (message: string, target: Blocker['target'] = 'ENTRY', articleId?: string) => blockers.push({ message, target, ...(articleId ? { articleId } : {}) });

  const tegevus = cls.code('TEGEVUS', input.activityName);
  if (!input.priaField) block('Põld pole PRIA põlluga seotud', 'FIELD_LINK');
  if (!tegevus) block(`PRIA tegevuse kood puudub: „${input.activityName}“ (PRIA klassifikaator laadimata)`, 'WORK_TYPE');

  const fromDay = dayOf(entry.date), toDay = dayOf(entry.dateTo ?? entry.date);
  const w = activityWindow(season.year);
  if (fromDay < w.fromDay || toDay > w.toDay) block(`Kuupäev ${fmtDay(fromDay < w.fromDay ? fromDay : toDay)} jääb väljapoole PRIA hooaja ${season.year} vahemikku ${fmtDay(w.fromDay)}–${fmtDay(w.toDay)}`);

  const area = entry.areaHa ?? season.areaHa;
  if (input.priaField && area > 2 * input.priaField.areaHa) block(`Pindala ${fmtNum(area)} ha on üle kahe korra suurem kui PRIA põld (${fmtNum(input.priaField.areaHa)} ha)`);

  const amounts = (l: BuildLine, factor = 1) => {
    const total = l.quantity * factor;
    const rate = l.ratePerHa != null ? l.ratePerHa * factor : area > 0 ? total / area : 0;
    return { kogus: r2(rate), kogusKokku: r2(total) };
  };
  const units = (l: BuildLine, allowed: string[]) => {
    const name = l.article?.name ?? l.label;
    if (!allowed.includes(l.unit)) { block(`${name}: ühik „${l.unit}“ ei sobi PRIA-sse (lubatud ${allowed.join(', ')})`, 'ARTICLE', l.articleId ?? undefined); return null; }
    const [yhik, yhikKokku] = UNIT[l.unit];
    return { yhik, yhikKokku };
  };
  const productName = (l: BuildLine) => (l.article?.name ?? l.label).slice(0, MAX_NAME);
  const materials = input.lines.filter((l) => l.kind === 'MATERIAL');

  /** Materjali kood + klfId. registryCode = registritoote kood grupis, regNo = artikli registrinumber, offCode = registrivälise kood (null → takistus). */
  const material = (l: BuildLine, group: string, registryCode: string, regNo: string | null, offCode: string | null) => {
    const name = l.article?.name ?? l.label;
    // Liigita rida loetakse registritooteks (siis küsitakse registrinumbrit)
    const code = l.priaRegister ? cls.code(group, l.priaRegister) : registryCode;
    if (!code) { block(`${name}: materjali PRIA liik „${l.priaRegister}“ on tundmatu`, 'ARTICLE', l.articleId ?? undefined); return null; }
    if (code === registryCode) {
      if (regNo) return { materjal: code, klfId: regNo };
      if (l.article?.offRegister && offCode) return { materjal: offCode };
      block(l.article?.offRegister ? `${name}: registriväline toode — vali real materjali liik` : `${name}: puudub PRIA registrinumber (või märgi registriväliseks)`, 'ARTICLE', l.articleId ?? undefined);
      return null;
    }
    return { materjal: code };
  };

  let extrasList: PriaExtras[] = [];
  switch (input.activityName) {
    case PRIA_ACTIVITY.PLANT_PROTECTION: {
      if (!materials.length) block('Kandel pole ühtegi materjali');
      if (season.year >= 2027 && !entry.priaGrowthStage) block('Kasvufaas puudub (kohustuslik alates hooajast 2027)');
      const mats = materials.map((l) => {
        const m = material(l, 'TKV_MATERJAL', 'TKV_REGISTRIST', l.article?.plantProtectionRegNo ?? null, 'TKV_MUU');
        const u = units(l, ALLOWED.tkv);
        return m && u ? { ...m, tooteNimi: productName(l), ...amounts(l), ...u } : null;
      });
      extrasList = [wrapExtras('taimekaitsevahendiKasutamine', [{
        ...(entry.priaGrowthStage ? { kasvufaas: cls.code('KASVUFAAS', entry.priaGrowthStage) ?? entry.priaGrowthStage } : {}),
        teostaja: (entry.workerName ?? input.tenantName).slice(0, MAX_NAME),
        materjalid: mats.filter(Boolean) as Record<string, unknown>[]
      }])];
      break;
    }
    case PRIA_ACTIVITY.FERTILIZING: {
      if (!materials.length) block('Kandel pole ühtegi materjali');
      const viis = cls.code('VAETAMISVIIS', entry.method);
      if (!viis) block('Väetamisviis puudub');
      if (entry.priaHighPhosphorus == null) block('Märgi, kas kasutati suure fosfori kogusega tooteid');
      if (entry.priaHighPhosphorus && (entry.priaPhosphorusContent == null || entry.priaSoilSampleYear == null)) block('Suure fosfori koguse korral on vaja mulla fosforisisaldust ja mullaproovi aastat');
      extrasList = materials.map((l) => {
        const m = material(l, 'VAETAMISE_MATERJAL', 'VAETIS_REGISTRIST', l.article?.fertilizerRegNo ?? null, null);
        const u = units(l, ALLOWED.fert);
        const ained = ([['N', l.nKgHa], ['P', l.pKgHa], ['K', l.kKgHa]] as const).filter(([, v]) => v != null && v > 0)
          .map(([aine, v]) => ({ aine, kogus: r2(v!), kogusKokku: r2(v! * area), yhik: 'KG', yhikKokku: 'KG' }));
        return wrapExtras('vaetamine', [{
          vaetamisviis: viis, suurFosforiKogus: entry.priaHighPhosphorus ?? false,
          ...(entry.priaHighPhosphorus ? { fosforiSisaldus: entry.priaPhosphorusContent, mullaprooviAasta: entry.priaSoilSampleYear } : {}),
          ...(ained.length ? { ained } : {}),
          materjalid: m && u ? [{ ...m, tooteNimi: productName(l), ...amounts(l), ...u }] : []
        }]);
      });
      break;
    }
    case PRIA_ACTIVITY.LIMING: {
      if (!materials.length) block('Kandel pole ühtegi materjali');
      extrasList = materials.map((l) => {
        const m = material(l, 'LUPJAMISE_MATERJAL', 'LUBIVAETIS', l.article?.fertilizerRegNo ?? null, null);
        if (!['kg', 't'].includes(l.unit)) block(`${l.article?.name ?? l.label}: ühik „${l.unit}“ ei sobi PRIA-sse (lubatud kg, t)`, 'ARTICLE', l.articleId ?? undefined);
        const factor = l.unit === 'kg' ? 0.001 : 1;
        return wrapExtras('lupjamine', [{ materjalid: m ? [{ ...m, tooteNimi: productName(l), ...amounts(l, factor), yhik: 'TONN_HA', yhikKokku: 'TONN' }] : [] }]);
      });
      break;
    }
    case PRIA_ACTIVITY.SOWING: {
      if (!materials.length) block('Kandel pole ühtegi materjali');
      const sordid = materials.map((l) => {
        const name = l.article?.name ?? l.label;
        const reg = cls.code('SORDIREGISTER', l.priaRegister) ?? (l.article?.variety?.srid ? 'SORT_EST' : null);
        if (!reg) block(`${name}: sordiregister puudub`, 'ARTICLE', l.articleId ?? undefined);
        const cert = cls.code('SERTIFIKAAT', l.priaSeedCertificate ?? l.priaSpec);
        if (!cert) block(`${name}: seemne sertifikaat puudub`, 'ENTRY');
        if (l.priaResown) block(`${name}: ümberkülvi põhjus (seire) tuleb PRIA-s märkida käsitsi`, 'ENTRY');
        const u = units(l, ALLOWED.seed);
        if (!reg || !cert || !u) return null;
        const a = amounts(l);
        return {
          sordiRegister: reg, ...(reg === 'SORT_EST' && l.article?.variety?.srid ? { klfSortId: l.article.variety.srid } : {}),
          sordiNimi: (l.article?.variety?.name ?? name).slice(0, MAX_NAME), seemneSertifikaat: cert,
          puhis: !!l.priaTreated, umberkulv: !!l.priaResown, allakulv: !!l.priaUndersown, vahekultuur: !!l.priaCatchCrop,
          kogus: Math.round(a.kogus), kogusKokku: Math.round(a.kogusKokku), yhik: u.yhik, kogusKokkuYhik: u.yhikKokku
        };
      });
      extrasList = [wrapExtras('kulvamine', [{ [SOWING_VARIETIES_KEY]: sordid.filter(Boolean) }])];
      break;
    }
    case PRIA_ACTIVITY.HARVEST: {
      const h = input.lines.find((l) => l.kind === 'HARVEST');
      if (!h) { block('Saagi kogus puudub'); break; }
      const kultuuriTyyp = cls.code('KULTUURI_TYYP', h.priaRegister ?? 'Põhikultuur');
      const saagityyp = cls.code('SAAGI_TYYP', h.priaKind);
      if (!kultuuriTyyp) block('Kultuuri tüüp puudub');
      if (!saagityyp) block(h.priaKind ? `Saagi tüüp „${h.priaKind}“ puudub PRIA klassifikaatorist` : 'Saagi tüüp puudub');
      const factor = h.unit === 'kg' ? 0.001 : 1;
      extrasList = [wrapExtras('saagikoristus', [{ kultuuriTyyp, saagityyp, ...amounts({ ...h, ratePerHa: null }, factor), yhik: 'TONN_HA', yhikKokku: 'TONN' }])];
      break;
    }
    case PRIA_ACTIVITY.MONITORING: {
      const obs = input.lines.filter((l) => l.kind === 'OBSERVATION');
      if (!obs.length) block('Seire leid puudub');
      const tulemid = obs.map((l) => {
        const liik = cls.code('SEIRE_LIIK', l.priaRegister);
        if (!liik) { block(`${l.label}: seire liik puudub`); return null; }
        const [field, group] = OBS_FIELD[liik] ?? [];
        const code = group ? cls.code(group, l.label) : null;
        if (!code) { block(`${l.label}: puudub PRIA klassifikaatorist`); return null; }
        return { seireLiik: liik, [field]: code, ...(OBS_UNIT[liik] ? { esinemine: Math.round(l.quantity), yhik: OBS_UNIT[liik] } : {}) };
      });
      extrasList = [wrapExtras('seire', [{ tulemid: tulemid.filter(Boolean) }])];
      break;
    }
    case 'Mullaproovi võtmine': {
      const labor = cls.code('LABOR', entry.method);
      if (!labor) block('Labor puudub');
      extrasList = [wrapExtras('mullaprooviVotmine', [{ labor, tooTeostaja: (entry.workerName ?? input.tenantName).slice(0, MAX_NAME) }])];
      break;
    }
  }

  if (blockers.length) return { blockers };
  const common: PriaPayload = {
    poldAndmevahetuseId: input.priaField!.exchangeId,
    tegevus: tegevus!,
    pindala: r2(area),
    algus: toPriaTime(tallinnMs(fromDay, 0, 0)),
    lopp: toPriaTime(tallinnMs(toDay, 23, 59)),
    ...(entry.notes ? { markused: entry.notes.slice(0, MAX_NOTES) } : {})
  };
  return { parts: extrasList.length ? extrasList.map((lisaomadused) => ({ ...common, lisaomadused })) : [common] };
}
```
Kontrolli testide järjekorda: takistuste loend peab tulema samas järjekorras, nagu testid ootavad (põld → tegevus → kuupäev → pindala → töötüübi omad). Kui test „üldine takistused“ ootab ainult üht teadet, aga ehitaja annab mitu (nt tundmatu tegevusega ka muud), on see tahtlik: testides on muud väljad korras.

- [ ] **Step 5: Käivita ehitaja testid**

Run: `ssh … 'cd /home/debian/teris && npx vitest run src/server/pria/buildActivity.test.ts'`
Expected: PASS. Kui mõni oodatav objekt erineb võtmete järjekorra poolest, `toEqual` seda ei arvesta; erinevus on sisuline — paranda ehitajat, mitte testi.

- [ ] **Step 6: Kirjuta räsi test**

`src/server/pria/hash.test.ts`:
```ts
import { describe, it, expect } from 'vitest';
import { activityHash } from './hash';

const p = { poldAndmevahetuseId: 'f', tegevus: 'VAETAMINE', pindala: 10, algus: 1, lopp: 2,
  lisaomadused: { vaetamine: [{ vaetamisviis: 'PINDLAOTAMINE', suurFosforiKogus: false, materjalid: [{ materjal: 'KOMPOST', tooteNimi: 'K', kogus: 1, kogusKokku: 10, yhik: 'TONN_HA', yhikKokku: 'TONN' }] }] } };

describe('activityHash', () => {
  it('võtmete järjekord ei mõjuta', () => {
    expect(activityHash({ lopp: 2, algus: 1, pindala: 10, tegevus: 'VAETAMINE', poldAndmevahetuseId: 'f', lisaomadused: p.lisaomadused })).toBe(activityHash(p));
  });
  it('PRIA lisatud väljad (andmevahetuseId, olek, bilanss, vaetiseLiik) ei mõjuta', () => {
    const fromPria = { ...p, andmevahetuseId: 'x', olek: 'SISESTATUD', aasta: 2026, bilanss: { nBilanss: 1 },
      lisaomadused: { vaetamine: [{ ...p.lisaomadused.vaetamine[0], materjalid: [{ ...p.lisaomadused.vaetamine[0].materjalid[0], vaetiseLiik: 'X', lisamisAeg: 5 }] }] } };
    expect(activityHash(fromPria as any)).toBe(activityHash(p));
  });
  it('sisu muutus muudab', () => {
    expect(activityHash({ ...p, pindala: 9 })).not.toBe(activityHash(p));
  });
});
```

- [ ] **Step 7: Räsi**

`src/server/pria/hash.ts`:
```ts
// src/server/pria/hash.ts — PRIA-sse minevate väljade stabiilne SHA-256. Sama funktsioon Terise sisu ja PRIA vastuse jaoks:
// arvesse lähevad ainult väljad, mida Teris saadab (PRIA lisatud väljad — olek, bilanss, liik, ajad — ei mõjuta).
import { createHash } from 'crypto';
import type { PriaPayload } from './buildActivity.ts';
import type { PriaActivityDto } from './types.ts';

const TOP = ['poldAndmevahetuseId', 'tegevus', 'pindala', 'algus', 'lopp', 'markused', 'lisaomadused'] as const;
const SENT_KEYS = new Set([
  'kasvufaas', 'teostaja', 'materjalid', 'materjal', 'klfId', 'tooteNimi', 'kogus', 'kogusKokku', 'yhik', 'yhikKokku',
  'vaetamisviis', 'suurFosforiKogus', 'fosforiSisaldus', 'mullaprooviAasta', 'ained', 'aine',
  'sordid', 'sordiRegister', 'klfSortId', 'sordiNimi', 'seemneSertifikaat', 'puhis', 'umberkulv', 'allakulv', 'vahekultuur', 'kogusKokkuYhik',
  'kultuuriTyyp', 'saagityyp', 'tulemid', 'seireLiik', 'umbroht', 'kahjur', 'taimeHaigus', 'syndmus', 'esinemine', 'labor', 'tooTeostaja',
  'vaetamine', 'lupjamine', 'kulvamine', 'saagikoristus', 'seire', 'taimekaitsevahendiKasutamine', 'mullaprooviVotmine'
]);

function canon(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(canon);
  if (v && typeof v === 'object') {
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(v).sort()) {
      const x = (v as Record<string, unknown>)[k];
      if (SENT_KEYS.has(k) && x !== null && x !== undefined) out[k] = canon(x);
    }
    return out;
  }
  return v;
}

export function activityHash(a: PriaPayload | PriaActivityDto): string {
  const top: Record<string, unknown> = {};
  for (const k of TOP) { const v = (a as Record<string, unknown>)[k]; if (v !== null && v !== undefined) top[k] = k === 'lisaomadused' ? canon(v) : v; }
  return createHash('sha256').update(JSON.stringify(top)).digest('hex');
}
```

- [ ] **Step 8: Käivita testid**

Run: `ssh … 'cd /home/debian/teris && npx vitest run src/server/pria/hash.test.ts src/server/pria/buildActivity.test.ts'`
Expected: PASS.

- [ ] **Step 9: Commit**

```bash
ssh … 'cd /home/debian/teris && git add src/server/pria && git commit -m "feat(pria): kande sisu ehitaja ja räsi

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"'
```

---
### Task 5: Ehitaja sisendite laadimine ja põldude sidumine

**Files:**
- Create: `src/server/pria/context.ts`, `src/server/pria/fieldMatch.ts`
- Test: `src/server/pria/fieldMatch.test.ts`, `src/server/pria/context.test.ts`

**Interfaces:**
- Consumes: `BuildInput`, `BuildLine` (Task 4); `overlapRatio`, `normalizeFieldNum` (`src/services/fieldIdentity.ts`); mudelid Task 1.
- Produces:
  - `type EntryContext = { entryId: string; fieldWorkId: string; seasonId: number; fieldName: string; workName: string; date: string; priaExcluded: boolean; input: BuildInput }`
  - `loadEntryContexts(year: number, entryIds?: string[]): Promise<EntryContext[]>` — ainult kanded, mille töötüübil on `priaCode`
  - `type SeasonForMatch = { seasonId: number; fieldCode: string; num: string | null; geometry: unknown; priaFieldId: string | null; priaLinkMode: 'AUTO' | 'CONFIRMED' | 'MANUAL' | null }`
  - `type PriaFieldForMatch = { id: string; blockId: string | null; fieldNo: string; geometry: unknown }`
  - `AUTO_LINK_OVERLAP = 0.9`, `SUGGEST_OVERLAP = 0.5`
  - `matchFields(seasons, priaFields): { auto: { seasonId: number; priaFieldId: string }[]; suggestions: { seasonId: number; priaFieldId: string; overlap: number; sameNumber: boolean }[] }`

- [ ] **Step 1: Kirjuta sidumise test**

`src/server/pria/fieldMatch.test.ts`:
```ts
import { describe, it, expect } from 'vitest';
import { matchFields, type SeasonForMatch, type PriaFieldForMatch } from './fieldMatch';

const sq = (x: number, size = 0.01): GeoJSON.Polygon => ({ type: 'Polygon', coordinates: [[[x, 58], [x + size, 58], [x + size, 58 + size], [x, 58 + size], [x, 58]]] });
const season = (over: Partial<SeasonForMatch>): SeasonForMatch => ({ seasonId: 1, fieldCode: '64812345678', num: '1', geometry: sq(25), priaFieldId: null, priaLinkMode: null, ...over });
const pf = (over: Partial<PriaFieldForMatch>): PriaFieldForMatch => ({ id: 'p1', blockId: '64812345678', fieldNo: '1', geometry: sq(25), ...over });

describe('matchFields', () => {
  it('massiiv + number + kuju → automaatne seos', () => {
    expect(matchFields([season({})], [pf({})]).auto).toEqual([{ seasonId: 1, priaFieldId: 'p1' }]);
  });
  it('number kirjapildist sõltumatult', () => {
    expect(matchFields([season({ num: '2-Varisoo SP' })], [pf({ fieldNo: '2,VARISOO SP' })]).auto).toHaveLength(1);
  });
  it('kuju erinev (kattuvus < 90%) → ainult pakkumine', () => {
    const r = matchFields([season({})], [pf({ geometry: sq(25.003) })]);
    expect(r.auto).toEqual([]);
    expect(r.suggestions).toEqual([{ seasonId: 1, priaFieldId: 'p1', overlap: expect.closeTo(0.7, 2), sameNumber: true }]);
  });
  it('number erinev, kuju sama → pakkumine', () => {
    const r = matchFields([season({ num: '9' })], [pf({})]);
    expect([r.auto.length, r.suggestions[0]?.sameNumber]).toEqual([0, false]);
  });
  it('kinnitatud/käsitsi seost ei puututa; juba seotud PRIA põldu teisele ei pakuta', () => {
    const r = matchFields([season({ priaFieldId: 'p1', priaLinkMode: 'MANUAL' }), season({ seasonId: 2 })], [pf({})]);
    expect([r.auto, r.suggestions]).toEqual([[], []]);
  });
  it('üks PRIA põld seotakse ainult ühe hooajaga (suurim kattuvus)', () => {
    const r = matchFields([season({ seasonId: 1, geometry: sq(25.0005) }), season({ seasonId: 2 })], [pf({})]);
    expect(r.auto).toEqual([{ seasonId: 2, priaFieldId: 'p1' }]);
  });
});
```

- [ ] **Step 2: Käivita — peab kukkuma**

Run: `ssh … 'cd /home/debian/teris && npx vitest run src/server/pria/fieldMatch.test.ts'`
Expected: FAIL „Cannot find module './fieldMatch'“.

- [ ] **Step 3: Sidumine**

`src/server/pria/fieldMatch.ts`:
```ts
// src/server/pria/fieldMatch.ts — Terise hooajapõllud ↔ PRIA põllud. Automaatne seos ainult siis, kui massiiv, number
// ja kuju (≥ 90%) klapivad; osaline vaste on pakkumine, mille inimene kinnitab. Kinnitatud/käsitsi seoseid ei muudeta.
import { overlapRatio, normalizeFieldNum } from '../../services/fieldIdentity.ts';

export const AUTO_LINK_OVERLAP = 0.9;
export const SUGGEST_OVERLAP = 0.5;

export type SeasonForMatch = { seasonId: number; fieldCode: string; num: string | null; geometry: unknown; priaFieldId: string | null; priaLinkMode: 'AUTO' | 'CONFIRMED' | 'MANUAL' | null };
export type PriaFieldForMatch = { id: string; blockId: string | null; fieldNo: string; geometry: unknown };

export function matchFields(seasons: SeasonForMatch[], priaFields: PriaFieldForMatch[]) {
  const fixed = new Set(seasons.filter((s) => s.priaFieldId && s.priaLinkMode !== 'AUTO').map((s) => s.priaFieldId!));
  const open = seasons.filter((s) => !s.priaFieldId || s.priaLinkMode === 'AUTO');
  const free = priaFields.filter((p) => !fixed.has(p.id));

  const pairs = open.flatMap((s) => free.map((p) => ({
    seasonId: s.seasonId, priaFieldId: p.id, overlap: overlapRatio(s.geometry, p.geometry),
    sameNumber: normalizeFieldNum(s.num) !== '' && normalizeFieldNum(s.num) === normalizeFieldNum(p.fieldNo),
    sameBlock: !!p.blockId && p.blockId === s.fieldCode
  }))).filter((x) => x.overlap >= SUGGEST_OVERLAP || x.sameNumber && x.sameBlock).sort((a, b) => b.overlap - a.overlap);

  const usedSeason = new Set<number>(), usedPria = new Set<string>();
  const auto: { seasonId: number; priaFieldId: string }[] = [];
  for (const x of pairs) {
    if (!(x.sameBlock && x.sameNumber && x.overlap >= AUTO_LINK_OVERLAP)) continue;
    if (usedSeason.has(x.seasonId) || usedPria.has(x.priaFieldId)) continue;
    usedSeason.add(x.seasonId); usedPria.add(x.priaFieldId);
    auto.push({ seasonId: x.seasonId, priaFieldId: x.priaFieldId });
  }
  const suggestions = pairs.filter((x) => !usedSeason.has(x.seasonId) && !usedPria.has(x.priaFieldId))
    .map(({ seasonId, priaFieldId, overlap, sameNumber }) => ({ seasonId, priaFieldId, overlap, sameNumber }));
  return { auto, suggestions };
}
```

- [ ] **Step 4: Käivita sidumise test**

Run: `ssh … 'cd /home/debian/teris && npx vitest run src/server/pria/fieldMatch.test.ts'`
Expected: PASS.

- [ ] **Step 5: Kirjuta laadija test**

`src/server/pria/context.test.ts`:
```ts
// Ehitaja sisendid andmebaasist (ajutine ettevõte).
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { prisma, authDb, runAsTenant } from '../db';
import { loadEntryContexts } from './context';

const T = `test-tenant-priactx-${process.pid}`;
const run = <R>(fn: () => Promise<R>) => runAsTenant(T, fn);
let entryId = '';

beforeAll(async () => {
  await authDb().tenant.create({ data: { id: T, name: 'Kontekst OÜ' } });
  await run(async () => {
    const pf = await prisma.priaField.create({ data: { year: 2026, exchangeId: '11111111-1111-4111-8111-111111111111', fieldNo: '1', areaHa: 9.5, geometry: {}, raw: {}, fetchedAt: new Date() } });
    const field = await prisma.field.create({ data: { num: '1', name: 'Kodupõld', fieldCode: '64812345678' } });
    const fs = await prisma.fieldSeason.create({ data: { fieldId: field.id, year: 2026, areaHa: 10, crop: 'Nisu', geometry: {}, priaFieldId: pf.id, priaLinkMode: 'AUTO' } });
    const wt = await prisma.workType.create({ data: { name: 'Pritsimine', phase: 'CARE', priaCode: 'Taimekaitsevahendi kasutamine', usesMaterials: true } });
    const wt2 = await prisma.workType.create({ data: { name: 'Muu töö', phase: 'CARE' } });
    const fw = await prisma.fieldWork.create({ data: { fieldSeasonId: fs.id, workTypeId: wt.id, phase: 'CARE' } });
    const fw2 = await prisma.fieldWork.create({ data: { fieldSeasonId: fs.id, workTypeId: wt2.id, phase: 'CARE' } });
    const worker = await prisma.relatedParty.create({ data: { name: 'Jaan Tamm' } });
    const cat = await prisma.articleCategory.findFirstOrThrow({});
    const art = await prisma.article.create({ data: { name: 'Balaya', categoryId: cat.id, unit: 'l' } });
    const e = await prisma.workEntry.create({ data: { fieldWorkId: fw.id, date: new Date('2026-05-02T00:00:00Z'), workerId: worker.id, areaHa: 8,
      lines: { create: [{ kind: 'MATERIAL', articleId: art.id, label: 'Balaya', quantity: 8, unit: 'l', ratePerHa: 1 }, { kind: 'LABOR', label: 'Töö', quantity: 2, unit: 'h' }] } } });
    entryId = e.id;
    await prisma.workEntry.create({ data: { fieldWorkId: fw2.id, date: new Date('2026-05-03T00:00:00Z') } });
  });
});

afterAll(async () => {
  await run(async () => {
    await prisma.workEntryLine.deleteMany({}); await prisma.workEntry.deleteMany({}); await prisma.fieldWork.deleteMany({});
    await prisma.workType.deleteMany({}); await prisma.article.deleteMany({}); await prisma.relatedParty.deleteMany({});
    await prisma.fieldSeason.deleteMany({}); await prisma.field.deleteMany({}); await prisma.priaField.deleteMany({});
  });
  await authDb().tenant.delete({ where: { id: T } });
});

describe('loadEntryContexts', () => {
  it('ainult PRIA tegevusega kanded; read ilma töö/masina ridadeta; töötaja ja PRIA põld', async () => {
    const ctx = await run(() => loadEntryContexts(2026));
    expect(ctx.map((c) => c.entryId)).toEqual([entryId]);
    const c = ctx[0];
    expect([c.fieldName, c.workName, c.date, c.input.activityName, c.input.entry.workerName, c.input.tenantName]).toEqual(['Kodupõld', 'Pritsimine', '2026-05-02', 'Taimekaitsevahendi kasutamine', 'Jaan Tamm', 'Kontekst OÜ']);
    expect(c.input.priaField).toEqual({ exchangeId: '11111111-1111-4111-8111-111111111111', areaHa: 9.5 });
    expect(c.input.lines.map((l) => [l.kind, l.label, l.article?.name])).toEqual([['MATERIAL', 'Balaya', 'Balaya']]);
  });
});
```
Kui `articleCategory` tabel on uues ettevõttes tühi, loo testis kategooria (`prisma.articleCategory.create({ data: { name: 'Taimekaitse' } })` — vaata `articleCategories.test.ts`, milliseid välju kategooria nõuab) ja kustuta `afterAll`-is.

- [ ] **Step 6: Laadija**

`src/server/pria/context.ts`:
```ts
// src/server/pria/context.ts — kanded + seotud andmed → ehitaja sisendid (BuildInput). Ainult PRIA tegevusega töötüübid.
import { prisma, authDb, requireTenantId } from '../db.ts';
import type { BuildInput, BuildLine } from './buildActivity.ts';

export type EntryContext = { entryId: string; fieldWorkId: string; seasonId: number; fieldName: string; workName: string; date: string; priaExcluded: boolean; input: BuildInput };

const PRIA_LINE_KINDS = ['MATERIAL', 'HARVEST', 'OBSERVATION'] as const;

export async function loadEntryContexts(year: number, entryIds?: string[]): Promise<EntryContext[]> {
  const tenant = await authDb().tenant.findUniqueOrThrow({ where: { id: requireTenantId() }, select: { name: true } });
  const entries = await prisma.workEntry.findMany({
    where: { ...(entryIds ? { id: { in: entryIds } } : {}), fieldWork: { fieldSeason: { year }, workType: { priaCode: { not: null } } } },
    orderBy: [{ date: 'asc' }, { id: 'asc' }],
    include: {
      worker: { select: { name: true } },
      fieldWork: { include: { workType: { select: { name: true, shortName: true, priaCode: true } }, fieldSeason: { include: { field: { select: { name: true } }, priaField: { select: { exchangeId: true, areaHa: true } } } } } },
      lines: {
        where: { kind: { in: [...PRIA_LINE_KINDS] } }, orderBy: { sortOrder: 'asc' },
        include: { article: { include: { priaPlantProtection: { select: { regNo: true } }, priaFertilizer: { select: { regNo: true } },
          cropVariety: { include: { priaVariety: { select: { srid: true } } } } } } }
      }
    }
  });
  return entries.map((e) => {
    const fs = e.fieldWork.fieldSeason;
    const lines: BuildLine[] = e.lines.map((l) => ({
      kind: l.kind as BuildLine['kind'], articleId: l.articleId, label: l.label, quantity: l.quantity, unit: l.unit, ratePerHa: l.ratePerHa,
      priaRegister: l.priaRegister, priaKind: l.priaKind, priaSpec: l.priaSpec, nKgHa: l.nKgHa, pKgHa: l.pKgHa, kKgHa: l.kKgHa,
      priaSeedCertificate: l.priaSeedCertificate, priaTreated: l.priaTreated, priaResown: l.priaResown, priaCatchCrop: l.priaCatchCrop, priaUndersown: l.priaUndersown,
      article: l.article ? {
        name: l.article.name, offRegister: l.article.priaOffRegister,
        plantProtectionRegNo: l.article.priaPlantProtection?.regNo ?? null, fertilizerRegNo: l.article.priaFertilizer?.regNo ?? null,
        variety: l.article.cropVariety ? { name: l.article.cropVariety.name, srid: l.article.cropVariety.priaVariety?.srid ?? null } : null
      } : null
    }));
    return {
      entryId: e.id, fieldWorkId: e.fieldWorkId, seasonId: fs.id, fieldName: fs.field.name, workName: e.fieldWork.workType.shortName || e.fieldWork.workType.name,
      date: e.date.toISOString().slice(0, 10), priaExcluded: e.priaExcluded,
      input: {
        entry: { id: e.id, date: e.date, dateTo: e.dateTo, areaHa: e.areaHa, notes: e.notes, method: e.method, priaGrowthStage: e.priaGrowthStage,
          priaHighPhosphorus: e.priaHighPhosphorus, priaPhosphorusContent: e.priaPhosphorusContent, priaSoilSampleYear: e.priaSoilSampleYear, workerName: e.worker?.name ?? null },
        activityName: e.fieldWork.workType.priaCode!,
        season: { year: fs.year, areaHa: fs.areaHa },
        priaField: fs.priaField ? { exchangeId: fs.priaField.exchangeId, areaHa: fs.priaField.areaHa } : null,
        tenantName: tenant.name,
        lines
      }
    };
  });
}
```
Kui `Article` relatsiooni nimi `cropVarietyId` jaoks pole `cropVariety`, kasuta skeemis olevat nime (`grep -n "cropVarietyId" -A0 prisma/schema.prisma` ja relatsioonirida `Article` mudelis).

- [ ] **Step 7: Käivita testid**

Run: `ssh … 'cd /home/debian/teris && npx vitest run src/server/pria/fieldMatch.test.ts src/server/pria/context.test.ts'`
Expected: PASS.

- [ ] **Step 8: Commit**

```bash
ssh … 'cd /home/debian/teris && git add src/server/pria && git commit -m "feat(pria): põldude sidumine ja kannete laadimine ehitajale

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"'
```

---

### Task 6: „Too PRIA andmed“ — põllud, klassifikaatorid ja olemasolevate tegevuste sidumine

**Files:**
- Create: `src/server/pria/activityMatch.ts`, `src/server/pria/fetchPria.ts`
- Test: `src/server/pria/activityMatch.test.ts`, `src/server/pria/fetchPria.test.ts`

**Interfaces:**
- Consumes: `PriaTransport`, `MockPriaTransport` (Task 2); `lestToWgs`; `refreshClassifiersFromPria`, `loadClassifierIndex` (Task 3); `buildActivity`, `activityHash` (Task 4); `loadEntryContexts`, `matchFields` (Task 5); `daysApart` (`src/services/pria.ts`).
- Produces:
  - `type PriaOnlyActivity = { exchangeId: string; fieldExchangeId: string; fieldNo: string | null; tegevus: string; tegevusName: string | null; date: string; pindala: number }`
  - `matchActivities(candidates: { entryId: string; partNo: number; part: PriaPayload; date: string }[], pria: PriaActivityDto[]): { matches: { entryId: string; partNo: number; activity: PriaActivityDto }[]; unmatched: PriaActivityDto[] }`
  - `fetchPriaData(o: { year: number; user: PriaUser; userName: string; clientId: number; transport: PriaTransport }): Promise<FetchSummary>`
  - `type FetchSummary = { fields: number; autoLinked: number; unlinkedRemoved: number; needsLink: number; activitiesLinked: number; priaOnly: number }`

- [ ] **Step 1: Kirjuta tegevuste sidumise test**

`src/server/pria/activityMatch.test.ts`:
```ts
import { describe, it, expect } from 'vitest';
import { matchActivities } from './activityMatch';

const F = '11111111-1111-4111-8111-111111111111';
const ms = (d: string) => Date.parse(`${d}T09:00:00Z`);
const part = (over: Record<string, unknown> = {}) => ({ poldAndmevahetuseId: F, tegevus: 'TAIMEKAITSEVAHENDI_KASUTAMINE', pindala: 10, algus: ms('2026-05-02'), lopp: ms('2026-05-02'),
  lisaomadused: { taimekaitsevahendiKasutamine: [{ materjalid: [{ materjal: 'TKV_REGISTRIST', klfId: '792', tooteNimi: 'Balaya' }] }] }, ...over }) as any;
const pria = (id: string, over: Record<string, unknown> = {}) => ({ ...part(over), andmevahetuseId: id });

describe('matchActivities', () => {
  it('sama põld + kood + kuupäev ±2 päeva + sama toode', () => {
    const r = matchActivities([{ entryId: 'e1', partNo: 0, part: part(), date: '2026-05-02' }], [pria('a', { algus: ms('2026-05-04'), lopp: ms('2026-05-04') })]);
    expect(r.matches.map((m) => [m.entryId, m.activity.andmevahetuseId])).toEqual([['e1', 'a']]);
    expect(r.unmatched).toEqual([]);
  });
  it('3 päeva vahet, teine toode või teine põld → ei seo', () => {
    const r = matchActivities([{ entryId: 'e1', partNo: 0, part: part(), date: '2026-05-02' }], [
      pria('a', { algus: ms('2026-05-05'), lopp: ms('2026-05-05') }),
      pria('b', { lisaomadused: { taimekaitsevahendiKasutamine: [{ materjalid: [{ materjal: 'TKV_REGISTRIST', klfId: '1' }] }] } }),
      pria('c', { poldAndmevahetuseId: '22222222-2222-4222-8222-222222222222' })
    ]);
    expect([r.matches.length, r.unmatched.map((u) => u.andmevahetuseId)]).toEqual([0, ['a', 'b', 'c']]);
  });
  it('lähim kuupäev võidab; üks PRIA tegevus ühele kandele', () => {
    const r = matchActivities([
      { entryId: 'e1', partNo: 0, part: part(), date: '2026-05-02' },
      { entryId: 'e2', partNo: 0, part: part({ algus: ms('2026-05-03'), lopp: ms('2026-05-03') }), date: '2026-05-03' }
    ], [pria('a', { algus: ms('2026-05-03'), lopp: ms('2026-05-03') })]);
    expect(r.matches.map((m) => m.entryId)).toEqual(['e2']);
  });
  it('tooteta tegevus (künd) seotakse põllu, koodi ja kuupäeva järgi', () => {
    const k = { poldAndmevahetuseId: F, tegevus: 'KYNDMINE', pindala: 10, algus: ms('2026-04-01'), lopp: ms('2026-04-01') } as any;
    expect(matchActivities([{ entryId: 'e1', partNo: 0, part: k, date: '2026-04-01' }], [{ ...k, andmevahetuseId: 'z' }]).matches).toHaveLength(1);
  });
});
```

- [ ] **Step 2: Käivita — peab kukkuma**

Run: `ssh … 'cd /home/debian/teris && npx vitest run src/server/pria/activityMatch.test.ts'`
Expected: FAIL „Cannot find module './activityMatch'“.

- [ ] **Step 3: Tegevuste sidumine**

`src/server/pria/activityMatch.ts`:
```ts
// src/server/pria/activityMatch.ts — PRIA-s juba olevad tegevused ↔ Terise kanded (nagu import: sama põld, sama tegevus,
// kuupäev ±2 päeva, sama toode). Seotud kanne ei lähe POST-ina (ei teki duplikaati).
import type { PriaPayload } from './buildActivity.ts';
import type { PriaActivityDto } from './types.ts';
import { daysApart, nameKey } from '../../services/pria.ts';

const MAX_DAYS = 2;
const dayOfMs = (ms: number) => new Date(ms + 3 * 3_600_000).toISOString().slice(0, 10); // Tallinna päev (±1 h täpsusest piisab päeva leidmiseks)

/** Toote võti: registrinumber või nimi; tooteta tegevusel tühi. */
function products(a: Pick<PriaActivityDto, 'lisaomadused'>): string[] {
  const out: string[] = [];
  for (const items of Object.values(a.lisaomadused ?? {})) for (const it of items ?? []) {
    for (const m of (it.materjalid as Record<string, unknown>[] | undefined) ?? []) out.push(String(m.klfId ?? nameKey(String(m.tooteNimi ?? ''))));
    for (const s of (it.sordid as Record<string, unknown>[] | undefined) ?? []) out.push(String(s.klfSortId ?? nameKey(String(s.sordiNimi ?? ''))));
  }
  return out.sort();
}
const sameProducts = (a: string[], b: string[]) => a.length === 0 || b.length === 0 || a.some((x) => b.includes(x));

export function matchActivities(candidates: { entryId: string; partNo: number; part: PriaPayload; date: string }[], pria: PriaActivityDto[]) {
  const pairs = candidates.flatMap((c) => pria.map((p) => ({ c, p, gap: daysApart({ from: c.date, to: null }, { from: dayOfMs(p.algus), to: dayOfMs(p.lopp) }) })))
    .filter(({ c, p, gap }) => p.poldAndmevahetuseId === c.part.poldAndmevahetuseId && p.tegevus === c.part.tegevus && gap <= MAX_DAYS && sameProducts(products(c.part), products(p)))
    .sort((a, b) => a.gap - b.gap);
  const usedC = new Set<string>(), usedP = new Set<string>();
  const matches: { entryId: string; partNo: number; activity: PriaActivityDto }[] = [];
  for (const { c, p } of pairs) {
    const ck = `${c.entryId}:${c.partNo}`;
    if (usedC.has(ck) || usedP.has(p.andmevahetuseId)) continue;
    usedC.add(ck); usedP.add(p.andmevahetuseId);
    matches.push({ entryId: c.entryId, partNo: c.partNo, activity: p });
  }
  return { matches, unmatched: pria.filter((p) => !usedP.has(p.andmevahetuseId)) };
}
```
Kontrolli `daysApart` signatuuri (`src/services/pria.ts:67`): see võtab `{ from, to }` kujul vahemikud ja tagastab päevade vahe (0 kattumisel). Kui signatuur erineb, kohanda kutset, mitte funktsiooni.

- [ ] **Step 4: Käivita test**

Run: `ssh … 'cd /home/debian/teris && npx vitest run src/server/pria/activityMatch.test.ts'`
Expected: PASS.

- [ ] **Step 5: Kirjuta toomise test (aseainega)**

`src/server/pria/fetchPria.test.ts`:
```ts
// „Too PRIA andmed“ aseaine vastu (ajutine ettevõte).
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { prisma, authDb, runAsTenant } from '../db';
import { MockPriaTransport } from './mockTransport';
import { fetchPriaData } from './fetchPria';

const T = `test-tenant-priafetch-${process.pid}`;
const run = <R>(fn: () => Promise<R>) => runAsTenant(T, fn);
const u = { country: 'EST', personalCode: '38001010000' };
const F1 = '11111111-1111-4111-8111-111111111111', F2 = '22222222-2222-4222-8222-222222222222';
// L-EST97 ruut (500 m) ja sama ruut WGS84-s Terise hooajal
const lestSq = (x: number): GeoJSON.Polygon => ({ type: 'Polygon', coordinates: [[[x, 6500000], [x + 500, 6500000], [x + 500, 6500500], [x, 6500500], [x, 6500000]]] });
let seasonId = 0, entryId = '';
const mock = new MockPriaTransport();

beforeAll(async () => {
  await authDb().tenant.create({ data: { id: T, name: 'Toomine OÜ' } });
  const { lestToWgs } = await import('./geometry');
  mock.fieldsByYear.set(2026, [
    { aasta: 2026, andmevahetuseId: F1, geom: lestSq(600000), massiivXyId: '64812345678', poldNr: '1', poldPindala: 25, pollukultuur: null },
    { aasta: 2026, andmevahetuseId: F2, geom: lestSq(610000), massiivXyId: '64899999999', poldNr: '7', poldPindala: 25, pollukultuur: null }
  ]);
  mock.stored.push({ aasta: 2026, andmevahetuseId: '33333333-3333-4333-8333-333333333333', poldAndmevahetuseId: F1, tegevus: 'KULVAMINE', pindala: 25,
    algus: Date.parse('2026-04-20T06:00:00Z'), lopp: Date.parse('2026-04-20T06:00:00Z') });
  mock.stored.push({ aasta: 2026, andmevahetuseId: '44444444-4444-4444-8444-444444444444', poldAndmevahetuseId: F2, tegevus: 'KULVAMINE', pindala: 25,
    algus: Date.parse('2026-04-21T06:00:00Z'), lopp: Date.parse('2026-04-21T06:00:00Z') });
  await run(async () => {
    const field = await prisma.field.create({ data: { num: '1', name: 'Kodu', fieldCode: '64812345678' } });
    const fs = await prisma.fieldSeason.create({ data: { fieldId: field.id, year: 2026, num: '1', areaHa: 25, crop: 'Nisu', geometry: lestToWgs(lestSq(600000)) as any } });
    seasonId = fs.id;
    const wt = await prisma.workType.create({ data: { name: 'Külv', phase: 'SOWING', priaCode: 'Külvamine/istutamine' } });
    const fw = await prisma.fieldWork.create({ data: { fieldSeasonId: fs.id, workTypeId: wt.id, phase: 'SOWING' } });
    entryId = (await prisma.workEntry.create({ data: { fieldWorkId: fw.id, date: new Date('2026-04-21T00:00:00Z') } })).id;
  });
});

afterAll(async () => {
  await run(async () => {
    await prisma.priaActivitySync.deleteMany({}); await prisma.priaYearState.deleteMany({});
    await prisma.workEntry.deleteMany({}); await prisma.fieldWork.deleteMany({}); await prisma.workType.deleteMany({});
    await prisma.fieldSeason.deleteMany({}); await prisma.field.deleteMany({}); await prisma.priaField.deleteMany({});
  });
  await authDb().tenant.delete({ where: { id: T } });
});

describe('fetchPriaData', () => {
  it('salvestab põllud, seob automaatselt, seob olemasoleva tegevuse, ülejäänu „Ainult PRIA-s“', async () => {
    const s = await run(() => fetchPriaData({ year: 2026, user: u, userName: 'tester', clientId: 1, transport: mock }));
    expect(s).toMatchObject({ fields: 2, autoLinked: 1, activitiesLinked: 1, priaOnly: 1 });
    const season = await run(() => prisma.fieldSeason.findUniqueOrThrow({ where: { id: seasonId }, include: { priaField: true } }));
    expect([season.priaField?.exchangeId, season.priaLinkMode]).toEqual([F1, 'AUTO']);
    const sync = await run(() => prisma.priaActivitySync.findFirstOrThrow({ where: { workEntryId: entryId } }));
    expect([sync.exchangeId, sync.status, sync.priaFieldExchangeId]).toEqual(['33333333-3333-4333-8333-333333333333', 'SENT', F1]);
    const state = await run(() => prisma.priaYearState.findFirstOrThrow({ where: { year: 2026 } }));
    expect((state.priaOnly as any[]).map((a) => a.exchangeId)).toEqual(['44444444-4444-4444-8444-444444444444']);
  });

  it('PRIA-st kadunud põld eemaldab seose ja kirje', async () => {
    mock.fieldsByYear.set(2026, mock.fieldsByYear.get(2026)!.filter((f) => f.andmevahetuseId !== F1));
    const s = await run(() => fetchPriaData({ year: 2026, user: u, userName: 'tester', clientId: 1, transport: mock }));
    expect(s.unlinkedRemoved).toBe(1);
    const season = await run(() => prisma.fieldSeason.findUniqueOrThrow({ where: { id: seasonId } }));
    expect([season.priaFieldId, season.priaLinkMode]).toEqual([null, null]);
  });
});
```
NB: test seob külvikande, mille ehitaja annab takistuse (materjal puudub). Sidumine peab siiski töötama — ehitajata kandidaadid luuakse kande põllu/tegevuse/kuupäeva põhjal (vt Step 6 `fallbackPart`).

- [ ] **Step 6: Toomine**

`src/server/pria/fetchPria.ts`:
```ts
// src/server/pria/fetchPria.ts — „Too PRIA andmed“: põllud (EPSG:3301 → WGS84), automaatne sidumine, klassifikaatorid,
// olemasolevate PRIA tegevuste sidumine kannetega. Vasteta tegevused → PriaYearState.priaOnly (Teris neid ei kustuta).
import { prisma, requireTenantId } from '../db.ts';
import type { PriaTransport } from './transport.ts';
import type { PriaActivityDto, PriaUser } from './types.ts';
import { MockPriaTransport } from './mockTransport.ts';
import { lestToWgs } from './geometry.ts';
import { refreshClassifiersFromPria, loadClassifierIndex } from './classifiers.ts';
import { loadEntryContexts } from './context.ts';
import { buildActivity, type PriaPayload } from './buildActivity.ts';
import { matchFields } from './fieldMatch.ts';
import { matchActivities } from './activityMatch.ts';
import { activityHash } from './hash.ts';
import { tallinnMs } from './time.ts';

export type PriaOnlyActivity = { exchangeId: string; fieldExchangeId: string; fieldNo: string | null; tegevus: string; tegevusName: string | null; date: string; pindala: number };
export type FetchSummary = { fields: number; autoLinked: number; unlinkedRemoved: number; needsLink: number; activitiesLinked: number; priaOnly: number };

export async function fetchPriaData(o: { year: number; user: PriaUser; userName: string; clientId: number; transport: PriaTransport }): Promise<FetchSummary> {
  const { year, transport } = o;
  const now = new Date();
  const dtos = await transport.fields(o.user, o.clientId, year);
  const wgs = !(transport instanceof MockPriaTransport && transport.geomIsWgs84);

  // 1. PRIA põllud
  const keep = new Set(dtos.map((d) => d.andmevahetuseId));
  for (const d of dtos) {
    const data = { fieldNo: d.poldNr, blockId: d.massiivXyId, areaHa: d.poldPindala, cropCode: d.pollukultuur,
      geometry: (wgs ? lestToWgs(d.geom) : d.geom) as object, raw: d as unknown as object, fetchedAt: now };
    const existing = await prisma.priaField.findFirst({ where: { year, exchangeId: d.andmevahetuseId }, select: { id: true } });
    if (existing) await prisma.priaField.update({ where: { id: existing.id }, data });
    else await prisma.priaField.create({ data: { year, exchangeId: d.andmevahetuseId, ...data } });
  }
  const gone = await prisma.priaField.findMany({ where: { year, exchangeId: { notIn: [...keep] } }, select: { id: true } });
  const unlinked = await prisma.fieldSeason.updateMany({ where: { priaFieldId: { in: gone.map((g) => g.id) } }, data: { priaFieldId: null, priaLinkMode: null } });
  await prisma.priaField.deleteMany({ where: { id: { in: gone.map((g) => g.id) } } });

  // 2. Automaatne sidumine
  const priaFields = await prisma.priaField.findMany({ where: { year } });
  const seasons = await prisma.fieldSeason.findMany({ where: { year }, include: { field: { select: { fieldCode: true } } } });
  const { auto } = matchFields(
    seasons.map((s) => ({ seasonId: s.id, fieldCode: s.field.fieldCode, num: s.num, geometry: s.geometry, priaFieldId: s.priaFieldId, priaLinkMode: s.priaLinkMode })),
    priaFields.map((p) => ({ id: p.id, blockId: p.blockId, fieldNo: p.fieldNo, geometry: p.geometry }))
  );
  for (const a of auto) await prisma.fieldSeason.update({ where: { id: a.seasonId }, data: { priaFieldId: a.priaFieldId, priaLinkMode: 'AUTO' } });
  const needsLink = await prisma.fieldSeason.count({ where: { year, priaFieldId: null } });

  // 3. Klassifikaatorid (≤ 1× ööpäevas)
  await refreshClassifiersFromPria(transport, o.user, now);
  const cls = await loadClassifierIndex();

  // 4. Olemasolevad PRIA tegevused
  const pria = await transport.activities(o.user, o.clientId, year);
  const known = new Set((await prisma.priaActivitySync.findMany({ where: { year }, select: { exchangeId: true } })).map((s) => s.exchangeId));
  const fresh = pria.filter((p) => !known.has(p.andmevahetuseId));
  const linkedParts = new Set((await prisma.priaActivitySync.findMany({ where: { year, workEntryId: { not: null } }, select: { workEntryId: true, partNo: true } })).map((s) => `${s.workEntryId}:${s.partNo}`));
  const candidates = (await loadEntryContexts(year)).flatMap((c) => {
    const built = buildActivity(c.input, cls);
    const parts: PriaPayload[] = 'parts' in built ? built.parts : fallbackPart(c.input.priaField?.exchangeId, cls.code('TEGEVUS', c.input.activityName), c.date);
    return parts.map((part, partNo) => ({ entryId: c.entryId, partNo, part, date: c.date })).filter((x) => !linkedParts.has(`${x.entryId}:${x.partNo}`));
  });
  const { matches, unmatched } = matchActivities(candidates, fresh);
  for (const m of matches) {
    await prisma.priaActivitySync.create({ data: {
      workEntryId: m.entryId, partNo: m.partNo, exchangeId: m.activity.andmevahetuseId, year, priaFieldExchangeId: m.activity.poldAndmevahetuseId,
      status: 'SENT', sentPayload: m.activity as unknown as object, sentHash: activityHash(m.activity), sentAt: now, lastResponse: m.activity as unknown as object
    } });
  }
  const fieldNo = new Map(priaFields.map((p) => [p.exchangeId, p.fieldNo]));
  const priaOnly = unmatched.map((p: PriaActivityDto) => ({
    exchangeId: p.andmevahetuseId, fieldExchangeId: p.poldAndmevahetuseId, fieldNo: fieldNo.get(p.poldAndmevahetuseId) ?? null,
    tegevus: p.tegevus, tegevusName: cls.name('TEGEVUS', p.tegevus), date: new Date(p.algus).toISOString().slice(0, 10), pindala: p.pindala
  }));
  await prisma.priaYearState.upsert({
    where: { tenantId_year: { tenantId: requireTenantId(), year } },
    update: { fetchedAt: now, fetchedBy: o.userName, priaOnly },
    create: { year, fetchedAt: now, fetchedBy: o.userName, priaOnly }
  });
  return { fields: dtos.length, autoLinked: auto.length, unlinkedRemoved: unlinked.count, needsLink, activitiesLinked: matches.length, priaOnly: priaOnly.length };
}

/** Takistusega kande sidumiskandidaat: ainult põld, tegevus ja kuupäev (toote võrdlus jääb vahele). */
function fallbackPart(fieldExchangeId: string | undefined, tegevus: string | null, date: string): PriaPayload[] {
  if (!fieldExchangeId || !tegevus) return [];
  return [{ poldAndmevahetuseId: fieldExchangeId, tegevus, pindala: 0, algus: tallinnMs(date, 0, 0), lopp: tallinnMs(date, 23, 59) }];
}
```

- [ ] **Step 7: Käivita testid**

Run: `ssh … 'cd /home/debian/teris && npx vitest run src/server/pria/activityMatch.test.ts src/server/pria/fetchPria.test.ts'`
Expected: PASS.

- [ ] **Step 8: Commit**

```bash
ssh … 'cd /home/debian/teris && git add src/server/pria && git commit -m "feat(pria): PRIA põldude ja tegevuste toomine ning sidumine

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"'
```

---

### Task 7: Saatmisplaan, kande staatus ja saatmine

**Files:**
- Create: `src/server/pria/plan.ts`, `src/server/pria/sync.ts`
- Test: `src/server/pria/plan.test.ts`, `src/server/pria/sync.test.ts`

**Interfaces:**
- Consumes: `buildActivity`, `PriaPayload`, `Blocker` (Task 4); `activityHash`; `loadEntryContexts` (Task 5); `loadClassifierIndex`; `PriaTransport`, vead (Task 2).
- Produces:
  - `type SyncRow = { id: string; workEntryId: string | null; partNo: number; exchangeId: string; status: 'SENDING' | 'SENT' | 'ERROR' | 'PENDING_DELETE' | 'DELETED'; sentHash: string | null; priaFieldExchangeId: string | null; lastErrors: unknown }`
  - `type EntryStatus = 'READY' | 'CHANGED' | 'SENT' | 'ERROR' | 'BLOCKED' | 'PENDING_DELETE' | 'EXCLUDED'`
  - `entryStatus(built: { parts: PriaPayload[] } | { blockers: Blocker[] }, excluded: boolean, syncs: SyncRow[]): EntryStatus`
  - `type PlannedOp = { kind: 'POST' | 'PUT' | 'VERIFY' | 'DELETE'; workEntryId: string | null; partNo: number; syncId: string | null; exchangeId: string; payload?: PriaPayload; hash?: string; fieldExchangeId?: string }`
  - `planEntry(entryId, built, excluded, syncs, newId: () => string): PlannedOp[]`
  - `sendToPria(o: { year: number; entryIds: string[]; syncIds: string[]; user: PriaUser; userId: string; clientId: number; transport: PriaTransport }): Promise<SendResult>`
  - `type SendResult = { added: number; updated: number; deleted: number; failed: number; skipped: number; aborted: string | null; errors: { workEntryId: string | null; message: string }[] }`

- [ ] **Step 1: Kirjuta plaani ja staatuse test**

`src/server/pria/plan.test.ts`:
```ts
import { describe, it, expect } from 'vitest';
import { planEntry, entryStatus, type SyncRow } from './plan';
import { activityHash } from './hash';

const F = '11111111-1111-4111-8111-111111111111', F2 = '22222222-2222-4222-8222-222222222222';
const p = (pindala = 10, field = F) => ({ poldAndmevahetuseId: field, tegevus: 'KYNDMINE', pindala, algus: 1, lopp: 2 });
const row = (over: Partial<SyncRow>): SyncRow => ({ id: 's0', workEntryId: 'e', partNo: 0, exchangeId: 'x0', status: 'SENT', sentHash: activityHash(p()), priaFieldExchangeId: F, lastErrors: null, ...over });
let n = 0;
const newId = () => `new-${++n}`;
const kinds = (ops: { kind: string; exchangeId: string }[]) => ops.map((o) => `${o.kind}:${o.exchangeId}`);

describe('planEntry', () => {
  it('uus → POST uue ID-ga; sama räsi → midagi', () => {
    n = 0;
    expect(kinds(planEntry('e', { parts: [p()] }, false, [], newId))).toEqual(['POST:new-1']);
    expect(planEntry('e', { parts: [p()] }, false, [row({})], newId)).toEqual([]);
  });
  it('muutunud → PUT; viga pärast vastuvõttu → PUT; vastu võtmata viga → POST sama ID-ga', () => {
    expect(kinds(planEntry('e', { parts: [p(9)] }, false, [row({})], newId))).toEqual(['PUT:x0']);
    expect(kinds(planEntry('e', { parts: [p()] }, false, [row({ status: 'ERROR' })], newId))).toEqual(['PUT:x0']);
    expect(kinds(planEntry('e', { parts: [p()] }, false, [row({ status: 'ERROR', sentHash: null })], newId))).toEqual(['POST:x0']);
  });
  it('SENDING → VERIFY (PRIA-st kontroll enne korduskatset)', () => {
    expect(kinds(planEntry('e', { parts: [p()] }, false, [row({ status: 'SENDING', sentHash: null })], newId))).toEqual(['VERIFY:x0']);
  });
  it('põld vahetus → DELETE vana + POST uus', () => {
    n = 0;
    expect(kinds(planEntry('e', { parts: [p(10, F2)] }, false, [row({})], newId))).toEqual(['DELETE:x0', 'POST:new-1']);
  });
  it('osade arv vähenes → üleliigne DELETE; välja jäetud → kõik DELETE', () => {
    const two = [row({}), row({ id: 's1', partNo: 1, exchangeId: 'x1' })];
    expect(kinds(planEntry('e', { parts: [p()] }, false, two, newId))).toEqual(['DELETE:x1']);
    expect(kinds(planEntry('e', { parts: [p()] }, true, two, newId))).toEqual(['DELETE:x0', 'DELETE:x1']);
  });
  it('takistusega kanne → ei midagi (ka saadetud osa jääb PRIA-sse)', () => {
    expect(planEntry('e', { blockers: [{ message: 'x', target: 'ENTRY' }] }, false, [row({})], newId)).toEqual([]);
  });
  it('kustutatud osa tuleb tagasi → POST uue ID-ga', () => {
    n = 0;
    expect(kinds(planEntry('e', { parts: [p()] }, false, [row({ status: 'DELETED', sentHash: null })], newId))).toEqual(['POST:new-1']);
  });
});

describe('entryStatus', () => {
  it('staatused', () => {
    const B = { blockers: [{ message: 'x', target: 'ENTRY' as const }] };
    expect(entryStatus({ parts: [p()] }, false, [])).toBe('READY');
    expect(entryStatus({ parts: [p()] }, false, [row({})])).toBe('SENT');
    expect(entryStatus({ parts: [p(9)] }, false, [row({})])).toBe('CHANGED');
    expect(entryStatus({ parts: [p()] }, false, [row({ status: 'ERROR' })])).toBe('ERROR');
    expect(entryStatus(B, false, [])).toBe('BLOCKED');
    expect(entryStatus({ parts: [p()] }, true, [])).toBe('EXCLUDED');
    expect(entryStatus({ parts: [p()] }, true, [row({})])).toBe('PENDING_DELETE');
    expect(entryStatus({ parts: [p()] }, false, [row({ status: 'SENDING', sentHash: null })])).toBe('CHANGED');
  });
});
```

- [ ] **Step 2: Käivita — peab kukkuma**

Run: `ssh … 'cd /home/debian/teris && npx vitest run src/server/pria/plan.test.ts'`
Expected: FAIL „Cannot find module './plan'“.

- [ ] **Step 3: Plaan**

`src/server/pria/plan.ts`:
```ts
// src/server/pria/plan.ts — puhas saatmisplaan ühe kande kohta ja kuvatav staatus (ei salvestata, arvutatakse jooksvalt).
import type { Blocker, PriaPayload } from './buildActivity.ts';
import { activityHash } from './hash.ts';

export type SyncRow = { id: string; workEntryId: string | null; partNo: number; exchangeId: string; status: 'SENDING' | 'SENT' | 'ERROR' | 'PENDING_DELETE' | 'DELETED'; sentHash: string | null; priaFieldExchangeId: string | null; lastErrors: unknown };
export type EntryStatus = 'READY' | 'CHANGED' | 'SENT' | 'ERROR' | 'BLOCKED' | 'PENDING_DELETE' | 'EXCLUDED';
export type PlannedOp = { kind: 'POST' | 'PUT' | 'VERIFY' | 'DELETE'; workEntryId: string | null; partNo: number; syncId: string | null; exchangeId: string; payload?: PriaPayload; hash?: string; fieldExchangeId?: string };
type Built = { parts: PriaPayload[] } | { blockers: Blocker[] };

/** Kas PRIA-s võib see osa olla (siis kustutamine on vajalik). */
const maybeInPria = (s: SyncRow) => s.status !== 'DELETED' && (s.sentHash !== null || s.status === 'SENDING' || s.status === 'PENDING_DELETE');

export function planEntry(entryId: string, built: Built, excluded: boolean, syncs: SyncRow[], newId: () => string): PlannedOp[] {
  const del = (s: SyncRow): PlannedOp => ({ kind: 'DELETE', workEntryId: entryId, partNo: s.partNo, syncId: s.id, exchangeId: s.exchangeId, fieldExchangeId: s.priaFieldExchangeId ?? undefined });
  const live = syncs.filter(maybeInPria).sort((a, b) => a.partNo - b.partNo);
  if (excluded) return live.map(del);
  if (!('parts' in built)) return [];
  const ops: PlannedOp[] = [];
  built.parts.forEach((payload, partNo) => {
    const s = syncs.find((x) => x.partNo === partNo);
    const hash = activityHash(payload);
    const base = { workEntryId: entryId, partNo, payload, hash, fieldExchangeId: payload.poldAndmevahetuseId };
    if (!s || s.status === 'DELETED') { ops.push({ kind: 'POST', syncId: s?.id ?? null, exchangeId: newId(), ...base }); return; }
    if (s.status === 'SENDING') { ops.push({ kind: 'VERIFY', syncId: s.id, exchangeId: s.exchangeId, ...base }); return; }
    if (s.sentHash !== null && s.priaFieldExchangeId && s.priaFieldExchangeId !== payload.poldAndmevahetuseId) {
      ops.push(del(s), { kind: 'POST', syncId: s.id, exchangeId: newId(), ...base });
      return;
    }
    if (s.sentHash === null) { ops.push({ kind: 'POST', syncId: s.id, exchangeId: s.exchangeId, ...base }); return; }
    if (s.sentHash !== hash || s.status === 'ERROR') ops.push({ kind: 'PUT', syncId: s.id, exchangeId: s.exchangeId, ...base });
  });
  for (const s of live) if (s.partNo >= built.parts.length) ops.push(del(s));
  return ops;
}

export function entryStatus(built: Built, excluded: boolean, syncs: SyncRow[]): EntryStatus {
  const live = syncs.filter(maybeInPria);
  if (excluded) return live.length ? 'PENDING_DELETE' : 'EXCLUDED';
  if (!('parts' in built)) return 'BLOCKED';
  if (syncs.some((s) => s.status === 'ERROR')) return 'ERROR';
  const active = syncs.filter((s) => s.status !== 'DELETED');
  if (!active.length) return 'READY';
  if (planEntry('', built, false, syncs, () => 'x').length) return 'CHANGED';
  return 'SENT';
}
```

- [ ] **Step 4: Käivita plaani test**

Run: `ssh … 'cd /home/debian/teris && npx vitest run src/server/pria/plan.test.ts'`
Expected: PASS.

- [ ] **Step 5: Kirjuta saatmise test (aseaine)**

`src/server/pria/sync.test.ts`:
```ts
// Saatmine PRIA aseaine vastu (ajutine ettevõte): lisamine, ülekirjutamine, kustutamine, välja jätmine, vead, kadunud vastus.
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { prisma, authDb, runAsTenant } from '../db';
import { MockPriaTransport } from './mockTransport';
import { sendToPria } from './sync';

const T = `test-tenant-priasync-${process.pid}`;
const run = <R>(fn: () => Promise<R>) => runAsTenant(T, fn);
const u = { country: 'EST', personalCode: '38001010000' };
const F = '11111111-1111-4111-8111-111111111111';
let mock: MockPriaTransport;
let fwId = '', userId = '';

const send = (entryIds: string[], syncIds: string[] = []) => run(() => sendToPria({ year: 2026, entryIds, syncIds, user: u, userId, clientId: 1, transport: mock }));
const newEntry = (date = '2026-04-10', areaHa = 10) => run(async () => (await prisma.workEntry.create({ data: { fieldWorkId: fwId, date: new Date(`${date}T00:00:00Z`), areaHa } })).id);
const syncsOf = (id: string) => run(() => prisma.priaActivitySync.findMany({ where: { workEntryId: id }, orderBy: { partNo: 'asc' } }));

beforeAll(async () => {
  await authDb().tenant.create({ data: { id: T, name: 'Saatmine OÜ' } });
  await run(async () => {
    userId = (await prisma.user.create({ data: { username: `priasync-${process.pid}`, passwordHash: '' } })).id;
    const pf = await prisma.priaField.create({ data: { year: 2026, exchangeId: F, fieldNo: '1', areaHa: 10, geometry: {}, raw: {}, fetchedAt: new Date() } });
    await prisma.priaYearState.create({ data: { year: 2026, fetchedAt: new Date() } });
    const field = await prisma.field.create({ data: { num: '1', name: 'P', fieldCode: '64812345678' } });
    const fs = await prisma.fieldSeason.create({ data: { fieldId: field.id, year: 2026, areaHa: 10, crop: 'Nisu', geometry: {}, priaFieldId: pf.id, priaLinkMode: 'AUTO' } });
    const wt = await prisma.workType.create({ data: { name: 'Künd', phase: 'PREPARATION', priaCode: 'Kündmine' } });
    fwId = (await prisma.fieldWork.create({ data: { fieldSeasonId: fs.id, workTypeId: wt.id, phase: 'PREPARATION' } })).id;
  });
  await prisma.priaClassifier.upsert({ where: { group_code: { group: 'TEGEVUS', code: 'KYNDMINE' } }, update: {}, create: { group: 'TEGEVUS', code: 'KYNDMINE', name: 'Kündmine', source: 'SEED' } });
});

beforeEach(() => {
  mock = new MockPriaTransport();
  mock.fieldsByYear.set(2026, [{ aasta: 2026, andmevahetuseId: F, geom: { type: 'Polygon', coordinates: [] }, massiivXyId: null, poldNr: '1', poldPindala: 10, pollukultuur: null }]);
});

afterAll(async () => {
  await run(async () => {
    await prisma.priaActivitySync.deleteMany({}); await prisma.priaYearState.deleteMany({}); await prisma.workEntry.deleteMany({});
    await prisma.fieldWork.deleteMany({}); await prisma.workType.deleteMany({}); await prisma.fieldSeason.deleteMany({});
    await prisma.field.deleteMany({}); await prisma.priaField.deleteMany({}); await prisma.user.deleteMany({});
  });
  await authDb().tenant.delete({ where: { id: T } });
});

describe('sendToPria', () => {
  it('lisamine → ülekirjutamine → välja jätmine kustutab', async () => {
    const id = await newEntry();
    expect(await send([id])).toMatchObject({ added: 1, failed: 0, aborted: null });
    const [s] = await syncsOf(id);
    expect([s.status, mock.stored.map((a) => a.andmevahetuseId)]).toEqual(['SENT', [s.exchangeId]]);
    expect(await send([id])).toMatchObject({ added: 0, updated: 0 }); // muutuseta
    await run(() => prisma.workEntry.update({ where: { id }, data: { areaHa: 8 } }));
    expect(await send([id])).toMatchObject({ updated: 1 });
    expect(mock.stored[0].pindala).toBe(8);
    await run(() => prisma.workEntry.update({ where: { id }, data: { priaExcluded: true } }));
    expect(await send([id])).toMatchObject({ deleted: 1 });
    expect(mock.stored).toEqual([]);
    expect((await syncsOf(id))[0].status).toBe('DELETED');
  });

  it('kustutatud kanne → PENDING_DELETE rida saadetakse syncIds kaudu', async () => {
    const id = await newEntry('2026-04-11');
    await send([id]);
    const [s] = await syncsOf(id);
    await run(() => prisma.workEntry.delete({ where: { id } }));
    expect(await send([], [s.id])).toMatchObject({ deleted: 1 });
    expect(mock.stored).toEqual([]);
  });

  it('PRIA viga → ERROR koos PRIA tekstiga, teised lähevad läbi', async () => {
    // Terise andmetes on PRIA põld 10 ha (ehitaja lubab ≤ 20 ha), aseaine PRIA-s 5 ha → 12 ha tegevuse lükkab tagasi PRIA, mitte ehitaja
    mock.fieldsByYear.get(2026)![0].poldPindala = 5;
    const ok = await newEntry('2026-04-12', 10);
    const bad = await newEntry('2026-04-12', 12);
    const r = await send([ok, bad]);
    expect([r.added, r.failed]).toEqual([1, 1]);
    const [s] = await syncsOf(bad);
    expect([s.status, s.sentHash, (s.lastErrors as any[])[0].kirjeldus]).toEqual(['ERROR', null, expect.stringContaining('pindala')]);
  });

  it('VIGA_037 katkestab, midagi ei märgita saadetuks', async () => {
    const id = await newEntry('2026-04-13');
    mock.closed = true;
    const r = await send([id]);
    expect(r.aborted).toBe('PRIA ei võta praegu vastu, proovi hiljem');
    const rows = await syncsOf(id);
    expect(rows.every((x) => x.status === 'SENDING' && x.sentHash === null)).toBe(true);
  });

  it('kadunud vastus + kordus → PUT, mitte duplikaat', async () => {
    const id = await newEntry('2026-04-14');
    mock.dropNextResponse = true;
    expect((await send([id])).aborted).not.toBeNull();
    expect((await syncsOf(id))[0].status).toBe('SENDING');
    const r = await send([id]);
    expect([r.added, r.updated, r.aborted]).toEqual([0, 1, null]);
    expect(mock.stored).toHaveLength(1);
    expect((await syncsOf(id))[0].status).toBe('SENT');
  });

  it('esimene saatmine nõuab toomist', async () => {
    await run(() => prisma.priaYearState.deleteMany({}));
    await expect(send([await newEntry('2026-04-15')])).rejects.toThrow('Too enne PRIA andmed');
    await run(() => prisma.priaYearState.create({ data: { year: 2026, fetchedAt: new Date() } }));
  });
});
```
NB: testid jagavad aseainet `beforeEach` kaudu — iga test alustab tühja PRIA-ga, seega eelmiste testide `SENT` read jäävad andmebaasi; testid kasutavad igaüks oma kannet, et see ei segaks.

- [ ] **Step 6: Käivita — peab kukkuma**

Run: `ssh … 'cd /home/debian/teris && npx vitest run src/server/pria/sync.test.ts'`
Expected: FAIL „Cannot find module './sync'“.

- [ ] **Step 7: Saatmine**

`src/server/pria/sync.ts`:
```ts
// src/server/pria/sync.ts — saatmise täitja: plaan kannete kaupa → DELETE, POST, PUT partiidena; vastus → seis.
// POST-i read salvestatakse enne päringut olekuga SENDING; kadunud vastuse korral kontrollib kordus PRIA-st (VERIFY).
// PRIA kinnine/ühenduse viga katkestab kogu saatmise; juba tehtud partiide tulemused jäävad salvestatuks.
import { prisma } from '../db.ts';
import { Prisma } from '@prisma/client';
import type { PriaTransport } from './transport.ts';
import { PriaRequestError, PriaUnavailableError, type PriaActivityDto, type PriaError, type PriaUser } from './types.ts';
import { loadEntryContexts } from './context.ts';
import { loadClassifierIndex } from './classifiers.ts';
import { buildActivity } from './buildActivity.ts';
import { planEntry, type PlannedOp, type SyncRow } from './plan.ts';

export type SendResult = { added: number; updated: number; deleted: number; failed: number; skipped: number; aborted: string | null; errors: { workEntryId: string | null; message: string }[] };
const BATCH = 50;
const NOT_FOUND = new Set(['VIGA_018', 'VIGA_035']); // kustutatav puudub PRIA-s → loeme kustutatuks
const text = (errs: PriaError[] | undefined) => (errs ?? []).map((e) => e.kirjeldus).join('; ') || 'PRIA ei salvestanud (põhjus teadmata)';
const json = (v: unknown) => v as Prisma.InputJsonValue;

export async function sendToPria(o: { year: number; entryIds: string[]; syncIds: string[]; user: PriaUser; userId: string; clientId: number; transport: PriaTransport }): Promise<SendResult> {
  const { year, transport, user } = o;
  if (!(await prisma.priaYearState.findFirst({ where: { year } }))) throw Object.assign(new Error('Too enne PRIA andmed (hooaja esimene saatmine)'), { status: 409 });
  const result: SendResult = { added: 0, updated: 0, deleted: 0, failed: 0, skipped: 0, aborted: null, errors: [] };

  const cls = await loadClassifierIndex();
  const ctxs = o.entryIds.length ? await loadEntryContexts(year, o.entryIds) : [];
  const syncs = (await prisma.priaActivitySync.findMany({ where: { OR: [{ workEntryId: { in: o.entryIds } }, { id: { in: o.syncIds }, workEntryId: null }] } })) as SyncRow[];

  // 1. Plaan
  const ops: PlannedOp[] = [];
  for (const c of ctxs) {
    const built = buildActivity(c.input, cls);
    if ('blockers' in built && !c.priaExcluded) result.skipped++;
    ops.push(...planEntry(c.entryId, built, c.priaExcluded, syncs.filter((s) => s.workEntryId === c.entryId), crypto.randomUUID.bind(crypto)));
  }
  for (const s of syncs.filter((x) => x.workEntryId === null && x.status === 'PENDING_DELETE'))
    ops.push({ kind: 'DELETE', workEntryId: null, partNo: s.partNo, syncId: s.id, exchangeId: s.exchangeId, fieldExchangeId: s.priaFieldExchangeId ?? undefined });

  try {
    // 2. VERIFY → PUT (PRIA-s olemas) või POST sama ID-ga
    const verify = ops.filter((x) => x.kind === 'VERIFY');
    const byField = new Map<string, Set<string>>();
    for (const v of verify) {
      if (!byField.has(v.fieldExchangeId!)) byField.set(v.fieldExchangeId!, new Set((await transport.activities(user, o.clientId, year, v.fieldExchangeId)).map((a) => a.andmevahetuseId)));
      v.kind = byField.get(v.fieldExchangeId!)!.has(v.exchangeId) ? 'PUT' : 'POST';
    }

    // 3. DELETE
    const dels = ops.filter((x) => x.kind === 'DELETE');
    for (let i = 0; i < dels.length; i += BATCH) {
      const chunk = dels.slice(i, i + BATCH);
      const r = await transport.deleteActivities(user, o.clientId, year, chunk.map((d) => d.exchangeId));
      if (r.success === false && !r.kustutatudTegevused?.length && !r.vigasedTegevused?.length) throw new PriaRequestError(r.veateated ?? []);
      const done = new Set(r.kustutatudTegevused ?? []);
      for (const d of chunk) {
        const failed = r.vigasedTegevused?.find((v) => v.tegevus === d.exchangeId);
        const gone = done.has(d.exchangeId) || (failed && failed.veateated?.some((e) => NOT_FOUND.has(e.kood)));
        // Põllu vahetuse DELETE-ile järgneb sama rea POST: rida jääb alles ja saab POST-is uue ID
        const replaced = ops.some((x) => x.kind === 'POST' && x.syncId === d.syncId);
        if (gone) {
          result.deleted++;
          if (!replaced) await prisma.priaActivitySync.update({ where: { id: d.syncId! }, data: { status: 'DELETED', sentHash: null, lastErrors: Prisma.DbNull, sentAt: new Date(), sentById: o.userId } });
        } else {
          result.failed++;
          result.errors.push({ workEntryId: d.workEntryId, message: text(failed?.veateated ?? r.veateated) });
          await prisma.priaActivitySync.update({ where: { id: d.syncId! }, data: { status: 'ERROR', lastErrors: json(failed?.veateated ?? r.veateated ?? []) } });
          if (replaced) ops.splice(ops.findIndex((x) => x.kind === 'POST' && x.syncId === d.syncId), 1); // vana jäi PRIA-sse → uut ei lisa
        }
      }
    }

    // 4. POST ja PUT
    for (const method of ['POST', 'PUT'] as const) {
      const list = ops.filter((x) => x.kind === method);
      for (let i = 0; i < list.length; i += BATCH) {
        const chunk = list.slice(i, i + BATCH);
        if (method === 'POST') for (const p of chunk) await markSending(p, year);
        const acts: PriaActivityDto[] = chunk.map((p) => ({ ...p.payload!, andmevahetuseId: p.exchangeId }));
        const r = await transport.saveActivities(user, method, o.clientId, year, acts);
        if (r.success === false && !r.salvestatudTegevused?.length && !r.vigasedTegevused?.length) throw new PriaRequestError(r.veateated ?? []);
        for (const p of chunk) {
          const saved = r.salvestatudTegevused?.find((s) => s.andmevahetuseId === p.exchangeId);
          const failed = r.vigasedTegevused?.find((s) => s.andmevahetuseId === p.exchangeId);
          const where = { workEntryId_partNo: { workEntryId: p.workEntryId!, partNo: p.partNo } };
          if (saved) {
            method === 'POST' ? result.added++ : result.updated++;
            await prisma.priaActivitySync.update({ where, data: { status: 'SENT', sentHash: p.hash, sentPayload: json(p.payload), sentAt: new Date(), sentById: o.userId,
              priaFieldExchangeId: p.fieldExchangeId, year, lastResponse: json(saved), lastErrors: Prisma.DbNull } });
          } else {
            result.failed++;
            const errs = failed?.veateated ?? r.veateated ?? [{ kood: 'TERIS', kirjeldus: 'PRIA ei tagastanud selle tegevuse tulemust' }];
            result.errors.push({ workEntryId: p.workEntryId, message: text(errs) });
            await prisma.priaActivitySync.update({ where, data: { status: 'ERROR', lastErrors: json(errs), lastResponse: failed ? json(failed) : undefined } });
          }
        }
      }
    }
  } catch (e) {
    if (e instanceof PriaUnavailableError || e instanceof PriaRequestError) { result.aborted = e.message; return result; }
    throw e;
  }
  return result;
}

/** POST-i rida enne päringut: uus või olemasolev (ERROR/DELETED/põllu vahetus) → SENDING uue ID-ga. sentHash jääb nulli, kuni PRIA kinnitab. */
async function markSending(p: PlannedOp, year: number) {
  const data = { exchangeId: p.exchangeId, year, priaFieldExchangeId: p.fieldExchangeId, status: 'SENDING' as const, sentHash: null, lastErrors: Prisma.DbNull };
  if (p.syncId) await prisma.priaActivitySync.update({ where: { id: p.syncId }, data });
  else await prisma.priaActivitySync.create({ data: { workEntryId: p.workEntryId, partNo: p.partNo, ...data } });
}
```

PUT-i rida, mille `sentHash` oli olemas, kuid PUT ebaõnnestub: `sentHash` jääb vanaks (PRIA-s on vana sisu) ja staatus `ERROR` → järgmine kord taas PUT (`planEntry`: `status === 'ERROR'` → PUT). VIGA_037 ajal SENDING-olekusse jäänud read lähevad järgmisel korral VERIFY kaudu.

- [ ] **Step 8: Käivita testid**

Run: `ssh … 'cd /home/debian/teris && npx vitest run src/server/pria/plan.test.ts src/server/pria/sync.test.ts'`
Expected: PASS. Kui „VIGA_037 katkestab“ kukub, sest rida pole SENDING-olekus: `markSending` peab jooksma enne `saveActivities` kutset (aseaine `guard()` viskab alles päringus).

- [ ] **Step 9: Commit**

```bash
ssh … 'cd /home/debian/teris && git add src/server/pria && git commit -m "feat(pria): kannete saatmine PRIA-sse (lisamine, ülekirjutamine, kustutamine)

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"'
```

---
### Task 8: Isikukood, PRIA õigus, kande PRIA väljad ja `/api/pria/*`

**Files:**
- Create: `src/services/personalCode.ts`, `src/server/pria/access.ts`, `src/server/pria/overview.ts`, `src/server/pria/registryMatch.ts`, `src/server/pria/priaApi.ts`
- Modify: `src/server/apiHandler.ts` (dispatch), `src/server/authGate.ts` (`authUserPayload`), `src/types/auth.ts`, `src/server/fieldWorks.ts` (kande sisend/väljund), `src/types/fieldWork.ts`
- Test: `src/services/personalCode.test.ts`, `src/server/pria/access.test.ts`, `src/server/pria/priaApi.test.ts`, `src/server/pria/registryMatch.test.ts`

**Interfaces:**
- Consumes: kõik eelnevad PRIA moodulid; `sessionUserOf`, `setSessionUserForTest` (`authGate.ts`); `json`, `parseBody` (`http.ts`).
- Produces:
  - `isValidPersonalCode(code: string, country: string): boolean`; `maskPersonalCode(code: string): string` (nt `3800******0`)
  - `type PriaAccess = { state: 'OK' | 'VIEW_ONLY'; clientId: number; clientName: string; rights: string; senderName: string } | { state: 'NOT_CONFIGURED' | 'NO_PERSONAL_CODE' | 'NO_CLIENT' | 'NO_RIGHTS' | 'UNAVAILABLE'; message: string; clients?: { id: number; name: string; registryCode: string | null }[] }`
  - `getPriaAccess(user, transport, now?)`, `clearPriaAccess(userId?)`
  - `type OverviewRow = { key: string; entryId: string | null; fieldWorkId: string | null; syncIds: string[]; seasonId: number | null; fieldName: string; workName: string; date: string; areaHa: number | null; parts: number; status: EntryStatus; blockers: Blocker[]; errors: string[]; sentAt: string | null; adjusted: boolean }` (`adjusted` = PRIA salvestas saadetust erineva sisu, nt täitis väetise liigi)
  - `buildOverview(year: number): Promise<{ rows: OverviewRow[]; fetchedAt: string | null; fetchedBy: string | null; needsLink: number; priaOnly: PriaOnlyActivity[] }>`
  - `entryPriaState(entryId: string): Promise<{ status: EntryStatus; blockers: Blocker[]; errors: string[]; sentAt: string | null } | null>`
  - `suggestRegistryMatches(): Promise<RegistryMatch[]>`; `type RegistryMatch = { kind: 'PLANT_PROTECTION' | 'FERTILIZER' | 'VARIETY'; targetId: string; targetName: string; registryId: string; registryName: string; regNo: string; confidence: 'EXACT' | 'LIKELY' }`
  - `handlePriaApi(req, res, pathname, method, url): Promise<boolean>`; `setTransportForTest(t: PriaTransport | null | undefined)`
  - Kande API: `WorkEntry` sisend/väljund saab `priaExcluded`, `priaGrowthStage`, `priaHighPhosphorus`, `priaPhosphorusContent`, `priaSoilSampleYear`; materjalirea `pria` saab `priaSeedCertificate`, `priaTreated`, `priaResown`, `priaCatchCrop`, `priaUndersown`
  - `AuthUser.personalCodeMasked: string | null`, `AuthUser.personalCodeCountry: string`

API teekonnad (kõik vajavad sisselogimist; tugisessioon on ainult lugemiseks nagu mujal):

| Meetod ja tee | Kes | Vastus |
|---|---|---|
| `GET /api/pria/access` | kõik | `PriaAccess` |
| `PUT /api/pria/personal-code` `{ personalCode: string \| null, country }` | iseenda kohta | `{ personalCodeMasked }`; vale kood 400 |
| `POST /api/pria/client` `{ clientId }` | admin | `{ success }`; klient peab olema kasutaja esindatavate seas |
| `GET /api/pria/overview?year=` | kõik | `buildOverview` |
| `POST /api/pria/fetch` `{ year }` | `OK`/`VIEW_ONLY` | `FetchSummary` |
| `GET /api/pria/field-links?year=` | kõik | hooajad, PRIA põllud, pakkumised |
| `PUT /api/pria/field-links/:seasonId` `{ priaFieldId: string \| null, mode: 'CONFIRMED' \| 'MANUAL' }` | kõik, kes muudavad põllutöid | `{ success }` |
| `POST /api/pria/send` `{ year, entryIds, syncIds }` | `OK` | `SendResult` |
| `GET /api/pria/entry/:entryId` | kõik | `entryPriaState` |
| `GET /api/pria/classifier?group=` | kõik | `{ code, name }[]` |
| `GET /api/pria/registry?kind=&q=` | kõik | kuni 30 kirjet |
| `GET /api/pria/registry-matches` / `POST` `{ items: { kind, targetId, registryId }[] }` | admin | pakkumised / `{ updated }` |

- [ ] **Step 1: Isikukoodi kontroll (test + kood)**

`src/services/personalCode.test.ts`:
```ts
import { describe, it, expect } from 'vitest';
import { isValidPersonalCode, maskPersonalCode } from './personalCode';

describe('isikukood', () => {
  it('Eesti kontrollnumber', () => {
    expect(isValidPersonalCode('37605030299', 'EST')).toBe(true);
    expect(isValidPersonalCode('37605030298', 'EST')).toBe(false);
    expect(isValidPersonalCode('3760503029', 'EST')).toBe(false);
  });
  it('teised riigid: ainult tühjuse ja pikkuse kontroll', () => {
    expect(isValidPersonalCode('010101-123A', 'FIN')).toBe(true);
    expect(isValidPersonalCode('', 'FIN')).toBe(false);
  });
  it('maskimine', () => { expect(maskPersonalCode('37605030299')).toBe('3760******9'); });
});
```
`src/services/personalCode.ts`:
```ts
// src/services/personalCode.ts — isikukoodi kontroll (PRIA saatja X-Road-UserId). Eesti kood: kontrollnumber.
const W1 = [1, 2, 3, 4, 5, 6, 7, 8, 9, 1], W2 = [3, 4, 5, 6, 7, 8, 9, 1, 2, 3];

export function isValidPersonalCode(code: string, country: string): boolean {
  const c = code.trim();
  if (country !== 'EST') return c.length >= 6 && c.length <= 20;
  if (!/^[1-6]\d{10}$/.test(c)) return false;
  const d = [...c].map(Number);
  const sum = (w: number[]) => w.reduce((s, x, i) => s + x * d[i], 0) % 11;
  let check = sum(W1);
  if (check === 10) { check = sum(W2); if (check === 10) check = 0; }
  return check === d[10];
}

export const maskPersonalCode = (code: string): string => `${code.slice(0, 4)}${'*'.repeat(Math.max(0, code.length - 5))}${code.slice(-1)}`;
```
Run: `ssh … 'cd /home/debian/teris && npx vitest run src/services/personalCode.test.ts'` → PASS.

- [ ] **Step 2: Kirjuta õiguse test**

`src/server/pria/access.test.ts`:
```ts
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { authDb } from '../db';
import { MockPriaTransport } from './mockTransport';
import { getPriaAccess, clearPriaAccess } from './access';

const T = `test-tenant-priaaccess-${process.pid}`;
const user = { id: `u-${process.pid}`, tenantId: T, personalCode: '37605030299', personalCodeCountry: 'EST', displayName: 'Jaan', username: 'jaan' };
const rep = (over = {}) => ({ id: 77, nimi: 'Talu OÜ', registrikood: '12345678', isikukood: null, onVaatamiseOigus: true, onSisestamiseOigus: true, onEsitamineOigus: false, onTaielikVolitus: false, ...over });
let m: MockPriaTransport;

beforeAll(async () => { await authDb().tenant.create({ data: { id: T, name: 'Talu OÜ', registryCode: '12345678' } }); });
afterAll(async () => { await authDb().tenant.delete({ where: { id: T } }); });
beforeEach(async () => { clearPriaAccess(); m = new MockPriaTransport(); await authDb().tenant.update({ where: { id: T }, data: { priaClientId: null } }); });

describe('getPriaAccess', () => {
  it('seadistamata ja isikukoodita', async () => {
    expect((await getPriaAccess(user, null)).state).toBe('NOT_CONFIGURED');
    expect((await getPriaAccess({ ...user, personalCode: null }, m)).state).toBe('NO_PERSONAL_CODE');
  });
  it('registrikoodi vaste salvestab kliendi; sisestamise õigus → OK', async () => {
    m.representedList = [rep()];
    const a = await getPriaAccess(user, m);
    expect(a).toMatchObject({ state: 'OK', clientId: 77, rights: 'sisestamise õigus' });
    expect((await authDb().tenant.findUniqueOrThrow({ where: { id: T } })).priaClientId).toBe(77n);
  });
  it('ainult vaatamine → VIEW_ONLY; vasteta → NO_CLIENT koos loendiga', async () => {
    m.representedList = [rep({ onSisestamiseOigus: false })];
    expect((await getPriaAccess(user, m)).state).toBe('VIEW_ONLY');
    clearPriaAccess();
    m.representedList = [rep({ registrikood: '99999999' })];
    expect(await getPriaAccess(user, m)).toMatchObject({ state: 'NO_CLIENT', clients: [{ id: 77, name: 'Talu OÜ', registryCode: '99999999' }] });
  });
  it('tulemus on vahemälus 1 h', async () => {
    m.representedList = [rep()];
    await getPriaAccess(user, m, 0);
    m.representedList = [];
    expect((await getPriaAccess(user, m, 3_599_000)).state).toBe('OK');
    expect((await getPriaAccess(user, m, 3_601_000)).state).not.toBe('OK');
  });
  it('PRIA kinni → UNAVAILABLE, ei jää vahemällu', async () => {
    m.closed = true;
    expect((await getPriaAccess(user, m)).state).toBe('UNAVAILABLE');
    m.closed = false; m.representedList = [rep()];
    expect((await getPriaAccess(user, m)).state).toBe('OK');
  });
});
```

- [ ] **Step 3: Käivita — peab kukkuma; seejärel kirjuta õiguse moodul**

Run: `ssh … 'cd /home/debian/teris && npx vitest run src/server/pria/access.test.ts'` → FAIL (moodul puudub).

`src/server/pria/access.ts`:
```ts
// src/server/pria/access.ts — kas kasutaja saab PRIA-ga suhelda: isikukood, ettevõtte PRIA klient (registrikoodi järgi
// või admini valik), õigus. Esindatavate päringu tulemus kehtib 1 h (kasutaja + ettevõtte kaupa).
import { authDb } from '../db.ts';
import type { PriaTransport } from './transport.ts';
import { PriaUnavailableError, type PriaRepresented } from './types.ts';

export type PriaAccess =
  | { state: 'OK' | 'VIEW_ONLY'; clientId: number; clientName: string; rights: string; senderName: string }
  | { state: 'NOT_CONFIGURED' | 'NO_PERSONAL_CODE' | 'NO_CLIENT' | 'NO_RIGHTS' | 'UNAVAILABLE'; message: string; clients?: { id: number; name: string; registryCode: string | null }[] };
type AccessUser = { id: string; tenantId: string; personalCode: string | null; personalCodeCountry: string; displayName: string | null; username: string };

const TTL_MS = 3_600_000;
const cache = new Map<string, { at: number; value: PriaAccess }>();
export function clearPriaAccess(userId?: string) {
  if (!userId) return cache.clear();
  for (const k of cache.keys()) if (k.endsWith(`:${userId}`)) cache.delete(k);
}

const rightsOf = (c: PriaRepresented) => c.onTaielikVolitus ? 'täielik volitus' : c.onEsitamineOigus ? 'esitamise õigus' : c.onSisestamiseOigus ? 'sisestamise õigus' : c.onVaatamiseOigus ? 'vaatamise õigus' : null;

export async function getPriaAccess(user: AccessUser, transport: PriaTransport | null, now = Date.now()): Promise<PriaAccess> {
  if (!transport) return { state: 'NOT_CONFIGURED', message: 'PRIA ühendus pole veel seadistatud' };
  if (!user.personalCode) return { state: 'NO_PERSONAL_CODE', message: 'Lisa oma isikukood: kasutajamenüü → PRIA isikukood' };
  const key = `${user.tenantId}:${user.id}`;
  const hit = cache.get(key);
  if (hit && now - hit.at < TTL_MS) return hit.value;

  let list: PriaRepresented[];
  try { list = await transport.represented({ country: user.personalCodeCountry, personalCode: user.personalCode }); }
  catch (e) { if (e instanceof PriaUnavailableError) return { state: 'UNAVAILABLE', message: e.message }; throw e; }

  const tenant = await authDb().tenant.findUniqueOrThrow({ where: { id: user.tenantId }, select: { registryCode: true, priaClientId: true } });
  const byReg = tenant.registryCode ? list.filter((c) => c.registrikood === tenant.registryCode) : [];
  const client = tenant.priaClientId != null ? list.find((c) => BigInt(c.id) === tenant.priaClientId) : byReg.length === 1 ? byReg[0] : undefined;
  let value: PriaAccess;
  if (!client) {
    value = { state: 'NO_CLIENT', message: tenant.priaClientId != null ? 'Sul pole PRIA-s selle ettevõtte esindusõigust' : 'Vali, millise PRIA kliendina ettevõte andmeid saadab',
      clients: list.map((c) => ({ id: c.id, name: c.nimi ?? String(c.id), registryCode: c.registrikood })) };
  } else {
    if (tenant.priaClientId == null) await authDb().tenant.update({ where: { id: user.tenantId }, data: { priaClientId: BigInt(client.id) } });
    const rights = rightsOf(client);
    const canSend = client.onSisestamiseOigus || client.onEsitamineOigus || client.onTaielikVolitus;
    value = !rights ? { state: 'NO_RIGHTS', message: 'Sul pole PRIA-s selle kliendi andmete õigust' }
      : { state: canSend ? 'OK' : 'VIEW_ONLY', clientId: client.id, clientName: client.nimi ?? String(client.id), rights, senderName: user.displayName || user.username };
  }
  cache.set(key, { at: now, value });
  return value;
}
```
Run test again → PASS.

- [ ] **Step 4: Kande PRIA väljad API-s**

`src/server/fieldWorks.ts`:
1. `resolveEntryInput` — `data` objekti lõppu (ainult kui võti on kehas, et AI ühenduse ja teiste klientide salvestused ei kustutaks neid):
```ts
      ...('priaExcluded' in (body ?? {}) ? { priaExcluded: body.priaExcluded === true } : {}),
      ...('priaGrowthStage' in (body ?? {}) ? { priaGrowthStage: text(body.priaGrowthStage, 40) } : {}),
      ...('priaHighPhosphorus' in (body ?? {}) ? { priaHighPhosphorus: typeof body.priaHighPhosphorus === 'boolean' ? body.priaHighPhosphorus : null } : {}),
      ...('priaPhosphorusContent' in (body ?? {}) ? { priaPhosphorusContent: num(body.priaPhosphorusContent) } : {}),
      ...('priaSoilSampleYear' in (body ?? {}) ? { priaSoilSampleYear: num(body.priaSoilSampleYear) === null ? null : Math.round(num(body.priaSoilSampleYear)!) } : {}),
```
2. Materjalirea `pria` (`priaAttrsIn` kõrval) — uus funktsioon ja kasutus `articles` map-is (`pria: priaAttrsIn(m.pria)` → `pria: priaAttrsIn(m.pria), seed: seedAttrsIn(m.pria)`):
```ts
const bool = (v: unknown): boolean | null => (typeof v === 'boolean' ? v : null);
type SeedAttrs = { priaSeedCertificate: string | null; priaTreated: boolean | null; priaResown: boolean | null; priaCatchCrop: boolean | null; priaUndersown: boolean | null } | null;
/** Külvirea PRIA väljad; null = klient ei saatnud (siis võetakse PUT-is üle sama artikli vanalt realt). */
const seedAttrsIn = (p: any): SeedAttrs => p && ['priaSeedCertificate', 'priaTreated', 'priaResown', 'priaCatchCrop', 'priaUndersown'].some((k) => k in p)
  ? { priaSeedCertificate: text(p.priaSeedCertificate, 20), priaTreated: bool(p.priaTreated), priaResown: bool(p.priaResown), priaCatchCrop: bool(p.priaCatchCrop), priaUndersown: bool(p.priaUndersown) }
  : null;
```
Leia koht, kus `articles`-ist tehakse `workEntryLine` loomise objektid (`grep -n "pria\\." src/server/fieldWorks.ts src/server/entryArticles.ts`), ja lisa sinna `...(m.seed ?? {})`. PUT-handleris (`/api/work-entries/:id`), kus `old.lines` on käes: kui `m.seed === null`, võta väärtused vanalt `MATERIAL` realt, millel sama `articleId`:
```ts
const oldSeed = (articleId: string) => { const o = old.lines.find((l) => l.kind === 'MATERIAL' && l.articleId === articleId);
  return o ? { priaSeedCertificate: o.priaSeedCertificate, priaTreated: o.priaTreated, priaResown: o.priaResown, priaCatchCrop: o.priaCatchCrop, priaUndersown: o.priaUndersown } : {}; };
```
3. Kande väljund (`articles: lines.filter(... 'MATERIAL')` map, rida ~218): lisa `priaSeedCertificate: l.priaSeedCertificate, priaTreated: l.priaTreated, priaResown: l.priaResown, priaCatchCrop: l.priaCatchCrop, priaUndersown: l.priaUndersown`; kande objekti juurde `priaExcluded: e.priaExcluded, priaGrowthStage: e.priaGrowthStage ?? null, priaHighPhosphorus: e.priaHighPhosphorus, priaPhosphorusContent: e.priaPhosphorusContent, priaSoilSampleYear: e.priaSoilSampleYear`.
4. `src/types/fieldWork.ts`: `WorkEntry` ja `WorkEntryInput` tüüpidesse samad väljad (valikulised sisendis); `WorkEntryInput.articles[].pria` tüübiks `Partial<PriaLineFields & PriaSeedFields>`, kus
```ts
export interface PriaSeedFields { priaSeedCertificate: string | null; priaTreated: boolean | null; priaResown: boolean | null; priaCatchCrop: boolean | null; priaUndersown: boolean | null }
```
ja kande `articles[]` väljundtüüpi `& Partial<PriaSeedFields>`.

Lisa `src/server/pria/priaApi.test.ts` sisse (Step 7) test, mis salvestab kande `PUT /api/work-entries/:id` kehaga ilma PRIA väljadeta ja kontrollib, et `priaExcluded` jäi `true` ning külvirea `priaSeedCertificate` jäi alles.

- [ ] **Step 5: Koondvaate andmed ja registrivasted**

`src/server/pria/overview.ts`:
```ts
// src/server/pria/overview.ts — PRIA koondvaate read: iga PRIA tegevusega kanne + kustutatud kannete PRIA-sse jäänud osad.
import { prisma } from '../db.ts';
import { loadEntryContexts } from './context.ts';
import { loadClassifierIndex } from './classifiers.ts';
import { buildActivity, type Blocker } from './buildActivity.ts';
import { entryStatus, type EntryStatus, type SyncRow } from './plan.ts';
import { activityHash } from './hash.ts';
import type { PriaActivityDto } from './types.ts';
import type { PriaOnlyActivity } from './fetchPria.ts';

export type OverviewRow = { key: string; entryId: string | null; fieldWorkId: string | null; syncIds: string[]; seasonId: number | null; fieldName: string; workName: string; date: string; areaHa: number | null; parts: number; status: EntryStatus; blockers: Blocker[]; errors: string[]; sentAt: string | null; adjusted: boolean };
const errorsOf = (rows: SyncRow[]) => rows.filter((s) => s.status === 'ERROR').flatMap((s) => ((s.lastErrors as { kirjeldus?: string }[] | null) ?? []).map((e) => e.kirjeldus ?? ''));
/** PRIA salvestas saadetust erineva sisu (juhend: võrdle sisendit ja väljundit) — info, mitte viga. */
const adjustedBy = (rows: { status: string; sentHash: string | null; lastResponse: unknown }[]) =>
  rows.some((s) => s.status === 'SENT' && s.lastResponse != null && s.sentHash !== null && activityHash(s.lastResponse as PriaActivityDto) !== s.sentHash);
const lastSent = (rows: { sentAt: Date | null }[]) => rows.map((r) => r.sentAt).filter(Boolean).sort().at(-1)?.toISOString() ?? null;

export async function buildOverview(year: number) {
  const [ctxs, cls, syncs, state, needsLink] = await Promise.all([
    loadEntryContexts(year), loadClassifierIndex(),
    prisma.priaActivitySync.findMany({ where: { OR: [{ year }, { workEntry: { fieldWork: { fieldSeason: { year } } } }] } }),
    prisma.priaYearState.findFirst({ where: { year } }),
    prisma.fieldSeason.count({ where: { year, priaFieldId: null } })
  ]);
  const rows: OverviewRow[] = ctxs.map((c) => {
    const own = syncs.filter((s) => s.workEntryId === c.entryId) as (SyncRow & { sentAt: Date | null; lastResponse: unknown })[];
    const built = buildActivity(c.input, cls);
    return {
      key: c.entryId, entryId: c.entryId, fieldWorkId: c.fieldWorkId, syncIds: own.map((s) => s.id), seasonId: c.seasonId, fieldName: c.fieldName, workName: c.workName, date: c.date,
      areaHa: c.input.entry.areaHa ?? c.input.season.areaHa, parts: 'parts' in built ? built.parts.length : 0,
      status: entryStatus(built, c.priaExcluded, own), blockers: 'blockers' in built ? built.blockers : [], errors: errorsOf(own), sentAt: lastSent(own), adjusted: adjustedBy(own)
    };
  });
  const fieldNames = new Map((await prisma.priaField.findMany({ where: { year }, select: { exchangeId: true, fieldNo: true } })).map((f) => [f.exchangeId, f.fieldNo]));
  for (const s of syncs.filter((x) => x.workEntryId === null && x.status === 'PENDING_DELETE')) {
    const p = s.sentPayload as { tegevus?: string; algus?: number; pindala?: number } | null;
    rows.push({ key: s.id, entryId: null, fieldWorkId: null, syncIds: [s.id], seasonId: null, fieldName: fieldNames.get(s.priaFieldExchangeId ?? '') ?? '–',
      workName: cls.name('TEGEVUS', p?.tegevus ?? '') ?? p?.tegevus ?? '–', date: p?.algus ? new Date(p.algus).toISOString().slice(0, 10) : '', areaHa: p?.pindala ?? null,
      parts: 1, status: 'PENDING_DELETE', blockers: [], errors: errorsOf([s as SyncRow]), sentAt: s.sentAt?.toISOString() ?? null, adjusted: false });
  }
  return { rows, fetchedAt: state?.fetchedAt.toISOString() ?? null, fetchedBy: state?.fetchedBy ?? null, needsLink, priaOnly: (state?.priaOnly ?? []) as PriaOnlyActivity[] };
}

export async function entryPriaState(entryId: string) {
  const e = await prisma.workEntry.findUnique({ where: { id: entryId }, select: { fieldWork: { select: { fieldSeason: { select: { year: true } } } } } });
  if (!e) return null;
  const [c] = await loadEntryContexts(e.fieldWork.fieldSeason.year, [entryId]);
  if (!c) return null; // töötüübil pole PRIA tegevust
  const own = (await prisma.priaActivitySync.findMany({ where: { workEntryId: entryId } })) as (SyncRow & { sentAt: Date | null })[];
  const built = buildActivity(c.input, await loadClassifierIndex());
  return { status: entryStatus(built, c.priaExcluded, own), blockers: 'blockers' in built ? built.blockers : [], errors: errorsOf(own), sentAt: lastSent(own) };
}
```

`src/server/pria/registryMatch.test.ts`:
```ts
import { describe, it, expect } from 'vitest';
import { matchByName } from './registryMatch';

describe('matchByName', () => {
  const reg = [{ id: 'r1', name: 'Roundup Flex', regNo: '0412' }, { id: 'r2', name: 'Roundup Powermax', regNo: '0500' }, { id: 'r3', name: 'Balaya', regNo: '792' }];
  it('täpne nimi → EXACT; nimi algab registri nimega → LIKELY; mitmetähenduslik → puudub', () => {
    expect(matchByName('BALAYA', reg)).toEqual({ id: 'r3', name: 'Balaya', regNo: '792', confidence: 'EXACT' });
    expect(matchByName('Balaya 5L', reg)).toMatchObject({ id: 'r3', confidence: 'LIKELY' });
    expect(matchByName('Roundup', reg)).toBeNull();
  });
});
```
`src/server/pria/registryMatch.ts`:
```ts
// src/server/pria/registryMatch.ts — artiklite (taimekaitsevahendid, väetised) ja sortide nimevasted PRIA registritega.
// Pakkumine; inimene kinnitab. EXACT = sama nimi; LIKELY = artikli nimi algab registri nimega (nt pakendi suurus lõpus).
import { prisma } from '../db.ts';
import { nameKey } from '../../services/pria.ts';

type Reg = { id: string; name: string; regNo: string };
export type RegistryMatch = { kind: 'PLANT_PROTECTION' | 'FERTILIZER' | 'VARIETY'; targetId: string; targetName: string; registryId: string; registryName: string; regNo: string; confidence: 'EXACT' | 'LIKELY' };

export function matchByName(name: string, reg: Reg[]): (Reg & { confidence: 'EXACT' | 'LIKELY' }) | null {
  const k = nameKey(name);
  const exact = reg.filter((r) => nameKey(r.name) === k);
  if (exact.length === 1) return { ...exact[0], confidence: 'EXACT' };
  const likely = reg.filter((r) => k.startsWith(`${nameKey(r.name)} `));
  return likely.length === 1 ? { ...likely[0], confidence: 'LIKELY' } : null;
}

export async function suggestRegistryMatches(): Promise<RegistryMatch[]> {
  const [articles, varieties, tkv, fert, sorts] = await Promise.all([
    prisma.article.findMany({ where: { isActive: true, priaOffRegister: false, priaPlantProtectionId: null, priaFertilizerId: null }, select: { id: true, name: true, priaRegister: true } }),
    prisma.cropVariety.findMany({ where: { isActive: true, priaVarietyId: null }, select: { id: true, name: true } }),
    prisma.priaPlantProtectionProduct.findMany({ where: { activeInRegister: true }, select: { id: true, name: true, regNo: true } }),
    prisma.priaFertilizer.findMany({ where: { activeInRegister: true }, select: { id: true, name: true, regNo: true } }),
    prisma.priaVariety.findMany({ where: { activeInRegister: true }, select: { id: true, name: true, srid: true } })
  ]);
  const out: RegistryMatch[] = [];
  for (const a of articles) {
    const kind = /taimekaitse/i.test(a.priaRegister ?? '') ? 'PLANT_PROTECTION' : /väetis|lubi/i.test(a.priaRegister ?? '') ? 'FERTILIZER' : null;
    for (const [k, reg] of (kind ? [[kind, kind === 'PLANT_PROTECTION' ? tkv : fert]] : [['PLANT_PROTECTION', tkv], ['FERTILIZER', fert]]) as [RegistryMatch['kind'], Reg[]][]) {
      const m = matchByName(a.name, reg);
      if (m) { out.push({ kind: k, targetId: a.id, targetName: a.name, registryId: m.id, registryName: m.name, regNo: m.regNo, confidence: m.confidence }); break; }
    }
  }
  const sortReg = sorts.map((s) => ({ id: s.id, name: s.name, regNo: String(s.srid) }));
  for (const v of varieties) {
    const m = matchByName(v.name, sortReg);
    if (m) out.push({ kind: 'VARIETY', targetId: v.id, targetName: v.name, registryId: m.id, registryName: m.name, regNo: m.regNo, confidence: m.confidence });
  }
  return out.sort((a, b) => (a.confidence === b.confidence ? a.targetName.localeCompare(b.targetName, 'et') : a.confidence === 'EXACT' ? -1 : 1));
}
```
Sordi nimi registris võib korduda (sama nimi eri liigil) — siis `matchByName` tagastab `null` (pole üheselt). Run: `npx vitest run src/server/pria/registryMatch.test.ts` → PASS.

- [ ] **Step 6: API moodul**

`src/server/pria/priaApi.ts`:
```ts
// src/server/pria/priaApi.ts — /api/pria/*: õigus, isikukood, toomine, sidumine, koondvaade, saatmine, registrid.
import type { IncomingMessage, ServerResponse } from 'http';
import { prisma, authDb, requireTenantId } from '../db.ts';
import { json, parseBody } from '../http.ts';
import { sessionUserOf } from '../authGate.ts';
import { isValidPersonalCode, maskPersonalCode } from '../../services/personalCode.ts';
import { getTransport, type PriaTransport } from './transport.ts';
import { getPriaAccess, clearPriaAccess } from './access.ts';
import { fetchPriaData } from './fetchPria.ts';
import { sendToPria } from './sync.ts';
import { buildOverview, entryPriaState } from './overview.ts';
import { matchFields } from './fieldMatch.ts';
import { loadClassifierIndex } from './classifiers.ts';
import { suggestRegistryMatches } from './registryMatch.ts';

let testTransport: PriaTransport | null | undefined;
/** Testid: undefined = päris seaded, null = „väljas“, objekt = see transport. */
export function setTransportForTest(t: PriaTransport | null | undefined) { testTransport = t; }
const transportFor = async () => (testTransport !== undefined ? testTransport : getTransport(requireTenantId()));

const fail = (res: ServerResponse, message: string, status: number) => { json(res, { error: message }, status); return true; };
const yearOf = (v: unknown) => { const y = Number(v); return Number.isInteger(y) && y >= 2000 && y <= 2100 ? y : null; };
const COUNTRIES = ['EST', 'FIN', 'LVA', 'LTU'];
const SEASON_LINK = /^\/api\/pria\/field-links\/(\d{1,9})$/;
const ENTRY_STATE = /^\/api\/pria\/entry\/([\w-]{1,64})$/;

export async function handlePriaApi(req: IncomingMessage, res: ServerResponse, pathname: string, method: string, url: URL): Promise<boolean> {
  if (!pathname.startsWith('/api/pria/')) return false;
  const user = sessionUserOf(req);
  if (!user) return fail(res, 'Sisselogimine on vajalik', 401);
  const priaUser = () => ({ country: user.personalCodeCountry, personalCode: user.personalCode! });
  const access = async () => getPriaAccess(user, await transportFor());

  if (pathname === '/api/pria/access' && method === 'GET') return json(res, await access()), true;

  if (pathname === '/api/pria/personal-code' && method === 'PUT') {
    const b = await parseBody(req, 2_000);
    const code = b?.personalCode == null || b.personalCode === '' ? null : String(b.personalCode).trim();
    const country = COUNTRIES.includes(b?.country) ? b.country : 'EST';
    if (code && !isValidPersonalCode(code, country)) return fail(res, 'Isikukood on vigane', 400);
    await prisma.user.update({ where: { id: user.id }, data: { personalCode: code, personalCodeCountry: country } });
    clearPriaAccess(user.id);
    return json(res, { personalCodeMasked: code ? maskPersonalCode(code) : null }), true;
  }

  if (pathname === '/api/pria/client' && method === 'POST') {
    if (!user.isAdmin) return fail(res, 'Ainult admin saab PRIA kliendi valida', 403);
    const a = await access();
    const id = Number((await parseBody(req, 2_000))?.clientId);
    const ok = 'clients' in a && a.clients?.some((c) => c.id === id);
    if (!ok) return fail(res, 'Seda PRIA klienti sinu esindatavate seas pole', 400);
    await authDb().tenant.update({ where: { id: requireTenantId() }, data: { priaClientId: BigInt(id) } });
    clearPriaAccess();
    return json(res, { success: true }), true;
  }

  if (pathname === '/api/pria/overview' && method === 'GET') {
    const year = yearOf(url.searchParams.get('year'));
    if (!year) return fail(res, 'Aasta puudub', 400);
    return json(res, await buildOverview(year)), true;
  }

  if (pathname === '/api/pria/fetch' && method === 'POST') {
    const year = yearOf((await parseBody(req, 2_000))?.year);
    if (!year) return fail(res, 'Aasta puudub', 400);
    const a = await access();
    if (a.state !== 'OK' && a.state !== 'VIEW_ONLY') return fail(res, a.message, 403);
    return json(res, await fetchPriaData({ year, user: priaUser(), userName: user.displayName || user.username, clientId: a.clientId, transport: (await transportFor())! })), true;
  }

  if (pathname === '/api/pria/send' && method === 'POST') {
    const b = await parseBody(req, 200_000);
    const year = yearOf(b?.year);
    const entryIds = Array.isArray(b?.entryIds) ? b.entryIds.map(String).slice(0, 2000) : [];
    const syncIds = Array.isArray(b?.syncIds) ? b.syncIds.map(String).slice(0, 2000) : [];
    if (!year) return fail(res, 'Aasta puudub', 400);
    const a = await access();
    if (a.state !== 'OK') return fail(res, a.state === 'VIEW_ONLY' ? 'Sul on PRIA-s ainult vaatamise õigus' : a.message, 403);
    return json(res, await sendToPria({ year, entryIds, syncIds, user: priaUser(), userId: user.id, clientId: a.clientId, transport: (await transportFor())! })), true;
  }

  if (pathname === '/api/pria/field-links' && method === 'GET') {
    const year = yearOf(url.searchParams.get('year'));
    if (!year) return fail(res, 'Aasta puudub', 400);
    const [seasons, priaFields] = await Promise.all([
      prisma.fieldSeason.findMany({ where: { year }, include: { field: { select: { name: true, fieldCode: true } } }, orderBy: { id: 'asc' } }),
      prisma.priaField.findMany({ where: { year }, orderBy: { fieldNo: 'asc' } })
    ]);
    const { suggestions } = matchFields(
      seasons.map((s) => ({ seasonId: s.id, fieldCode: s.field.fieldCode, num: s.num, geometry: s.geometry, priaFieldId: s.priaFieldId, priaLinkMode: s.priaLinkMode })),
      priaFields.map((p) => ({ id: p.id, blockId: p.blockId, fieldNo: p.fieldNo, geometry: p.geometry })));
    return json(res, {
      seasons: seasons.map((s) => ({ seasonId: s.id, fieldName: s.field.name, num: s.num, fieldCode: s.field.fieldCode, areaHa: s.areaHa, geometry: s.geometry, priaFieldId: s.priaFieldId, linkMode: s.priaLinkMode })),
      priaFields: priaFields.map((p) => ({ id: p.id, fieldNo: p.fieldNo, blockId: p.blockId, areaHa: p.areaHa, geometry: p.geometry })),
      suggestions
    }), true;
  }

  const link = SEASON_LINK.exec(pathname);
  if (link && method === 'PUT') {
    const b = await parseBody(req, 2_000);
    const priaFieldId = b?.priaFieldId ? String(b.priaFieldId) : null;
    const mode = b?.mode === 'CONFIRMED' ? 'CONFIRMED' : 'MANUAL';
    const season = await prisma.fieldSeason.findUnique({ where: { id: Number(link[1]) }, select: { id: true, year: true } });
    if (!season) return fail(res, 'Hooaega ei leitud', 404);
    if (priaFieldId) {
      const pf = await prisma.priaField.findUnique({ where: { id: priaFieldId }, select: { year: true } });
      if (!pf || pf.year !== season.year) return fail(res, 'PRIA põldu ei leitud', 404);
      await prisma.fieldSeason.updateMany({ where: { priaFieldId, id: { not: season.id } }, data: { priaFieldId: null, priaLinkMode: null } });
    }
    await prisma.fieldSeason.update({ where: { id: season.id }, data: { priaFieldId, priaLinkMode: priaFieldId ? mode : null } });
    return json(res, { success: true }), true;
  }

  const es = ENTRY_STATE.exec(pathname);
  if (es && method === 'GET') return json(res, await entryPriaState(es[1])), true;

  if (pathname === '/api/pria/classifier' && method === 'GET') {
    return json(res, (await loadClassifierIndex()).list(String(url.searchParams.get('group') ?? ''))), true;
  }

  if (pathname === '/api/pria/registry' && method === 'GET') {
    const q = String(url.searchParams.get('q') ?? '').trim();
    const kind = url.searchParams.get('kind');
    const where = { ...(q ? { name: { contains: q, mode: 'insensitive' as const } } : {}) };
    if (kind === 'PLANT_PROTECTION') return json(res, (await prisma.priaPlantProtectionProduct.findMany({ where, take: 30, orderBy: [{ activeInRegister: 'desc' }, { name: 'asc' }] }))
      .map((r) => ({ id: r.id, name: r.name, regNo: r.regNo, detail: [r.kind, r.activeIngredients].filter(Boolean).join(' · '), active: r.activeInRegister }))), true;
    if (kind === 'FERTILIZER') return json(res, (await prisma.priaFertilizer.findMany({ where, take: 30, orderBy: [{ activeInRegister: 'desc' }, { name: 'asc' }] }))
      .map((r) => ({ id: r.id, name: r.name, regNo: r.regNo, detail: r.kind ?? '', active: r.activeInRegister }))), true;
    if (kind === 'VARIETY') return json(res, (await prisma.priaVariety.findMany({ where, take: 30, orderBy: [{ activeInRegister: 'desc' }, { name: 'asc' }] }))
      .map((r) => ({ id: r.id, name: r.name, regNo: String(r.srid), detail: r.species ?? '', active: r.activeInRegister }))), true;
    return fail(res, 'Tundmatu register', 400);
  }

  if (pathname === '/api/pria/registry-matches') {
    if (!user.isAdmin) return fail(res, 'Ainult admin', 403);
    if (method === 'GET') return json(res, await suggestRegistryMatches()), true;
    if (method === 'POST') {
      const b = await parseBody(req, 200_000);
      const items: { kind: string; targetId: string; registryId: string }[] = Array.isArray(b?.items) ? b.items.slice(0, 2000) : [];
      let updated = 0;
      for (const it of items) {
        if (it.kind === 'PLANT_PROTECTION') updated += (await prisma.article.updateMany({ where: { id: String(it.targetId) }, data: { priaPlantProtectionId: String(it.registryId) } })).count;
        else if (it.kind === 'FERTILIZER') updated += (await prisma.article.updateMany({ where: { id: String(it.targetId) }, data: { priaFertilizerId: String(it.registryId) } })).count;
        else if (it.kind === 'VARIETY') updated += (await prisma.cropVariety.updateMany({ where: { id: String(it.targetId) }, data: { priaVarietyId: String(it.registryId) } })).count;
      }
      return json(res, { updated }), true;
    }
  }
  return false;
}
```
Märkus: `sessionUserOf` tagastab kasutaja andmebaasi rea (`DbUser`), seega `personalCode`/`personalCodeCountry` on olemas pärast Task 1 `prisma generate`-i. Tugisessiooni kirjutuskeeld: vaata, kuidas `fieldWorks.ts` POST-id tugisessiooni keelavad (`SUPPORT_READ_ONLY`); kui see on üldine `authGate`-is, pole siin midagi teha.

`src/server/apiHandler.ts`: import `handlePriaApi` ja lisa rida `if (await handlePriaApi(req, res, pathname, method, url)) return;` ridade `handleWeather` / `handleAttachments` kõrvale (rida ~476).

`src/server/authGate.ts` `authUserPayload`: lisa `personalCodeMasked: u.personalCode ? maskPersonalCode(u.personalCode) : null, personalCodeCountry: u.personalCodeCountry`. `src/types/auth.ts` `AuthUser`: `personalCodeMasked: string | null; personalCodeCountry: string;`. Kontrolli, et admin kasutajate loend (`adminUsers.ts`) ei tagasta `personalCode`-i (kasutab `select` — kui ei, lisa välistus).

- [ ] **Step 7: Kirjuta API test**

`src/server/pria/priaApi.test.ts` (muster nagu `harvestLotsApi.test.ts`; `handlePriaApi` + `handleFieldWorks`):
```ts
// /api/pria/* aseainega: isikukood → õigus → toomine → koondvaade → saatmine; vaatamisõigusega saata ei saa.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Readable } from 'stream';
import type { IncomingMessage, ServerResponse } from 'http';
import { prisma, authDb, runAsTenant } from '../db';
import { setSessionUserForTest } from '../authGate';
import { handlePriaApi, setTransportForTest } from './priaApi';
import { handleFieldWorks } from '../fieldWorks';
import { MockPriaTransport } from './mockTransport';
import { clearPriaAccess } from './access';
import { lestToWgs } from './geometry';

const T = `test-tenant-priaapi-${process.pid}`;
const run = <R>(fn: () => Promise<R>) => runAsTenant(T, fn);
const lestSq: GeoJSON.Polygon = { type: 'Polygon', coordinates: [[[600000, 6500000], [600500, 6500000], [600500, 6500500], [600000, 6500500], [600000, 6500000]]] };
let user: any;
let entryId = '';
const mock = new MockPriaTransport();

async function call(method: string, path: string, body?: unknown, handler = handlePriaApi) {
  const raw = body === undefined ? '' : JSON.stringify(body);
  const req = Object.assign(Readable.from(raw ? [Buffer.from(raw)] : []), { method, url: path, headers: { host: 'localhost', 'content-type': 'application/json' }, socket: {} }) as unknown as IncomingMessage;
  const fresh = await authDb().user.findUniqueOrThrow({ where: { id: user.id } });
  setSessionUserForTest(req, fresh);
  const out = { status: 200, body: '' };
  const res = { statusCode: 200, setHeader() {}, writeHead(code: number) { out.status = code; }, end(chunk?: string) { out.body += chunk ?? ''; out.status = (res as any).statusCode; } } as unknown as ServerResponse;
  const url = new URL(path, 'http://localhost');
  await run(() => handler(req, res, url.pathname, method, url));
  return { status: out.status, json: out.body ? JSON.parse(out.body) : null };
}

beforeAll(async () => {
  setTransportForTest(mock);
  await authDb().tenant.create({ data: { id: T, name: 'API Talu OÜ', registryCode: '12345678' } });
  user = await authDb().user.create({ data: { username: `priaapi-${process.pid}`, passwordHash: '', isAdmin: true, tenantId: T } });
  mock.representedList = [{ id: 5, nimi: 'API Talu OÜ', registrikood: '12345678', isikukood: null, onVaatamiseOigus: true, onSisestamiseOigus: true, onEsitamineOigus: false, onTaielikVolitus: false }];
  mock.fieldsByYear.set(2026, [{ aasta: 2026, andmevahetuseId: '11111111-1111-4111-8111-111111111111', geom: lestSq, massiivXyId: '64812345678', poldNr: '1', poldPindala: 25, pollukultuur: null }]);
  await prisma.priaClassifier.upsert({ where: { group_code: { group: 'TEGEVUS', code: 'KYNDMINE' } }, update: {}, create: { group: 'TEGEVUS', code: 'KYNDMINE', name: 'Kündmine', source: 'SEED' } });
  await run(async () => {
    const field = await prisma.field.create({ data: { num: '1', name: 'Kodu', fieldCode: '64812345678' } });
    const fs = await prisma.fieldSeason.create({ data: { fieldId: field.id, year: 2026, num: '1', areaHa: 25, crop: 'Nisu', geometry: lestToWgs(lestSq) as any } });
    const wt = await prisma.workType.create({ data: { name: 'Künd', phase: 'PREPARATION', priaCode: 'Kündmine' } });
    const fw = await prisma.fieldWork.create({ data: { fieldSeasonId: fs.id, workTypeId: wt.id, phase: 'PREPARATION' } });
    entryId = (await prisma.workEntry.create({ data: { fieldWorkId: fw.id, date: new Date('2026-04-02T00:00:00Z') } })).id;
  });
});

afterAll(async () => {
  setTransportForTest(undefined);
  clearPriaAccess();
  await run(async () => {
    await prisma.priaActivitySync.deleteMany({}); await prisma.priaYearState.deleteMany({});
    await prisma.workEntryLine.deleteMany({}); await prisma.workEntry.deleteMany({}); await prisma.fieldWork.deleteMany({}); await prisma.workType.deleteMany({});
    await prisma.fieldSeason.deleteMany({}); await prisma.field.deleteMany({}); await prisma.priaField.deleteMany({});
  });
  await authDb().user.delete({ where: { id: user.id } });
  await authDb().tenant.delete({ where: { id: T } });
});

describe('/api/pria', () => {
  it('isikukood: vale 400, õige salvestub maskituna', async () => {
    expect((await call('GET', '/api/pria/access')).json.state).toBe('NO_PERSONAL_CODE');
    expect((await call('PUT', '/api/pria/personal-code', { personalCode: '37605030298', country: 'EST' })).status).toBe(400);
    expect((await call('PUT', '/api/pria/personal-code', { personalCode: '37605030299', country: 'EST' })).json).toEqual({ personalCodeMasked: '3760******9' });
    expect((await call('GET', '/api/pria/access')).json).toMatchObject({ state: 'OK', clientId: 5 });
  });

  it('enne toomist saata ei saa; toomine seob; koondvaade näitab valmis kannet; saatmine', async () => {
    expect((await call('POST', '/api/pria/send', { year: 2026, entryIds: [entryId] })).status).toBe(409);
    expect((await call('POST', '/api/pria/fetch', { year: 2026 })).json).toMatchObject({ fields: 1, autoLinked: 1 });
    const ov = await call('GET', '/api/pria/overview?year=2026');
    expect(ov.json.rows.map((r: any) => [r.entryId, r.status])).toEqual([[entryId, 'READY']]);
    expect((await call('POST', '/api/pria/send', { year: 2026, entryIds: [entryId] })).json).toMatchObject({ added: 1, aborted: null });
    expect((await call('GET', `/api/pria/entry/${entryId}`)).json.status).toBe('SENT');
  });

  it('kande salvestus ilma PRIA väljadeta ei kustuta välja jätmise märget', async () => {
    await run(() => prisma.workEntry.update({ where: { id: entryId }, data: { priaExcluded: true } }));
    const r = await call('PUT', `/api/work-entries/${entryId}`, { date: '2026-04-02', articles: [] }, handleFieldWorks as any);
    expect(r.status).toBe(200);
    expect((await run(() => prisma.workEntry.findUniqueOrThrow({ where: { id: entryId } }))).priaExcluded).toBe(true);
  });

  it('vaatamisõigusega saata ei saa (403)', async () => {
    mock.representedList[0].onSisestamiseOigus = false;
    clearPriaAccess();
    expect((await call('POST', '/api/pria/send', { year: 2026, entryIds: [entryId] })).status).toBe(403);
  });
});
```
(`/api/work-entries` PUT keha nõudeid kontrolli `fieldWorks.ts` `resolveEntryInput`-ist; kui `date` vorm on teine — nt `pp.kk.aaaa` —, kasuta seda.)

- [ ] **Step 8: Käivita**

Run: `ssh … 'cd /home/debian/teris && npx tsc --noEmit -p tsconfig.app.json && npx vitest run src/services/personalCode.test.ts src/server/pria src/server/auth.test.ts src/server/harvestLotsApi.test.ts'`
Expected: tüübivigu pole, kõik PASS.

- [ ] **Step 9: Commit**

```bash
ssh … 'cd /home/debian/teris && git add src/services/personalCode.ts src/services/personalCode.test.ts src/server src/types && git commit -m "feat(pria): isikukood, PRIA õigus ja /api/pria teekonnad

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"'
```

---
### Task 9: Kliendi API, isikukoodi dialoog ja Põllutööd → PRIA koondvaade

**Files:**
- Create: `src/types/pria.ts`, `src/components/WorksTabs.tsx`, `src/components/pria/PriaExportView.tsx`, `src/components/pria/PriaStatusBadge.tsx`, `src/components/pria/PriaFieldLinkDialog.tsx`, `src/components/pria/ShapePreview.tsx`, `src/components/pria/PersonalCodeDialog.tsx`
- Create: `src/components/pria/priaStatus.ts` + `priaStatus.test.ts` (sildid ja filtreerimine — puhas loogika)
- Modify: `src/services/api.ts`, `src/App.tsx` (vaade `works`), `src/components/UserMenu.tsx`

**Interfaces:**
- Consumes: `/api/pria/*` (Task 8); `formatDate`, `formatDateTimeTallinn` (`src/services/dateFormat.ts`); `formatQty` (`src/services/units.ts`); `FilterClear`, `FilterSelect`, `Tabs`, `Table`, `Badge`, `Button`, `Checkbox`, `Dialog`, `Alert`, `EmptyState` (`src/components/ui/`).
- Produces:
  - `src/types/pria.ts`: `PriaAccess`, `PriaEntryStatus`, `PriaBlocker`, `PriaOverviewRow`, `PriaOverview`, `PriaFetchSummary`, `PriaSendResult`, `PriaFieldLinks`, `PriaRegistryItem`, `PriaRegistryMatch`, `PriaClassifierOption` (samad kujud mis serveris)
  - `api.pria*` meetodid (allpool)
  - `PRIA_STATUS_META: Record<PriaEntryStatus, { label: string; tone: BadgeTone }>`; `filterRows(rows, f)`, `sendCounts(rows, selectedKeys)`
  - `<WorksTabs board={ReactNode} year={number} onSelectYear onOpenWork={(fieldWorkId: string) => void} />`
  - `<PriaStatusBadge status />`, `<PersonalCodeDialog open onOpenChange />`

- [ ] **Step 1: Tüübid ja API meetodid**

`src/types/pria.ts` — kopeeri serveri tüüpide kujud (ilma serveri importideta):
```ts
// src/types/pria.ts — PRIA ekspordi API tüübid (server: src/server/pria/*).
export type PriaEntryStatus = 'READY' | 'CHANGED' | 'SENT' | 'ERROR' | 'BLOCKED' | 'PENDING_DELETE' | 'EXCLUDED';
export type PriaBlocker = { message: string; target: 'ENTRY' | 'ARTICLE' | 'FIELD_LINK' | 'WORK_TYPE'; articleId?: string };
export type PriaAccess =
  | { state: 'OK' | 'VIEW_ONLY'; clientId: number; clientName: string; rights: string; senderName: string }
  | { state: 'NOT_CONFIGURED' | 'NO_PERSONAL_CODE' | 'NO_CLIENT' | 'NO_RIGHTS' | 'UNAVAILABLE'; message: string; clients?: { id: number; name: string; registryCode: string | null }[] };
export type PriaOverviewRow = { key: string; entryId: string | null; fieldWorkId: string | null; syncIds: string[]; seasonId: number | null; fieldName: string; workName: string; date: string;
  areaHa: number | null; parts: number; status: PriaEntryStatus; blockers: PriaBlocker[]; errors: string[]; sentAt: string | null; adjusted: boolean };
export type PriaOnlyActivity = { exchangeId: string; fieldExchangeId: string; fieldNo: string | null; tegevus: string; tegevusName: string | null; date: string; pindala: number };
export type PriaOverview = { rows: PriaOverviewRow[]; fetchedAt: string | null; fetchedBy: string | null; needsLink: number; priaOnly: PriaOnlyActivity[] };
export type PriaFetchSummary = { fields: number; autoLinked: number; unlinkedRemoved: number; needsLink: number; activitiesLinked: number; priaOnly: number };
export type PriaSendResult = { added: number; updated: number; deleted: number; failed: number; skipped: number; aborted: string | null; errors: { workEntryId: string | null; message: string }[] };
export type PriaFieldLinks = {
  seasons: { seasonId: number; fieldName: string; num: string | null; fieldCode: string; areaHa: number; geometry: GeoJSON.Geometry; priaFieldId: string | null; linkMode: 'AUTO' | 'CONFIRMED' | 'MANUAL' | null }[];
  priaFields: { id: string; fieldNo: string; blockId: string | null; areaHa: number; geometry: GeoJSON.Geometry }[];
  suggestions: { seasonId: number; priaFieldId: string; overlap: number; sameNumber: boolean }[];
};
export type PriaRegistryKind = 'PLANT_PROTECTION' | 'FERTILIZER' | 'VARIETY';
export type PriaRegistryItem = { id: string; name: string; regNo: string; detail: string; active: boolean };
export type PriaRegistryMatch = { kind: PriaRegistryKind; targetId: string; targetName: string; registryId: string; registryName: string; regNo: string; confidence: 'EXACT' | 'LIKELY' };
export type PriaClassifierOption = { code: string; name: string };
export type PriaEntryState = { status: PriaEntryStatus; blockers: PriaBlocker[]; errors: string[]; sentAt: string | null } | null;
```
`src/services/api.ts` — `api` objekti lõppu, olemasoleva `apiFetch` / `jsonInit` / `jsonOrThrow` mustriga:
```ts
  async priaAccess(): Promise<PriaAccess> { return jsonOrThrow(await apiFetch('/api/pria/access'), 'PRIA ühenduse olek pole saadaval'); },
  async priaSetPersonalCode(personalCode: string | null, country: string): Promise<{ personalCodeMasked: string | null }> {
    return jsonOrThrow(await apiFetch('/api/pria/personal-code', jsonInit('PUT', { personalCode, country })), 'Isikukoodi salvestamine ebaõnnestus');
  },
  async priaChooseClient(clientId: number): Promise<void> { await jsonOrThrow(await apiFetch('/api/pria/client', jsonInit('POST', { clientId })), 'PRIA kliendi valik ebaõnnestus'); },
  async priaOverview(year: number): Promise<PriaOverview> { return jsonOrThrow(await apiFetch(`/api/pria/overview?year=${year}`), 'PRIA koondvaade pole saadaval'); },
  async priaFetch(year: number): Promise<PriaFetchSummary> { return jsonOrThrow(await apiFetch('/api/pria/fetch', jsonInit('POST', { year })), 'PRIA andmete toomine ebaõnnestus'); },
  async priaSend(year: number, entryIds: string[], syncIds: string[]): Promise<PriaSendResult> {
    return jsonOrThrow(await apiFetch('/api/pria/send', jsonInit('POST', { year, entryIds, syncIds })), 'PRIA-sse saatmine ebaõnnestus');
  },
  async priaFieldLinks(year: number): Promise<PriaFieldLinks> { return jsonOrThrow(await apiFetch(`/api/pria/field-links?year=${year}`), 'Põldude sidumine pole saadaval'); },
  async priaLinkField(seasonId: number, priaFieldId: string | null, mode: 'CONFIRMED' | 'MANUAL'): Promise<void> {
    await jsonOrThrow(await apiFetch(`/api/pria/field-links/${seasonId}`, jsonInit('PUT', { priaFieldId, mode })), 'Põllu sidumine ebaõnnestus');
  },
  async priaEntryState(entryId: string): Promise<PriaEntryState> { return jsonOrThrow(await apiFetch(`/api/pria/entry/${encodeURIComponent(entryId)}`), 'PRIA olek pole saadaval'); },
  async priaClassifier(group: string): Promise<PriaClassifierOption[]> { return jsonOrThrow(await apiFetch(`/api/pria/classifier?group=${encodeURIComponent(group)}`), 'PRIA klassifikaator pole saadaval'); },
  async priaRegistry(kind: PriaRegistryKind, q: string): Promise<PriaRegistryItem[]> {
    return jsonOrThrow(await apiFetch(`/api/pria/registry?kind=${kind}&q=${encodeURIComponent(q)}`), 'PRIA register pole saadaval');
  },
  async priaRegistryMatches(): Promise<PriaRegistryMatch[]> { return jsonOrThrow(await apiFetch('/api/pria/registry-matches'), 'Registrivasted pole saadaval'); },
  async priaApplyRegistryMatches(items: { kind: PriaRegistryKind; targetId: string; registryId: string }[]): Promise<{ updated: number }> {
    return jsonOrThrow(await apiFetch('/api/pria/registry-matches', jsonInit('POST', { items })), 'Registrivastete salvestamine ebaõnnestus');
  },
```
Kontrolli `jsonOrThrow` signatuuri (rida ~1037) — kui see võtab argumente teises järjekorras, kohanda.

- [ ] **Step 2: Staatuste loogika (test + kood)**

`src/components/pria/priaStatus.test.ts`:
```ts
import { describe, it, expect } from 'vitest';
import { filterRows, sendCounts, PRIA_STATUS_META } from './priaStatus';
import type { PriaOverviewRow } from '../../types/pria';

const row = (key: string, status: PriaOverviewRow['status'], over: Partial<PriaOverviewRow> = {}): PriaOverviewRow =>
  ({ key, entryId: key, fieldWorkId: 'w', syncIds: [], seasonId: 1, fieldName: 'Kodu', workName: 'Künd', date: '2026-04-01', areaHa: 1, parts: 1, status, blockers: [], errors: [], sentAt: null, adjusted: false, ...over });

describe('priaStatus', () => {
  it('sildid eesti keeles', () => {
    expect(Object.values(PRIA_STATUS_META).map((m) => m.label)).toEqual(['Valmis saatma', 'Muutunud', 'Saadetud', 'Viga', 'Puudub andmeid', 'Kustutamisel', 'Välja jäetud']);
  });
  it('filter staatuse, põllu ja töö järgi', () => {
    const rows = [row('a', 'READY'), row('b', 'SENT', { fieldName: 'Mets' }), row('c', 'READY', { workName: 'Külv' })];
    expect(filterRows(rows, { status: 'READY', field: '', work: '' }).map((r) => r.key)).toEqual(['a', 'c']);
    expect(filterRows(rows, { status: '', field: 'Mets', work: '' }).map((r) => r.key)).toEqual(['b']);
    expect(filterRows(rows, { status: '', field: '', work: 'Külv' }).map((r) => r.key)).toEqual(['c']);
  });
  it('kinnituse loendurid: lisatakse / kirjutatakse üle / kustutatakse; takistused ja saadetud ei loe', () => {
    const rows = [row('a', 'READY', { parts: 2 }), row('b', 'CHANGED'), row('c', 'ERROR'), row('d', 'PENDING_DELETE'), row('e', 'BLOCKED'), row('f', 'SENT')];
    expect(sendCounts(rows, new Set(['a', 'b', 'c', 'd', 'e', 'f']))).toEqual({ add: 2, update: 2, remove: 1, total: 4 });
  });
});
```
`src/components/pria/priaStatus.ts`:
```ts
// src/components/pria/priaStatus.ts — PRIA koondvaate staatuste sildid, filter ja saatmise kinnituse loendurid.
import type { PriaEntryStatus, PriaOverviewRow } from '../../types/pria';
import type { BadgeTone } from '../ui/Badge';

export const PRIA_STATUS_META: Record<PriaEntryStatus, { label: string; tone: BadgeTone }> = {
  READY: { label: 'Valmis saatma', tone: 'info' },
  CHANGED: { label: 'Muutunud', tone: 'warning' },
  SENT: { label: 'Saadetud', tone: 'success' },
  ERROR: { label: 'Viga', tone: 'danger' },
  BLOCKED: { label: 'Puudub andmeid', tone: 'neutral' },
  PENDING_DELETE: { label: 'Kustutamisel', tone: 'warning' },
  EXCLUDED: { label: 'Välja jäetud', tone: 'neutral' }
};
/** Saadetavad staatused (märkeruut aktiivne). */
export const SENDABLE: ReadonlySet<PriaEntryStatus> = new Set(['READY', 'CHANGED', 'ERROR', 'PENDING_DELETE']);

export type RowFilter = { status: PriaEntryStatus | ''; field: string; work: string };
export const filterRows = (rows: PriaOverviewRow[], f: RowFilter) =>
  rows.filter((r) => (!f.status || r.status === f.status) && (!f.field || r.fieldName === f.field) && (!f.work || r.workName === f.work));

/** Ligikaudne (osade tasemel täpne arv selgub serveris): uus = READY osad; ERROR loetakse ülekirjutuseks. */
export function sendCounts(rows: PriaOverviewRow[], selected: Set<string>) {
  let add = 0, update = 0, remove = 0;
  for (const r of rows) {
    if (!selected.has(r.key) || !SENDABLE.has(r.status)) continue;
    if (r.status === 'READY') add += r.parts;
    else if (r.status === 'PENDING_DELETE') remove += 1;
    else update += Math.max(1, r.parts);
  }
  return { add, update, remove, total: add + update + remove };
}
```
Kontrolli `Badge` tooni nimesid (`src/components/ui/Badge.tsx`, `BadgeTone`); kasuta olemasolevaid (nt kui `danger` asemel on `destructive`). Run: `npx vitest run src/components/pria/priaStatus.test.ts` → PASS.

- [ ] **Step 3: Isikukoodi dialoog ja kasutajamenüü**

`src/components/pria/PersonalCodeDialog.tsx`: `Dialog` pealkirjaga „PRIA isikukood“; selgitus „Isikukoodiga saadad Terisest andmeid PRIA e-põlluraamatusse. Seda ei näe teised kasutajad.“; `Select` riik (`Eesti`, `Soome`, `Läti`, `Leedu` → `EST`/`FIN`/`LVA`/`LTU`); `Input` isikukood (`inputMode="numeric"`, `autoComplete="off"`); kui `user.personalCodeMasked` olemas, näita „Salvestatud: 3760******9“ ja nuppu „Eemalda“ (`api.priaSetPersonalCode(null, country)`). „Salvesta“ → `api.priaSetPersonalCode(code, country)`; vea korral `Alert` serveri teatega; õnnestumisel kutsu `onSaved(masked)` ja sulge. Kliendipoolne kiirkontroll `isValidPersonalCode` (`src/services/personalCode.ts`) enne saatmist.

`src/components/UserMenu.tsx`: lisa `DropdownMenuItem` „PRIA isikukood“ (ikoon nagu teistel, nt `IdCard` lucide-react'ist) pärast „Muuda parooli“ ning prop `onOpenPersonalCode`. `App.tsx`-is hoia `personalCodeOpen` olekut ja renderda `PersonalCodeDialog`; `onSaved` uuendab `user` olekut (`setUser({ ...user, personalCodeMasked })`).

- [ ] **Step 4: Vahelehed Põllutööde vaates**

`src/components/WorksTabs.tsx`:
```tsx
// src/components/WorksTabs.tsx — Põllutööd: „Tööd“ (tahvel) | „PRIA“ (e-põlluraamatusse saatmine).
import { lazy, Suspense, useState, type ReactNode } from 'react';
import { Tabs, TabsList, TabsTrigger, TabsContent } from './ui/Tabs';

const PriaExportView = lazy(() => import('./pria/PriaExportView').then((m) => ({ default: m.PriaExportView })));

export function WorksTabs({ board, year, availableYears, onSelectYear, onOpenWork }: {
  board: ReactNode; year: number; availableYears: number[]; onSelectYear: (y: number) => void; onOpenWork: (fieldWorkId: string) => void;
}) {
  const [tab, setTab] = useState<'board' | 'pria'>('board');
  return (
    <Tabs activationMode="manual" value={tab} onValueChange={(v) => setTab(v as 'board' | 'pria')}>
      <TabsList>
        <TabsTrigger value="board">Tööd</TabsTrigger>
        <TabsTrigger value="pria">PRIA</TabsTrigger>
      </TabsList>
      <TabsContent value="board">{board}</TabsContent>
      <TabsContent value="pria">
        {tab === 'pria' && (
          <Suspense fallback={null}>
            <PriaExportView year={year} availableYears={availableYears} onSelectYear={onSelectYear} onOpenWork={(id) => { setTab('board'); onOpenWork(id); }} />
          </Suspense>
        )}
      </TabsContent>
    </Tabs>
  );
}
```
Vaata `ArticlesView.tsx:158` — kuidas seal `Tabs` paigutus (päis, vahed) on tehtud — ja kasuta sama klassi/paigutust. `App.tsx` rida ~1932: mähi `<FieldWorksBoard …/>` `WorksTabs`-i `board` propiks; `onOpenWork={(id) => { setWorksFocusId(id); }}` (sama olek, mida `initialWorkId` juba kasutab).

- [ ] **Step 5: Koondvaade**

`src/components/pria/PriaExportView.tsx` — struktuur (kasuta `PageHeader`, `Card`, `Table`, `FilterBar`, `FilterClear`, `FilterSelect`, `Checkbox`, `Button`, `Dialog`, `Alert`, `EmptyState`, `Badge`):

1. **Päis:** hooaja valik (`FilterSelect` `availableYears`); ühenduse rida `api.priaAccess()` järgi:
   - `OK`/`VIEW_ONLY`: „Saadad nimega {senderName} · {rights} · klient {clientName}“; `VIEW_ONLY` korral lisaks „Saatmiseks on vaja PRIA-s sisestamise õigust“.
   - `NO_PERSONAL_CODE`: teade + nupp „Lisa isikukood“ (avab `PersonalCodeDialog`).
   - `NO_CLIENT` ja `user.isAdmin`: klientide valik (`Select`) + „Kinnita“ → `api.priaChooseClient`, seejärel laadi `access` uuesti. Mitte-adminile: „Ettevõtte PRIA kliendi valib admin“.
   - `NOT_CONFIGURED`/`NO_RIGHTS`/`UNAVAILABLE`: `Alert` serveri teatega.
2. **Toomine:** nupp „Too PRIA andmed“ (aktiivne `OK`/`VIEW_ONLY` korral) → `api.priaFetch(year)`; tulemus `Alert`-is: „Põlde {fields}, automaatselt seotud {autoLinked}, olemasolevaid tegevusi seotud {activitiesLinked}, ainult PRIA-s {priaOnly}“. Kõrval „Viimati toodud {formatDateTimeTallinn(fetchedAt)} ({fetchedBy})“ või „Pole veel toodud — enne esimest saatmist too PRIA andmed“.
3. **Sidumine:** kui `needsLink > 0`: „{needsLink} põldu vajab PRIA põlluga sidumist“ + nupp „Seo põllud“ → `PriaFieldLinkDialog`.
4. **Filtrid:** `FilterBar` kolme `FilterClear`-iga (staatus `PRIA_STATUS_META` siltidest, põld, töö — valikud ridadest). Loendurid staatuste kaupa filtri kõrval (nt „Valmis saatma 12 · Muutunud 3 · Viga 1“).
5. **Tabel:** veerud ☐ | Põld | Töö | Kuupäev (`formatDate`) | Pindala ha (`num`, `formatQty`) | Staatus (`PriaStatusBadge`; osade arv > 1 → „· 2 osa“) | Põhjus (esimene takistus või viga; mitme korral „+N“ ja `title` kõigi tekstiga). Märkeruut aktiivne ainult `SENDABLE` staatustel. Päises „vali kõik nähtavad saadetavad“. Kui `adjusted`, näita staatuse all väikese tekstina „PRIA täpsustas andmeid“ (`title`: „PRIA salvestas osa väärtusi teisiti, nt täitis toote liigi registrist“). Rea klikk (mitte märkeruudul) → `onOpenWork(row.fieldWorkId)`, kui see pole `null`. Takistuse `target === 'FIELD_LINK'` → link „Seo põld“ avab sidumise dialoogi; `ARTICLE` → tekst „Paranda artiklis“ (artiklite vaade); `ENTRY` → avab töö.
6. **Saatmine:** nupud „Saada valitud ({n})“ ja „Saada kõik valmis“ (valib kõik `READY` + `CHANGED` + `ERROR` + `PENDING_DELETE` read praegusest filtrist); keelatud, kui `access.state !== 'OK'` või `fetchedAt === null`. Kinnitusdialoog: „Lisatakse {add}, kirjutatakse üle {update}, kustutatakse {remove}. Saata PRIA-sse?“ (`sendCounts`). Saatmisel `entryIds` = valitud read, kus `entryId !== null`; `syncIds` = valitud `PENDING_DELETE` read, kus `entryId === null` (nende `syncIds`). Tulemus: kui `aborted` → `Alert` (`danger`) tekstiga; muidu „Lisatud {added}, üle kirjutatud {updated}, kustutatud {deleted}, vigaseid {failed}, vahele jäetud (puuduvad andmed) {skipped}“. Seejärel laadi koondvaade uuesti.
7. **„Ainult PRIA-s“:** volditav plokk tabeli all: PRIA põld nr | Tegevus (`tegevusName ?? tegevus`) | Kuupäev | Pindala ha. Selgitus: „Need tegevused on PRIA-s, kuid Terises neile kannet ei leitud. Teris neid ei muuda ega kustuta.“

Kõik kuupäevad `formatDate`/`formatDateTimeTallinn`, numbrid `className="num"` + `formatQty`.

`src/components/pria/PriaStatusBadge.tsx`:
```tsx
import { Badge } from '../ui/Badge';
import { PRIA_STATUS_META } from './priaStatus';
import type { PriaEntryStatus } from '../../types/pria';

export function PriaStatusBadge({ status }: { status: PriaEntryStatus }) {
  const m = PRIA_STATUS_META[status];
  return <Badge tone={m.tone}>{m.label}</Badge>;
}
```
(Kohanda `Badge` propi nime vastavalt komponendile.)

- [ ] **Step 6: Põldude sidumise dialoog**

`src/components/pria/ShapePreview.tsx` — väike SVG (nt 96×96) ühe või kahe kujuga (Terise kuju `stroke` põhivärv, PRIA kuju katkendjoon), ühine raam (min/max lon/lat), lat skaleeritud `cos(lat)`-ga; ainult `Polygon`/`MultiPolygon` välisrõngad.
```tsx
// src/components/pria/ShapePreview.tsx — kahe põllukuju võrdlus (Teris vs PRIA) sidumise kinnitamiseks.
type G = GeoJSON.Geometry | null | undefined;
const rings = (g: G): number[][][] => !g ? [] : g.type === 'Polygon' ? [g.coordinates[0]] : g.type === 'MultiPolygon' ? g.coordinates.map((p) => p[0]) : [];

export function ShapePreview({ teris, pria, size = 96 }: { teris: G; pria: G; size?: number }) {
  const all = [...rings(teris), ...rings(pria)].flat();
  if (!all.length) return <div style={{ width: size, height: size }} className="rounded-sm bg-muted" />;
  const lats = all.map((p) => p[1]), lons = all.map((p) => p[0]);
  const k = Math.cos(((Math.min(...lats) + Math.max(...lats)) / 2) * Math.PI / 180);
  const minX = Math.min(...lons) * k, maxX = Math.max(...lons) * k, minY = Math.min(...lats), maxY = Math.max(...lats);
  const span = Math.max(maxX - minX, maxY - minY) || 1, pad = 4, s = (size - 2 * pad) / span;
  const path = (g: G) => rings(g).map((r) => `M${r.map(([x, y]) => `${pad + (x * k - minX) * s},${pad + (maxY - y) * s}`).join('L')}Z`).join('');
  return (
    <svg width={size} height={size} className="rounded-sm bg-muted" aria-hidden>
      <path d={path(teris)} className="fill-primary/20 stroke-primary" strokeWidth={1.5} />
      <path d={path(pria)} className="fill-none stroke-foreground" strokeWidth={1.5} strokeDasharray="4 3" />
    </svg>
  );
}
```
`src/components/pria/PriaFieldLinkDialog.tsx`: `Dialog` „Seo põllud PRIA põldudega“, laeb `api.priaFieldLinks(year)`. Kolm plokki:
1. **Kinnitada** (iga `suggestion`, mille hooaeg on sidumata): `ShapePreview` + „{fieldName} (nr {num}) ↔ PRIA põld {fieldNo}, kattuvus {Math.round(overlap*100)} %“ + nupp „Kinnita“ → `api.priaLinkField(seasonId, priaFieldId, 'CONFIRMED')`.
2. **Sidumata:** hooajad ilma `priaFieldId`-ta ja ilma pakkumiseta: `Select` vabadest PRIA põldudest („{fieldNo} · {areaHa} ha · massiiv {blockId}“) + „Seo“ → `MANUAL`.
3. **Seotud:** loend, märk „automaatne/kinnitatud/käsitsi“, nupp „Eemalda seos“ → `priaLinkField(seasonId, null, 'MANUAL')`.
Pärast iga muudatust laadi andmed uuesti; sulgemisel kutsu `onChanged()` (koondvaade laeb uuesti).

- [ ] **Step 7: Tüübikontroll, testid, ekraanipildid**

Run: `ssh … 'cd /home/debian/teris && npx tsc --noEmit -p tsconfig.app.json && npx vitest run src/components/pria'`
Expected: vigu pole, PASS.

Lülita oma arenduskeskkonnas (mitte live-platvormil, kui seal on teised ettevõtted — mälu järgi on live'i ainus kasutaja kasutaja ise; küsi enne live-seade muutmist) PRIA režiim `mock` admin vaatest, lisa enda isikukood, ava Põllutööd → PRIA, vajuta „Too PRIA andmed“, saada üks kanne. Tee `scripts/shot.mts`-ga light+dark pildid PRIA vahelehest ja sidumise dialoogist ning vaata üle: numbrid paremal, kuupäevad `pp.kk.aaaa`, filtritel X-nupp.

- [ ] **Step 8: Changelog ja commit**

```bash
ssh … 'cd /home/debian/teris && npm run note -- --type feature --area "Põllutööd" "Põllutööde kandeid saab saata PRIA e-põlluraamatusse: uus vaheleht PRIA näitab, mis on saatmiseks valmis, mis muutunud ja millest andmed puudu" && npm run note -- --type feature --area "Kasutajaliides" "Kasutajamenüüs saab lisada oma isikukoodi PRIA-sse saatmiseks" && git add src changelog/unreleased.jsonl && git commit -m "feat(pria): PRIA koondvaade, põldude sidumine ja isikukood

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"'
```

---

### Task 10: Kande vormi PRIA väljad, välja jätmine ja olek

**Files:**
- Modify: `src/components/FieldWorkEntryDialog.tsx`
- Create: `src/components/pria/PriaEntryPanel.tsx`, `src/components/pria/usePriaClassifier.ts`

**Interfaces:**
- Consumes: `api.priaEntryState`, `api.priaClassifier` (Task 9); kande väljad Task 8; `PRIA_ACTIVITY`, `FERTILIZING_METHODS` (`src/services/pria.ts`).
- Produces: `usePriaClassifier(group: string): PriaClassifierOption[]` (mälus vahemälu grupi kaupa); `<PriaEntryPanel entryId />` (staatus + takistused).

- [ ] **Step 1: Klassifikaatori konks**

`src/components/pria/usePriaClassifier.ts`:
```ts
// Klassifikaatori valikud (kasvufaas, sertifikaat, labor); üks päring grupi kohta lehe eluea jooksul.
import { useEffect, useState } from 'react';
import { api } from '../../services/api';
import type { PriaClassifierOption } from '../../types/pria';

const cache = new Map<string, Promise<PriaClassifierOption[]>>();
export function usePriaClassifier(group: string): PriaClassifierOption[] {
  const [items, setItems] = useState<PriaClassifierOption[]>([]);
  useEffect(() => {
    let alive = true;
    if (!cache.has(group)) cache.set(group, api.priaClassifier(group).catch(() => { cache.delete(group); return []; }));
    cache.get(group)!.then((x) => { if (alive) setItems(x); });
    return () => { alive = false; };
  }, [group]);
  return items;
}
```

- [ ] **Step 2: Vormi väljad töötüübi järgi**

`FieldWorkEntryDialog.tsx` (`activity = work.priaCode`): lisa olekud ja salvestuskehasse (rida ~387, `method` kõrvale) `priaExcluded`, `priaGrowthStage`, `priaHighPhosphorus`, `priaPhosphorusContent`, `priaSoilSampleYear`; materjaliridade `pria` objekti `priaSeedCertificate`, `priaTreated`, `priaResown`, `priaCatchCrop`, `priaUndersown`. Algväärtused `entry?.…`-st.

- `PRIA_ACTIVITY.PLANT_PROTECTION`: väli „Kasvufaas (BBCH)“ — `FilterSelect` `usePriaClassifier('KASVUFAAS')` valikutega (`FilterClear`-is). Kui valikuid pole (klassifikaator laadimata): `Input` vaba koodiga ja vihje „PRIA kasvufaaside loend tuleb esimesel PRIA andmete toomisel“. Vihje: „Kohustuslik alates hooajast 2027“.
- `PRIA_ACTIVITY.FERTILIZING`: olemasolev „Väetamisviis“ jääb; lisa „Suur fosfori kogus“ (`RadioGroup`: Jah / Ei, algselt määramata) ja selle „Jah“ korral „Mulla fosforisisaldus (mg/kg)“ (`NumberInput`) ning „Mullaproovi aasta“ (`NumberInput`, täisarv).
- `PRIA_ACTIVITY.SOWING`: iga materjalirea juures (seal, kus rea PRIA välju juba näidatakse — vt `PriaLinesEditor.tsx`) „Seemne sertifikaat“ (`usePriaClassifier('SERTIFIKAAT')`; kui tühi, kasuta `SEED_CATEGORIES` valikuid koodidena) ja märkeruudud „Puhitud“, „Ümberkülv“, „Vahekultuur“, „Allakülv“.
- `'Mullaproovi võtmine'`: „Labor“ — `usePriaClassifier('LABOR')` valikud, salvestatakse `method` väljale (nimi).
- Kõigil PRIA tegevusega töödel (kui `activity`): `PriaEntryPanel` ja lüliti „Ära saada PRIA-sse“ (`Checkbox`), vihje „Saadetud kanne kustutatakse PRIA-st järgmisel saatmisel“.

Puuduvad väljad ei takista salvestamist (Global Constraints / spec).

- [ ] **Step 3: Olekupaneel**

`src/components/pria/PriaEntryPanel.tsx`:
```tsx
// Kande PRIA olek: staatus, viimane saatmine, takistused/vead. Uus (salvestamata) kanne → ei näita midagi.
import { useEffect, useState } from 'react';
import { api } from '../../services/api';
import { formatDateTimeTallinn } from '../../services/dateFormat';
import type { PriaEntryState } from '../../types/pria';
import { PriaStatusBadge } from './PriaStatusBadge';

export function PriaEntryPanel({ entryId }: { entryId: string | null }) {
  const [state, setState] = useState<PriaEntryState>(null);
  useEffect(() => { if (entryId) api.priaEntryState(entryId).then(setState).catch(() => setState(null)); }, [entryId]);
  if (!entryId || !state) return null;
  const notes = [...state.blockers.map((b) => b.message), ...state.errors];
  return (
    <div className="flex flex-col gap-1 rounded-md border border-border p-2 text-sm">
      <div className="flex items-center gap-2">
        <span className="text-muted-foreground">PRIA:</span>
        <PriaStatusBadge status={state.status} />
        {state.sentAt && <span className="text-xs text-muted-foreground">saadetud {formatDateTimeTallinn(state.sentAt)}</span>}
      </div>
      {notes.length > 0 && <ul className="list-disc pl-5 text-xs text-muted-foreground">{notes.map((n) => <li key={n}>{n}</li>)}</ul>}
    </div>
  );
}
```
(Klassid kohanda `src/styles` kihtide reeglitele — vt mälu „UI komponendid“: kasuta olemasolevaid utiliite, mitte uusi CSS-faile.)

- [ ] **Step 4: Kontroll**

Run: `ssh … 'cd /home/debian/teris && npx tsc --noEmit -p tsconfig.app.json && npx vitest run src/components src/server/pria/priaApi.test.ts'`
Expected: PASS. Ava taimekaitse-, väetamis- ja külvikanne demo-režiimis, täida väljad, salvesta, ava uuesti — väärtused püsivad; PRIA vahelehel muutub staatus „Puudub andmeid“ → „Valmis saatma“. Ekraanipildid light+dark.

- [ ] **Step 5: Changelog ja commit**

```bash
ssh … 'cd /home/debian/teris && npm run note -- --type feature --area "Põllutööd" "Kande vormis on PRIA jaoks vajalikud väljad (kasvufaas, fosfor, seemne sertifikaat jm), PRIA olek ja valik „Ära saada PRIA-sse“" && git add src changelog/unreleased.jsonl && git commit -m "feat(pria): kande vormi PRIA väljad ja olek

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"'
```

---

### Task 11: Artiklite ja sortide sidumine PRIA registritega

**Files:**
- Create: `src/components/pria/PriaRegistrySelect.tsx`, `src/components/pria/PriaArticleMatchDialog.tsx`
- Modify: `src/server/fieldWorks.ts` (artikli POST/PUT ja GET: `priaPlantProtectionId`, `priaFertilizerId`, `priaOffRegister`), sordi salvestus (leia `grep -rn "cropVariety.update\|cropVariety.create" src/server`), `src/types/fieldWork.ts` (`Article`), kultuuri/sordi tüüp, `src/components/ArticleFormDialog.tsx`, `src/components/CropRegisterModal.tsx`, `src/components/ArticlesView.tsx`
- Test: `src/server/articleApi.test.ts` (lisa juhtum)

**Interfaces:**
- Consumes: `api.priaRegistry`, `api.priaRegistryMatches`, `api.priaApplyRegistryMatches` (Task 9).
- Produces: `<PriaRegistrySelect kind value onChange />` (`value: { id: string; name: string; regNo: string } | null`); artikli API väljad `priaPlantProtectionId`, `priaFertilizerId`, `priaOffRegister` + väljundis `priaRegistryName`, `priaRegNo`; sordi API `priaVarietyId` + `priaVarietyName`.

- [ ] **Step 1: Kirjuta artikli API test**

`src/server/articleApi.test.ts` — lisa olemasolevasse `describe`-i (faili `call` abifunktsiooniga):
```ts
  it('PRIA registri viide salvestub ja tuleb tagasi nime ja numbriga', async () => {
    const reg = await prisma.priaPlantProtectionProduct.upsert({ where: { regNo: `zz-${process.pid}` }, update: {}, create: { regNo: `zz-${process.pid}`, name: 'Testvahend' } });
    // loo artikkel faili olemasoleva abiga (vt teisi teste), seejärel:
    const r = await call('PUT', `/api/articles/${articleId}`, { ...articleBody, priaPlantProtectionId: reg.id, priaOffRegister: false });
    expect(r.status).toBe(200);
    const list = await call('GET', '/api/articles');
    expect(list.json.find((a: any) => a.id === articleId)).toMatchObject({ priaPlantProtectionId: reg.id, priaRegistryName: 'Testvahend', priaRegNo: `zz-${process.pid}` });
    await prisma.article.updateMany({ where: { id: articleId }, data: { priaPlantProtectionId: null } });
    await prisma.priaPlantProtectionProduct.delete({ where: { id: reg.id } });
  });
```
(`articleId`/`articleBody` — kasuta faili olemasolevat artikli loomise mustrit; kui failis neid muutujaid pole, loo artikkel testis `POST /api/articles` kaudu sama kehaga, mida teised testid kasutavad.)

- [ ] **Step 2: Käivita — peab kukkuma**

Run: `ssh … 'cd /home/debian/teris && npx vitest run src/server/articleApi.test.ts'`
Expected: FAIL (väljad puuduvad vastuses).

- [ ] **Step 3: Server**

`src/server/fieldWorks.ts` artikli sisend (rida ~477, `priaRegister` kõrval): `priaPlantProtectionId: text(b?.priaPlantProtectionId, 64), priaFertilizerId: text(b?.priaFertilizerId, 64), priaOffRegister: b?.priaOffRegister === true`. Kui `priaOffRegister` on tõene, salvesta mõlemad registri viited `null`-iks. Artiklite GET (`/api/articles`, rida ~412): `include: { priaPlantProtection: { select: { name: true, regNo: true } }, priaFertilizer: { select: { name: true, regNo: true } } }` ja väljundisse `priaRegistryName: a.priaPlantProtection?.name ?? a.priaFertilizer?.name ?? null, priaRegNo: a.priaPlantProtection?.regNo ?? a.priaFertilizer?.regNo ?? null`. Artiklite liitmine (`/merge`, rida ~648): `priaPlantProtectionId: target.priaPlantProtectionId ?? source.priaPlantProtectionId` jne. Sordi salvestus: `priaVarietyId` sisend ja `priaVariety: { select: { name: true, srid: true } }` väljund.

Run test → PASS.

- [ ] **Step 4: Registri valik ja vormid**

`src/components/pria/PriaRegistrySelect.tsx`: otsinguga valik (`Popover` + `SearchInput` + loend; 250 ms viivitusega `api.priaRegistry(kind, q)`), rida „{name} · nr {regNo}“ + `detail` väiksemalt; registrist kadunud (`active=false`) märk „registrist väljas“. Valitud väärtus `FilterClear`-iga (X eemaldab).

`ArticleFormDialog.tsx`: PRIA plokis (kus `priaRegister`/`priaKind` on) — kui artikli PRIA liik viitab taimekaitsele (`priaArticleKindFor`/kategooria) → `PriaRegistrySelect kind="PLANT_PROTECTION"`; väetis/lubi → `kind="FERTILIZER"`; seeme → ei näita (sort seotakse sordi kaudu). Lisaks `Checkbox` „Registriväline toode“ (kui märgitud, registri valik peidetakse ja tühjendatakse). Vihje: „PRIA-sse saatmiseks on vaja registrinumbrit või märget, et toode on registriväline.“

`CropRegisterModal.tsx` sordi vormis: `PriaRegistrySelect kind="VARIETY"` sildiga „Sordiregistri sort“.

- [ ] **Step 5: Sidumise abivahend**

`src/components/pria/PriaArticleMatchDialog.tsx`: avatakse `ArticlesView.tsx` artiklite vahelehe päisest nupuga „Seo PRIA registritega“ (ainult adminile). Laeb `api.priaRegistryMatches()`; tabel: ☐ | Artikkel/sort | Registri kirje | Nr | Kindlus („kindel“ = `EXACT`, „tõenäoline“ = `LIKELY`). Nupud „Kinnita valitud“ ja „Kinnita kõik kindlad“ → `api.priaApplyRegistryMatches(items)`; tulemus „Seotud {updated}“. Tühja loendi korral `EmptyState` „Vasteid pole — kõik artiklid on seotud või registri nimed ei klapi“.

- [ ] **Step 6: Kontroll, changelog, commit**

Run: `ssh … 'cd /home/debian/teris && npx tsc --noEmit -p tsconfig.app.json && npx vitest run src/server/articleApi.test.ts src/server/pria'` → PASS. Ekraanipildid artikli vormist ja sidumise dialoogist (light+dark).
```bash
ssh … 'cd /home/debian/teris && npm run note -- --type feature --area "Laoarvestus" "Artiklitele ja sortidele saab valida PRIA registri kirje (taimekaitsevahendid, väetised, sordid); abivahend pakub vasteid nime järgi" && git add src changelog/unreleased.jsonl && git commit -m "feat(pria): artiklite ja sortide sidumine PRIA registritega

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"'
```

---

### Task 12: ee-testi kontrollskript, juhend, väljalase

**Files:**
- Create: `scripts/pria/eetest-check.mts`
- Modify: `docs/superpowers/specs/2026-12-03-pria-eksport-design.md` (staatus), mälu `pria-polluraamat-teris.md`

**Interfaces:**
- Consumes: `XRoadTransport`, `getPriaSettings` (Task 2).

- [ ] **Step 1: Kontrollskript**

`scripts/pria/eetest-check.mts`:
```ts
// scripts/pria/eetest-check.mts — PRIA ee-testi käsitsi kontroll X-tee kaudu (kasuta, kui X-tee ligipääs on olemas).
// npx tsx scripts/pria/eetest-check.mts <isikukood> <klientId> <aasta>
// Samm-sammult: esindatavad → põllud → tegevuse lisamine (oma UUID) → sama POST uuesti (kas tekib duplikaat?) → ülekirjutamine
// → kustutamine. Prindib iga vastuse toorkujul, et kontrollida plaani „Teadaolevad ebakindlused“ tabelit.
import { XRoadTransport } from '../../src/server/pria/transport.ts';
import { getPriaSettings } from '../../src/server/pria/settings.ts';
import { tallinnMs } from '../../src/server/pria/time.ts';

const [code, clientArg, yearArg] = process.argv.slice(2);
if (!code || !clientArg || !yearArg) { console.error('Kasutus: eetest-check.mts <isikukood> <klientId> <aasta>'); process.exit(1); }
const settings = await getPriaSettings();
if (settings.mode !== 'xroad') { console.error('Platvormi PRIA režiim peab olema xroad'); process.exit(1); }
const t = new XRoadTransport(settings);
const u = { country: 'EST', personalCode: code };
const clientId = Number(clientArg), year = Number(yearArg);
const show = (title: string, v: unknown) => console.log(`\n=== ${title}\n${JSON.stringify(v, null, 2).slice(0, 4000)}`);

show('Esindatavad', await t.represented(u));
const fields = await t.fields(u, clientId, year);
show(`Põllud (${fields.length}), esimene`, fields[0]);
if (!fields.length) process.exit(0);
const f = fields[0];
const id = crypto.randomUUID();
const day = `${year}-05-15`;
const act = { poldAndmevahetuseId: f.andmevahetuseId, andmevahetuseId: id, algus: tallinnMs(day, 0, 0), lopp: tallinnMs(day, 23, 59), pindala: Math.min(1, f.poldPindala), tegevus: 'SEIRE',
  markused: 'Teris ee-test', lisaomadused: { seire: [{ tulemid: [{ seireLiik: 'SUNDMUSED', syndmus: 'OSALINE_HAVING' }] }] } };
show('POST', await t.saveActivities(u, 'POST', clientId, year, [act]));
show('POST sama ID-ga uuesti', await t.saveActivities(u, 'POST', clientId, year, [act]));
show('GET põllu tegevused', (await t.activities(u, clientId, year, f.andmevahetuseId)).filter((a) => a.markused === 'Teris ee-test'));
show('PUT', await t.saveActivities(u, 'PUT', clientId, year, [{ ...act, markused: 'Teris ee-test (muudetud)' }]));
show('DELETE', await t.deleteActivities(u, clientId, year, [id]));
show('GET pärast kustutamist', (await t.activities(u, clientId, year, f.andmevahetuseId)).filter((a) => a.markused?.startsWith('Teris ee-test')));
```
Lisa faili algusesse kommentaar kontrollitavate punktidega: (1) otspunktide teed, (2) `algus`/`lopp` vorming, (3) `lisaomadused` kuju, (4) POST korduse käitumine, (5) DELETE parameetrid, (6) PRIA veakoodid valideerimisvigadel. Kui mõni erineb plaanist, muuda vastavat ainsat kohta (tabel plaani alguses) ja uuenda aseainet samaks.

Kontrolli, et skript kompileerub: `ssh … 'cd /home/debian/teris && npx tsc --noEmit --module nodenext --moduleResolution nodenext --target es2022 --allowImportingTsExtensions scripts/pria/eetest-check.mts'` (või projekti skriptide tavapärane kontroll — vaata, kuidas `scripts/weather/cds-probe.mts` kontrollitakse).

- [ ] **Step 2: Kogu testikomplekt ja tüübid**

Run: `ssh … 'cd /home/debian/teris && npx tsc --noEmit -p tsconfig.app.json && npm test'`
Expected: kõik PASS. Kui mõni muu test kukub, uuri (`superpowers:systematic-debugging`), ära tee kiirparandust.

- [ ] **Step 3: Spetsifikatsiooni staatus ja mälu**

Spetsifikatsiooni päises: `Staatus: teostatud (aseaine vastu); ee-testi kontroll ootab X-tee ligipääsu`. Uuenda mälu `pria-polluraamat-teris.md`: mis on live, režiim (`off`/`mock`/`xroad`), kontrollskripti asukoht, avatud punktid (X-tee liikmesus, PRIA ligipääs `maa@pria.ee`, ebakindluste tabel).

- [ ] **Step 4: Commit ja väljalase**

```bash
ssh … 'cd /home/debian/teris && git add scripts/pria docs/superpowers && git commit -m "chore(pria): ee-testi kontrollskript ja dokumentatsioon

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"'
ssh … 'cd /home/debian/teris && npm run release'
```
Expected: `release` läbib tüübikontrolli, testid, ehituse, taaskäivitab teenuse ja koostab väljalaske mustandi. Pärast väljalaset: admin vaates „PRIA“ → „Uuenda kohe“ ja kontrolli, et kolm registrit said ridu (taimekaitsevahendid ~550, väetised ~1280, sordid ~1260). Režiim jääb `off`, kuni kasutaja otsustab demo (`mock`) või X-tee (`xroad`) kasuks.
