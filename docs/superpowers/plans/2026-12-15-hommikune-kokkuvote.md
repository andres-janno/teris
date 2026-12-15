# Hommikune kokkuvõte — tööplaan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Igal hommikul ettevõtte ülevaade: hoiatused, Met Norway ilmaprognoos ja pritsimisaknad, tänased ja hilinenud tööd, eilsed tööd ja sõidud. Kokkuvõte on Terises täislehena „Hommikune kokkuvõte“ (päise nupp „Täna“) ja kasutaja soovil e-kirjana (kasutaja valib kellaaja ja „ainult tööpäevadel“). Ettevõtte admin muudab pritsimisreegleid.

**Architecture:** Kokkuvõte koostatakse iga kord värskelt (vaate avamisel, e-kirja saatmise hetkel) `buildMorningSummary` (`src/server/morning/summary.ts`), mis koostab neli plokki üksteisest sõltumatult (ühe ploki viga ei kaota teisi); kokkuvõtteid ei salvestata. Ainult prognoos on vahemälus: platvormi tabel `weather_forecast_cells` (0,05° ruudud, `Expires` + `If-Modified-Since`), öine laadija ~04:30 ja avamisel aegunud ruutude värskendus. Pritsimisaknad arvutab puhas funktsioon `buildWeatherDay` (`src/services/sprayWindows.ts`) ettevõtte reeglitest (`spray_weather_rules`). E-kirja saadab 5-minutiline ajasti `runMorningMailPass` (kasutaja seaded tabelis `users`, `morningSummarySentOn` väldib topelt); loobumislink on HMAC-allkirjastatud (60 päeva).

**Tech Stack:** Node 22 (`fetch`), Prisma 6 (PostgreSQL, RLS), `@turf/turf` (põllu keskpunkt, olemasolev `src/server/weather/grid.ts`), sendmail (`src/server/mail.ts`), React + Tailwind + `src/components/ui/`, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-15-hommikune-kokkuvote-design.md`

## Global Constraints

- Kõik käsud serveris: `ssh debian@uvn-243-120.tll07.zonevs.eu 'cd /home/debian/teris && <käsk>'` (allpool lühidalt `SSH '<käsk>'`). Kohalik kaust on sshfs-mount — faile võib muuta kohalikult (muutmistööriistadega, mitte `sed`-iga), käske mitte; kohalik git on vana, commit tehakse serveris.
- Enne testide käivitust: `SSH 'find src .gemini -name "._*" -delete'`. Testid: `SSH 'npx vitest run <failid>'`, kogu komplekt `SSH 'npx vitest run'`, tüübikontroll `SSH 'NODE_OPTIONS=--max-old-space-size=4096 npx tsc -b'`.
- Serveri ja jagatud koodi (`src/server`, `src/services`, `src/types`) importides on `.ts` laiend (tsc -b lõks); testifailides ilma laiendita. Erand: `src/server/prod.ts` impordid on olemasoleva stiili järgi ilma laiendita.
- Hommikune kokkuvõte **hoiatab ja teavitab, ei muuda andmeid**: kokkuvõte loeb ettevõtte andmeid RLS-iga (`prisma` + `runAsTenant`), kokkuvõtteid ei salvestata, ainult prognoos on vahemälus (platvormi tabel). Ühe ploki viga → „Seda osa ei õnnestunud koostada“, ülejäänud plokid tulevad; e-kiri läheb, kui vähemalt üks plokk õnnestus.
- Kõik kuupäevad ja kellaajad kokkuvõttes on Tallinna ajas (`tallinnToday` `src/server/license.ts`, `tallinnMs`/`dayOfMs` `src/server/pria/time.ts`); kande kuupäev on salvestatud UTC keskööna (`dayOf`). Suveaja vahetus peab õigesti töötama (testid 2026-03-29 ja 2026-10-25).
- Met Norway locationforecast 2.0 (`https://api.met.no/weatherapi/locationforecast/2.0/complete?lat=&lon=`, CC BY 4.0, ka äriliseks kasutuseks): koordinaadid ≤ 4 komakohta; `User-Agent: Teris (teris.ee)` ilma isikuandmeteta; uus päring ainult kui `expiresAt` möödas, päringus `If-Modified-Since` (304 → ainult `expiresAt` uueneb); 429/403 → 1 h paus kõigile päringutele (logi üks kord); 203 → üks hoiatus päevas logis, andmed kasutusel. Päringuid ei kuhja: ruudud laetakse ükshaaval väikese pausiga, testid kasutavad võltsitud `fetch`-i (päris Met Norway päringuid testid ei tee). Allikaviide „Met Norway (CC BY 4.0)“ vaates ja e-kirjas.
- Andmebaasi skeem: `npx prisma db push` **ilma** `--accept-data-loss` — kui Prisma seda küsib, peatu ja teata. **Ära käivita `prisma format`.** Enne `db push`-i varukoopia `pg_dump`-iga `PLATFORM_DATABASE_URL`-ist kausta `~/backups/` (RLS tõttu ainult sellega).
- Uus ettevõtte tabel (`spray_weather_rules`): lisa `scripts/tenancy/02-rls.sql` massiivi, käivita skript, vajadusel `scripts/tenancy/05-tenant-fk-triggers.mts` (uuel mudelil relatsioone pole), lisa test `src/server/tenantScope.test.ts`-i (`TENANT_MODELS.size` kasvab). Uus platvormi tabel (`weather_forecast_cells`, ilma `tenant_id`-ta) järgib `weather_points` / `pria_*` tabeleid: vaikeõigused `02-rls.sql` read 24–27, pole `04-privileges.sql` REVOKE-loendis ega `02-rls.sql` RLS-loendis.
- UI: tekst eesti keeles, identifikaatorid (URL-id, id/class, CSS, staatused, koodid) inglise keeles, kommentaarid eesti keeles. Kuupäevad `pp.kk.aaaa HH:MM` Tallinna ajas (ära kasuta natiivset `type=date`), numbrid paremale joondatud (`className="num"` / `numeric`), kogused `formatQty` (2 komakohta), kõik filtrid mähitud `FilterClear`-i. UI nimed on koodinime tõlge. shadcn + Tailwind `src/components/ui/` komponendid; `npm run ui-audit` ei tohi anda uusi rikkumisi.
- UI ülesannete lõpus ekraanipildid heledas ja tumedas teemas. Ajutine vite dev server (ainult `127.0.0.1:5173` on POST-päringutele lubatud origin): `SSH 'nohup npx vite > /tmp/vite-shot.log 2>&1 & echo $! > /tmp/vite-shot.pid'`, pildistamine `SSH 'PORT=5173 npx tsx scripts/shot.mts --user andresj --out /tmp/shots-morning --width 1440 --height 900 --do "click:header >> text=Täna" --do wait:3500 --do shot:vaade /'` (päise menüünupp leitakse `header >> text=…` selektoriga ~3,5 s pärast laadimist), pärast pildistamist **peata server**: `SSH 'kill $(cat /tmp/vite-shot.pid)'`.
- Release note (kliendile nähtav muudatus): `npm run note -- --type feature --area "Kasutajaliides" "<tekst>"` — tehakse üks kord viimases ülesandes.
- Pärast kõiki ülesandeid: `SSH 'npm run release'`.
- Commiti lõppu: `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Testid, mis kirjutavad live-andmebaasi (ajutine ettevõte `createTestTenant`, prognoosiruut lat 11,0 / lon 21,0 Eestist kaugel), koristavad endast `afterAll`-is. Ajasti- ja laadijatestid piiratakse alati ühe testettevõttega (`tenantId` valik), et mitte puutuda päris kasutajaid ega ruute.

---

## Failide kaart

| Fail | Vastutus |
|---|---|
| `prisma/schema.prisma`, `scripts/tenancy/02-rls.sql` | `WeatherForecastCell` (platvorm), `SprayWeatherRule` (ettevõte), `User.morningSummary*` |
| `src/types/morning.ts` | jagatud tüübid: prognoos, reeglid, plokid, kokkuvõte, seaded |
| `src/services/sprayWindows.ts` | puhas pritsimisakende mootor, päeva ilm, tunnitabel (server ja klient) |
| `src/server/morning/days.ts` | Tallinna päevaaritmeetika, eilne vahemik, vormindus |
| `src/server/morning/forecast.ts` | Met Norway parser, ruudustik, vahemälu ja kliendi loogika |
| `src/server/morning/__fixtures__/metno-locationforecast.json` | päris vastuse väljavõte parseri testidele |
| `src/server/morning/fieldCells.ts`, `forecastLoader.ts` | põldude ruudud, öine laadija |
| `src/server/morning/sprayRules.ts`, `pppPlans.ts`, `weatherBlock.ts` | reeglid, taimekaitseplaanid, ilmaplokk |
| `src/server/morning/warningsBlock.ts`, `worksBlock.ts`, `yesterdayBlock.ts` | hoiatuste, tööde, eilse ploki koostajad |
| `src/server/morning/summary.ts`, `morningApi.ts` | koostaja, `/api/morning-summary/*` |
| `src/server/mail.ts`, `src/server/morning/morningMail.ts`, `unsubscribeToken.ts` | e-kirja mall, loobumislink |
| `src/server/morning/schedule.ts` | `isDue`, saatmise ajasti, seadete reeglid |
| `src/server/morning/morningTestData.ts` | testandmed (ruut, tunniread) |
| `src/server/apiHandler.ts`, `src/server/prod.ts`, `src/server/releaseNotes.ts` | marsruudid, ajastite käivitus, jagatud HTML-leht |
| `src/services/api.ts`, `src/services/morningFormat.ts` | kliendi kutsed ja vormindus |
| `src/components/morning/*`, `src/components/Header.tsx`, `src/components/UserMenu.tsx`, `src/App.tsx` | vaade, päise nupp, seaded |
| `src/help/helpRegistry.ts`, `docs/juhend/spots/summary.overview.html` | `?`-ikoon ja kohtjuhend |

---

### Task 1: Andmebaasi skeem ja jagatud tüübid

**Files:**
- Modify: `prisma/schema.prisma` (`User` ~1489, `WeatherPoint` ~1954 järele), `scripts/tenancy/02-rls.sql` (massiiv rida 7), `src/server/tenantScope.test.ts`
- Create: `src/types/morning.ts`

**Interfaces:**
- Produces: Prisma `prisma.weatherForecastCell` (`lat, lon, fetchedAt, expiresAt, lastModified, hours: Json, error, errorAt`; unikaalne `lat_lon`), `prisma.sprayWeatherRule` (`tenantId` unikaalne, `maxWindMs, maxGustMs, dryHoursAfter, minTempC, maxTempC, minHumidityPct, minWindowHours`), `User.morningSummaryEmail: boolean`, `.morningSummaryTime: string`, `.morningSummaryWeekdaysOnly: boolean`, `.morningSummarySentOn: Date | null`.
- Produces (TS, `src/types/morning.ts`): `SUMMARY_TIME_OPTIONS`, `SummaryTime`, `DEFAULT_SUMMARY_TIME`, `SprayRules`, `DEFAULT_SPRAY_RULES`, `SPRAY_RULE_LIMITS`, `ForecastHour`, `Range`, `SprayWindow`, `WeatherHourRow`, `WeatherDay`, `WeatherSelection`, `WeatherBlock`, `SummaryLink`, `WarningRow`, `WarningsBlock`, `WorkRow`, `WorksBlock`, `YesterdayEntryRow`, `YesterdayTripRow`, `YesterdayCheck`, `YesterdayBlock`, `BlockResult<T>`, `MorningSummary`, `MorningSettings`.

- [ ] **Step 1: Varukoopia**

```bash
SSH 'set -a && . ./.env && set +a && mkdir -p ~/backups && pg_dump -Fc -d "${PLATFORM_DATABASE_URL%%\?*}" -f ~/backups/teris-$(date +%F-%H%M)-hommikune-kokkuvote.dump && chmod 600 ~/backups/*.dump && ls -la ~/backups | tail -2'
```
Oodatud: uus `.dump` fail, suurus > 0.

- [ ] **Step 2: Skeem**

`User` mudelisse `receiveReleaseNotes` rea järele:

```prisma
  morningSummaryEmail        Boolean   @default(false) @map("morning_summary_email") // hommikune kokkuvõte e-postiga (vaikimisi väljas)
  morningSummaryTime         String    @default("06:00") @map("morning_summary_time") // HH:MM Tallinna aja järgi, 05:00–09:00 poole tunni kaupa
  morningSummaryWeekdaysOnly Boolean   @default(true) @map("morning_summary_weekdays_only") // laupäeval ja pühapäeval ei saadeta
  morningSummarySentOn       DateTime? @map("morning_summary_sent_on") @db.Date // Tallinna kuupäev, mil viimati edukalt saadetud
```

`WeatherPoint` mudeli järele (enne `WeatherDaily`-t) uued mudelid:

```prisma
// Met Norway tunniprognoos 0,05° ruudu kohta (platvormi tabel ilma tenant_id-ta, nagu weather_points).
// Vahemälu: uus päring ainult kui expires_at on möödas; last_modified läheb If-Modified-Since päisesse (src/server/morning/forecast.ts).
model WeatherForecastCell {
  id           Int       @id @default(autoincrement())
  lat          Float // ruudu keskpunkt (0,05° ruudustik)
  lon          Float
  fetchedAt    DateTime  @map("fetched_at") // viimane edukas 200-vastus
  expiresAt    DateTime  @map("expires_at") // Expires päis (304 või viga lükkab edasi)
  lastModified String?   @map("last_modified") // Last-Modified päis tekstina
  hours        Json // ForecastHour[]: ainult tunnised read (src/types/morning.ts)
  error        String? // viimane laadimisviga
  errorAt      DateTime? @map("error_at")

  @@unique([lat, lon])
  @@map("weather_forecast_cells")
}

// Ettevõtte pritsimisreeglid: rida puudub → vaikeväärtused (DEFAULT_SPRAY_RULES). Muudab ainult admin.
model SprayWeatherRule {
  id             String   @id @default(cuid())
  tenantId       String   @unique @default(dbgenerated("current_setting('app.tenant_id')")) @map("tenant_id") // Ettevõte; täitub päringu kontekstist
  maxWindMs      Float    @map("max_wind_ms") // tuul kuni (m/s), piiril lubatud
  maxGustMs      Float    @map("max_gust_ms") // puhangud kuni (m/s)
  dryHoursAfter  Int      @map("dry_hours_after") // sajuta sel ja nii mitmel järgmisel tunnil
  minTempC       Float    @map("min_temp_c")
  maxTempC       Float    @map("max_temp_c")
  minHumidityPct Float    @map("min_humidity_pct")
  minWindowHours Int      @map("min_window_hours") // aken ≥ nii mitu järjestikust tundi
  updatedAt      DateTime @updatedAt

  @@map("spray_weather_rules")
}
```

- [ ] **Step 3: Rakenda**

```bash
SSH 'set -a && . ./.env && set +a && npx prisma db push && npx prisma generate'
```
Oodatud: `db push` ainult lisab veerud ja kaks tabelit (andmekao hoiatust pole; kui Prisma küsib `--accept-data-loss` → **peatu** ja teata).

- [ ] **Step 4: RLS ja õiguste kontroll**

`scripts/tenancy/02-rls.sql` massiivis `'field_season_restrictions'` järele lisa `,'spray_weather_rules'`:

```sql
    'tenant_weather_credentials','vehicle_trip_gaps','attachments','pria_fields','pria_activity_syncs','pria_year_states','field_season_restrictions','spray_weather_rules'
```

```bash
SSH 'set -a && . ./.env && set +a && psql "${MIGRATE_DATABASE_URL%%\?*}" -v ON_ERROR_STOP=1 -f scripts/tenancy/02-rls.sql'
SSH 'set -a && . ./.env && set +a && psql "${MIGRATE_DATABASE_URL%%\?*}" -c "select c.relname, c.relrowsecurity, has_table_privilege('"'"'teris_app'"'"', c.oid, '"'"'SELECT,INSERT,UPDATE,DELETE'"'"') as app_ok, has_table_privilege('"'"'teris_platform'"'"', c.oid, '"'"'SELECT,INSERT,UPDATE,DELETE'"'"') as platform_ok from pg_class c where c.relname in ('"'"'spray_weather_rules'"'"', '"'"'weather_forecast_cells'"'"', '"'"'weather_points'"'"') order by 1"'
SSH 'set -a && . ./.env && set +a && npx tsx scripts/tenancy/05-tenant-fk-triggers.mts'
```
Oodatud: `spray_weather_rules` `relrowsecurity = t`, `weather_forecast_cells` ja `weather_points` `relrowsecurity = f`; kõigil `app_ok = t`, `platform_ok = t`; triggerite skript ütleb „OK: N trigerit“ (N sama mis enne, uuel mudelil relatsioone pole).

- [ ] **Step 5: Jagatud tüübid** — `src/types/morning.ts`:

```ts
// src/types/morning.ts — hommikuse kokkuvõtte jagatud tüübid (server, klient, e-kiri).

/** Saatmise kellaajad (Tallinna aeg): 05:00–09:00 poole tunni kaupa. */
export const SUMMARY_TIME_OPTIONS = ['05:00', '05:30', '06:00', '06:30', '07:00', '07:30', '08:00', '08:30', '09:00'] as const;
export type SummaryTime = (typeof SUMMARY_TIME_OPTIONS)[number];
export const DEFAULT_SUMMARY_TIME: SummaryTime = '06:00';

/** Pritsimisreeglid; piiril lubatud (tuul = 4 sobib). */
export interface SprayRules {
  maxWindMs: number; maxGustMs: number; dryHoursAfter: number;
  minTempC: number; maxTempC: number; minHumidityPct: number; minWindowHours: number;
}
export const DEFAULT_SPRAY_RULES: SprayRules = {
  maxWindMs: 4, maxGustMs: 7, dryHoursAfter: 2, minTempC: 5, maxTempC: 25, minHumidityPct: 50, minWindowHours: 2
};
export interface SprayRuleLimit { min: number; max: number; integer: boolean; label: string; unit: string }
export const SPRAY_RULE_LIMITS: Record<keyof SprayRules, SprayRuleLimit> = {
  maxWindMs: { min: 0, max: 30, integer: false, label: 'Tuul kuni', unit: 'm/s' },
  maxGustMs: { min: 0, max: 40, integer: false, label: 'Puhangud kuni', unit: 'm/s' },
  dryHoursAfter: { min: 0, max: 12, integer: true, label: 'Sajuta tunde pärast', unit: 'h' },
  minTempC: { min: -10, max: 40, integer: false, label: 'Temperatuur vähemalt', unit: '°C' },
  maxTempC: { min: -10, max: 50, integer: false, label: 'Temperatuur kuni', unit: '°C' },
  minHumidityPct: { min: 0, max: 100, integer: false, label: 'Õhuniiskus vähemalt', unit: '%' },
  minWindowHours: { min: 1, max: 12, integer: true, label: 'Akna pikkus vähemalt', unit: 'h' }
};

/** Met Norway tunniprognoos (ainult tunnised read; `time` on tunni algus, ISO UTC). */
export interface ForecastHour {
  time: string;
  tempC: number; humidityPct: number; windMs: number;
  gustMs: number | null;
  precipMm: number;            // next_1_hours.precipitation_amount
  precipProb: number | null;   // next_1_hours.probability_of_precipitation (kui olemas)
}

export interface Range { min: number; max: number }
export interface SprayWindow { from: string; to: string } // 'HH:MM' Tallinna aeg; to < from = järgmise päeva hommik (öine aken)
export interface WeatherHourRow { time: string; tempC: Range; precipMm: Range; windMs: Range; gustMs: Range | null; ok: boolean }
export interface WeatherDay {
  date: string;                 // YYYY-MM-DD
  temp: Range; precipMm: Range; windMax: Range; gustMax: Range | null;
  windows: SprayWindow[];       // tavaaknad 05:00–22:00
  nightWindows: SprayWindow[] | null; // tolmeldajate aknad 22:00–05:00; null = lähima 7 päeva plaanis tolmeldajatele ohtlikku toodet pole
  noWindowReason: string | null;
  hours: WeatherHourRow[];      // 'HH:MM' tunniread
}
/** Valik vaates: 'all' (kõik ruudud koos, ainult kui ruute on > 1) või üks ruut. */
export interface WeatherSelection { key: string; label: string; fieldNames: string[]; days: WeatherDay[] }
export type WeatherBlock =
  | { available: true; asOf: string; stale: boolean; skippedFields: number; selections: WeatherSelection[] }
  | { available: false; message: string };

/** Viide rakenduse kohale, kuhu rea klõps viib. */
export type SummaryLink =
  | { kind: 'work'; workId: string; year: number }
  | { kind: 'field'; fieldId: number }
  | { kind: 'fleet' }
  | { kind: 'stock'; warehouseId: string };

export type WarningCode = 'PPP_ERROR' | 'STOCK_NEGATIVE' | 'PRIA_ERROR' | 'PRIA_UNSENT' | 'PPP_LICENSE_ENDING' | 'REGISTRY_STALE';
export interface WarningRow { severity: 'error' | 'warning'; code: WarningCode; text: string; link: SummaryLink | null }
export interface WarningsBlock { rows: WarningRow[]; hidden: number; redCount: number }

export interface WorkRow {
  workId: string; year: number; fieldId: number; fieldName: string; workName: string;
  areaHa: number | null; doneHa: number; products: string[];
  planFrom: string | null; planTo: string | null; daysLate: number | null;
}
export interface WorksBlock { today: WorkRow[]; late: WorkRow[]; olderLate: number; inProgress: WorkRow[] }

export interface YesterdayEntryRow { workId: string; year: number; fieldName: string; workName: string; areaHa: number | null; materials: string[] }
export interface YesterdayTripRow { vehicle: string; trips: number; km: number; hours: number; fieldHa: number | null; fuelL: number | null }
export interface YesterdayCheck { kind: 'TRIP_NO_ENTRY' | 'ENTRY_NO_TRIP' | 'GAP'; text: string; link: SummaryLink | null }
export interface YesterdayBlock {
  from: string; to: string;
  entries: YesterdayEntryRow[];
  trips: YesterdayTripRow[] | null;   // null = ettevõttel pole telemeetriamoodulit
  checks: YesterdayCheck[]; hiddenChecks: number;
}

export type BlockResult<T> = { ok: true; data: T } | { ok: false; message: string };
export interface MorningSummary {
  asOf: string;                       // ISO
  today: string;                      // YYYY-MM-DD (Tallinn)
  range: { from: string; to: string }; // „eile“ (esmaspäeval „ainult tööpäevadel“ korral ka nädalavahetus)
  tenantName: string;
  warnings: BlockResult<WarningsBlock>;
  weather: BlockResult<WeatherBlock>;
  works: BlockResult<WorksBlock>;
  yesterday: BlockResult<YesterdayBlock>;
}

export interface MorningSettings { email: string | null; enabled: boolean; time: SummaryTime; weekdaysOnly: boolean }
```

- [ ] **Step 6: Platvormi ja ettevõtte mudelite test**

`src/server/tenantScope.test.ts`: muuda rida `expect(TENANT_MODELS.size).toBe(45);` → `toBe(46);` ja lisa testi `platvormimudelid eksisteerivad skeemis …` ette:

```ts
  it('hommikuse kokkuvõtte tabelid: pritsimisreeglid on ettevõtte oma, prognoosiruut platvormi oma', () => {
    expect(TENANT_MODELS.has('SprayWeatherRule')).toBe(true);
    expect(TENANT_MODELS.has('WeatherForecastCell')).toBe(false);
  });
```

- [ ] **Step 7: Kontroll ja commit**

```bash
SSH 'find src .gemini -name "._*" -delete; npx vitest run src/server/tenantScope.test.ts && NODE_OPTIONS=--max-old-space-size=4096 npx tsc -b'
```
Oodatud: PASS, tsc vigadeta.

```bash
SSH 'git add prisma/schema.prisma scripts/tenancy/02-rls.sql src/types/morning.ts src/server/tenantScope.test.ts && git commit -m "feat(morning): andmemudel hommikuse kokkuvõtte prognoosile, reeglitele ja kasutaja seadetele

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"'
```

---

### Task 2: Aja abifunktsioonid ja pritsimisakende mootor (puhas loogika)

**Files:**
- Create: `src/server/morning/days.ts`, `src/server/morning/days.test.ts`, `src/services/sprayWindows.ts`, `src/services/sprayWindows.test.ts`

**Interfaces:**
- Consumes: `tallinnMs` (`src/server/pria/time.ts`), `ForecastHour`, `SprayRules`, `WeatherDay` (Task 1).
- Produces (`days.ts`): `addDays(iso, n): string`, `weekdayOf(iso): number` (0 = pühapäev), `daysBetween(a, b): number`, `MONDAY_LOOKBACK_DAYS = 2`, `yesterdayRange(today, weekdaysOnly): { from: string; to: string }`, `dayStartMs(iso)`, `dayEndMs(iso)`, `fmtDate(iso): string` (pp.kk.aaaa), `fmtNum(n, digits?): string` (koma, miinus „−“).
- Produces (`sprayWindows.ts`): `HOUR_MS`, `HourReason`, `Evaluation`, `localParts(ms)`, `hhmm(ms)`, `addDaysIso`, `evaluate(hours, rules): Evaluation`, `mergeEvaluations(list): Evaluation`, `windowRanges(ev, rules, inRange)`, `toWindow(r): SprayWindow`, `isDayHour(ms, date)`, `isNightHour(ms, date)`, `reasonText(r, rules)`, `explainNoWindow(ev, rules, candidates)`, `buildWeatherDay(date, cells, rules, nowMs, withNight): WeatherDay | null`.

Reeglid (spec): hetkeolek sobib, kui tuul ≤ `maxWindMs`, puhangud ≤ `maxGustMs` (puhangu väärtuse puudumisel seda ei kontrollita), `minTempC` ≤ temp ≤ `maxTempC`, niiskus ≥ `minHumidityPct` ning sajuta (`precipMm` = 0) sel ja `dryHoursAfter` järgmisel tunnil (puuduv järgmine tund = kinnitamata = „sajuoht“). Aken = ≥ `minWindowHours` järjestikust sobivat tundi. Tavaaknad arvestatakse tundidest 05:00–22:00, tolmeldajate aknad (`withNight`) tundidest 22:00–05:00 (öö algab päeva kuupäeval); sajukontrolli ees-tunnid võetakse kogu prognoosist.

- [ ] **Step 1: Aja abifunktsioonide test (kirjuta enne)** — `src/server/morning/days.test.ts`:

```ts
import { describe, it, expect } from 'vitest';
import { addDays, weekdayOf, daysBetween, yesterdayRange, dayStartMs, dayEndMs, fmtDate, fmtNum } from './days';

describe('päevaaritmeetika', () => {
  it('addDays ja weekdayOf', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
    expect(weekdayOf('2026-12-15')).toBe(2); // teisipäev
    expect(weekdayOf('2026-12-13')).toBe(0); // pühapäev
    expect(daysBetween('2026-12-10', '2026-12-15')).toBe(5);
  });
  it('eilne vahemik: esmaspäeval koos laupäeva ja pühapäevaga ainult siis, kui „ainult tööpäevadel“', () => {
    expect(yesterdayRange('2026-12-15', true)).toEqual({ from: '2026-12-14', to: '2026-12-14' });
    expect(yesterdayRange('2026-12-14', false)).toEqual({ from: '2026-12-13', to: '2026-12-13' });
    expect(yesterdayRange('2026-12-14', true)).toEqual({ from: '2026-12-12', to: '2026-12-13' }); // la + pühap
  });
  it('päeva algus ja lõpp Tallinna ajas suveaja vahetusel (23 ja 25 tundi)', () => {
    expect(dayStartMs('2026-03-29')).toBe(Date.parse('2026-03-28T22:00:00Z'));
    expect(dayEndMs('2026-03-29') - dayStartMs('2026-03-29')).toBe(23 * 3_600_000);
    expect(dayEndMs('2026-10-25') - dayStartMs('2026-10-25')).toBe(25 * 3_600_000);
    expect(dayStartMs('2026-12-15')).toBe(Date.parse('2026-12-14T22:00:00Z'));
  });
  it('vormindus', () => {
    expect(fmtDate('2026-12-05')).toBe('05.12.2026');
    expect(fmtNum(4)).toBe('4');
    expect(fmtNum(1.25)).toBe('1,3');
    expect(fmtNum(-3)).toBe('−3');
    expect(fmtNum(2.5, 2)).toBe('2,50');
  });
});
```

```bash
SSH 'npx vitest run src/server/morning/days.test.ts'
```
Oodatud: FAIL (`./days` puudub).

- [ ] **Step 2: Aja abifunktsioonid** — `src/server/morning/days.ts`:

```ts
// src/server/morning/days.ts — Tallinna päevaaritmeetika ja vormindus hommikuse kokkuvõtte jaoks (kuupäevad 'YYYY-MM-DD').
import { tallinnMs } from '../pria/time.ts';

const DAY_MS = 86_400_000;

export const addDays = (iso: string, n: number): string => new Date(Date.parse(`${iso}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
/** 0 = pühapäev … 6 = laupäev. */
export const weekdayOf = (iso: string): number => new Date(`${iso}T00:00:00Z`).getUTCDay();
export const daysBetween = (from: string, to: string): number => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);

/** Spec: esmaspäeval koos laupäeva ja pühapäevaga (2 päeva tagasi), kui kasutajal on „ainult tööpäevadel“. Reede jääb välja (spec'i sõnastus). */
export const MONDAY_LOOKBACK_DAYS = 2;

/** „Eile“: vaates alati eilne, e-kirjas kasutaja seade järgi. */
export function yesterdayRange(today: string, weekdaysOnly: boolean): { from: string; to: string } {
  const to = addDays(today, -1);
  const from = weekdaysOnly && weekdayOf(today) === 1 ? addDays(today, -MONDAY_LOOKBACK_DAYS) : to;
  return { from, to };
}

/** Tallinna päeva algus (ms UTC); päeva lõpp = järgmise päeva algus. */
export const dayStartMs = (iso: string): number => tallinnMs(iso, 0, 0);
export const dayEndMs = (iso: string): number => tallinnMs(addDays(iso, 1), 0, 0);

export const fmtDate = (iso: string): string => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`;

/** Arv komaga (eesti stiil), miinus „−“; digits = täpne komakohtade arv, muidu kuni 1 komakoht. */
export function fmtNum(n: number, digits?: number): string {
  const r = digits === undefined ? Math.round(n * 10) / 10 : Number(n.toFixed(digits));
  const s = digits === undefined ? String(r) : r.toFixed(digits);
  return s.replace('.', ',').replace('-', '−');
}
```

```bash
SSH 'npx vitest run src/server/morning/days.test.ts'
```
Oodatud: PASS.

- [ ] **Step 3: Pritsimisakende test (kirjuta enne)** — `src/services/sprayWindows.test.ts`:

```ts
import { describe, it, expect } from 'vitest';
import { DEFAULT_SPRAY_RULES, type ForecastHour, type SprayRules } from '../types/morning';
import { HOUR_MS, evaluate, mergeEvaluations, windowRanges, toWindow, isDayHour, isNightHour, explainNoWindow, buildWeatherDay, hhmm } from './sprayWindows';

// Test päev 2026-06-10, Tallinn = UTC+3: kohalik tund L on 2026-06-10T00:00Z + (L − 3) h (L võib ületada 24)
const BASE = Date.UTC(2026, 5, 10, 0, 0);
const msOf = (local: number) => BASE + (local - 3) * HOUR_MS;
const h = (local: number, o: Partial<ForecastHour> = {}): ForecastHour => ({
  time: new Date(msOf(local)).toISOString(), tempC: 12, humidityPct: 70, windMs: 2, gustMs: 4, precipMm: 0, precipProb: 0, ...o
});
const range = (from: number, to: number, o: (l: number) => Partial<ForecastHour> = () => ({})) =>
  Array.from({ length: to - from + 1 }, (_, i) => h(from + i, o(from + i)));
const rules = (o: Partial<SprayRules> = {}): SprayRules => ({ ...DEFAULT_SPRAY_RULES, ...o });
const okAt = (hours: ForecastHour[], local: number, r = rules()) => evaluate(hours, r).get(msOf(local))!.length === 0;
const windows = (hours: ForecastHour[], r = rules(), from = 5) => windowRanges(evaluate(hours, r), r, (t) => isDayHour(t, '2026-06-10') && t >= msOf(from)).map(toWindow);

describe('evaluate: igal piiril on lubatud, piirist üle mitte', () => {
  const day = range(5, 23);
  it('tuul 4 sobib, 4,1 mitte', () => {
    expect(okAt(range(5, 23, (l) => (l === 10 ? { windMs: 4 } : {})), 10)).toBe(true);
    expect(okAt(range(5, 23, (l) => (l === 10 ? { windMs: 4.1 } : {})), 10)).toBe(false);
  });
  it('puhang 7 sobib, 7,1 mitte; puhang puudub → ei kontrollita', () => {
    expect(okAt(range(5, 23, (l) => (l === 10 ? { gustMs: 7 } : {})), 10)).toBe(true);
    expect(okAt(range(5, 23, (l) => (l === 10 ? { gustMs: 7.1 } : {})), 10)).toBe(false);
    expect(okAt(range(5, 23, (l) => (l === 10 ? { gustMs: null } : {})), 10)).toBe(true);
  });
  it('temperatuur 5 ja 25 sobivad, 4,9 ja 25,1 mitte', () => {
    for (const [t, ok] of [[5, true], [25, true], [4.9, false], [25.1, false]] as const) expect(okAt(range(5, 23, (l) => (l === 10 ? { tempC: t } : {})), 10), String(t)).toBe(ok);
  });
  it('niiskus 50 sobib, 49,9 mitte', () => {
    expect(okAt(range(5, 23, (l) => (l === 10 ? { humidityPct: 50 } : {})), 10)).toBe(true);
    expect(okAt(range(5, 23, (l) => (l === 10 ? { humidityPct: 49.9 } : {})), 10)).toBe(false);
  });
  it('vihm: sel ja 2 järgmisel tunnil; tund enne vihma-eelset kolmikut sobib', () => {
    const hours = range(5, 23, (l) => (l === 12 ? { precipMm: 0.2 } : {}));
    expect([9, 10, 11, 12, 13].map((l) => okAt(hours, l))).toEqual([true, false, false, false, true]);
  });
  it('viimane tund ilma järgmiste tundide kinnituseta loetakse sajuohuks', () => {
    expect(okAt(day, 23)).toBe(false);
    expect(okAt(day, 21)).toBe(true);
  });
  it('dryHoursAfter = 0 kontrollib ainult sedasama tundi', () => {
    const hours = range(5, 23, (l) => (l === 12 ? { precipMm: 0.2 } : {}));
    expect(okAt(hours, 11, rules({ dryHoursAfter: 0 }))).toBe(true);
    expect(okAt(hours, 12, rules({ dryHoursAfter: 0 }))).toBe(false);
  });
});

describe('aknad', () => {
  it('vihm keset päeva lõikab päeva kaheks aknaks', () => {
    const hours = range(5, 23, (l) => (l === 12 ? { precipMm: 0.2 } : {}));
    expect(windows(hours)).toEqual([{ from: '05:00', to: '10:00' }, { from: '13:00', to: '22:00' }]);
  });
  it('tavaaken ei lähe üle 22:00 (öö kuulub tolmeldajate aknale)', () => {
    expect(windows(range(5, 26))).toEqual([{ from: '05:00', to: '22:00' }]);
  });
  it('miinimumpikkus: üks sobiv tund ei ole aken, kaks on', () => {
    const lone = range(5, 23, (l) => (l === 10 ? {} : { windMs: 9 }));
    expect(windows(lone)).toEqual([]);
    const two = range(5, 23, (l) => (l === 10 || l === 11 ? {} : { windMs: 9 }));
    expect(windows(two)).toEqual([{ from: '10:00', to: '12:00' }]);
    expect(windows(lone, rules({ minWindowHours: 1 }))).toEqual([{ from: '10:00', to: '11:00' }]);
  });
  it('eelmised tunnid (enne praegust) ei lähe aknasse', () => {
    expect(windows(range(5, 26), rules(), 9)).toEqual([{ from: '09:00', to: '22:00' }]);
  });
  it('mitme ruudu ühine aken: ainult tunnid, mis sobivad kõigis ruutudes', () => {
    const a = evaluate(range(5, 26), rules());
    const b = evaluate(range(5, 26, (l) => (l >= 10 && l <= 12 ? { windMs: 6 } : {})), rules());
    const merged = mergeEvaluations([a, b]);
    const common = windowRanges(merged, rules(), (t) => isDayHour(t, '2026-06-10')).map(toWindow);
    expect(common).toEqual([{ from: '05:00', to: '10:00' }, { from: '13:00', to: '22:00' }]);
    expect(windowRanges(a, rules(), (t) => isDayHour(t, '2026-06-10')).map(toWindow)).toEqual([{ from: '05:00', to: '22:00' }]);
  });
  it('tolmeldajate öine aken 22:00–05:00 (öö algab päeva kuupäeval) ja puhang lõikab selle', () => {
    const night = (hours: ForecastHour[]) => windowRanges(evaluate(hours, rules()), rules(), (t) => isNightHour(t, '2026-06-10')).map(toWindow);
    expect(night(range(20, 31))).toEqual([{ from: '22:00', to: '05:00' }]);
    expect(night(range(20, 31, (l) => (l === 25 ? { gustMs: 9 } : {})))).toEqual([{ from: '22:00', to: '01:00' }, { from: '02:00', to: '05:00' }]);
  });
  it('hhmm annab Tallinna kellaaja', () => {
    expect(hhmm(msOf(9))).toBe('09:00');
    expect(hhmm(Date.parse('2026-12-15T07:00:00Z'))).toBe('09:00'); // talv UTC+2
  });
});

describe('aknata päeva põhjus', () => {
  const cand = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => msOf(from + i));
  it('tuul kogu päeva', () => {
    const hours = range(5, 23, () => ({ windMs: 6 }));
    expect(explainNoWindow(evaluate(hours, rules()), rules(), cand(5, 21))).toBe('tuul üle 4 m/s kogu päeva');
  });
  it('sobivad tunnid liiga lühikesed', () => {
    const hours = range(5, 23, (l) => (l % 2 ? {} : { windMs: 6 }));
    expect(explainNoWindow(evaluate(hours, rules()), rules(), cand(5, 21))).toContain('alla 2 tunni järjest');
  });
  it('segapõhjused: kaks sagedasemat arvuga', () => {
    const hours = range(5, 23, (l) => (l < 12 ? { windMs: 6 } : { tempC: 2 }));
    const s = explainNoWindow(evaluate(hours, rules()), rules(), cand(5, 21));
    expect(s).toContain('tuul üle 4 m/s (7 h)');
    expect(s).toContain('temperatuur alla 5 °C (10 h)');
  });
  it('päev läbi', () => {
    expect(explainNoWindow(new Map(), rules(), [])).toBe('päev on läbi');
  });
});

describe('buildWeatherDay', () => {
  const cell = (o: (l: number) => Partial<ForecastHour> = () => ({})) => range(0, 31, o);
  it('vahemikud mitme ruudu vahel, ühine aken, tunnitabel ja roheline riba', () => {
    const a = cell((l) => ({ tempC: 8 + (l === 14 ? 4 : 0), precipMm: l === 3 ? 0.4 : 0 }));
    const b = cell((l) => ({ tempC: 7, windMs: l === 11 ? 5 : 2, gustMs: l === 11 ? 8 : 4 }));
    const d = buildWeatherDay('2026-06-10', [a, b], rules(), msOf(5), false)!;
    expect(d.temp).toEqual({ min: 7, max: 12 });
    expect(d.precipMm).toEqual({ min: 0, max: 0.4 });
    expect(d.windMax).toEqual({ min: 2, max: 5 });
    expect(d.gustMax).toEqual({ min: 4, max: 8 });
    expect(d.windows).toEqual([{ from: '05:00', to: '11:00' }, { from: '12:00', to: '22:00' }]);
    expect(d.nightWindows).toBeNull();
    expect(d.noWindowReason).toBeNull();
    expect(d.hours).toHaveLength(24);
    expect(d.hours.find((r) => r.time === '11:00')!.ok).toBe(false);
    expect(d.hours.find((r) => r.time === '12:00')!.ok).toBe(true);
    expect(d.hours.find((r) => r.time === '03:00')!.ok).toBe(false);
  });
  it('tolmeldajate aken ainult kui küsitud; aknata päeval põhjus', () => {
    const calm = buildWeatherDay('2026-06-10', [cell()], rules(), msOf(5), true)!;
    expect(calm.nightWindows).toEqual([{ from: '22:00', to: '05:00' }]);
    const windy = buildWeatherDay('2026-06-10', [cell(() => ({ windMs: 7 }))], rules(), msOf(5), false)!;
    expect(windy.windows).toEqual([]);
    expect(windy.noWindowReason).toBe('tuul üle 4 m/s kogu päeva');
  });
  it('päev puudub ühe ruudu andmetest → null', () => {
    expect(buildWeatherDay('2026-06-12', [cell()], rules(), msOf(5), false)).toBeNull();
    expect(buildWeatherDay('2026-06-10', [], rules(), msOf(5), false)).toBeNull();
  });
});
```

```bash
SSH 'npx vitest run src/services/sprayWindows.test.ts'
```
Oodatud: FAIL (`./sprayWindows` puudub).

- [ ] **Step 4: Mootor** — `src/services/sprayWindows.ts`:

```ts
// src/services/sprayWindows.ts — pritsimisaknad ilmaprognoosist (puhas loogika; server ja klient).
// Reeglid: docs/superpowers/specs/2026-12-15-hommikune-kokkuvote-design.md — piiril lubatud, sajuta sel ja järgmistel tundidel,
// aken ≥ minWindowHours järjestikust tundi; tavaaknad 05:00–22:00, tolmeldajate aknad 22:00–05:00.
import type { ForecastHour, Range, SprayRules, SprayWindow, WeatherDay, WeatherHourRow } from '../types/morning.ts';

export const HOUR_MS = 3_600_000;
export const DAY_START_HOUR = 5;
export const DAY_END_HOUR = 22;

export type HourReason = 'WIND' | 'GUST' | 'TEMP_LOW' | 'TEMP_HIGH' | 'HUMIDITY' | 'RAIN';
/** Tunni algus (ms UTC) → mittesobivuse põhjused; tühi loend = tund sobib. */
export type Evaluation = Map<number, HourReason[]>;

const FMT = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Tallinn', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const pad = (n: number) => String(n).padStart(2, '0');

export function localParts(ms: number): { date: string; hour: number; minute: number } {
  const p = Object.fromEntries(FMT.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour), minute: Number(p.minute) };
}
export const hhmm = (ms: number): string => { const p = localParts(ms); return `${pad(p.hour)}:${pad(p.minute)}`; };
export const addDaysIso = (iso: string, n: number): string => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const hourMs = (h: ForecastHour): number => Date.parse(h.time);
const r1 = (x: number) => Math.round(x * 10) / 10;

export function evaluate(hours: ForecastHour[], rules: SprayRules): Evaluation {
  const byMs = new Map(hours.map((h) => [hourMs(h), h]));
  const out: Evaluation = new Map();
  for (const h of hours) {
    const ms = hourMs(h);
    const reasons: HourReason[] = [];
    if (h.windMs > rules.maxWindMs) reasons.push('WIND');
    if (h.gustMs !== null && h.gustMs > rules.maxGustMs) reasons.push('GUST');
    if (h.tempC < rules.minTempC) reasons.push('TEMP_LOW');
    if (h.tempC > rules.maxTempC) reasons.push('TEMP_HIGH');
    if (h.humidityPct < rules.minHumidityPct) reasons.push('HUMIDITY');
    for (let k = 0; k <= rules.dryHoursAfter; k++) {
      const n = byMs.get(ms + k * HOUR_MS);
      if (!n || n.precipMm > 0) { reasons.push('RAIN'); break; } // puuduv tund = kinnitamata
    }
    out.set(ms, reasons);
  }
  return out;
}

/** Ainult tunnid, mis on olemas kõigis ruutudes; põhjused ühendatakse. */
export function mergeEvaluations(list: Evaluation[]): Evaluation {
  const out: Evaluation = new Map();
  if (!list.length) return out;
  for (const [ms] of list[0]) {
    if (!list.every((e) => e.has(ms))) continue;
    out.set(ms, [...new Set(list.flatMap((e) => e.get(ms)!))]);
  }
  return out;
}

export function windowRanges(ev: Evaluation, rules: SprayRules, inRange: (ms: number) => boolean): { startMs: number; endMs: number }[] {
  const ok = [...ev].filter(([t, r]) => r.length === 0 && inRange(t)).map(([t]) => t).sort((a, b) => a - b);
  const out: { startMs: number; endMs: number }[] = [];
  let start = -1;
  let prev = -1;
  const flush = () => { if (start >= 0 && (prev - start) / HOUR_MS + 1 >= rules.minWindowHours) out.push({ startMs: start, endMs: prev + HOUR_MS }); };
  for (const t of ok) {
    if (start >= 0 && t === prev + HOUR_MS) prev = t;
    else { flush(); start = t; prev = t; }
  }
  flush();
  return out;
}
export const toWindow = (r: { startMs: number; endMs: number }): SprayWindow => ({ from: hhmm(r.startMs), to: hhmm(r.endMs) });

export const isDayHour = (ms: number, date: string): boolean => { const p = localParts(ms); return p.date === date && p.hour >= DAY_START_HOUR && p.hour < DAY_END_HOUR; };
export const isNightHour = (ms: number, date: string): boolean => {
  const p = localParts(ms);
  return (p.date === date && p.hour >= DAY_END_HOUR) || (p.date === addDaysIso(date, 1) && p.hour < DAY_START_HOUR);
};

const num = (n: number) => String(n).replace('.', ',');
export function reasonText(r: HourReason, rules: SprayRules): string {
  switch (r) {
    case 'WIND': return `tuul üle ${num(rules.maxWindMs)} m/s`;
    case 'GUST': return `puhangud üle ${num(rules.maxGustMs)} m/s`;
    case 'TEMP_LOW': return `temperatuur alla ${num(rules.minTempC)} °C`;
    case 'TEMP_HIGH': return `temperatuur üle ${num(rules.maxTempC)} °C`;
    case 'HUMIDITY': return `õhuniiskus alla ${num(rules.minHumidityPct)} %`;
    case 'RAIN': return 'sajuoht';
  }
}

/** Miks päeva tundides akent pole (candidates = päeva tavaakna tunnid, mis pole veel möödas). */
export function explainNoWindow(ev: Evaluation, rules: SprayRules, candidates: number[]): string {
  const hours = candidates.filter((t) => ev.has(t));
  if (!hours.length) return 'päev on läbi';
  const counts = new Map<HourReason, number>();
  let free = 0;
  for (const t of hours) {
    const reasons = ev.get(t)!;
    if (!reasons.length) free++;
    for (const x of reasons) counts.set(x, (counts.get(x) ?? 0) + 1);
  }
  const whole = [...counts].filter(([, n]) => n === hours.length).map(([r]) => reasonText(r, rules));
  if (whole.length) return `${whole.slice(0, 2).join(' ja ')} kogu päeva`;
  if (free > 0) return `sobivaid tunde on, aga alla ${rules.minWindowHours} tunni järjest`;
  return [...counts].sort((a, b) => b[1] - a[1]).slice(0, 2).map(([r, n]) => `${reasonText(r, rules)} (${n} h)`).join(', ');
}

const inRanges = (ms: number, rs: { startMs: number; endMs: number }[]) => rs.some((r) => ms >= r.startMs && ms < r.endMs);

/**
 * Ühe päeva ilm ja aknad ühe või mitme ruudu (põldude rühma) kohta. cells = iga ruudu kogu tunniprognoos (sajukontrolli ees-tunnid
 * võetakse sealt); nowMs: möödunud tunnid ei lähe aknasse; withNight: lähima 7 päeva plaanis on tolmeldajatele ohtlik toode.
 * Null, kui mõne ruudu andmetes pole sel päeval ühtegi tundi.
 */
export function buildWeatherDay(date: string, cells: ForecastHour[][], rules: SprayRules, nowMs: number, withNight: boolean): WeatherDay | null {
  if (!cells.length) return null;
  const perCell = cells.map((c) => c.filter((x) => localParts(hourMs(x)).date === date));
  if (perCell.some((d) => d.length === 0)) return null;
  const merged = mergeEvaluations(cells.map((c) => evaluate(c, rules)));
  const nowHour = Math.floor(nowMs / HOUR_MS) * HOUR_MS;

  const rng = (vals: number[]): Range => ({ min: r1(Math.min(...vals)), max: r1(Math.max(...vals)) });
  const gustMaxes = perCell.map((d) => d.map((x) => x.gustMs).filter((g): g is number => g !== null)).filter((g) => g.length).map((g) => Math.max(...g));
  const dayRanges = windowRanges(merged, rules, (t) => isDayHour(t, date) && t >= nowHour);
  const nightRanges = withNight ? windowRanges(merged, rules, (t) => isNightHour(t, date) && t >= nowHour) : [];

  const byCell = cells.map((c) => new Map(c.map((x) => [hourMs(x), x])));
  const hours: WeatherHourRow[] = perCell[0].map(hourMs).filter((ms) => merged.has(ms)).map((ms) => {
    const xs = byCell.map((m) => m.get(ms)!);
    const gusts = xs.map((x) => x.gustMs).filter((g): g is number => g !== null);
    return {
      time: hhmm(ms), tempC: rng(xs.map((x) => x.tempC)), precipMm: rng(xs.map((x) => x.precipMm)), windMs: rng(xs.map((x) => x.windMs)),
      gustMs: gusts.length ? rng(gusts) : null, ok: inRanges(ms, dayRanges) || inRanges(ms, nightRanges)
    };
  });

  return {
    date,
    temp: rng(perCell.flatMap((d) => d.map((x) => x.tempC))),
    precipMm: rng(perCell.map((d) => d.reduce((s, x) => s + x.precipMm, 0))),
    windMax: rng(perCell.map((d) => Math.max(...d.map((x) => x.windMs)))),
    gustMax: gustMaxes.length ? rng(gustMaxes) : null,
    windows: dayRanges.map(toWindow),
    nightWindows: withNight ? nightRanges.map(toWindow) : null,
    noWindowReason: dayRanges.length ? null : explainNoWindow(merged, rules, [...merged.keys()].filter((t) => isDayHour(t, date) && t >= nowHour)),
    hours
  };
}
```

```bash
SSH 'find src -name "._*" -delete; npx vitest run src/services/sprayWindows.test.ts src/server/morning/days.test.ts && NODE_OPTIONS=--max-old-space-size=4096 npx tsc -b'
```
Oodatud: PASS, tsc vigadeta. Kui „tuul üle 4 m/s (7 h)“ test ebaõnnestub, kontrolli kandidaatide arvu: testis `cand(5, 21)` = 17 tundi, tund < 12 (5..11) on 7 tuult, 12..21 on 10 külma.

- [ ] **Step 5: Commit**

```bash
SSH 'git add src/server/morning/days.ts src/server/morning/days.test.ts src/services/sprayWindows.ts src/services/sprayWindows.test.ts && git commit -m "feat(morning): pritsimisakende mootor ja Tallinna päevaaritmeetika

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"'
```

---
### Task 3: Met Norway prognoos — parser, vahemälu, põldude ruudud ja öine laadija

**Files:**
- Create: `src/server/morning/forecast.ts`, `src/server/morning/forecast.test.ts`, `src/server/morning/__fixtures__/metno-locationforecast.json`, `src/server/morning/fieldCells.ts`, `src/server/morning/fieldCells.test.ts`, `src/server/morning/forecastLoader.ts`, `src/server/morning/forecastLoader.test.ts`, `src/server/morning/morningTestData.ts`
- Modify: `src/server/prod.ts` (Task 9 paneb ajastite käivituse; siin ainult laadija ise)

**Interfaces:**
- Consumes: `prisma.weatherForecastCell` (Task 1), `geometryCenter` (`src/server/weather/grid.ts`), `licenseState`, `tallinnToday` (`src/server/license.ts`), `hhmm` (Task 2).
- Produces (`forecast.ts`): `ForecastCell { lat: number; lon: number }`, `cellOf(lat, lon): ForecastCell` (0,05° ruudu keskpunkt), `cellKey(c): string` (`'11.00,21.00'`), `parseForecast(json: unknown): ForecastHour[]`, `MET_USER_AGENT`, `ForecastDeps { now: () => Date; fetch: (url: string, init: RequestInit) => Promise<Response> }`, `defaultForecastDeps`, `ForecastResult = { hours: ForecastHour[]; fetchedAt: Date; stale: boolean } | { hours: null; error: string }`, `getForecast(cell, deps?): Promise<ForecastResult>`, `resetForecastState(): void` (ainult testid).
- Produces (`fieldCells.ts`): `CellGroup { key: string; cell: ForecastCell; fieldNames: string[] }`, `loadCellGroups(year): Promise<{ groups: CellGroup[]; skipped: number }>` (ettevõtte kontekstis; `skipped` = põllud ilma kujuta).
- Produces (`forecastLoader.ts`): `shouldRunNightly(now, lastRunDay): boolean`, `refreshAllForecasts(deps?, opts?: { tenantId?: string; pauseMs?: number }): Promise<{ cells: number; failed: number }>`, `startForecastScheduler(): void`.
- Produces (`morningTestData.ts`): `TEST_CELL`, `TEST_POLYGON`, `placeTestField(t)`, `fakeHours(startIso, count, overrides?)`, `seedTestCell(hours, opts?)`, `cleanupTestCell()`.

Päris Met Norway vastuse tähelepanekud (kontrollitud 15.12.2026, ruut 58,14 / 25,89): `properties.timeseries` ~85 rida; esimesed 53 on tunnised (`next_1_hours` olemas: `precipitation_amount` mm, `probability_of_precipitation` %), seejärel 6-tunnised read (ainult `next_6_hours`/`next_12_hours`, `next_1_hours` puudub). `instant.details` sisaldab `air_temperature`, `relative_humidity`, `wind_speed`, `wind_speed_of_gust` (6-tunnistel ridadel võib puududa), `wind_from_direction`. Päised: `Expires` (~30 min), `Last-Modified`.

- [ ] **Step 1: Fikstuur** — `src/server/morning/__fixtures__/metno-locationforecast.json` (päris vastuse väljavõte: 4 esimest tunnirida, viimane tunnirida ja kaks 6-tunnist rida; väljad kärbitud kasutatavateni):

```json
{
  "type": "Feature",
  "geometry": { "type": "Point", "coordinates": [25.89, 58.14, 71] },
  "properties": {
    "meta": {
      "updated_at": "2026-12-15T18:28:49Z",
      "units": { "air_temperature": "celsius", "precipitation_amount": "mm", "relative_humidity": "%", "wind_speed": "m/s", "wind_speed_of_gust": "m/s" }
    },
    "timeseries": [
      { "time": "2026-12-15T19:00:00Z", "data": { "instant": { "details": { "air_temperature": -2.5, "relative_humidity": 91.3, "wind_speed": 4.3, "wind_speed_of_gust": 8.8, "wind_from_direction": 171.0 } },
        "next_1_hours": { "summary": { "symbol_code": "heavysnow" }, "details": { "precipitation_amount": 1.2, "probability_of_precipitation": 100.0 } },
        "next_6_hours": { "summary": { "symbol_code": "snow" }, "details": { "precipitation_amount": 2.6 } } } },
      { "time": "2026-12-15T20:00:00Z", "data": { "instant": { "details": { "air_temperature": -2.3, "relative_humidity": 91.8, "wind_speed": 4.3, "wind_speed_of_gust": 9.5, "wind_from_direction": 178.0 } },
        "next_1_hours": { "summary": { "symbol_code": "snow" }, "details": { "precipitation_amount": 0.9, "probability_of_precipitation": 100.0 } },
        "next_6_hours": { "summary": { "symbol_code": "lightsnow" }, "details": { "precipitation_amount": 1.7 } } } },
      { "time": "2026-12-15T21:00:00Z", "data": { "instant": { "details": { "air_temperature": -2.1, "relative_humidity": 92.9, "wind_speed": 4.3, "wind_speed_of_gust": 8.7, "wind_from_direction": 172.0 } },
        "next_1_hours": { "summary": { "symbol_code": "snow" }, "details": { "precipitation_amount": 0.6, "probability_of_precipitation": 100.0 } },
        "next_6_hours": { "summary": { "symbol_code": "lightsnow" }, "details": { "precipitation_amount": 0.9 } } } },
      { "time": "2026-12-15T22:00:00Z", "data": { "instant": { "details": { "air_temperature": -1.8, "relative_humidity": 93.3, "wind_speed": 3.5, "wind_speed_of_gust": 8.6, "wind_from_direction": 181.0 } },
        "next_1_hours": { "summary": { "symbol_code": "lightsnow" }, "details": { "precipitation_amount": 0.2, "probability_of_precipitation": 92.4 } },
        "next_6_hours": { "summary": { "symbol_code": "cloudy" }, "details": { "precipitation_amount": 0.0 } } } },
      { "time": "2026-12-17T23:00:00Z", "data": { "instant": { "details": { "air_temperature": 2.5, "relative_humidity": 100.0, "wind_speed": 2.2, "wind_speed_of_gust": 5.8, "wind_from_direction": 235.0 } },
        "next_1_hours": { "summary": { "symbol_code": "fog" }, "details": { "precipitation_amount": 0.0, "probability_of_precipitation": 31.0 } } } },
      { "time": "2026-12-18T00:00:00Z", "data": { "instant": { "details": { "air_temperature": 2.2, "relative_humidity": 100.0, "wind_speed": 1.9, "wind_speed_of_gust": 4.4, "wind_from_direction": 233.0 } },
        "next_6_hours": { "summary": { "symbol_code": "cloudy" }, "details": { "precipitation_amount": 0.0 } } } },
      { "time": "2026-12-18T06:00:00Z", "data": { "instant": { "details": { "air_temperature": 2.5, "relative_humidity": 99.0, "wind_speed": 2.6, "wind_from_direction": 201.0 } },
        "next_6_hours": { "summary": { "symbol_code": "cloudy" }, "details": { "precipitation_amount": 0.0 } } } }
    ]
  }
}
```

- [ ] **Step 2: Testandmed** — `src/server/morning/morningTestData.ts`:

```ts
// src/server/morning/morningTestData.ts — hommikuse kokkuvõtte testandmed: Eestist kauge prognoosiruut (live-ruute ei puudutata) ja tunniread.
import type { Prisma } from '@prisma/client';
import { prisma, runAsTenant } from '../db.ts';
import type { TestTenant } from '../mcp/testTenant.ts';
import type { ForecastHour } from '../../types/morning.ts';

/** Ruut (0,05° keskpunkt), kuhu TEST_POLYGON keskpunkt (11,02 / 21,02) kuulub. */
export const TEST_CELL = { lat: 11, lon: 21 };
export const TEST_POLYGON = {
  type: 'Polygon',
  coordinates: [[[21.019, 11.019], [21.021, 11.019], [21.021, 11.021], [21.019, 11.021], [21.019, 11.019]]]
};

/** Paneb testettevõtte hooaja põllule kuju (testettevõtte vaikekuju on `{}`). */
export async function placeTestField(t: TestTenant): Promise<void> {
  await runAsTenant(t.tenantId, () => prisma.fieldSeason.update({ where: { id: t.ids.fieldSeasonId }, data: { geometry: TEST_POLYGON } }));
}

/** Järjestikused tunniread alates `startIso`; vaikimisi rahulik, soe, sajuta ilm. */
export function fakeHours(startIso: string, count: number, o: Partial<ForecastHour> | ((i: number) => Partial<ForecastHour>) = {}): ForecastHour[] {
  const start = Date.parse(startIso);
  return Array.from({ length: count }, (_, i) => ({
    time: new Date(start + i * 3_600_000).toISOString(),
    tempC: 12, humidityPct: 70, windMs: 2, gustMs: 4, precipMm: 0, precipProb: 0,
    ...(typeof o === 'function' ? o(i) : o)
  }));
}

export async function seedTestCell(hours: ForecastHour[], opts: { fetchedAt?: Date; expiresAt?: Date } = {}): Promise<void> {
  const fetchedAt = opts.fetchedAt ?? new Date();
  const expiresAt = opts.expiresAt ?? new Date(Date.now() + 3_600_000);
  const data = { fetchedAt, expiresAt, hours: hours as unknown as Prisma.InputJsonValue, error: null, errorAt: null };
  await prisma.weatherForecastCell.upsert({ where: { lat_lon: TEST_CELL }, update: data, create: { ...TEST_CELL, ...data } });
}

export const cleanupTestCell = async (): Promise<void> => { await prisma.weatherForecastCell.deleteMany({ where: TEST_CELL }); };
```

- [ ] **Step 3: Parseri ja vahemälu test (kirjuta enne)** — `src/server/morning/forecast.test.ts`:

```ts
import { describe, it, expect, beforeEach, afterAll, vi } from 'vitest';
import { readFileSync } from 'fs';
import { prisma } from '../db';
import { parseForecast, cellOf, cellKey, getForecast, resetForecastState, MET_USER_AGENT, type ForecastDeps } from './forecast';
import { fakeHours, seedTestCell, cleanupTestCell, TEST_CELL } from './morningTestData';

const sample = JSON.parse(readFileSync(new URL('./__fixtures__/metno-locationforecast.json', import.meta.url), 'utf8'));

describe('parseForecast (päris vastuse väljavõte)', () => {
  const hours = parseForecast(sample);
  it('ainult tunnised read: 6-tunnised read (ilma next_1_hours-ita) jäävad välja', () => {
    expect(hours).toHaveLength(5);
    expect(hours.map((h) => h.time)).not.toContain('2026-12-18T00:00:00.000Z');
  });
  it('väljad: temperatuur, niiskus, tuul, puhang, sademed, sademe tõenäosus', () => {
    expect(hours[0]).toEqual({ time: '2026-12-15T19:00:00.000Z', tempC: -2.5, humidityPct: 91.3, windMs: 4.3, gustMs: 8.8, precipMm: 1.2, precipProb: 100 });
    expect(hours[4]).toEqual({ time: '2026-12-17T23:00:00.000Z', tempC: 2.5, humidityPct: 100, windMs: 2.2, gustMs: 5.8, precipMm: 0, precipProb: 31 });
  });
  it('puuduv puhang ja tõenäosus → null; puuduv kohustuslik väli jätab rea välja; tühi vastus viskab', () => {
    const row = { time: '2026-06-10T07:00:00Z', data: { instant: { details: { air_temperature: 10, relative_humidity: 60, wind_speed: 3 } }, next_1_hours: { details: { precipitation_amount: 0 } } } };
    const bad = { time: '2026-06-10T08:00:00Z', data: { instant: { details: { air_temperature: 10 } }, next_1_hours: { details: { precipitation_amount: 0 } } } };
    const r = parseForecast({ properties: { timeseries: [row, bad] } });
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ gustMs: null, precipProb: null });
    expect(() => parseForecast({ properties: { timeseries: [bad] } })).toThrow();
    expect(() => parseForecast({})).toThrow();
  });
});

describe('ruudustik', () => {
  it('põld kuulub ruutu keskpunkti järgi, päring ruudu keskpunkti kohta', () => {
    expect(cellOf(58.14, 25.89)).toEqual({ lat: 58.15, lon: 25.9 });
    expect(cellOf(58.124, 25.874)).toEqual({ lat: 58.1, lon: 25.85 });
    expect(cellKey({ lat: 11, lon: 21 })).toBe('11.00,21.00');
  });
});

type Reply = { status: number; headers?: Record<string, string> } | Error;
function fakeFetch(replies: Reply[]) {
  const calls: { url: string; headers: Record<string, string> }[] = [];
  let i = 0;
  const fetch: ForecastDeps['fetch'] = async (url, init) => {
    calls.push({ url: String(url), headers: { ...((init?.headers as Record<string, string>) ?? {}) } });
    const r = replies[Math.min(i++, replies.length - 1)];
    if (r instanceof Error) throw r;
    return new Response(r.status === 304 ? null : JSON.stringify(sample), { status: r.status, headers: r.headers });
  };
  return { fetch, calls };
}

describe('getForecast (vahemälu, live platvormi tabel, võltsitud Met Norway)', () => {
  let now = new Date('2026-12-15T05:00:00Z');
  const deps = (f: ReturnType<typeof fakeFetch>): ForecastDeps => ({ now: () => now, fetch: f.fetch });
  const row = () => prisma.weatherForecastCell.findUnique({ where: { lat_lon: TEST_CELL } });
  beforeEach(async () => { resetForecastState(); await cleanupTestCell(); now = new Date('2026-12-15T05:00:00Z'); vi.restoreAllMocks(); });
  afterAll(cleanupTestCell);

  it('esimene päring salvestab, teine enne Expires-it ei päri; User-Agent on üldine rakenduse tunnus', async () => {
    const f = fakeFetch([{ status: 200, headers: { Expires: 'Tue, 15 Dec 2026 05:30:00 GMT', 'Last-Modified': 'Tue, 15 Dec 2026 04:55:00 GMT' } }]);
    const r1 = await getForecast(TEST_CELL, deps(f));
    expect(f.calls).toHaveLength(1);
    expect(f.calls[0].url).toBe('https://api.met.no/weatherapi/locationforecast/2.0/complete?lat=11.0000&lon=21.0000');
    expect(f.calls[0].headers['User-Agent']).toBe(MET_USER_AGENT);
    expect(MET_USER_AGENT).toBe('Teris (teris.ee)');
    expect(f.calls[0].headers['If-Modified-Since']).toBeUndefined();
    expect(r1).toMatchObject({ stale: false });
    expect(r1.hours).toHaveLength(5);
    now = new Date('2026-12-15T05:10:00Z');
    await getForecast(TEST_CELL, deps(f));
    expect(f.calls).toHaveLength(1);
  });

  it('pärast Expires-it päring If-Modified-Since-ga; 304 uuendab ainult expiresAt-i', async () => {
    const f = fakeFetch([
      { status: 200, headers: { Expires: 'Tue, 15 Dec 2026 05:30:00 GMT', 'Last-Modified': 'Tue, 15 Dec 2026 04:55:00 GMT' } },
      { status: 304, headers: { Expires: 'Tue, 15 Dec 2026 06:00:00 GMT' } }
    ]);
    await getForecast(TEST_CELL, deps(f));
    const first = await row();
    now = new Date('2026-12-15T05:31:00Z');
    const r2 = await getForecast(TEST_CELL, deps(f));
    expect(f.calls).toHaveLength(2);
    expect(f.calls[1].headers['If-Modified-Since']).toBe('Tue, 15 Dec 2026 04:55:00 GMT');
    const second = await row();
    expect(second!.expiresAt.toISOString()).toBe('2026-12-15T06:00:00.000Z');
    expect(second!.fetchedAt.getTime()).toBe(first!.fetchedAt.getTime());
    expect(r2.hours).toHaveLength(5);
  });

  it('viga: ≤ 12 h vana prognoos läheb edasi märkega „stale“, vanem mitte; viga logitakse tabelisse ja järgmine katse ootab 5 min', async () => {
    await seedTestCell(fakeHours('2026-12-15T00:00:00Z', 10), { fetchedAt: new Date('2026-12-15T03:00:00Z'), expiresAt: new Date('2026-12-15T04:00:00Z') });
    const f = fakeFetch([new Error('võrk maas')]);
    const r = await getForecast(TEST_CELL, deps(f));
    expect(r).toMatchObject({ stale: true });
    expect(r.hours).toHaveLength(10);
    expect((await row())!.error).toContain('võrk maas');
    await getForecast(TEST_CELL, deps(f));
    expect(f.calls).toHaveLength(1); // 5 min ooteaeg pärast viga
    await seedTestCell(fakeHours('2026-12-14T00:00:00Z', 10), { fetchedAt: new Date('2026-12-14T15:00:00Z'), expiresAt: new Date('2026-12-14T16:00:00Z') }); // 14 h vana
    const old = await getForecast(TEST_CELL, deps(fakeFetch([new Error('võrk maas')])));
    expect(old).toEqual({ hours: null, error: 'Ilmaprognoosi ei õnnestunud laadida' });
  });

  it('429: 1 h paus kõigile päringutele, logi üks kord', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    const f = fakeFetch([{ status: 429 }]);
    const r1 = await getForecast(TEST_CELL, deps(f));
    expect(r1.hours).toBeNull();
    now = new Date('2026-12-15T05:10:00Z');
    await getForecast(TEST_CELL, deps(f));
    await getForecast({ lat: 11.05, lon: 21 }, deps(f)); // teine ruut peatatud samuti
    expect(f.calls).toHaveLength(1);
    expect(err).toHaveBeenCalledTimes(1);
    now = new Date('2026-12-15T06:01:00Z');
    await getForecast(TEST_CELL, deps(f));
    expect(f.calls).toHaveLength(2);
    await prisma.weatherForecastCell.deleteMany({ where: { lat: 11.05, lon: 21 } });
  });

  it('203 (deprecated): andmed on kasutusel, hoiatus logis üks kord päevas', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const f = fakeFetch([{ status: 203 }]);
    const r = await getForecast(TEST_CELL, deps(f));
    expect(r.hours).toHaveLength(5);
    now = new Date('2026-12-15T05:40:00Z'); // vaikimisi 30 min aegumine möödas
    await getForecast(TEST_CELL, deps(f));
    expect(f.calls).toHaveLength(2);
    expect(warn).toHaveBeenCalledTimes(1);
  });
});
```

```bash
SSH 'find src -name "._*" -delete; npx vitest run src/server/morning/forecast.test.ts'
```
Oodatud: FAIL (`./forecast` puudub).

- [ ] **Step 4: Parser ja vahemälu** — `src/server/morning/forecast.ts`:

```ts
// src/server/morning/forecast.ts — Met Norway locationforecast 2.0 (CC BY 4.0): parser, 0,05° ruudud ja vahemälu platvormi tabelis.
// Päring ainult kui expiresAt on möödas; If-Modified-Since (304 → ainult expiresAt); viga → viimane prognoos, kui ≤ 12 h vana;
// 429/403 → 1 h paus kõigile päringutele; 203 (deprecated) → üks hoiatus päevas. User-Agent on üldine rakenduse tunnus (isikuandmeteta).
import type { Prisma } from '@prisma/client';
import { prisma } from '../db.ts';
import { tallinnToday } from '../license.ts';
import type { ForecastHour } from '../../types/morning.ts';

export const MET_URL = 'https://api.met.no/weatherapi/locationforecast/2.0/complete';
export const MET_USER_AGENT = 'Teris (teris.ee)';
export const FORECAST_MAX_AGE_MS = 12 * 3_600_000;
export const BLOCKED_PAUSE_MS = 3_600_000;
const DEFAULT_TTL_MS = 30 * 60_000; // kui Expires puudub
const ERROR_RETRY_MS = 5 * 60_000; // pärast viga ei kordata iga vaate avamisel
export const FORECAST_FAILED = 'Ilmaprognoosi ei õnnestunud laadida';

export interface ForecastCell { lat: number; lon: number }
const STEP = 0.05;
const snap = (x: number) => Number((Math.round(x / STEP) * STEP).toFixed(2));
/** Põld kuulub ruutu oma keskpunkti järgi; päring tehakse ruudu keskpunkti kohta. */
export const cellOf = (lat: number, lon: number): ForecastCell => ({ lat: snap(lat), lon: snap(lon) });
export const cellKey = (c: ForecastCell): string => `${c.lat.toFixed(2)},${c.lon.toFixed(2)}`;

type MetRow = { time?: unknown; data?: { instant?: { details?: Record<string, unknown> }; next_1_hours?: { details?: Record<string, unknown> } } };
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** Ainult tunnised read (next_1_hours olemas); 6-tunnised read jäetakse välja. */
export function parseForecast(json: unknown): ForecastHour[] {
  const series = (json as { properties?: { timeseries?: unknown } } | null)?.properties?.timeseries;
  if (!Array.isArray(series)) throw new Error('Met Norway vastuses puudub prognoos');
  const out: ForecastHour[] = [];
  for (const row of series as MetRow[]) {
    const inst = row?.data?.instant?.details;
    const next = row?.data?.next_1_hours?.details;
    if (!inst || !next || typeof row.time !== 'string') continue;
    const t = num(inst.air_temperature), rh = num(inst.relative_humidity), w = num(inst.wind_speed), p = num(next.precipitation_amount);
    if (t === null || rh === null || w === null || p === null) continue;
    out.push({ time: new Date(row.time).toISOString(), tempC: t, humidityPct: rh, windMs: w, gustMs: num(inst.wind_speed_of_gust), precipMm: p, precipProb: num(next.probability_of_precipitation) });
  }
  if (!out.length) throw new Error('Met Norway vastuses puuduvad tunniread');
  return out.sort((a, b) => a.time.localeCompare(b.time));
}

export interface ForecastDeps { now: () => Date; fetch: (url: string, init: RequestInit) => Promise<Response> }
export const defaultForecastDeps: ForecastDeps = { now: () => new Date(), fetch: (url, init) => fetch(url, init) };

export type ForecastResult = { hours: ForecastHour[]; fetchedAt: Date; stale: boolean } | { hours: null; error: string };

let pausedUntil = 0;
let deprecatedLoggedDay: string | null = null;
const inflight = new Map<string, Promise<ForecastResult>>();
/** Ainult testid: lähtestab mooduli oleku (paus, logipäev, pooleli päringud). */
export function resetForecastState(): void { pausedUntil = 0; deprecatedLoggedDay = null; inflight.clear(); }

const hoursOf = (row: { hours: unknown } | null): ForecastHour[] => (row && Array.isArray(row.hours) ? (row.hours as unknown as ForecastHour[]) : []);

/** Vahemälus olev prognoos, kui see on ≤ 12 h vana; muidu viga. */
function fallback(row: { hours: unknown; fetchedAt: Date; error: string | null } | null, now: Date): ForecastResult {
  const hours = hoursOf(row);
  if (row && hours.length && now.getTime() - row.fetchedAt.getTime() <= FORECAST_MAX_AGE_MS) return { hours, fetchedAt: row.fetchedAt, stale: row.error !== null };
  return { hours: null, error: FORECAST_FAILED };
}

async function fetchAndStore(cell: ForecastCell, row: { lastModified: string | null } | null, deps: ForecastDeps): Promise<void> {
  const now = deps.now();
  const url = `${MET_URL}?lat=${cell.lat.toFixed(4)}&lon=${cell.lon.toFixed(4)}`;
  const headers: Record<string, string> = { 'User-Agent': MET_USER_AGENT, Accept: 'application/json' };
  if (row?.lastModified) headers['If-Modified-Since'] = row.lastModified;
  const res = await deps.fetch(url, { headers });
  if (res.status === 429 || res.status === 403) {
    if (now.getTime() >= pausedUntil) console.error(`[Morning] Met Norway keelas päringud (HTTP ${res.status}), paus 1 h`);
    pausedUntil = now.getTime() + BLOCKED_PAUSE_MS;
    throw new Error(`Met Norway keelas päringud (HTTP ${res.status})`);
  }
  const expiresHeader = Date.parse(res.headers.get('Expires') ?? '');
  const expiresAt = new Date(Number.isFinite(expiresHeader) && expiresHeader > now.getTime() ? expiresHeader : now.getTime() + DEFAULT_TTL_MS);
  if (res.status === 304) {
    if (!row) throw new Error('Met Norway vastas 304 ilma vahemäluta');
    await prisma.weatherForecastCell.update({ where: { lat_lon: cell }, data: { expiresAt, error: null, errorAt: null } });
    return;
  }
  if (res.status === 203) {
    const day = tallinnToday(now);
    if (deprecatedLoggedDay !== day) { deprecatedLoggedDay = day; console.warn('[Morning] Met Norway locationforecast on märgitud aegunuks (HTTP 203), andmed on kasutusel'); }
  }
  if (!res.ok) throw new Error(`Met Norway vastas HTTP ${res.status}`);
  const hours = parseForecast(await res.json());
  const data = { fetchedAt: now, expiresAt, lastModified: res.headers.get('Last-Modified'), hours: hours as unknown as Prisma.InputJsonValue, error: null, errorAt: null };
  await prisma.weatherForecastCell.upsert({ where: { lat_lon: cell }, update: data, create: { ...cell, ...data } });
}

async function load(cell: ForecastCell, deps: ForecastDeps): Promise<ForecastResult> {
  const now = deps.now();
  const row = await prisma.weatherForecastCell.findUnique({ where: { lat_lon: cell } });
  if (row && row.expiresAt.getTime() > now.getTime()) return fallback(row, now);
  if (now.getTime() < pausedUntil) return fallback(row, now);
  try {
    await fetchAndStore(cell, row, deps);
  } catch (err) {
    const msg = (err instanceof Error ? err.message : String(err)).slice(0, 500);
    const data = { error: msg, errorAt: now, expiresAt: new Date(now.getTime() + ERROR_RETRY_MS) };
    await prisma.weatherForecastCell.upsert({ where: { lat_lon: cell }, update: data, create: { ...cell, ...data, fetchedAt: new Date(0), hours: [] } });
    return fallback(await prisma.weatherForecastCell.findUnique({ where: { lat_lon: cell } }), now);
  }
  return fallback(await prisma.weatherForecastCell.findUnique({ where: { lat_lon: cell } }), now);
}

/** Ruudu prognoos: vahemälu või värske päring; samaaegsed päringud sama ruudu kohta ühinevad. */
export function getForecast(cell: ForecastCell, deps: ForecastDeps = defaultForecastDeps): Promise<ForecastResult> {
  const key = cellKey(cell);
  const running = inflight.get(key);
  if (running) return running;
  const p = load(cell, deps).finally(() => inflight.delete(key));
  inflight.set(key, p);
  return p;
}
```

```bash
SSH 'npx vitest run src/server/morning/forecast.test.ts'
```
Oodatud: PASS (kui `Response` 203/304 koos `null` kehaga viskab, kasuta 304 puhul `new Response(null, { status: 304 })` nagu testis; muud staatused JSON-kehaga).

- [ ] **Step 5: Põldude ruudud (test ja kood)** — `src/server/morning/fieldCells.test.ts`:

```ts
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { runAsTenant } from '../db';
import { createTestTenant, type TestTenant } from '../mcp/testTenant';
import { loadCellGroups } from './fieldCells';
import { placeTestField } from './morningTestData';

describe('loadCellGroups', () => {
  let t: TestTenant;
  beforeAll(async () => { t = await createTestTenant('cells'); });
  afterAll(async () => { await t?.cleanup(); });
  const run = () => runAsTenant(t.tenantId, () => loadCellGroups(2026), 'morning-test');

  it('põld ilma kujuta ei kuulu ühtegi ruutu, loendatakse vahelejäetuks', async () => {
    expect(await run()).toEqual({ groups: [], skipped: 1 });
  });
  it('põld kuulub ruutu keskpunkti järgi; rühma nimekiri on põldude nimedega', async () => {
    await placeTestField(t);
    expect(await run()).toEqual({ groups: [{ key: '11.00,21.00', cell: { lat: 11, lon: 21 }, fieldNames: ['Toosi'] }], skipped: 0 });
  });
});
```

`src/server/morning/fieldCells.ts`:

```ts
// src/server/morning/fieldCells.ts — ettevõtte põllud → Met Norway ruudud (0,05°). Käivita ettevõtte kontekstis (runAsTenant).
import { prisma } from '../db.ts';
import { geometryCenter } from '../weather/grid.ts';
import { cellOf, cellKey, type ForecastCell } from './forecast.ts';

export interface CellGroup { key: string; cell: ForecastCell; fieldNames: string[] }

/** Aasta hooaegade põllud ruutude kaupa; `skipped` = põllud, millel pole kuju (ilmast väljas, muudes plokkides alles). */
export async function loadCellGroups(year: number): Promise<{ groups: CellGroup[]; skipped: number }> {
  const seasons = await prisma.fieldSeason.findMany({ where: { year }, select: { geometry: true, field: { select: { name: true } } } });
  const by = new Map<string, CellGroup>();
  let skipped = 0;
  for (const s of seasons) {
    const c = geometryCenter(s.geometry);
    if (!c) { skipped++; continue; }
    const cell = cellOf(c.lat, c.lon);
    const key = cellKey(cell);
    (by.get(key) ?? by.set(key, { key, cell, fieldNames: [] }).get(key)!).fieldNames.push(s.field.name);
  }
  const groups = [...by.values()]
    .map((g) => ({ ...g, fieldNames: [...new Set(g.fieldNames)].sort((a, b) => a.localeCompare(b, 'et')) }))
    .sort((a, b) => b.fieldNames.length - a.fieldNames.length || a.key.localeCompare(b.key));
  return { groups, skipped };
}
```

```bash
SSH 'npx vitest run src/server/morning/fieldCells.test.ts'
```
Oodatud: PASS.

- [ ] **Step 6: Öine laadija (test ja kood)** — `src/server/morning/forecastLoader.test.ts`:

```ts
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { authDb, prisma } from '../db';
import { createTestTenant, type TestTenant } from '../mcp/testTenant';
import { shouldRunNightly, refreshAllForecasts } from './forecastLoader';
import { resetForecastState, type ForecastDeps } from './forecast';
import { placeTestField, cleanupTestCell, TEST_CELL } from './morningTestData';

describe('shouldRunNightly (Tallinna aeg, 04:30–08:00, üks kord päevas)', () => {
  it('talv (UTC+2) ja suvi (UTC+3)', () => {
    expect(shouldRunNightly(new Date('2026-12-15T02:29:00Z'), null)).toBe(false); // 04:29
    expect(shouldRunNightly(new Date('2026-12-15T02:30:00Z'), null)).toBe(true);  // 04:30
    expect(shouldRunNightly(new Date('2026-12-15T05:59:00Z'), null)).toBe(true);  // 07:59
    expect(shouldRunNightly(new Date('2026-12-15T06:00:00Z'), null)).toBe(false); // 08:00
    expect(shouldRunNightly(new Date('2026-06-10T01:30:00Z'), null)).toBe(true);  // 04:30 EEST
    expect(shouldRunNightly(new Date('2026-06-10T01:29:00Z'), null)).toBe(false);
  });
  it('sama päeva teist korda ei käivitata', () => {
    expect(shouldRunNightly(new Date('2026-12-15T03:00:00Z'), '2026-12-15')).toBe(false);
    expect(shouldRunNightly(new Date('2026-12-15T03:00:00Z'), '2026-12-14')).toBe(true);
  });
});

describe('refreshAllForecasts', () => {
  let t: TestTenant;
  let calls = 0;
  const deps: ForecastDeps = {
    now: () => new Date('2026-05-11T02:00:00Z'),
    fetch: async () => { calls++; return new Response(JSON.stringify({ properties: { timeseries: [{ time: '2026-05-11T02:00:00Z', data: { instant: { details: { air_temperature: 9, relative_humidity: 80, wind_speed: 2 } }, next_1_hours: { details: { precipitation_amount: 0 } } } }] } }), { status: 200, headers: { Expires: 'Mon, 11 May 2026 02:30:00 GMT' } }); }
  };
  beforeAll(async () => { t = await createTestTenant('fcload'); await placeTestField(t); });
  afterAll(async () => { await cleanupTestCell(); await t?.cleanup(); });
  beforeEach(async () => { calls = 0; resetForecastState(); await cleanupTestCell(); });

  it('laeb ainult piiratud ettevõtte ruudud; teine käik enne Expires-it ei päri', async () => {
    const r = await refreshAllForecasts(deps, { tenantId: t.tenantId, pauseMs: 0 });
    expect(r).toEqual({ cells: 1, failed: 0 });
    expect(calls).toBe(1);
    expect((await prisma.weatherForecastCell.findUnique({ where: { lat_lon: TEST_CELL } }))!.hours).toHaveLength(1);
    await refreshAllForecasts(deps, { tenantId: t.tenantId, pauseMs: 0 });
    expect(calls).toBe(1);
  });
  it('aegunud litsentsiga ettevõtte ruute ei laeta', async () => {
    await authDb().tenantLicense.update({ where: { tenantId: t.tenantId }, data: { validUntil: new Date('2020-01-01') } });
    expect(await refreshAllForecasts(deps, { tenantId: t.tenantId, pauseMs: 0 })).toEqual({ cells: 0, failed: 0 });
    expect(calls).toBe(0);
    await authDb().tenantLicense.update({ where: { tenantId: t.tenantId }, data: { validUntil: new Date('2099-12-31') } });
  });
});
```

`src/server/morning/forecastLoader.ts`:

```ts
// src/server/morning/forecastLoader.ts — Met Norway prognoosi öine värskendus (~04:30 Tallinna aja järgi) kõigi aktiivse litsentsiga ettevõtete põldude ruutudele.
// Vaate avamisel värskendab aegunud ruudud getForecast ise; siin ainult eellaadimine.
import { authDb, runAsTenant } from '../db.ts';
import { licenseState, tallinnToday } from '../license.ts';
import { hhmm } from '../../services/sprayWindows.ts';
import { loadCellGroups } from './fieldCells.ts';
import { getForecast, defaultForecastDeps, cellKey, type ForecastCell, type ForecastDeps } from './forecast.ts';

export const NIGHTLY_FROM = '04:30';
export const NIGHTLY_UNTIL = '08:00'; // taaskäivituse järel jõuab veel järele
const PAUSE_BETWEEN_MS = 300;
const TICK_MS = 5 * 60_000;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function shouldRunNightly(now: Date, lastRunDay: string | null): boolean {
  if (lastRunDay === tallinnToday(now)) return false;
  const hm = hhmm(now.getTime());
  return hm >= NIGHTLY_FROM && hm < NIGHTLY_UNTIL;
}

export async function refreshAllForecasts(deps: ForecastDeps = defaultForecastDeps, opts: { tenantId?: string; pauseMs?: number } = {}): Promise<{ cells: number; failed: number }> {
  const now = deps.now();
  const today = tallinnToday(now);
  const licenses = await authDb().tenantLicense.findMany({ where: opts.tenantId ? { tenantId: opts.tenantId } : {}, select: { tenantId: true, modules: true, validUntil: true } });
  const activeIds = new Set((await authDb().tenant.findMany({ where: { status: 'ACTIVE', id: { in: licenses.map((l) => l.tenantId) } }, select: { id: true } })).map((t) => t.id));
  const cells = new Map<string, ForecastCell>();
  for (const l of licenses.filter((x) => activeIds.has(x.tenantId) && !licenseState(x, today).readOnly)) {
    try {
      await runAsTenant(l.tenantId, async () => { for (const g of (await loadCellGroups(Number(today.slice(0, 4)))).groups) cells.set(cellKey(g.cell), g.cell); });
    } catch (err) { console.error(`[Morning] ruudud ${l.tenantId} ebaõnnestusid:`, err); }
  }
  let failed = 0;
  for (const c of cells.values()) {
    const r = await getForecast(c, deps);
    if (r.hours === null || r.stale) failed++;
    await sleep(opts.pauseMs ?? PAUSE_BETWEEN_MS);
  }
  return { cells: cells.size, failed };
}

let lastRunDay: string | null = null;
let running = false;
export function startForecastScheduler(): void {
  const tick = () => {
    const now = new Date();
    if (running || !shouldRunNightly(now, lastRunDay)) return;
    running = true;
    lastRunDay = tallinnToday(now);
    refreshAllForecasts()
      .then((r) => console.log(`[Morning] prognoos värskendatud: ${r.cells} ruutu, ${r.failed} ebaõnnestus`))
      .catch((err) => console.error('[Morning] prognoosi öine laadimine ebaõnnestus:', err))
      .finally(() => { running = false; });
  };
  setInterval(tick, TICK_MS).unref();
  setTimeout(tick, 30_000).unref();
}
```

- [ ] **Step 7: Kontroll ja commit**

```bash
SSH 'find src -name "._*" -delete; npx vitest run src/server/morning && NODE_OPTIONS=--max-old-space-size=4096 npx tsc -b'
```
Oodatud: kõik `src/server/morning` testid PASS, tsc vigadeta.

```bash
SSH 'git add src/server/morning && git commit -m "feat(morning): Met Norway prognoosi parser, vahemälu ja öine laadija

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"'
```

---

### Task 4: Pritsimisreeglid, taimekaitseplaanid ja ilmaplokk

**Files:**
- Create: `src/server/morning/sprayRules.ts`, `src/server/morning/sprayRules.test.ts`, `src/server/morning/pppPlans.ts`, `src/server/morning/weatherBlock.ts`, `src/server/morning/weatherBlock.test.ts`

**Interfaces:**
- Consumes: `buildWeatherDay` (Task 2), `getForecast`, `loadCellGroups` (Task 3), `SprayRules`, `SPRAY_RULE_LIMITS`, `DEFAULT_SPRAY_RULES`, `WeatherBlock` (Task 1), `PRIA_ACTIVITY` (`src/services/pria.ts`), `seedPpp` (`src/server/ppp/pppTestData.ts`).
- Produces (`sprayRules.ts`): `loadSprayRules(): Promise<SprayRules>`, `parseSprayRules(body: unknown): { rules: SprayRules } | { error: string }`, `saveSprayRules(r: SprayRules): Promise<void>`, `resetSprayRules(): Promise<void>`, `isDefaultSprayRules(): Promise<boolean>`.
- Produces (`pppPlans.ts`): `PlanProduct { workId: string; year: number; fieldId: number; fieldName: string; productId: string; productName: string; authorizationEndsAt: string | null; pollinatorNightOnly: boolean; plannedFrom: string }`, `loadPppPlans(today: string, days: number): Promise<PlanProduct[]>` (taimekaitseplaanid ilma kanneteta, mis kattuvad vahemikuga [täna, täna + days]).
- Produces (`weatherBlock.ts`): `buildWeatherBlock(o: { today: string; now: Date; deps?: ForecastDeps }): Promise<WeatherBlock>`, `NO_GEOMETRY`.

- [ ] **Step 1: Reeglite test (kirjuta enne)** — `src/server/morning/sprayRules.test.ts`:

```ts
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { prisma, runAsTenant } from '../db';
import { createTestTenant, type TestTenant } from '../mcp/testTenant';
import { DEFAULT_SPRAY_RULES } from '../../types/morning';
import { loadSprayRules, parseSprayRules, saveSprayRules, resetSprayRules, isDefaultSprayRules } from './sprayRules';

describe('parseSprayRules', () => {
  it('kehtivad väärtused (komaga tekst pole lubatud, ainult arvud)', () => {
    expect(parseSprayRules({ ...DEFAULT_SPRAY_RULES, maxWindMs: 3.5 })).toEqual({ rules: { ...DEFAULT_SPRAY_RULES, maxWindMs: 3.5 } });
  });
  it('vead: puuduv väli, piirist väljas, täisarv, ristkontroll', () => {
    expect(parseSprayRules({ ...DEFAULT_SPRAY_RULES, maxWindMs: undefined })).toEqual({ error: 'Tuul kuni: sisesta arv' });
    expect(parseSprayRules({ ...DEFAULT_SPRAY_RULES, maxWindMs: 31 })).toEqual({ error: 'Tuul kuni: lubatud 0–30 m/s' });
    expect(parseSprayRules({ ...DEFAULT_SPRAY_RULES, dryHoursAfter: 1.5 })).toEqual({ error: 'Sajuta tunde pärast: sisesta täisarv' });
    expect(parseSprayRules({ ...DEFAULT_SPRAY_RULES, maxGustMs: 3 })).toEqual({ error: 'Puhangute piir ei saa olla väiksem kui tuule piir' });
    expect(parseSprayRules({ ...DEFAULT_SPRAY_RULES, minTempC: 25, maxTempC: 25 })).toEqual({ error: 'Temperatuuri ülempiir peab olema suurem kui alampiir' });
    expect(parseSprayRules(null)).toEqual({ error: 'Vigane päring' });
  });
});

describe('pritsimisreeglid ettevõtte kaupa (live-andmebaas)', () => {
  let a: TestTenant; let b: TestTenant;
  beforeAll(async () => { a = await createTestTenant('sprA'); b = await createTestTenant('sprB'); });
  afterAll(async () => {
    for (const t of [a, b]) await runAsTenant(t.tenantId, () => prisma.sprayWeatherRule.deleteMany({})).catch(() => {});
    await a?.cleanup(); await b?.cleanup();
  });
  const as = <T>(t: TestTenant, fn: () => Promise<T>) => runAsTenant(t.tenantId, fn, 'morning-test');

  it('rida puudub → vaikeväärtused; salvestus, uuesti salvestus ja taastamine', async () => {
    expect(await as(a, loadSprayRules)).toEqual(DEFAULT_SPRAY_RULES);
    expect(await as(a, isDefaultSprayRules)).toBe(true);
    await as(a, () => saveSprayRules({ ...DEFAULT_SPRAY_RULES, maxWindMs: 6 }));
    await as(a, () => saveSprayRules({ ...DEFAULT_SPRAY_RULES, maxWindMs: 5 }));
    expect((await as(a, loadSprayRules)).maxWindMs).toBe(5);
    expect(await as(a, isDefaultSprayRules)).toBe(false);
    await as(a, resetSprayRules);
    expect(await as(a, loadSprayRules)).toEqual(DEFAULT_SPRAY_RULES);
  });
  it('ettevõtted on eraldatud', async () => {
    await as(a, () => saveSprayRules({ ...DEFAULT_SPRAY_RULES, minWindowHours: 4 }));
    expect((await as(b, loadSprayRules)).minWindowHours).toBe(2);
    expect(await as(b, () => prisma.sprayWeatherRule.count())).toBe(0);
  });
});
```

```bash
SSH 'npx vitest run src/server/morning/sprayRules.test.ts'
```
Oodatud: FAIL (`./sprayRules` puudub).

- [ ] **Step 2: Reeglid** — `src/server/morning/sprayRules.ts`:

```ts
// src/server/morning/sprayRules.ts — ettevõtte pritsimisreeglid (tabel spray_weather_rules; rida puudub → vaikeväärtused). Ettevõtte kontekstis.
import { prisma } from '../db.ts';
import { DEFAULT_SPRAY_RULES, SPRAY_RULE_LIMITS, type SprayRules } from '../../types/morning.ts';

const KEYS = Object.keys(SPRAY_RULE_LIMITS) as (keyof SprayRules)[];
const fromRow = (r: SprayRules): SprayRules => Object.fromEntries(KEYS.map((k) => [k, r[k]])) as unknown as SprayRules;

export async function loadSprayRules(): Promise<SprayRules> {
  const row = await prisma.sprayWeatherRule.findFirst();
  return row ? fromRow(row) : { ...DEFAULT_SPRAY_RULES };
}
export async function isDefaultSprayRules(): Promise<boolean> { return (await prisma.sprayWeatherRule.count()) === 0; }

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
```

```bash
SSH 'npx vitest run src/server/morning/sprayRules.test.ts'
```
Oodatud: PASS.

- [ ] **Step 3: Taimekaitseplaanid** — `src/server/morning/pppPlans.ts` (testitakse ilmaploki ja hoiatuste testides):

```ts
// src/server/morning/pppPlans.ts — lähimate päevade taimekaitseplaanid koos toodetega (tolmeldajate ja müügiloa hoiatused). Ettevõtte kontekstis.
// Plaan = taimekaitsetöö ilma kanneteta ja mitte lõpetatud; plaani aeg kattub vahemikuga [täna, täna + days].
import { prisma } from '../db.ts';
import { PRIA_ACTIVITY } from '../../services/pria.ts';
import { addDays } from './days.ts';

export interface PlanProduct {
  workId: string; year: number; fieldId: number; fieldName: string;
  productId: string; productName: string;
  authorizationEndsAt: string | null; // YYYY-MM-DD
  pollinatorNightOnly: boolean;       // tootel on kasutusala, mis on lubatud ainult 22:00–05:00
  plannedFrom: string;
}

const day = (s: string) => new Date(`${s}T00:00:00Z`);

export async function loadPppPlans(today: string, days: number): Promise<PlanProduct[]> {
  const works = await prisma.fieldWork.findMany({
    where: {
      status: { not: 'DONE' },
      workType: { priaCode: PRIA_ACTIVITY.PLANT_PROTECTION },
      entries: { none: {} },
      plannedDateFrom: { not: null, lte: day(addDays(today, days)) },
      OR: [{ plannedDateTo: { gte: day(today) } }, { plannedDateTo: null, plannedDateFrom: { gte: day(today) } }],
      lines: { some: { kind: 'MATERIAL', article: { priaPlantProtectionId: { not: null } } } }
    },
    select: {
      id: true, plannedDateFrom: true,
      fieldSeason: { select: { year: true, field: { select: { id: true, name: true } } } },
      lines: { where: { kind: 'MATERIAL', article: { priaPlantProtectionId: { not: null } } }, select: { article: { select: { priaPlantProtectionId: true } } } }
    }
  });
  const ids = [...new Set(works.flatMap((w) => w.lines.map((l) => l.article!.priaPlantProtectionId!)))];
  if (!ids.length) return [];
  const products = new Map((await prisma.priaPlantProtectionProduct.findMany({
    where: { id: { in: ids } },
    select: { id: true, name: true, authorizationEndsAt: true, uses: { where: { place: 'Avamaa', pollinatorNightOnly: true }, select: { id: true }, take: 1 } }
  })).map((p) => [p.id, p]));
  const out: PlanProduct[] = [];
  for (const w of works) {
    for (const productId of new Set(w.lines.map((l) => l.article!.priaPlantProtectionId!))) {
      const p = products.get(productId);
      if (!p) continue;
      out.push({
        workId: w.id, year: w.fieldSeason.year, fieldId: w.fieldSeason.field.id, fieldName: w.fieldSeason.field.name,
        productId, productName: p.name, authorizationEndsAt: p.authorizationEndsAt ? p.authorizationEndsAt.toISOString().slice(0, 10) : null,
        pollinatorNightOnly: p.uses.length > 0, plannedFrom: w.plannedDateFrom!.toISOString().slice(0, 10)
      });
    }
  }
  return out;
}
```

- [ ] **Step 4: Ilmaploki test (kirjuta enne)** — `src/server/morning/weatherBlock.test.ts`:

```ts
import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import { runAsTenant } from '../db';
import { createTestTenant, type TestTenant } from '../mcp/testTenant';
import { seedPpp, cleanupPpp, type PppSeed } from '../ppp/pppTestData';
import { DEFAULT_SPRAY_RULES } from '../../types/morning';
import type { ForecastDeps } from './forecast';
import { buildWeatherBlock, NO_GEOMETRY } from './weatherBlock';
import { saveSprayRules, resetSprayRules } from './sprayRules';
import { placeTestField, fakeHours, seedTestCell, cleanupTestCell } from './morningTestData';

const NOW = new Date('2026-05-11T04:00:00Z'); // 07:00 EEST
const noNet: ForecastDeps = { now: () => NOW, fetch: async () => { throw new Error('võrk maas'); } };
const MAY = '2026-05-10T21:00:00Z'; // 11.05 00:00 Tallinna aja järgi

describe('ilmaplokk', () => {
  let t: TestTenant; let bare: TestTenant;
  beforeAll(async () => { t = await createTestTenant('wxb'); bare = await createTestTenant('wxn'); await placeTestField(t); });
  afterAll(async () => { await cleanupTestCell(); await t?.cleanup(); await bare?.cleanup(); });
  afterEach(async () => { await cleanupTestCell(); await runAsTenant(t.tenantId, resetSprayRules); });
  const run = (tenant = t, today = '2026-05-11', now = NOW) => runAsTenant(tenant.tenantId, () => buildWeatherBlock({ today, now, deps: noNet }), 'morning-test');

  it('rahulik päev: aken praegusest tunnist 22:00-ni, homme 05:00–22:00; tolmeldajate aknaid ei küsita', async () => {
    await seedTestCell(fakeHours(MAY, 72));
    const b = await run();
    expect(b.available).toBe(true);
    if (!b.available) return;
    expect(b.selections).toHaveLength(1); // üks ruut: „Kõik põllud“ valikut pole
    expect(b.selections[0]).toMatchObject({ key: '11.00,21.00', label: 'Toosi', fieldNames: ['Toosi'] });
    const [today, tomorrow] = b.selections[0].days;
    expect(today.date).toBe('2026-05-11');
    expect(today.windows).toEqual([{ from: '07:00', to: '22:00' }]);
    expect(today.nightWindows).toBeNull();
    expect(tomorrow.windows).toEqual([{ from: '05:00', to: '22:00' }]);
    expect(b.stale).toBe(false);
  });

  it('akna puudumisel põhjus', async () => {
    await seedTestCell(fakeHours(MAY, 72, { windMs: 6 }));
    const b = await run();
    if (!b.available) throw new Error('prognoos puudub');
    expect(b.selections[0].days[0].windows).toEqual([]);
    expect(b.selections[0].days[0].noWindowReason).toBe('tuul üle 4 m/s kogu päeva');
  });

  it('ettevõtte reeglid mõjutavad akent', async () => {
    await seedTestCell(fakeHours(MAY, 72));
    await runAsTenant(t.tenantId, () => saveSprayRules({ ...DEFAULT_SPRAY_RULES, maxWindMs: 1 }));
    const b = await run();
    if (!b.available) throw new Error('prognoos puudub');
    expect(b.selections[0].days[0].noWindowReason).toBe('tuul üle 1 m/s kogu päeva');
  });

  it('prognoos puudub ja võrk maas → teade; ≤ 12 h vana prognoos + viga → stale', async () => {
    expect(await run()).toEqual({ available: false, message: 'Ilmaprognoosi ei õnnestunud laadida' });
    await cleanupTestCell();
    await seedTestCell(fakeHours(MAY, 72), { fetchedAt: new Date(NOW.getTime() - 2 * 3_600_000), expiresAt: new Date(NOW.getTime() - 3_600_000) });
    const b = await run();
    expect(b).toMatchObject({ available: true, stale: true });
    if (b.available) expect(b.asOf).toBe('2026-05-11T02:00:00.000Z');
  });

  it('põld ilma kujuta → ilmast väljas, teade', async () => {
    expect(await run(bare)).toEqual({ available: false, message: NO_GEOMETRY });
  });
});

describe('ilmaplokk: tolmeldajatele ohtliku toote plaan', () => {
  let t: TestTenant; let s: PppSeed;
  beforeAll(async () => { t = await createTestTenant('wxp'); s = await seedPpp(t); await placeTestField(t); });
  afterAll(async () => { await cleanupTestCell(); if (s) await cleanupPpp(s.regNo); await t?.cleanup(); });

  it('plaan 01.08 on 28.07-st lähima 7 päeva sees → täna ja homme öised aknad 22:00–05:00', async () => {
    await seedTestCell(fakeHours('2026-07-27T21:00:00Z', 72));
    const now = new Date('2026-07-28T04:00:00Z');
    const b = await runAsTenant(t.tenantId, () => buildWeatherBlock({ today: '2026-07-28', now, deps: { now: () => now, fetch: async () => { throw new Error('võrk maas'); } } }), 'morning-test');
    if (!b.available) throw new Error('prognoos puudub');
    expect(b.selections[0].days[0].nightWindows).toEqual([{ from: '22:00', to: '05:00' }]);
    expect(b.selections[0].days[1].nightWindows).toEqual([{ from: '22:00', to: '05:00' }]);
  });
  it('plaan on 7 päeva taga (täna 20.07) → öiseid aknaid ei küsita', async () => {
    await seedTestCell(fakeHours('2026-07-19T21:00:00Z', 72));
    const now = new Date('2026-07-20T04:00:00Z');
    const b = await runAsTenant(t.tenantId, () => buildWeatherBlock({ today: '2026-07-20', now, deps: { now: () => now, fetch: async () => { throw new Error('võrk maas'); } } }), 'morning-test');
    if (!b.available) throw new Error('prognoos puudub');
    expect(b.selections[0].days[0].nightWindows).toBeNull();
  });
});
```

```bash
SSH 'npx vitest run src/server/morning/weatherBlock.test.ts'
```
Oodatud: FAIL (`./weatherBlock` puudub).

- [ ] **Step 5: Ilmaplokk** — `src/server/morning/weatherBlock.ts`:

```ts
// src/server/morning/weatherBlock.ts — „Ilm ja pritsimisaknad“: täna ja homme, ruutude kaupa; valikud: „Kõik põllud“ (ainult kui ruute > 1) ja iga ruut.
// Prognoos puudub / põld ilma kujuta → ilmaploki asemel teade (muud plokid tulevad). Ettevõtte kontekstis.
import { buildWeatherDay } from '../../services/sprayWindows.ts';
import type { ForecastHour, WeatherBlock, WeatherDay, WeatherSelection } from '../../types/morning.ts';
import { addDays } from './days.ts';
import { loadCellGroups } from './fieldCells.ts';
import { getForecast, defaultForecastDeps, FORECAST_FAILED, type ForecastDeps } from './forecast.ts';
import { loadPppPlans } from './pppPlans.ts';
import { loadSprayRules } from './sprayRules.ts';

export const NO_GEOMETRY = 'Põldudel puudub kuju, ilmaprognoosi ei saa koostada';
const labelOf = (names: string[]) => (names.length <= 3 ? names.join(', ') : `${names.slice(0, 3).join(', ')} +${names.length - 3}`);

export async function buildWeatherBlock(o: { today: string; now: Date; deps?: ForecastDeps }): Promise<WeatherBlock> {
  const deps = o.deps ?? defaultForecastDeps;
  const [rules, { groups, skipped }, plans] = await Promise.all([loadSprayRules(), loadCellGroups(Number(o.today.slice(0, 4))), loadPppPlans(o.today, 7)]);
  if (!groups.length) return { available: false, message: NO_GEOMETRY };
  const results = await Promise.all(groups.map((g) => getForecast(g.cell, deps)));
  const live = groups.flatMap((g, i) => {
    const r = results[i];
    return r.hours ? [{ g, hours: r.hours, fetchedAt: r.fetchedAt, stale: r.stale }] : [];
  });
  if (!live.length) return { available: false, message: FORECAST_FAILED };

  const withNight = plans.some((p) => p.pollinatorNightOnly);
  const dates = [o.today, addDays(o.today, 1)];
  const nowMs = o.now.getTime();
  const select = (key: string, label: string, fieldNames: string[], cells: ForecastHour[][]): WeatherSelection => ({
    key, label, fieldNames,
    days: dates.map((d) => buildWeatherDay(d, cells, rules, nowMs, withNight)).filter((d): d is WeatherDay => d !== null)
  });
  const selections: WeatherSelection[] = [];
  if (live.length > 1) {
    const names = [...new Set(live.flatMap((x) => x.g.fieldNames))].sort((a, b) => a.localeCompare(b, 'et'));
    selections.push(select('all', 'Kõik põllud', names, live.map((x) => x.hours)));
  }
  for (const x of live) selections.push(select(x.g.key, labelOf(x.g.fieldNames), x.g.fieldNames, [x.hours]));
  if (selections.every((s) => !s.days.length)) return { available: false, message: FORECAST_FAILED };

  const lostFields = groups.filter((g) => !live.some((x) => x.g.key === g.key)).reduce((n, g) => n + g.fieldNames.length, 0);
  return {
    available: true,
    asOf: new Date(Math.min(...live.map((x) => x.fetchedAt.getTime()))).toISOString(),
    stale: live.some((x) => x.stale),
    skippedFields: skipped + lostFields,
    selections
  };
}
```

```bash
SSH 'find src -name "._*" -delete; npx vitest run src/server/morning && NODE_OPTIONS=--max-old-space-size=4096 npx tsc -b'
```
Oodatud: PASS, tsc vigadeta.

- [ ] **Step 6: Commit**

```bash
SSH 'git add src/server/morning && git commit -m "feat(morning): pritsimisreeglid, taimekaitseplaanid ja ilmaplokk

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"'
```

---
### Task 5: Hoiatuste plokk

**Files:**
- Create: `src/server/morning/warningsBlock.ts`, `src/server/morning/warningsBlock.test.ts`

**Interfaces:**
- Consumes: `checkPppForSeasons` (`src/server/ppp/batch.ts`), `buildOverview`, `getPriaSettings` (`src/server/pria`), `PriaRegistrySync` (tabel), `loadPppPlans` (Task 4), `seedPpp`/`cleanupPpp` (`src/server/ppp/pppTestData.ts`), `WarningRow`, `WarningsBlock`, `SummaryLink` (Task 1), `addDays`, `daysBetween` (Task 2).
- Produces: `MAX_WARNING_ROWS = 10`, `capWarnings(rows: WarningRow[], max?: number): WarningsBlock` (punased ees, ülejäänu peidetud), `WarningDeps { priaEnabled: () => Promise<boolean>; priaRows: (year: number) => Promise<PriaRow[]>; registryAsOf: () => Promise<Date | null> }`, `defaultWarningDeps`, `buildWarningsBlock(today: string, deps?: WarningDeps): Promise<WarningsBlock>`.

Reeglid (spec järgi, tõlgitud mõisteteks):
- Punane: taimekaitsekontrolli viga (`PppMessage.severity === 'error'`) hooaegadel, kus on kanne viimase 14 päeva jooksul või plaan alates 30 päeva tagant kuni 7 päeva ette; negatiivne laojääk (tellimisvaba, `ArticleStock.quantity < 0`); PRIA saatmisviga (`ERROR`).
- Kollane: PRIA-sse saatmata kanne, mis on olnud valmis > 7 päeva (`READY`/`CHANGED`, kande kuupäev ≥ 7 päeva tagasi); müügiluba lõpeb 60 päeva jooksul toote kohta, mida lähima 7 päeva plaanis kasutatakse; taimekaitsevahendite register on vananenud (ainult kui ettevõttel on registriga seotud artikleid).
- Üks rida iga kande/toote/artikli kohta; ülempiir 10 rida, punased enne, ülejäänud `hidden`.

- [ ] **Step 1: Test (kirjuta enne)** — `src/server/morning/warningsBlock.test.ts`:

```ts
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { runAsTenant } from '../db';
import { createTestTenant, type TestTenant } from '../mcp/testTenant';
import { seedPpp, cleanupPpp, type PppSeed } from '../ppp/pppTestData';
import type { WarningRow } from '../../types/morning';
import { capWarnings, buildWarningsBlock, type WarningDeps } from './warningsBlock';

const row = (severity: 'error' | 'warning', i: number): WarningRow => ({ severity, code: severity === 'error' ? 'PPP_ERROR' : 'PRIA_UNSENT', text: `rida ${i}`, link: null });

describe('capWarnings', () => {
  it('kuni 10 rida: punased enne, ülejäänud peidetud', () => {
    const rows = [...Array.from({ length: 8 }, (_, i) => row('warning', i)), ...Array.from({ length: 5 }, (_, i) => row('error', i))];
    const b = capWarnings(rows);
    expect(b.rows).toHaveLength(10);
    expect(b.rows.slice(0, 5).every((r) => r.severity === 'error')).toBe(true);
    expect(b.hidden).toBe(3);
    expect(b.redCount).toBe(5);
  });
  it('tühi ja piirist väiksem', () => {
    expect(capWarnings([])).toEqual({ rows: [], hidden: 0, redCount: 0 });
    expect(capWarnings([row('warning', 1)]).hidden).toBe(0);
  });
  it('redCount loeb ka peidetud punased', () => {
    expect(capWarnings(Array.from({ length: 12 }, (_, i) => row('error', i))).redCount).toBe(12);
  });
});

const off: WarningDeps = { priaEnabled: async () => false, priaRows: async () => [], registryAsOf: async () => null };

describe('buildWarningsBlock (live-andmebaas)', () => {
  let t: TestTenant; let s: PppSeed;
  beforeAll(async () => { t = await createTestTenant('warn'); s = await seedPpp(t); });
  afterAll(async () => { if (s) await cleanupPpp(s.regNo); await t?.cleanup(); });
  const run = (today: string, deps: WarningDeps = off) => runAsTenant(t.tenantId, () => buildWarningsBlock(today, deps), 'morning-test');

  it('negatiivne laojääk (testettevõtte ammooniumnitraat −150) → punane rida, link lattu', async () => {
    const b = await run('2026-05-11');
    const r = b.rows.find((x) => x.code === 'STOCK_NEGATIVE');
    expect(r).toMatchObject({ severity: 'error', link: { kind: 'stock' } });
    expect(r!.text).toContain('Ammooniumnitraat');
    expect(r!.text).toContain('Põhiladu');
  });
  it('taimekaitse kontrolli viga (öine kasutus, kanne e1 10.06) → punane rida töö lingiga', async () => {
    const b = await run('2026-06-12');
    const r = b.rows.find((x) => x.code === 'PPP_ERROR');
    expect(r).toBeDefined();
    expect(r!.severity).toBe('error');
    expect(r!.link).toMatchObject({ kind: 'work' });
  });
  it('PRIA väljas → PRIA ridu pole; sees → viga punane, 8 päeva vana valmis kanne kollane, värske mitte', async () => {
    const rows = [
      { status: 'ERROR', fieldWorkId: 'w1', seasonId: 's1', entryId: 'e1', fieldName: 'Toosi', workName: 'Pritsimine', date: '2026-06-10', errors: ['Vale kultuur'] },
      { status: 'READY', fieldWorkId: 'w2', seasonId: 's1', entryId: 'e2', fieldName: 'Toosi', workName: 'Külv', date: '2026-06-03', errors: [] },
      { status: 'READY', fieldWorkId: 'w3', seasonId: 's1', entryId: 'e3', fieldName: 'Toosi', workName: 'Äestamine', date: '2026-06-09', errors: [] },
      { status: 'SENT', fieldWorkId: 'w4', seasonId: 's1', entryId: 'e4', fieldName: 'Toosi', workName: 'Lõikus', date: '2026-05-01', errors: [] }
    ] as unknown as Awaited<ReturnType<WarningDeps['priaRows']>>;
    const on: WarningDeps = { ...off, priaEnabled: async () => true, priaRows: async () => rows };
    expect((await run('2026-06-11')).rows.some((x) => x.code.startsWith('PRIA'))).toBe(false);
    const b = await run('2026-06-11', on);
    expect(b.rows.filter((x) => x.code === 'PRIA_ERROR')).toHaveLength(1);
    const unsent = b.rows.filter((x) => x.code === 'PRIA_UNSENT');
    expect(unsent).toHaveLength(1);
    expect(unsent[0].text).toContain('Külv');
    expect(unsent[0].severity).toBe('warning');
  });
  it('register vananenud: ainult kui seotud artikleid on; 8 päeva vana sünkroon → kollane', async () => {
    const stale: WarningDeps = { ...off, registryAsOf: async () => new Date('2026-05-01T00:00:00Z') };
    const b = await run('2026-06-11', stale);
    expect(b.rows.some((x) => x.code === 'REGISTRY_STALE')).toBe(true);
    const fresh: WarningDeps = { ...off, registryAsOf: async () => new Date('2026-06-10T00:00:00Z') };
    expect((await run('2026-06-11', fresh)).rows.some((x) => x.code === 'REGISTRY_STALE')).toBe(false);
  });
});
```

```bash
SSH 'npx vitest run src/server/morning/warningsBlock.test.ts'
```
Oodatud: FAIL (`./warningsBlock` puudub).

- [ ] **Step 2: Hoiatuste plokk** — `src/server/morning/warningsBlock.ts`:

```ts
// src/server/morning/warningsBlock.ts — „Hoiatused“: ainult tegevust vajavad asjad; punased enne. Ettevõtte kontekstis.
import { prisma } from '../db.ts';
import { checkPppForSeasons } from '../ppp/batch.ts';
import { buildOverview } from '../pria/overview.ts';
import { getPriaSettings } from '../pria/settings.ts';
import type { SummaryLink, WarningRow, WarningsBlock } from '../../types/morning.ts';
import { addDays, daysBetween, fmtDate, fmtNum } from './days.ts';
import { loadPppPlans } from './pppPlans.ts';

export const MAX_WARNING_ROWS = 10;
const UNSENT_AFTER_DAYS = 7;
const LICENSE_WARN_DAYS = 60;
const REGISTRY_STALE_DAYS = 7;

export function capWarnings(rows: WarningRow[], max = MAX_WARNING_ROWS): WarningsBlock {
  const sorted = [...rows.filter((r) => r.severity === 'error'), ...rows.filter((r) => r.severity === 'warning')];
  return { rows: sorted.slice(0, max), hidden: Math.max(0, sorted.length - max), redCount: rows.filter((r) => r.severity === 'error').length };
}

type PriaRow = Awaited<ReturnType<typeof buildOverview>>['rows'][number];
export interface WarningDeps {
  priaEnabled: () => Promise<boolean>;
  priaRows: (year: number) => Promise<PriaRow[]>;
  registryAsOf: () => Promise<Date | null>;
}
export const defaultWarningDeps: WarningDeps = {
  priaEnabled: async () => (await getPriaSettings()).mode !== 'off',
  priaRows: async (year) => (await buildOverview(year)).rows,
  registryAsOf: async () => (await prisma.priaRegistrySync.findUnique({ where: { source: 'PLANT_PROTECTION' } }))?.lastSuccessAt ?? null
};

const day = (s: string) => new Date(`${s}T00:00:00Z`);

async function pppRows(today: string): Promise<WarningRow[]> {
  const works = await prisma.fieldWork.findMany({
    where: { OR: [
      { entries: { some: { date: { gte: day(addDays(today, -14)), lte: day(today) } } } },
      { status: { not: 'DONE' }, plannedDateFrom: { lte: day(addDays(today, 7)) }, plannedDateTo: { gte: day(addDays(today, -30)) } }
    ] },
    select: { id: true, fieldSeason: { select: { id: true, year: true } } }
  });
  const seasonIds = [...new Set(works.map((w) => w.fieldSeason.id))];
  if (!seasonIds.length) return [];
  const res = await checkPppForSeasons(seasonIds);
  const yearOf = new Map(works.map((w) => [w.id, w.fieldSeason.year]));
  const names = new Map((await prisma.fieldWork.findMany({ where: { id: { in: works.map((w) => w.id) } }, select: { id: true, workType: { select: { name: true } }, fieldSeason: { select: { field: { select: { name: true } } } } } })).map((w) => [w.id, `${w.fieldSeason.field.name}, ${w.workType.name}`]));
  const out: WarningRow[] = [];
  for (const [workId, msgs] of Object.entries(res.works)) {
    for (const m of msgs.filter((x) => x.severity === 'error')) {
      out.push({ severity: 'error', code: 'PPP_ERROR', text: `${names.get(workId) ?? 'Töö'}: ${m.productName} — ${m.message}`, link: { kind: 'work', workId, year: yearOf.get(workId) ?? Number(today.slice(0, 4)) } });
    }
  }
  return out;
}

async function stockRows(): Promise<WarningRow[]> {
  const rows = await prisma.articleStock.findMany({ where: { quantity: { lt: 0 } }, select: { quantity: true, warehouseId: true, warehouse: { select: { name: true } }, article: { select: { name: true, unit: true } } }, orderBy: { quantity: 'asc' }, take: 50 });
  return rows.map((r) => ({
    severity: 'error' as const, code: 'STOCK_NEGATIVE' as const,
    text: `${r.article.name}: laojääk ${fmtNum(Number(r.quantity))} ${r.article.unit} (${r.warehouse.name})`,
    link: { kind: 'stock', warehouseId: r.warehouseId } as SummaryLink
  }));
}

async function priaRows(today: string, deps: WarningDeps): Promise<WarningRow[]> {
  if (!(await deps.priaEnabled())) return [];
  const rows = await deps.priaRows(Number(today.slice(0, 4)));
  const out: WarningRow[] = [];
  for (const r of rows) {
    const link: SummaryLink | null = r.fieldWorkId ? { kind: 'work', workId: r.fieldWorkId, year: Number(today.slice(0, 4)) } : null;
    const what = `${r.fieldName}, ${r.workName} (${fmtDate(r.date)})`;
    if (r.status === 'ERROR') out.push({ severity: 'error', code: 'PRIA_ERROR', text: `PRIA: ${what} — ${r.errors?.[0] ?? 'saatmine ebaõnnestus'}`, link });
    else if ((r.status === 'READY' || r.status === 'CHANGED') && daysBetween(r.date, today) >= UNSENT_AFTER_DAYS) out.push({ severity: 'warning', code: 'PRIA_UNSENT', text: `PRIA-sse saatmata: ${what}`, link });
  }
  return out;
}

async function licenseRows(today: string): Promise<WarningRow[]> {
  const plans = await loadPppPlans(today, 7);
  const out: WarningRow[] = [];
  const seen = new Set<string>();
  for (const p of plans) {
    if (!p.authorizationEndsAt || seen.has(p.productId)) continue;
    const left = daysBetween(today, p.authorizationEndsAt);
    if (left < 0 || left > LICENSE_WARN_DAYS) continue; // aegunud müügiluba püüab kinni punane taimekaitsekontroll
    seen.add(p.productId);
    out.push({ severity: 'warning', code: 'PPP_LICENSE_ENDING', text: `${p.productName}: müügiluba lõpeb ${fmtDate(p.authorizationEndsAt)} (${left} p), planeeritud: ${p.fieldName}`, link: { kind: 'work', workId: p.workId, year: p.year } });
  }
  return out;
}

async function registryRows(today: string, deps: WarningDeps): Promise<WarningRow[]> {
  if ((await prisma.article.count({ where: { priaPlantProtectionId: { not: null } } })) === 0) return [];
  const at = await deps.registryAsOf();
  if (at && daysBetween(at.toISOString().slice(0, 10), today) <= REGISTRY_STALE_DAYS) return [];
  return [{ severity: 'warning', code: 'REGISTRY_STALE', text: at ? `Taimekaitsevahendite register on vananenud (viimane uuendus ${fmtDate(at.toISOString().slice(0, 10))}), kontrollid ei ole usaldusväärsed` : 'Taimekaitsevahendite registrit pole kunagi uuendatud, kontrollid ei ole usaldusväärsed', link: null }];
}

export async function buildWarningsBlock(today: string, deps: WarningDeps = defaultWarningDeps): Promise<WarningsBlock> {
  const parts = await Promise.all([pppRows(today), stockRows(), priaRows(today, deps), licenseRows(today), registryRows(today, deps)]);
  return capWarnings(parts.flat());
}
```

```bash
SSH 'npx vitest run src/server/morning/warningsBlock.test.ts && NODE_OPTIONS=--max-old-space-size=4096 npx tsc -b'
```
Oodatud: PASS, tsc vigadeta. Kui tsc kaebab `PriaRow` või `quantity` tüübi üle, kohanda tüübivõtmed olemasoleva koodi järgi (`src/server/pria/overview.ts`, `prisma/schema.prisma` mudel `ArticleStock`), mitte testi.

- [ ] **Step 3: Commit**

```bash
SSH 'git add src/server/morning && git commit -m "feat(morning): hoiatuste plokk

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"'
```

---

### Task 6: Tänased ja hilinenud tööd, eilsed tööd ja sõidud

**Files:**
- Create: `src/server/morning/worksBlock.ts`, `src/server/morning/worksBlock.test.ts`, `src/server/morning/yesterdayBlock.ts`, `src/server/morning/yesterdayBlock.test.ts`

**Interfaces:**
- Consumes: `WorkRow`, `WorksBlock`, `YesterdayBlock`, `YesterdayCheck` (Task 1), `yesterdayRange`, `dayStartMs`, `dayEndMs`, `addDays`, `daysBetween` (Task 2), `loadAssignmentResolver` (`src/server/tripAssignments.ts`), `licenseState`/`loadLicenseState` (`src/server/license.ts`).
- Produces (`worksBlock.ts`): `classifyWork(w: WorkFacts, today: string): 'today' | 'late' | 'inProgress' | null` (puhas), `WorkFacts { status: string; planFrom: string | null; planTo: string | null; plannedHa: number | null; doneHa: number; entryCount: number; seasonYear: number }`, `LATE_LIST_DAYS = 30`, `buildWorksBlock(today: string): Promise<WorksBlock>`.
- Produces (`yesterdayBlock.ts`): `MAX_CHECKS = 10`, `buildYesterdayBlock(range: { from: string; to: string }, o: { telemetry: boolean }): Promise<YesterdayBlock>`.

- [ ] **Step 1: Töödeklassifikaatori test (kirjuta enne)** — `src/server/morning/worksBlock.test.ts`:

```ts
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { prisma, runAsTenant } from '../db';
import { createTestTenant, type TestTenant } from '../mcp/testTenant';
import { classifyWork, buildWorksBlock, type WorkFacts } from './worksBlock';

const w = (o: Partial<WorkFacts> = {}): WorkFacts => ({ status: 'PLANNED', planFrom: '2026-05-10', planTo: '2026-05-12', plannedHa: 10, doneHa: 0, entryCount: 0, seasonYear: 2026, ...o });

describe('classifyWork', () => {
  it('täna: plaan hõlmab tänast päeva ja kandeid pole', () => {
    expect(classifyWork(w(), '2026-05-11')).toBe('today');
    expect(classifyWork(w({ planFrom: '2026-05-11', planTo: '2026-05-11' }), '2026-05-11')).toBe('today');
  });
  it('hilinenud: plaani lõpp on möödas ja töö pole tehtud', () => {
    expect(classifyWork(w(), '2026-05-13')).toBe('late');
    expect(classifyWork(w({ planTo: null, planFrom: '2026-05-10' }), '2026-05-11')).toBe('late');
  });
  it('tehtud töö (DONE) ei kuulu kuhugi; tuleviku plaan ei kuulu kuhugi', () => {
    expect(classifyWork(w({ status: 'DONE' }), '2026-05-13')).toBeNull();
    expect(classifyWork(w({ planFrom: '2026-05-20', planTo: '2026-05-22' }), '2026-05-11')).toBeNull();
  });
  it('pooleli: on kandeid, tehtud pind < planeeritud (tolerants 0,01 ha); hilinenu eelistatud pooleli tööle', () => {
    expect(classifyWork(w({ entryCount: 1, doneHa: 4 }), '2026-05-11')).toBe('inProgress');
    expect(classifyWork(w({ entryCount: 1, doneHa: 9.995 }), '2026-05-11')).toBeNull();
    expect(classifyWork(w({ entryCount: 1, doneHa: 4 }), '2026-05-13')).toBe('late');
  });
  it('pooleli töö plaanipindala puudumisel kasutatakse hooaja pinda (plannedHa = hooaja pind)', () => {
    expect(classifyWork(w({ entryCount: 1, doneHa: 12.4, plannedHa: 12.4 }), '2026-05-11')).toBeNull();
  });
  it('plaanita töö (kuupäevi pole) ja varasema aasta hooaeg ei kuulu kuhugi', () => {
    expect(classifyWork(w({ planFrom: null, planTo: null }), '2026-05-11')).toBeNull();
    expect(classifyWork(w({ seasonYear: 2025 }), '2026-05-13')).toBeNull();
  });
});

describe('buildWorksBlock (live-andmebaas)', () => {
  let t: TestTenant;
  beforeAll(async () => { t = await createTestTenant('works'); });
  afterAll(async () => { await t?.cleanup(); });
  const run = (today: string) => runAsTenant(t.tenantId, () => buildWorksBlock(today), 'morning-test');

  it('testettevõtte DONE töö ei ilmu ühegi plokki', async () => {
    const b = await run('2026-06-01');
    expect(b).toEqual({ today: [], late: [], olderLate: 0, inProgress: [] });
  });
  it('plaanitud töö: täna → tänaste hulgas; hiljem → hilinenud päevade arvuga; > 30 päeva → ainult loendur', async () => {
    const work = await runAsTenant(t.tenantId, () => prisma.fieldWork.findFirstOrThrow({ select: { id: true } }), 'morning-test');
    await runAsTenant(t.tenantId, () => prisma.fieldWork.update({ where: { id: work.id }, data: { status: 'PLANNED', plannedDateFrom: new Date('2026-07-01T00:00:00Z'), plannedDateTo: new Date('2026-07-03T00:00:00Z') } }), 'morning-test');
    await runAsTenant(t.tenantId, () => prisma.workEntry.deleteMany({ where: { fieldWorkId: work.id } }), 'morning-test');
    const todayBlock = await run('2026-07-02');
    expect(todayBlock.today).toHaveLength(1);
    expect(todayBlock.today[0]).toMatchObject({ fieldName: 'Toosi', planFrom: '2026-07-01', planTo: '2026-07-03', daysLate: null });
    const late = await run('2026-07-06');
    expect(late.late[0]).toMatchObject({ daysLate: 3 });
    const old = await run('2026-09-01');
    expect(old.late).toHaveLength(0);
    expect(old.olderLate).toBe(1);
  });
});
```

```bash
SSH 'npx vitest run src/server/morning/worksBlock.test.ts'
```
Oodatud: FAIL.

- [ ] **Step 2: Töödeplokk** — `src/server/morning/worksBlock.ts`:

```ts
// src/server/morning/worksBlock.ts — „Tänased tööd“, „Hilinenud tööd“ ja pooleli tööd. Ettevõtte kontekstis.
// Hilinenu eelistatud pooleli tööle. Ainult hooaja aasta ≥ jooksev aasta (sügistööd kuuluvad järgmise aasta hooaega).
import { prisma } from '../db.ts';
import type { WorkRow, WorksBlock } from '../../types/morning.ts';
import { daysBetween } from './days.ts';

export const LATE_LIST_DAYS = 30;
const AREA_TOLERANCE_HA = 0.01;

export interface WorkFacts { status: string; planFrom: string | null; planTo: string | null; plannedHa: number | null; doneHa: number; entryCount: number; seasonYear: number }

export function classifyWork(w: WorkFacts, today: string): 'today' | 'late' | 'inProgress' | null {
  if (w.status === 'DONE' || !w.planFrom) return null;
  if (w.seasonYear < Number(today.slice(0, 4))) return null;
  const end = w.planTo ?? w.planFrom;
  if (end < today) return 'late';
  const covers = w.planFrom <= today && today <= end;
  const partial = w.entryCount > 0 && w.plannedHa !== null && w.doneHa + AREA_TOLERANCE_HA < w.plannedHa;
  if (partial) return 'inProgress';
  if (covers && w.entryCount === 0) return 'today';
  return null;
}

const iso = (d: Date | null): string | null => (d ? d.toISOString().slice(0, 10) : null);

export async function buildWorksBlock(today: string): Promise<WorksBlock> {
  const works = await prisma.fieldWork.findMany({
    where: { status: { not: 'DONE' }, plannedDateFrom: { not: null }, fieldSeason: { year: { gte: Number(today.slice(0, 4)) } } },
    select: {
      id: true, status: true, plannedDateFrom: true, plannedDateTo: true, plannedAreaHa: true,
      workType: { select: { name: true } },
      fieldSeason: { select: { year: true, areaHa: true, field: { select: { id: true, name: true } } } },
      entries: { select: { areaHa: true } },
      lines: { where: { kind: 'MATERIAL' }, select: { article: { select: { name: true } } } }
    }
  });
  const out: WorksBlock = { today: [], late: [], olderLate: 0, inProgress: [] };
  for (const w of works) {
    const doneHa = w.entries.reduce((s, e) => s + Number(e.areaHa ?? 0), 0);
    const plannedHa = w.plannedAreaHa !== null ? Number(w.plannedAreaHa) : w.fieldSeason.areaHa !== null ? Number(w.fieldSeason.areaHa) : null;
    const planFrom = iso(w.plannedDateFrom), planTo = iso(w.plannedDateTo);
    const kind = classifyWork({ status: w.status, planFrom, planTo, plannedHa, doneHa, entryCount: w.entries.length, seasonYear: w.fieldSeason.year }, today);
    if (!kind) continue;
    const late = kind === 'late' ? daysBetween(planTo ?? planFrom!, today) : null;
    const row: WorkRow = {
      workId: w.id, year: w.fieldSeason.year, fieldId: w.fieldSeason.field.id, fieldName: w.fieldSeason.field.name, workName: w.workType.name,
      areaHa: plannedHa, doneHa, products: [...new Set(w.lines.map((l) => l.article?.name).filter((n): n is string => !!n))],
      planFrom, planTo, daysLate: late
    };
    if (kind === 'late') (late! > LATE_LIST_DAYS ? (out.olderLate++, undefined) : out.late.push(row));
    else out[kind].push(row);
  }
  out.late.sort((a, b) => b.daysLate! - a.daysLate!);
  out.today.sort((a, b) => a.fieldName.localeCompare(b.fieldName, 'et'));
  out.inProgress.sort((a, b) => a.fieldName.localeCompare(b.fieldName, 'et'));
  return out;
}
```

```bash
SSH 'npx vitest run src/server/morning/worksBlock.test.ts'
```
Oodatud: PASS (kui `FieldSeason.areaHa` või `FieldWork.plannedAreaHa` nimi erineb, vaata `prisma/schema.prisma` ja kohanda nimi koodis; testi ei muudeta).

- [ ] **Step 3: Eilse ploki test (kirjuta enne)** — `src/server/morning/yesterdayBlock.test.ts`. Testettevõte luuakse TELEMETRY mooduliga; test lisab seadme, seadme–sõiduki sidumise, sõidu (põllul, kannet pole) ja sõidu vahe:

```ts
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { prisma, runAsTenant } from '../db';
import { createTestTenant, type TestTenant } from '../mcp/testTenant';
import { buildYesterdayBlock } from './yesterdayBlock';

const RANGE = { from: '2026-05-10', to: '2026-05-10' };

describe('buildYesterdayBlock (live-andmebaas)', () => {
  let t: TestTenant; let deviceId: string;
  const as = <T>(fn: () => Promise<T>) => runAsTenant(t.tenantId, fn, 'morning-test');
  beforeAll(async () => {
    t = await createTestTenant('yest', { modules: ['TELEMETRY'] });
    const d = await as(() => prisma.telemetryDevice.create({ data: { name: 'Test-GPS', externalId: `yest-${Date.now()}` } }));
    deviceId = d.id;
    await as(() => prisma.deviceAssignment.create({ data: { deviceId, vehicleId: t.ids.vehicleId, validFrom: new Date('2026-01-01T00:00:00Z') } }));
  });
  afterAll(async () => {
    await runAsTenant(t.tenantId, async () => {
      await prisma.vehicleTripGap.deleteMany({});
      await prisma.vehicleTripField.deleteMany({});
      await prisma.vehicleTrip.deleteMany({});
      await prisma.deviceAssignment.deleteMany({});
      await prisma.telemetryDevice.deleteMany({});
    }, 'morning-test').catch(() => {});
    await t?.cleanup();
  });

  it('ilma telemeetriamoodulita: tööd on, sõidud ja kontrollid puuduvad (trips = null)', async () => {
    const b = await as(() => buildYesterdayBlock(RANGE, { telemetry: false }));
    expect(b.trips).toBeNull();
    expect(b.checks).toEqual([]);
    expect(b.entries).toHaveLength(1);
    expect(b.entries[0]).toMatchObject({ fieldName: 'Toosi', areaHa: 12.4 });
  });

  it('kanne sõidukiga, aga ilma sõiduta (sõiduk seotud seadmega) → kontrollirida „kanne ilma sõiduta“', async () => {
    const b = await as(() => buildYesterdayBlock(RANGE, { telemetry: true }));
    expect(b.checks.map((c) => c.kind)).toContain('ENTRY_NO_TRIP');
  });

  it('sõit põllul ilma kandeta ja ülevaatamata vahe → kontrollread; sõidud sõiduki kaupa tundide ja kilomeetritega', async () => {
    const trip = await as(() => prisma.vehicleTrip.create({ data: { deviceId, startedAt: new Date('2026-05-10T04:00:00Z'), endedAt: new Date('2026-05-10T08:00:00Z'), distanceKm: 31.5, movingMinutes: 200, idleMinutes: 40, fuelLiters: 48, areaHa: 6 } }));
    await as(() => prisma.vehicleTripField.create({ data: { tripId: trip.id, fieldSeasonId: t.ids.fieldSeasonId, areaHa: 6, activeMinutes: 180 } }));
    await as(() => prisma.vehicleTripGap.create({ data: { tripId: trip.id, startedAt: new Date('2026-05-10T03:00:00Z'), endedAt: new Date('2026-05-10T03:50:00Z') } }));
    const b = await as(() => buildYesterdayBlock(RANGE, { telemetry: true }));
    expect(b.trips).toEqual([{ vehicle: 'Valtra T1', trips: 1, km: 31.5, hours: 4, fieldHa: 6, fuelL: 48 }]);
    const kinds = b.checks.map((c) => c.kind);
    expect(kinds).toContain('TRIP_NO_ENTRY');
    expect(kinds).toContain('GAP');
    expect(kinds).not.toContain('ENTRY_NO_TRIP'); // sõidul on nüüd sama sõiduki sõit samal päeval
  });
});
```

Märkus täitjale: `VehicleTripGap` ja `VehicleTrip` kohustuslike veergude nimed kontrolli `prisma/schema.prisma` järgi; kui `create` nõuab täiendavaid välju, lisa need testi andmetesse, aga ära muuda ploki loogikat. Vahe loetakse kontrolliks ainult kui `reviewedAt` on `null`. „Kanne ilma sõiduta“ kehtib, kui kandel on sõiduk, `tripId` on `null`, sõiduki seadme (DeviceAssignment) kohta pole kande päeval ühtegi sõitu.

```bash
SSH 'npx vitest run src/server/morning/yesterdayBlock.test.ts'
```
Oodatud: FAIL.

- [ ] **Step 4: Eilse ploki kood** — `src/server/morning/yesterdayBlock.ts`:

```ts
// src/server/morning/yesterdayBlock.ts — „Eile tehtud“: kanded + sõidud sõiduki kaupa + kontrollid (ainult TELEMETRY mooduliga). Ettevõtte kontekstis.
import { prisma } from '../db.ts';
import { loadAssignmentResolver } from '../tripAssignments.ts';
import type { SummaryLink, YesterdayBlock, YesterdayCheck, YesterdayEntryRow, YesterdayTripRow } from '../../types/morning.ts';
import { dayStartMs, dayEndMs, fmtDate } from './days.ts';

export const MAX_CHECKS = 10;
const round1 = (n: number) => Math.round(n * 10) / 10;

export async function buildYesterdayBlock(range: { from: string; to: string }, o: { telemetry: boolean }): Promise<YesterdayBlock> {
  const entries = await prisma.workEntry.findMany({
    where: { date: { gte: new Date(`${range.from}T00:00:00Z`), lte: new Date(`${range.to}T00:00:00Z`) } },
    select: {
      id: true, date: true, areaHa: true, vehicleId: true, tripId: true,
      fieldWork: { select: { id: true, workType: { select: { name: true } }, fieldSeason: { select: { id: true, year: true, field: { select: { id: true, name: true } } } } } },
      materials: { select: { article: { select: { name: true } } } }
    },
    orderBy: [{ date: 'asc' }]
  }).catch(() => []);
  const entryRows: YesterdayEntryRow[] = entries.map((e) => ({
    workId: e.fieldWork.id, year: e.fieldWork.fieldSeason.year, fieldName: e.fieldWork.fieldSeason.field.name, workName: e.fieldWork.workType.name,
    areaHa: e.areaHa === null ? null : Number(e.areaHa), materials: [...new Set(e.materials.map((m) => m.article?.name).filter((n): n is string => !!n))]
  }));
  const base: YesterdayBlock = { from: range.from, to: range.to, entries: entryRows, trips: null, checks: [], hiddenChecks: 0 };
  if (!o.telemetry) return base;

  const trips = await prisma.vehicleTrip.findMany({
    where: { deletedAt: null, startedAt: { gte: new Date(dayStartMs(range.from)), lt: new Date(dayEndMs(range.to)) } },
    select: { id: true, deviceId: true, startedAt: true, distanceKm: true, movingMinutes: true, idleMinutes: true, fuelLiters: true, areaHa: true, fields: { select: { fieldSeasonId: true, fieldSeason: { select: { field: { select: { id: true, name: true } } } } } }, gapBefore: { select: { reviewedAt: true } } }
  });
  const resolve = await loadAssignmentResolver([...new Set(trips.map((t) => t.deviceId))]);
  const byVehicle = new Map<string, YesterdayTripRow & { _ha: number; _fuel: number; _hasHa: boolean; _hasFuel: boolean }>();
  for (const t of trips) {
    const a = resolve(t.deviceId, t.startedAt);
    const name = a?.vehicleName ?? 'Seade ilma sõidukita';
    const r = byVehicle.get(name) ?? { vehicle: name, trips: 0, km: 0, hours: 0, fieldHa: null, fuelL: null, _ha: 0, _fuel: 0, _hasHa: false, _hasFuel: false };
    r.trips++; r.km += Number(t.distanceKm ?? 0); r.hours += (Number(t.movingMinutes ?? 0) + Number(t.idleMinutes ?? 0)) / 60;
    if (t.areaHa !== null) { r._ha += Number(t.areaHa); r._hasHa = true; }
    if (t.fuelLiters !== null) { r._fuel += Number(t.fuelLiters); r._hasFuel = true; }
    byVehicle.set(name, r);
  }
  base.trips = [...byVehicle.values()].map((r) => ({ vehicle: r.vehicle, trips: r.trips, km: round1(r.km), hours: round1(r.hours), fieldHa: r._hasHa ? round1(r._ha) : null, fuelL: r._hasFuel ? round1(r._fuel) : null })).sort((a, b) => b.hours - a.hours);

  const checks: YesterdayCheck[] = [];
  // sõit põllul ilma kandeta: sõiduväljal pole sama hooaja kannet, mis oleks sõiduga seotud (tripsApi reegel)
  const linked = new Set(entries.filter((e) => e.tripId).map((e) => `${e.tripId}|${e.fieldWork.fieldSeason.id}`));
  for (const t of trips) for (const f of t.fields) {
    if (!linked.has(`${t.id}|${f.fieldSeasonId}`)) checks.push({ kind: 'TRIP_NO_ENTRY', text: `Sõit põllul ${f.fieldSeason.field.name} ilma tööta`, link: { kind: 'fleet' } as SummaryLink });
  }
  // kanne ilma sõiduta: kandel on sõiduk, sõitu pole seotud ja sõiduki seadmel puudub sõit sel päeval
  const vehicleIds = [...new Set(entries.filter((e) => e.vehicleId && !e.tripId).map((e) => e.vehicleId!))];
  if (vehicleIds.length) {
    const assigns = await prisma.deviceAssignment.findMany({ where: { vehicleId: { in: vehicleIds } }, select: { vehicleId: true, deviceId: true, validFrom: true, validTo: true } });
    for (const e of entries.filter((x) => x.vehicleId && !x.tripId)) {
      const t = e.date.getTime();
      const devs = assigns.filter((a) => a.vehicleId === e.vehicleId && a.validFrom.getTime() <= t + 86_400_000 && (!a.validTo || a.validTo.getTime() >= t)).map((a) => a.deviceId);
      if (!devs.length) continue;
      const hasTrip = trips.some((tr) => devs.includes(tr.deviceId) && tr.startedAt.getTime() >= t - 3 * 3_600_000 && tr.startedAt.getTime() < t + 27 * 3_600_000);
      if (!hasTrip) checks.push({ kind: 'ENTRY_NO_TRIP', text: `${e.fieldWork.fieldSeason.field.name}, ${e.fieldWork.workType.name} (${fmtDate(range.from)}): kandel on sõiduk, aga sõitu ei leitud`, link: { kind: 'work', workId: e.fieldWork.id, year: e.fieldWork.fieldSeason.year } });
    }
  }
  const gaps = trips.filter((t) => t.gapBefore && !t.gapBefore.reviewedAt).length;
  if (gaps) checks.push({ kind: 'GAP', text: gaps === 1 ? '1 jälgimata töö ülevaatamata' : `${gaps} jälgimata tööd ülevaatamata`, link: { kind: 'fleet' } });
  base.checks = checks.slice(0, MAX_CHECKS);
  base.hiddenChecks = Math.max(0, checks.length - MAX_CHECKS);
  return base;
}
```

Täitja: kui `loadAssignmentResolver` tagastab teise kujuga funktsiooni (nt `resolve(deviceId, atMs)` / väljad `vehicle.name`), vaata `src/server/tripAssignments.ts` ja kohanda kutsung; ploki väljund (`YesterdayBlock`) ja test jäävad samaks. Samuti kontrolli `WorkEntry`→materjalide seose nime (`materials` vs `lines`) skeemis.

```bash
SSH 'find src -name "._*" -delete; npx vitest run src/server/morning && NODE_OPTIONS=--max-old-space-size=4096 npx tsc -b'
```
Oodatud: PASS, tsc vigadeta.

- [ ] **Step 5: Commit**

```bash
SSH 'git add src/server/morning && git commit -m "feat(morning): tänased, hilinenud ja eilsed tööd koos sõitude kontrollidega

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"'
```

---

### Task 7: Kokkuvõtte koostamine ja API

**Files:**
- Create: `src/server/morning/summary.ts`, `src/server/morning/summary.test.ts`, `src/server/morningApi.ts`, `src/server/morningApi.test.ts`
- Modify: `src/server/apiHandler.ts` (`handleMorning` pärast `handlePpp`), `src/services/api.ts` (kliendimeetodid)

**Interfaces:**
- Consumes: kõik plokiehitajad (Task 4–6), `yesterdayRange` (Task 2), `licenseState`/`loadLicenseState`, `tallinnToday`, `getCurrentTenantName` (tee kindlaks: `prisma.tenant`/`authDb().tenant.findUnique` nimi), `parseSprayRules`/`loadSprayRules`/`saveSprayRules`/`resetSprayRules`/`isDefaultSprayRules` (Task 4).
- Produces (`summary.ts`): `BLOCK_ERROR = 'Seda osa ei õnnestunud koostada'`, `settle<T>(fn: () => Promise<T>): Promise<BlockResult<T>>`, `anyBlockOk(s: MorningSummary): boolean`, `redWarningCount(s: MorningSummary): number`, `SummaryDeps`, `buildMorningSummary(o: { tenantId: string; now?: Date; weekdaysOnly?: boolean; deps?: Partial<SummaryDeps> }): Promise<MorningSummary>` (käivitab ise `runAsTenant`).
- Produces (`morningApi.ts`): `handleMorning(req, res, url, user): Promise<boolean>` — `GET /api/morning-summary`, `GET /api/morning-summary/spray-rules` (kõik kasutajad), `PUT` ja `DELETE` sama aadressil (ainult admin; PUT valideerib `parseSprayRules`).
- Produces (`api.ts`): `getMorningSummary(): Promise<MorningSummary>`, `getSprayRules(): Promise<{ rules: SprayRules; isDefault: boolean }>`, `saveSprayRules(r: SprayRules)`, `resetSprayRules()`.

Sõltuvuste tüüp, et plokke saaks testis asendada: `SummaryDeps { weather: typeof buildWeatherBlock; warnings: typeof buildWarningsBlock; works: typeof buildWorksBlock; yesterday: typeof buildYesterdayBlock }`.

- [ ] **Step 1: Koostaja test (kirjuta enne)** — `src/server/morning/summary.test.ts`:

```ts
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createTestTenant, type TestTenant } from '../mcp/testTenant';
import { buildMorningSummary, settle, anyBlockOk, redWarningCount, BLOCK_ERROR, type SummaryDeps } from './summary';
import type { MorningSummary } from '../../types/morning';

describe('settle', () => {
  it('õnnestumine ja viga muutuvad BlockResult-iks; vea tekst ei leki', async () => {
    expect(await settle(async () => 5)).toEqual({ ok: true, data: 5 });
    const spy = (await import('vitest')).vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await settle(async () => { throw new Error('SQL kukkus: salajane'); })).toEqual({ ok: false, message: BLOCK_ERROR });
    spy.mockRestore();
  });
});

const ok = <T,>(data: T) => ({ ok: true as const, data });
const sum = (o: Partial<MorningSummary>): MorningSummary => ({ asOf: '', today: '2026-05-11', range: { from: '2026-05-10', to: '2026-05-10' }, tenantName: 'X',
  warnings: ok({ rows: [], hidden: 0, redCount: 0 }), weather: ok({ available: false, message: 'x' }), works: ok({ today: [], late: [], olderLate: 0, inProgress: [] }),
  yesterday: ok({ from: '', to: '', entries: [], trips: null, checks: [], hiddenChecks: 0 }), ...o });

describe('anyBlockOk / redWarningCount', () => {
  it('kõik plokid ebaõnnestunud → false', () => {
    const bad = { ok: false as const, message: BLOCK_ERROR };
    expect(anyBlockOk(sum({ warnings: bad, weather: bad, works: bad, yesterday: bad }))).toBe(false);
    expect(anyBlockOk(sum({ warnings: bad, weather: bad, works: bad }))).toBe(true);
  });
  it('redCount hoiatuste ploki põhjal, ebaõnnestunud plokk = 0', () => {
    expect(redWarningCount(sum({ warnings: ok({ rows: [], hidden: 0, redCount: 4 }) }))).toBe(4);
    expect(redWarningCount(sum({ warnings: { ok: false, message: BLOCK_ERROR } }))).toBe(0);
  });
});

describe('buildMorningSummary (live-andmebaas, plokid asendatud)', () => {
  let t: TestTenant;
  beforeAll(async () => { t = await createTestTenant('sumry'); });
  afterAll(async () => { await t?.cleanup(); });
  const deps = (o: Partial<SummaryDeps> = {}): Partial<SummaryDeps> => ({
    weather: async () => ({ available: false, message: 'ilm puudub' }),
    warnings: async () => ({ rows: [], hidden: 0, redCount: 0 }),
    works: async () => ({ today: [], late: [], olderLate: 0, inProgress: [] }),
    yesterday: async (range) => ({ from: range.from, to: range.to, entries: [], trips: null, checks: [], hiddenChecks: 0 }), ...o
  });
  it('ühe ploki viga ei kaota teisi; kuupäevad Tallinna ajas', async () => {
    const err = (await import('vitest')).vi.spyOn(console, 'error').mockImplementation(() => {});
    const s = await buildMorningSummary({ tenantId: t.tenantId, now: new Date('2026-05-11T03:00:00Z'), deps: deps({ works: async () => { throw new Error('x'); } }) });
    err.mockRestore();
    expect(s.today).toBe('2026-05-11');
    expect(s.range).toEqual({ from: '2026-05-10', to: '2026-05-10' });
    expect(s.works).toEqual({ ok: false, message: BLOCK_ERROR });
    expect(s.warnings.ok).toBe(true);
    expect(s.tenantName).toBe(t.name);
  });
  it('esmaspäev + ainult tööpäevadel: vahemik laupäevast pühapäevani (2026-05-11 on esmaspäev)', async () => {
    const s = await buildMorningSummary({ tenantId: t.tenantId, now: new Date('2026-05-11T03:00:00Z'), weekdaysOnly: true, deps: deps() });
    expect(s.range).toEqual({ from: '2026-05-09', to: '2026-05-10' });
  });
  it('telemeetriamoodul puudub → eilne plokk saab telemetry=false', async () => {
    let seen: boolean | null = null;
    await buildMorningSummary({ tenantId: t.tenantId, now: new Date('2026-05-11T03:00:00Z'), deps: deps({ yesterday: async (r, o) => { seen = o.telemetry; return { from: r.from, to: r.to, entries: [], trips: null, checks: [], hiddenChecks: 0 }; } }) });
    expect(seen).toBe(false);
  });
});
```

Märkus: `t.name` ja ettevõtte nime lugemine — kontrolli `testTenant.ts`, mis väli tagastab ettevõtte nime; kui puudub, võrdle `prisma`-ga loetud `Tenant.name`-ga.

```bash
SSH 'npx vitest run src/server/morning/summary.test.ts'
```
Oodatud: FAIL.

- [ ] **Step 2: Koostaja** — `src/server/morning/summary.ts`:

```ts
// src/server/morning/summary.ts — hommikuse kokkuvõtte koostamine: iga plokk eraldi, ühe ploki viga ei kaota teisi.
import { authDb, runAsTenant } from '../db.ts';
import { loadLicenseState, tallinnToday } from '../license.ts';
import type { BlockResult, MorningSummary } from '../../types/morning.ts';
import { yesterdayRange } from './days.ts';
import { buildWarningsBlock } from './warningsBlock.ts';
import { buildWeatherBlock } from './weatherBlock.ts';
import { buildWorksBlock } from './worksBlock.ts';
import { buildYesterdayBlock } from './yesterdayBlock.ts';

export const BLOCK_ERROR = 'Seda osa ei õnnestunud koostada';

export async function settle<T>(fn: () => Promise<T>): Promise<BlockResult<T>> {
  try { return { ok: true, data: await fn() }; }
  catch (err) { console.error('[Morning] ploki koostamine ebaõnnestus:', err); return { ok: false, message: BLOCK_ERROR }; }
}
export const anyBlockOk = (s: MorningSummary): boolean => s.warnings.ok || s.weather.ok || s.works.ok || s.yesterday.ok;
export const redWarningCount = (s: MorningSummary): number => (s.warnings.ok ? s.warnings.data.redCount : 0);

export interface SummaryDeps {
  weather: (o: { today: string; now: Date }) => ReturnType<typeof buildWeatherBlock>;
  warnings: (today: string) => ReturnType<typeof buildWarningsBlock>;
  works: (today: string) => ReturnType<typeof buildWorksBlock>;
  yesterday: typeof buildYesterdayBlock;
}
const defaults: SummaryDeps = { weather: buildWeatherBlock, warnings: buildWarningsBlock, works: buildWorksBlock, yesterday: buildYesterdayBlock };

export async function buildMorningSummary(o: { tenantId: string; now?: Date; weekdaysOnly?: boolean; deps?: Partial<SummaryDeps> }): Promise<MorningSummary> {
  const now = o.now ?? new Date();
  const today = tallinnToday(now);
  const d = { ...defaults, ...o.deps };
  const range = yesterdayRange(today, o.weekdaysOnly ?? false);
  const tenant = await authDb().tenant.findUniqueOrThrow({ where: { id: o.tenantId }, select: { name: true } });
  const lic = await loadLicenseState(o.tenantId, now);
  const telemetry = lic.modules.includes('TELEMETRY');
  return runAsTenant(o.tenantId, async () => {
    const [warnings, weather, works, yesterday] = await Promise.all([
      settle(() => d.warnings(today)), settle(() => d.weather({ today, now })),
      settle(() => d.works(today)), settle(() => d.yesterday(range, { telemetry }))
    ]);
    return { asOf: now.toISOString(), today, range, tenantName: tenant.name, warnings, weather, works, yesterday };
  }, 'morning-summary');
}
```

(Täitja: `loadLicenseState` tagastatava objekti väljanimed ja `runAsTenant` kolmas argument (silt) kontrolli `src/server/license.ts` ja `src/server/db.ts` järgi; `yesterdayRange(today, weekdaysOnly)` signatuur on Task 2-s.)

```bash
SSH 'npx vitest run src/server/morning/summary.test.ts'
```
Oodatud: PASS.

- [ ] **Step 3: API test (kirjuta enne)** — `src/server/morningApi.test.ts` (muster `priaApi.test.ts`: võlts `Readable` päring + `setSessionUserForTest` + võlts vastus):

```ts
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Readable } from 'stream';
import type { IncomingMessage, ServerResponse } from 'http';
import { createTestTenant, type TestTenant } from './mcp/testTenant';
import { setSessionUserForTest } from './authGate';
import { runAsTenant } from './db';
import { handleMorning } from './morningApi';
import { DEFAULT_SPRAY_RULES } from '../types/morning';

async function call(t: TestTenant, method: string, path: string, body?: unknown, role: 'admin' | 'user' = 'admin') {
  const req = Object.assign(Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body))]), { method, headers: { 'content-type': 'application/json' }, url: path }) as unknown as IncomingMessage;
  setSessionUserForTest(req, { id: `u-${role}`, tenantId: t.tenantId, role, name: 'T', email: 't@example.test', supportView: false } as never);
  let status = 0; let out = '';
  const res = { statusCode: 200, setHeader() {}, writeHead(s: number) { status = s; }, end(b?: string) { out = b ?? ''; } } as unknown as ServerResponse;
  const handled = await runAsTenant(t.tenantId, () => handleMorning(req, res, new URL(path, 'http://x'), (req as never)['user'] ?? { id: `u-${role}`, role } as never), 'morning-test');
  return { handled, status: status || (res as { statusCode: number }).statusCode, json: out ? JSON.parse(out) : null };
}

describe('morningApi', () => {
  let t: TestTenant;
  beforeAll(async () => { t = await createTestTenant('mapi'); });
  afterAll(async () => { await t?.cleanup(); });

  it('võõras aadress → handled=false', async () => { expect((await call(t, 'GET', '/api/other')).handled).toBe(false); });
  it('GET /api/morning-summary → kokkuvõte nelja plokiga', async () => {
    const r = await call(t, 'GET', '/api/morning-summary');
    expect(r.status).toBe(200);
    expect(Object.keys(r.json).sort()).toEqual(expect.arrayContaining(['asOf', 'today', 'range', 'tenantName', 'warnings', 'weather', 'works', 'yesterday']));
  });
  it('reeglid: GET vaikeväärtused; PUT valideerib; DELETE taastab; tavakasutaja PUT/DELETE → 403', async () => {
    expect((await call(t, 'GET', '/api/morning-summary/spray-rules', undefined, 'user')).json).toEqual({ rules: DEFAULT_SPRAY_RULES, isDefault: true });
    expect((await call(t, 'PUT', '/api/morning-summary/spray-rules', { ...DEFAULT_SPRAY_RULES, maxWindMs: 99 })).status).toBe(400);
    expect((await call(t, 'PUT', '/api/morning-summary/spray-rules', { ...DEFAULT_SPRAY_RULES, maxWindMs: 6 }, 'user')).status).toBe(403);
    expect((await call(t, 'PUT', '/api/morning-summary/spray-rules', { ...DEFAULT_SPRAY_RULES, maxWindMs: 6 })).status).toBe(200);
    expect((await call(t, 'GET', '/api/morning-summary/spray-rules')).json.rules.maxWindMs).toBe(6);
    expect((await call(t, 'DELETE', '/api/morning-summary/spray-rules', undefined, 'user')).status).toBe(403);
    expect((await call(t, 'DELETE', '/api/morning-summary/spray-rules')).status).toBe(200);
    expect((await call(t, 'GET', '/api/morning-summary/spray-rules')).json.isDefault).toBe(true);
  });
});
```

Märkus täitjale: `call()` abifunktsiooni täpne kuju (kasutaja objekti väljad, `setSessionUserForTest` signatuur, kuidas `handlePpp` kasutaja kätte saab) kopeeri `src/server/pria/priaApi.test.ts` -ist ja `handlePpp` signatuurist `apiHandler.ts`-is; `handleMorning` võtab samad argumendid nagu `handlePpp`.

```bash
SSH 'npx vitest run src/server/morningApi.test.ts'
```
Oodatud: FAIL.

- [ ] **Step 4: API käsitleja** — `src/server/morningApi.ts` (muster: `handlePpp`; JSON-lugemine ja vastuse abifunktsioonid samast moodulist, mida `handlePpp` kasutab):

```ts
// src/server/morningApi.ts — hommikuse kokkuvõtte API: kokkuvõte (GET) ja pritsimisreeglid (GET kõigile, PUT/DELETE admin).
import type { IncomingMessage, ServerResponse } from 'http';
import { buildMorningSummary } from './morning/summary.ts';
import { loadSprayRules, parseSprayRules, saveSprayRules, resetSprayRules, isDefaultSprayRules } from './morning/sprayRules.ts';
import { readJson, sendJson } from './apiHandler.ts';
import type { SessionUser } from './authGate.ts';

export async function handleMorning(req: IncomingMessage, res: ServerResponse, url: URL, user: SessionUser): Promise<boolean> {
  const p = url.pathname;
  if (!p.startsWith('/api/morning-summary')) return false;
  if (p === '/api/morning-summary' && req.method === 'GET') {
    sendJson(res, 200, await buildMorningSummary({ tenantId: user.tenantId, weekdaysOnly: false }));
    return true;
  }
  if (p === '/api/morning-summary/spray-rules') {
    if (req.method === 'GET') { sendJson(res, 200, { rules: await loadSprayRules(), isDefault: await isDefaultSprayRules() }); return true; }
    if (req.method === 'PUT' || req.method === 'DELETE') {
      if (user.role !== 'admin') { sendJson(res, 403, { error: 'Ainult administraator saab pritsimisreegleid muuta' }); return true; }
      if (req.method === 'DELETE') { await resetSprayRules(); sendJson(res, 200, { ok: true }); return true; }
      const parsed = parseSprayRules(await readJson(req));
      if ('error' in parsed) { sendJson(res, 400, { error: parsed.error }); return true; }
      await saveSprayRules(parsed.rules);
      sendJson(res, 200, { ok: true });
      return true;
    }
  }
  return false;
}
```

Täitja: `readJson`/`sendJson`/`SessionUser` nimed ja asukoht võta sellest, mida `handlePpp` impordib (`grep -n "readJson\|sendJson\|json(" src/server/pria/priaApi.ts src/server/apiHandler.ts`); ära loo uusi abifunktsioone. Vaate kokkuvõte „Täna“ kasutab `weekdaysOnly: false` (vaates on alati ainult eile; esmaspäeva laiendus kehtib ainult e-kirjas).

`apiHandler.ts` — lisa `handleMorning` kohe pärast `handlePpp` kutset samas mustris (`if (await handleMorning(req, res, url, user)) return;`). GET on litsentsilukus (kirjutuskaitse) ja tugivaates lubatud; PUT/DELETE blokeerib olemasolev litsentsivärav.

`src/services/api.ts` — lisa meetodid (muster `jsonOrThrow(await apiFetch(...))` ja `jsonInit`):

```ts
getMorningSummary: async (): Promise<MorningSummary> => jsonOrThrow(await apiFetch('/api/morning-summary')),
getSprayRules: async (): Promise<{ rules: SprayRules; isDefault: boolean }> => jsonOrThrow(await apiFetch('/api/morning-summary/spray-rules')),
saveSprayRules: async (rules: SprayRules): Promise<void> => { await jsonOrThrow(await apiFetch('/api/morning-summary/spray-rules', jsonInit('PUT', rules))); },
resetSprayRules: async (): Promise<void> => { await jsonOrThrow(await apiFetch('/api/morning-summary/spray-rules', { method: 'DELETE' })); },
```
(impordi `MorningSummary`, `SprayRules` failist `src/types/morning.ts`.)

```bash
SSH 'find src -name "._*" -delete; npx vitest run src/server/morningApi.test.ts src/server/morning && NODE_OPTIONS=--max-old-space-size=4096 npx tsc -b'
```
Oodatud: PASS, tsc vigadeta.

- [ ] **Step 5: Commit**

```bash
SSH 'git add src/server/morning src/server/morningApi.ts src/server/morningApi.test.ts src/server/apiHandler.ts src/services/api.ts && git commit -m "feat(morning): kokkuvõtte koostaja ja API

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"'
```

---

### Task 8: E-kiri — koostamine, lahtiütlemine ja testkiri

**Files:**
- Create: `src/server/morning/morningMail.ts`, `src/server/morning/morningMail.test.ts`, `src/server/morning/unsubscribeToken.ts`, `src/server/morning/unsubscribeToken.test.ts`
- Modify: `src/server/mail.ts` (`buildHtmlTextMail`), `src/server/releaseNotes.ts` (ekspordi `htmlPage`), `src/server/apiHandler.ts` (avalik lahtiütlemise käsitleja enne `authGate`-i), `src/server/morningApi.ts` (testkiri)

**Interfaces:**
- Consumes: `MorningSummary` (Task 1), `redWarningCount`, `anyBlockOk` (Task 7), `escapeHtml`, `APP_BASE_URL`, `MAIL_FROM`, `sendMail` (`mail.ts`), `secretsKey` (`src/server/weather/credentials.ts`), `authDb()`.
- Produces (`mail.ts`): `buildHtmlTextMail(o: { to: string; subject: string; html: string; text: string; extraHeaders?: Record<string, string> }): string` (multipart/alternative, base64, nagu `buildReleaseNoteMail`).
- Produces (`morningMail.ts`): `mailSubject(s: MorningSummary): string`, `renderMorningMail(s: MorningSummary, o: { unsubscribeUrl: string }): { subject: string; html: string; text: string }`, `buildMorningMail(s: MorningSummary, o: { to: string; unsubscribeUrl: string }): string`.
- Produces (`unsubscribeToken.ts`): `signUnsubscribeToken(userId: string, now?: Date): string`, `verifyUnsubscribeToken(token: string, now?: Date): { userId: string } | null`, `unsubscribeUrl(userId: string): string`, `handleMorningUnsubscribe(req, res, url): Promise<boolean>` (GET näitab kinnituslehte, POST lülitab välja).

Reeglid:
- Teema: `Teris — hommikune kokkuvõte pp.kk.aaaa (Ettevõte)`; punaste hoiatuste korral lisa ` · N hoiatust` (1 → `1 hoiatus`).
- Kiri sisaldab ainult `selections[0]` ilma (täna/homme), hoiatused, tänased/hilinenud, eile; link „Ava Terises“ → `${APP_BASE_URL}/#summary`; jaluses lahtiütlemislink ja `List-Unsubscribe` + `List-Unsubscribe-Post: List-Unsubscribe=One-Click`.
- Lahtiütlemismärk: HMAC-SHA256 võtmega, mis on tuletatud `secretsKey()`-st sildiga `teris-morning-unsubscribe-v1`; sisu `{ u: userId, e: aegumine }`, kehtib 60 päeva; GET `/api/morning-summary/unsubscribe?t=…` kinnitusleht (ei muuda midagi — meiliskannerid avavad lingid), POST sama aadressile (vormist või `List-Unsubscribe-Post`) lülitab `User.morningSummaryEmail = null`.
- Testkiri: `POST /api/morning-summary/test-mail` saadab kokkuvõtte praegusele kasutajale, ei muuda `morningSummarySentOn`; piirang 1 kiri / minut kasutaja kohta (mälus).

- [ ] **Step 1: Märgi test (kirjuta enne)** — `src/server/morning/unsubscribeToken.test.ts`:

```ts
import { describe, it, expect } from 'vitest';
import { signUnsubscribeToken, verifyUnsubscribeToken } from './unsubscribeToken';

describe('lahtiütlemismärk', () => {
  const now = new Date('2026-12-15T06:00:00Z');
  it('kehtiv märk annab kasutaja id', () => { expect(verifyUnsubscribeToken(signUnsubscribeToken('u1', now), now)).toEqual({ userId: 'u1' }); });
  it('aegub 60 päeva pärast', () => {
    const t = signUnsubscribeToken('u1', now);
    expect(verifyUnsubscribeToken(t, new Date(now.getTime() + 59 * 86_400_000))).not.toBeNull();
    expect(verifyUnsubscribeToken(t, new Date(now.getTime() + 61 * 86_400_000))).toBeNull();
  });
  it('muudetud sisu või allkiri, prügi ja tühi → null', () => {
    const t = signUnsubscribeToken('u1', now);
    const [body, sig] = t.split('.');
    const forged = Buffer.from(JSON.stringify({ u: 'u2', e: now.getTime() + 1e9 })).toString('base64url');
    expect(verifyUnsubscribeToken(`${forged}.${sig}`, now)).toBeNull();
    expect(verifyUnsubscribeToken(`${body}.x${sig}`, now)).toBeNull();
    expect(verifyUnsubscribeToken('prügi', now)).toBeNull();
    expect(verifyUnsubscribeToken('', now)).toBeNull();
  });
});
```

```bash
SSH 'npx vitest run src/server/morning/unsubscribeToken.test.ts'
```
Oodatud: FAIL.

- [ ] **Step 2: Märk ja käsitleja** — `src/server/morning/unsubscribeToken.ts` (muster `src/server/mcp/uploadLink.ts` ja `handleReleaseNoteUnsubscribe` failis `releaseNotes.ts`):

```ts
// src/server/morning/unsubscribeToken.ts — allkirjastatud lahtiütlemislink hommikusele kirjale (HMAC-SHA256, 60 päeva).
import { createHmac, timingSafeEqual } from 'crypto';
import type { IncomingMessage, ServerResponse } from 'http';
import { authDb } from '../db.ts';
import { APP_BASE_URL } from '../mail.ts';
import { htmlPage } from '../releaseNotes.ts';
import { secretsKey } from '../weather/credentials.ts';

const TTL_MS = 60 * 86_400_000;
const key = () => createHmac('sha256', secretsKey()).update('teris-morning-unsubscribe-v1').digest();
const mac = (body: string) => createHmac('sha256', key()).update(body).digest('base64url');

export function signUnsubscribeToken(userId: string, now: Date = new Date()): string {
  const body = Buffer.from(JSON.stringify({ u: userId, e: now.getTime() + TTL_MS })).toString('base64url');
  return `${body}.${mac(body)}`;
}
export function verifyUnsubscribeToken(token: string, now: Date = new Date()): { userId: string } | null {
  const [body, sig, ...rest] = token.split('.');
  if (!body || !sig || rest.length) return null;
  const want = Buffer.from(mac(body)), got = Buffer.from(sig);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
  try {
    const p = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as { u?: unknown; e?: unknown };
    if (typeof p.u !== 'string' || typeof p.e !== 'number' || p.e < now.getTime()) return null;
    return { userId: p.u };
  } catch { return null; }
}
export const unsubscribeUrl = (userId: string): string => `${APP_BASE_URL}/api/morning-summary/unsubscribe?t=${signUnsubscribeToken(userId)}`;

/** Avalik (enne autentimist): GET = kinnitusleht (skannerid võivad linki avada), POST = väljalülitamine. */
export async function handleMorningUnsubscribe(req: IncomingMessage, res: ServerResponse, url: URL): Promise<boolean> {
  if (url.pathname !== '/api/morning-summary/unsubscribe') return false;
  const token = url.searchParams.get('t') ?? '';
  const v = verifyUnsubscribeToken(token);
  const send = (status: number, html: string) => { res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8' }); res.end(html); };
  if (!v) { send(400, htmlPage('Link ei kehti', '<p>Link on aegunud või vigane. Hommikuse kokkuvõtte saab välja lülitada Terises kasutajamenüüst.</p>')); return true; }
  if (req.method === 'POST') {
    await authDb().user.updateMany({ where: { id: v.userId }, data: { morningSummaryEmail: null } });
    send(200, htmlPage('Kokkuvõte välja lülitatud', '<p>Hommikune kokkuvõte e-postile on välja lülitatud. Soovi korral saab selle Terises kasutajamenüüst uuesti sisse lülitada.</p>'));
    return true;
  }
  if (req.method === 'GET') {
    send(200, htmlPage('Lülita hommikune kokkuvõte välja', `<form method="post" action="/api/morning-summary/unsubscribe?t=${encodeURIComponent(token)}"><p>Kas lõpetame Terise hommikuse kokkuvõtte saatmise e-postile?</p><button type="submit">Lülita välja</button></form>`));
    return true;
  }
  return false;
}
```

(Täitja: `htmlPage` signatuur on `releaseNotes.ts`-is; ekspordi see sealt ja kasuta täpselt selle parameetreid. Kui `User` kuulub tenanti RLS-i, on `authDb()` (platvormiühendus) õige valik, sest lahtiütleja pole sisse logitud.)

```bash
SSH 'npx vitest run src/server/morning/unsubscribeToken.test.ts'
```
Oodatud: PASS.

- [ ] **Step 3: E-kirja renderdaja test (kirjuta enne)** — `src/server/morning/morningMail.test.ts`:

```ts
import { describe, it, expect } from 'vitest';
import { mailSubject, renderMorningMail, buildMorningMail } from './morningMail';
import type { MorningSummary } from '../../types/morning';

const base = (): MorningSummary => ({
  asOf: '2026-12-15T04:00:00.000Z', today: '2026-12-15', range: { from: '2026-12-14', to: '2026-12-14' }, tenantName: 'Loisu Agro',
  warnings: { ok: true, data: { rows: [{ severity: 'error', code: 'STOCK_NEGATIVE', text: 'Karbamiid <b>: laojääk -3 t', link: null }], hidden: 0, redCount: 1 } },
  weather: { ok: true, data: { available: true, asOf: '2026-12-15T03:00:00Z', stale: false, skippedFields: 0, selections: [{ key: '58.15,25.90', label: 'Toosi', fieldNames: ['Toosi'], days: [{ date: '2026-12-15', temp: { min: 2, max: 5 }, precipMm: { min: 0, max: 0 }, windMax: { min: 2, max: 3 }, gustMax: null, windows: [{ from: '07:00', to: '22:00' }], nightWindows: null, noWindowReason: null, hours: [] }] }] } },
  works: { ok: true, data: { today: [], late: [], olderLate: 0, inProgress: [] } },
  yesterday: { ok: true, data: { from: '2026-12-14', to: '2026-12-14', entries: [], trips: null, checks: [], hiddenChecks: 0 } })
}) as unknown as MorningSummary;

describe('mailSubject', () => {
  it('kuupäev pp.kk.aaaa ja ettevõte; punaste hoiatuste arv', () => {
    expect(mailSubject(base())).toBe('Teris — hommikune kokkuvõte 15.12.2026 (Loisu Agro) · 1 hoiatus');
    const s = base(); if (s.warnings.ok) s.warnings.data.redCount = 3;
    expect(mailSubject(s)).toContain('· 3 hoiatust');
    s.warnings = { ok: true, data: { rows: [], hidden: 0, redCount: 0 } };
    expect(mailSubject(s)).toBe('Teris — hommikune kokkuvõte 15.12.2026 (Loisu Agro)');
  });
});

describe('renderMorningMail', () => {
  const r = renderMorningMail(base(), { unsubscribeUrl: 'https://teris.ee/api/morning-summary/unsubscribe?t=abc' });
  it('HTML on escape-itud, sisaldab akent ja linki Terisse; tekstiversioon olemas', () => {
    expect(r.html).toContain('Karbamiid &lt;b&gt;');
    expect(r.html).not.toContain('<b>:');
    expect(r.html).toContain('07:00–22:00');
    expect(r.html).toContain('/#summary');
    expect(r.html).toContain('unsubscribe?t=abc');
    expect(r.text).toContain('Karbamiid <b>: laojääk -3 t');
    expect(r.text).toContain('07:00–22:00');
  });
  it('ebaõnnestunud plokk näitab teadet, mitte tühja osa', () => {
    const s = base(); s.works = { ok: false, message: 'Seda osa ei õnnestunud koostada' };
    expect(renderMorningMail(s, { unsubscribeUrl: 'u' }).html).toContain('Seda osa ei õnnestunud koostada');
  });
});

describe('buildMorningMail', () => {
  it('multipart/alternative, List-Unsubscribe päised, teema kodeeritud', () => {
    const raw = buildMorningMail(base(), { to: 'a@example.test', unsubscribeUrl: 'https://teris.ee/u?t=abc' });
    expect(raw).toContain('multipart/alternative');
    expect(raw).toContain('List-Unsubscribe: <https://teris.ee/u?t=abc>');
    expect(raw).toContain('List-Unsubscribe-Post: List-Unsubscribe=One-Click');
    expect(raw).toContain('To: a@example.test');
  });
});
```

```bash
SSH 'npx vitest run src/server/morning/morningMail.test.ts'
```
Oodatud: FAIL.

- [ ] **Step 4: `buildHtmlTextMail` ja renderdaja** — `src/server/mail.ts`: lisa `buildHtmlTextMail` `buildReleaseNoteMail` kõrvale (kasuta samu eraldiseisvaid abifunktsioone `encodeHeader`, `encodeBase64Mime`, `assertHeaderSafe` — ekspordi need vajadusel samas failis; `buildReleaseNoteMail` käitumine ei tohi muutuda, selle olemasolev test peab jääma roheliseks):

```ts
export function buildHtmlTextMail(o: { to: string; subject: string; html: string; text: string; extraHeaders?: Record<string, string> }): string {
  assertHeaderSafe(o.to); assertHeaderSafe(o.subject);
  const boundary = `teris-${randomBytes(12).toString('hex')}`;
  const extra = Object.entries(o.extraHeaders ?? {}).map(([k, v]) => { assertHeaderSafe(v); return `${k}: ${v}`; });
  return [
    `From: ${MAIL_FROM}`, `To: ${o.to}`, `Subject: ${encodeHeader(o.subject)}`, 'MIME-Version: 1.0', ...extra,
    `Content-Type: multipart/alternative; boundary="${boundary}"`, '',
    `--${boundary}`, 'Content-Type: text/plain; charset=utf-8', 'Content-Transfer-Encoding: base64', '', encodeBase64Mime(o.text),
    `--${boundary}`, 'Content-Type: text/html; charset=utf-8', 'Content-Transfer-Encoding: base64', '', encodeBase64Mime(o.html),
    `--${boundary}--`, ''
  ].join('\r\n');
}
```
(Täitja: kopeeri päisteloogika täpselt `buildReleaseNoteMail`-ist; kui see kasutab teist `randomBytes` importi, ühenda.)

`src/server/morning/morningMail.ts`:

```ts
// src/server/morning/morningMail.ts — hommikuse kokkuvõtte e-kiri: HTML + tekst, ainult lühike versioon (ilm: „Kõik põllud“ / esimene valik).
import { APP_BASE_URL, buildHtmlTextMail, escapeHtml as esc } from '../mail.ts';
import type { MorningSummary, SprayWindow, WeatherDay, WorkRow } from '../../types/morning.ts';
import { fmtDate, fmtNum } from './days.ts';
import { redWarningCount } from './summary.ts';

export function mailSubject(s: MorningSummary): string {
  const n = redWarningCount(s);
  return `Teris — hommikune kokkuvõte ${fmtDate(s.today)} (${s.tenantName})${n ? ` · ${n === 1 ? '1 hoiatus' : `${n} hoiatust`}` : ''}`;
}

const win = (w: SprayWindow[]) => (w.length ? w.map((x) => `${x.from}–${x.to}`).join(', ') : 'aken puudub');
const dayLine = (d: WeatherDay): string => `${fmtDate(d.date)}: ${win(d.windows)}${d.windows.length ? '' : d.noWindowReason ? ` (${d.noWindowReason})` : ''}; ${fmtNum(d.temp.min)}…${fmtNum(d.temp.max)} °C, tuul kuni ${fmtNum(d.windMax.max)} m/s${d.nightWindows ? `; tolmeldajatele öösel: ${win(d.nightWindows)}` : ''}`;
const workLine = (w: WorkRow) => `${w.fieldName} — ${w.workName}${w.areaHa !== null ? `, ${fmtNum(w.areaHa)} ha` : ''}${w.daysLate ? `, ${w.daysLate} p hilinenud` : ''}`;

interface Section { title: string; lines: string[] }
function sections(s: MorningSummary): Section[] {
  const out: Section[] = [];
  const fail = (title: string, m: string) => out.push({ title, lines: [m] });
  if (!s.warnings.ok) fail('Hoiatused', s.warnings.message);
  else if (s.warnings.data.rows.length) out.push({ title: 'Hoiatused', lines: [...s.warnings.data.rows.map((r) => `${r.severity === 'error' ? 'PUNANE: ' : ''}${r.text}`), ...(s.warnings.data.hidden ? [`… ja veel ${s.warnings.data.hidden}`] : [])] });
  if (!s.weather.ok) fail('Ilm ja pritsimisaknad', s.weather.message);
  else if (!s.weather.data.available) out.push({ title: 'Ilm ja pritsimisaknad', lines: [s.weather.data.message] });
  else out.push({ title: 'Ilm ja pritsimisaknad', lines: s.weather.data.selections[0].days.map(dayLine) });
  if (!s.works.ok) fail('Tänased ja hilinenud tööd', s.works.message);
  else {
    const w = s.works.data;
    const lines = [...w.today.map((x) => `Täna: ${workLine(x)}`), ...w.late.map((x) => `Hilinenud: ${workLine(x)}`), ...(w.olderLate ? [`${w.olderLate} vanemat tööd ootab`] : []), ...w.inProgress.map((x) => `Pooleli: ${workLine(x)}`)];
    out.push({ title: 'Tänased ja hilinenud tööd', lines: lines.length ? lines : ['Plaanitud töid pole.'] });
  }
  if (!s.yesterday.ok) fail('Eile tehtud', s.yesterday.message);
  else {
    const y = s.yesterday.data;
    const lines = [...y.entries.map((e) => `${e.fieldName} — ${e.workName}${e.areaHa !== null ? `, ${fmtNum(e.areaHa)} ha` : ''}`), ...(y.trips ?? []).map((t) => `${t.vehicle}: ${t.trips} sõitu, ${fmtNum(t.km)} km, ${fmtNum(t.hours)} h`), ...y.checks.map((c) => `Kontrolli: ${c.text}`)];
    out.push({ title: 'Eile tehtud', lines: lines.length ? lines : ['Kandeid ega sõite pole.'] });
  }
  return out;
}

export function renderMorningMail(s: MorningSummary, o: { unsubscribeUrl: string }): { subject: string; html: string; text: string } {
  const secs = sections(s);
  const open = `${APP_BASE_URL}/#summary`;
  const html = `<div style="font-family:Arial,sans-serif;max-width:640px;color:#1a1a1a"><h2 style="margin:0 0 12px">Hommikune kokkuvõte ${esc(fmtDate(s.today))}</h2>${secs.map((x) => `<h3 style="margin:16px 0 4px">${esc(x.title)}</h3><ul style="margin:0;padding-left:18px">${x.lines.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>`).join('')}<p style="margin-top:20px"><a href="${esc(open)}">Ava Terises</a></p><p style="font-size:12px;color:#666">Ilmaandmed: MET Norway (CC BY 4.0). <a href="${esc(o.unsubscribeUrl)}">Lülita kokkuvõte välja</a></p></div>`;
  const text = [`Hommikune kokkuvõte ${fmtDate(s.today)} (${s.tenantName})`, '', ...secs.flatMap((x) => [x.title.toUpperCase(), ...x.lines.map((l) => `- ${l}`), '']), `Ava Terises: ${open}`, `Lülita välja: ${o.unsubscribeUrl}`].join('\n');
  return { subject: mailSubject(s), html, text };
}

export function buildMorningMail(s: MorningSummary, o: { to: string; unsubscribeUrl: string }): string {
  const r = renderMorningMail(s, { unsubscribeUrl: o.unsubscribeUrl });
  return buildHtmlTextMail({ to: o.to, subject: r.subject, html: r.html, text: r.text, extraHeaders: { 'List-Unsubscribe': `<${o.unsubscribeUrl}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' } });
}
```

```bash
SSH 'npx vitest run src/server/morning/morningMail.test.ts src/server/releaseNoteMailer.test.ts'
```
Oodatud: PASS (väljalaskemärgete meili test ei tohi muutuda).

- [ ] **Step 5: Avalik lahtiütlemine ja testkiri** — `apiHandler.ts`: lisa `handleMorningUnsubscribe(req, res, url)` kutse `handleReleaseNoteUnsubscribe` kõrvale, enne `authGate`-i (sama muster). `morningApi.ts`: lisa

```ts
const lastTestMail = new Map<string, number>();
// POST /api/morning-summary/test-mail — saadab kokkuvõtte praegusele kasutajale; ei muuda morningSummarySentOn-i
if (p === '/api/morning-summary/test-mail' && req.method === 'POST') {
  if (user.id.startsWith('support:')) { sendJson(res, 403, { error: 'Tugivaates ei saa kirja saata' }); return true; }
  const me = await authDb().user.findUnique({ where: { id: user.id }, select: { morningSummaryEmail: true, email: true } });
  const to = me?.morningSummaryEmail ?? me?.email;
  if (!to) { sendJson(res, 400, { error: 'Kasutajal puudub e-posti aadress' }); return true; }
  if (Date.now() - (lastTestMail.get(user.id) ?? 0) < 60_000) { sendJson(res, 429, { error: 'Testkirja saab saata korra minutis' }); return true; }
  lastTestMail.set(user.id, Date.now());
  const s = await buildMorningSummary({ tenantId: user.tenantId, weekdaysOnly: true });
  await sendMail(buildMorningMail(s, { to, unsubscribeUrl: unsubscribeUrl(user.id) }), to);
  sendJson(res, 200, { ok: true, to });
  return true;
}
```
ja testid `morningApi.test.ts`-i `MAIL_DISABLED=1` all (kokkuvõte ei lähe päriselt välja): tugikasutaja → 403; teine kutse kohe pärast esimest → 429; kasutaja ilma aadressita → 400. Lisa testid, mis kasutavad `vi.stubEnv('MAIL_DISABLED', '1')`.

```bash
SSH 'find src -name "._*" -delete; npx vitest run src/server/morning src/server/morningApi.test.ts && NODE_OPTIONS=--max-old-space-size=4096 npx tsc -b'
```
Oodatud: PASS, tsc vigadeta.

- [ ] **Step 6: Commit**

```bash
SSH 'git add src/server && git commit -m "feat(morning): e-kiri, lahtiütlemislink ja testkiri

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"'
```

---
### Task 9: Kasutaja seaded ja e-kirja ajasti

**Files:**
- Create: `src/server/morning/schedule.ts`, `src/server/morning/schedule.test.ts`
- Modify: `src/server/morningApi.ts` (seaded), `src/server/morningApi.test.ts`, `src/server/prod.ts`, `src/services/api.ts`

**Interfaces:**
- Consumes: `buildMorningSummary`, `anyBlockOk` (Task 7), `buildMorningMail`, `unsubscribeUrl` (Task 8), `sendMail`, `tallinnMs`, `dayOf` (`src/server/pria/time.ts`), `tallinnToday`, `licenseState`, `loadLicenseState`, `authDb()`, `weekdayOf` (Task 2), `startForecastScheduler` (Task 3), `MorningSettings`, `SUMMARY_TIME_OPTIONS` (Task 1).
- Produces (`schedule.ts`): `isDue(now: Date, time: string, sentOn: string | null): boolean`, `sentOnAfterChange(now: Date, enabled: boolean, time: string): string | null`, `MAIL_RETRIES = 3`, `RETRY_GAP_MS = 15 * 60_000`, `MailPassDeps { send: (raw: string, to: string) => Promise<void>; now: () => Date; build: typeof buildMorningSummary }`, `runMorningMailPass(deps?: Partial<MailPassDeps>, opts?: { tenantId?: string }): Promise<{ sent: number; skipped: number; failed: number }>`, `resetMailRetryState(): void`, `startMorningSummaryScheduler(): void`.
- Produces (API): `GET /api/morning-summary/settings` → `MorningSettings`; `PUT` samale (kehas `{ email, enabled, time, weekdaysOnly }`) → `MorningSettings`; igaüks muudab ainult oma seadeid. Tugisessiooni kasutaja (`support:…`) → 403.
- Produces (`api.ts`): `getMorningSettings(): Promise<MorningSettings>`, `saveMorningSettings(s: MorningSettings): Promise<MorningSettings>`, `sendMorningTestMail(): Promise<{ to: string }>`.

Reeglid:
- „Saatmise aeg“ on Tallinna kellaaeg; „saatmise päev“ = `morningSummarySentOn` (Tallinna kuupäev). Aeg on käes, kui `now ≥ tallinnMs(täna, hh, mm)` ja `sentOn !== täna`. Ajasti käib iga minut.
- Sisselülitamisel või kellaaja muutmisel pärast tänase ajapunkti möödumist märgitakse täna juba saadetuks (`sentOnAfterChange` → täna), et kiri ei läheks kohe; muidu `null`. Väljalülitamisel `null`.
- „Ainult tööpäevadel“ (vaikimisi sees): laupäeval ja pühapäeval ei saadeta; esmaspäeval vaatab kiri tagasi laupäeva ja pühapäeva (`MONDAY_LOOKBACK_DAYS = 2`; reede tööd ei kuulu kirja — see on spec'i sõnastuse järgi kavandatud; konstant ühes kohas, `days.ts`).
- Vahelejäetavad: kasutaja mitteaktiivne, aadress puudub, ettevõtte litsents aegunud (kirjutuskaitse), `support:` id-d (neid ei ole tabelis). Kõik plokid ebaõnnestusid → ei saadeta (`anyBlockOk`).
- Saatmisviga: kuni 3 katset 15 min vahega, siis loobutakse selleks päevaks (olek mälus: `userId → { day, attempts, nextAt }`); edu → `morningSummarySentOn = täna`.
- Kiri ei sisalda päringu-ajal tekkinud isikuandmeid peale aadressi; aadress tuleb `morningSummaryEmail` väljalt (ei kasutata sisselogimise aadressi automaatselt).

- [ ] **Step 1: Ajastuse test (kirjuta enne)** — `src/server/morning/schedule.test.ts`:

```ts
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { authDb } from '../db';
import { createTestTenant, type TestTenant } from '../mcp/testTenant';
import { isDue, sentOnAfterChange, runMorningMailPass, resetMailRetryState, RETRY_GAP_MS } from './schedule';
import type { SummaryDeps } from './summary';

describe('isDue (Tallinna aeg, suve- ja talveajaga)', () => {
  it('talv: 06:00 EET = 04:00Z', () => {
    expect(isDue(new Date('2026-12-15T03:59:00Z'), '06:00', null)).toBe(false);
    expect(isDue(new Date('2026-12-15T04:00:00Z'), '06:00', null)).toBe(true);
    expect(isDue(new Date('2026-12-15T04:00:00Z'), '06:00', '2026-12-15')).toBe(false);
    expect(isDue(new Date('2026-12-15T04:00:00Z'), '06:00', '2026-12-14')).toBe(true);
  });
  it('suvi: 06:00 EEST = 03:00Z', () => {
    expect(isDue(new Date('2026-06-10T02:59:00Z'), '06:00', null)).toBe(false);
    expect(isDue(new Date('2026-06-10T03:00:00Z'), '06:00', null)).toBe(true);
  });
  it('kellakeeramise päevad: 2026-03-29 (06:00 EEST = 03:00Z) ja 2026-10-25 (06:00 EET = 04:00Z)', () => {
    expect(isDue(new Date('2026-03-29T02:59:00Z'), '06:00', null)).toBe(false);
    expect(isDue(new Date('2026-03-29T03:00:00Z'), '06:00', null)).toBe(true);
    expect(isDue(new Date('2026-10-25T03:59:00Z'), '06:00', null)).toBe(false);
    expect(isDue(new Date('2026-10-25T04:00:00Z'), '06:00', null)).toBe(true);
  });
});

describe('sentOnAfterChange', () => {
  it('pärast tänast ajapunkti märgitakse täna saadetuks; enne seda mitte; välja lülitades null', () => {
    expect(sentOnAfterChange(new Date('2026-12-15T05:00:00Z'), true, '06:00')).toBe('2026-12-15'); // 07:00 > 06:00
    expect(sentOnAfterChange(new Date('2026-12-15T02:00:00Z'), true, '06:00')).toBeNull();          // 04:00 < 06:00
    expect(sentOnAfterChange(new Date('2026-12-15T05:00:00Z'), false, '06:00')).toBeNull();
  });
});

describe('runMorningMailPass (live-andmebaas, võlts saatja)', () => {
  let t: TestTenant; let userId: string;
  const NOW = new Date('2026-12-15T04:05:00Z'); // teisipäev 06:05
  const quiet: Partial<SummaryDeps> = {
    weather: async () => ({ available: false, message: 'x' }), warnings: async () => ({ rows: [], hidden: 0, redCount: 0 }),
    works: async () => ({ today: [], late: [], olderLate: 0, inProgress: [] }),
    yesterday: async (r) => ({ from: r.from, to: r.to, entries: [], trips: null, checks: [], hiddenChecks: 0 })
  };
  const build = ((o: Parameters<typeof import('./summary').buildMorningSummary>[0]) => import('./summary').then((m) => m.buildMorningSummary({ ...o, deps: quiet }))) as typeof import('./summary').buildMorningSummary;
  const user = () => authDb().user.findUniqueOrThrow({ where: { id: userId } });
  const setUser = (data: Record<string, unknown>) => authDb().user.update({ where: { id: userId }, data });

  beforeAll(async () => {
    t = await createTestTenant('mmail');
    userId = (await authDb().user.findFirstOrThrow({ where: { tenantId: t.tenantId } })).id;
  });
  afterAll(async () => { await t?.cleanup(); });
  beforeEach(async () => { resetMailRetryState(); await setUser({ morningSummaryEmail: 'kasutaja@example.test', morningSummaryTime: '06:00', morningSummaryWeekdaysOnly: true, morningSummarySentOn: null, active: true }); });

  it('saadab ühe kirja ja märgib päeva saadetuks; teine käik samal päeval ei saada', async () => {
    const sent: string[] = [];
    const deps = { now: () => NOW, send: async (_raw: string, to: string) => { sent.push(to); }, build };
    expect(await runMorningMailPass(deps, { tenantId: t.tenantId })).toMatchObject({ sent: 1, failed: 0 });
    expect((await user()).morningSummarySentOn?.toISOString().slice(0, 10)).toBe('2026-12-15');
    expect(await runMorningMailPass(deps, { tenantId: t.tenantId })).toMatchObject({ sent: 0 });
    expect(sent).toEqual(['kasutaja@example.test']);
  });
  it('vahele: aadress puudub, nädalavahetus (ainult tööpäevadel), mitteaktiivne, aeg pole käes', async () => {
    const send = async () => { throw new Error('ei tohi saata'); };
    await setUser({ morningSummaryEmail: null });
    expect(await runMorningMailPass({ now: () => NOW, send, build }, { tenantId: t.tenantId })).toMatchObject({ sent: 0 });
    await setUser({ morningSummaryEmail: 'kasutaja@example.test' });
    expect(await runMorningMailPass({ now: () => new Date('2026-12-19T04:05:00Z'), send, build }, { tenantId: t.tenantId })).toMatchObject({ sent: 0 }); // laupäev
    await setUser({ active: false });
    expect(await runMorningMailPass({ now: () => NOW, send, build }, { tenantId: t.tenantId })).toMatchObject({ sent: 0 });
    await setUser({ active: true });
    expect(await runMorningMailPass({ now: () => new Date('2026-12-15T03:00:00Z'), send, build }, { tenantId: t.tenantId })).toMatchObject({ sent: 0 });
  });
  it('laupäeval saadetakse, kui „ainult tööpäevadel“ on väljas', async () => {
    await setUser({ morningSummaryWeekdaysOnly: false });
    const sent: string[] = [];
    await runMorningMailPass({ now: () => new Date('2026-12-19T04:05:00Z'), send: async (_r, to) => { sent.push(to); }, build }, { tenantId: t.tenantId });
    expect(sent).toHaveLength(1);
  });
  it('aegunud litsents → vahele', async () => {
    await authDb().tenantLicense.update({ where: { tenantId: t.tenantId }, data: { validUntil: new Date('2020-01-01') } });
    expect(await runMorningMailPass({ now: () => NOW, send: async () => { throw new Error('ei tohi'); }, build }, { tenantId: t.tenantId })).toMatchObject({ sent: 0 });
    await authDb().tenantLicense.update({ where: { tenantId: t.tenantId }, data: { validUntil: new Date('2099-12-31') } });
  });
  it('saatmisviga: 3 katset 15 min vahega, siis loobutakse; sentOn jääb tühjaks', async () => {
    let calls = 0;
    const mk = (now: Date) => ({ now: () => now, send: async () => { calls++; throw new Error('SMTP maas'); }, build });
    expect(await runMorningMailPass(mk(NOW), { tenantId: t.tenantId })).toMatchObject({ failed: 1 });
    expect(await runMorningMailPass(mk(new Date(NOW.getTime() + 60_000)), { tenantId: t.tenantId })).toMatchObject({ failed: 0, sent: 0 }); // ootab
    expect(calls).toBe(1);
    await runMorningMailPass(mk(new Date(NOW.getTime() + RETRY_GAP_MS)), { tenantId: t.tenantId });
    await runMorningMailPass(mk(new Date(NOW.getTime() + 2 * RETRY_GAP_MS)), { tenantId: t.tenantId });
    await runMorningMailPass(mk(new Date(NOW.getTime() + 3 * RETRY_GAP_MS)), { tenantId: t.tenantId });
    expect(calls).toBe(3);
    expect((await user()).morningSummarySentOn).toBeNull();
  });
});
```

Märkus täitjale: `User` aktiivsuse välja nimi ja kasutaja loomine testettevõttes — kontrolli `testTenant.ts` ja `schema.prisma`; kui testettevõttel kasutajat pole, loo see testis `authDb().user.create` abil ja kustuta `afterAll`-is enne `t.cleanup()`.

```bash
SSH 'npx vitest run src/server/morning/schedule.test.ts'
```
Oodatud: FAIL.

- [ ] **Step 2: Ajasti** — `src/server/morning/schedule.ts`:

```ts
// src/server/morning/schedule.ts — hommikuse kirja ajasti: iga minut kontrollib, kelle kell on käes (Tallinna aeg).
// Seisund: User.morningSummarySentOn (päev, millal viimati saadeti); korduskatsed on mälus (taaskäivitus lubab veel 3 katset).
import { authDb } from '../db.ts';
import { licenseState, loadLicenseState, tallinnToday } from '../license.ts';
import { sendMail } from '../mail.ts';
import { tallinnMs } from '../pria/time.ts';
import { buildMorningMail } from './morningMail.ts';
import { anyBlockOk, buildMorningSummary } from './summary.ts';
import { unsubscribeUrl } from './unsubscribeToken.ts';
import { weekdayOf } from './days.ts';
import { startForecastScheduler } from './forecastLoader.ts';

export const MAIL_RETRIES = 3;
export const RETRY_GAP_MS = 15 * 60_000;
const TICK_MS = 60_000;

function parseTime(time: string): [number, number] { const [h, m] = time.split(':').map(Number); return [h, m]; }

export function isDue(now: Date, time: string, sentOn: string | null): boolean {
  const today = tallinnToday(now);
  if (sentOn === today) return false;
  const [h, m] = parseTime(time);
  return now.getTime() >= tallinnMs(today, h, m);
}

/** Seadete muutmisel: kui tänane ajapunkt on juba möödas, märgi täna saadetuks (muidu läheks kiri kohe); välja lülitades tühi. */
export function sentOnAfterChange(now: Date, enabled: boolean, time: string): string | null {
  if (!enabled) return null;
  const today = tallinnToday(now);
  const [h, m] = parseTime(time);
  return now.getTime() >= tallinnMs(today, h, m) ? today : null;
}

export interface MailPassDeps { send: (raw: string, to: string) => Promise<void>; now: () => Date; build: typeof buildMorningSummary }
const defaultDeps: MailPassDeps = { send: sendMail, now: () => new Date(), build: buildMorningSummary };

const retry = new Map<string, { day: string; attempts: number; nextAt: number }>();
export function resetMailRetryState(): void { retry.clear(); }

export async function runMorningMailPass(deps: Partial<MailPassDeps> = {}, opts: { tenantId?: string } = {}): Promise<{ sent: number; skipped: number; failed: number }> {
  const d = { ...defaultDeps, ...deps };
  const now = d.now();
  const today = tallinnToday(now);
  const res = { sent: 0, skipped: 0, failed: 0 };
  const users = await authDb().user.findMany({
    where: { morningSummaryEmail: { not: null }, active: true, ...(opts.tenantId ? { tenantId: opts.tenantId } : {}) },
    select: { id: true, tenantId: true, morningSummaryEmail: true, morningSummaryTime: true, morningSummaryWeekdaysOnly: true, morningSummarySentOn: true }
  });
  for (const u of users) {
    const sentOn = u.morningSummarySentOn ? u.morningSummarySentOn.toISOString().slice(0, 10) : null;
    if (!isDue(now, u.morningSummaryTime, sentOn)) { res.skipped++; continue; }
    const wd = weekdayOf(today);
    if (u.morningSummaryWeekdaysOnly && (wd === 6 || wd === 7)) { res.skipped++; continue; }
    const st = retry.get(u.id);
    if (st && st.day === today && (st.attempts >= MAIL_RETRIES || now.getTime() < st.nextAt)) { res.skipped++; continue; }
    try {
      if (licenseState(await loadLicenseState(u.tenantId, now), today).readOnly) { res.skipped++; continue; }
      const summary = await d.build({ tenantId: u.tenantId, now, weekdaysOnly: u.morningSummaryWeekdaysOnly });
      if (!anyBlockOk(summary)) throw new Error('Kõik kokkuvõtte plokid ebaõnnestusid');
      await d.send(buildMorningMail(summary, { to: u.morningSummaryEmail!, unsubscribeUrl: unsubscribeUrl(u.id) }), u.morningSummaryEmail!);
      await authDb().user.update({ where: { id: u.id }, data: { morningSummarySentOn: new Date(`${today}T00:00:00Z`) } });
      retry.delete(u.id);
      res.sent++;
    } catch (err) {
      const attempts = (st && st.day === today ? st.attempts : 0) + 1;
      retry.set(u.id, { day: today, attempts, nextAt: now.getTime() + RETRY_GAP_MS });
      console.error(`[Morning] kirja saatmine ebaõnnestus (katse ${attempts}/${MAIL_RETRIES}):`, err instanceof Error ? err.message : err);
      res.failed++;
    }
  }
  return res;
}

let running = false;
export function startMorningSummaryScheduler(): void {
  const tick = () => {
    if (running) return;
    running = true;
    runMorningMailPass().catch((err) => console.error('[Morning] ajasti ebaõnnestus:', err)).finally(() => { running = false; });
  };
  setInterval(tick, TICK_MS).unref();
  setTimeout(tick, 45_000).unref();
  startForecastScheduler();
}
```

(`weekdayOf` tagastab 1–7 nagu Task 2-s defineeritud; kontrolli seal ja kasuta sama konventsiooni. `licenseState(…)` signatuur: vaata `license.ts` — sama kutse nagu `runRestrictionsPass`-is.)

```bash
SSH 'npx vitest run src/server/morning/schedule.test.ts'
```
Oodatud: PASS.

- [ ] **Step 3: Seadete API (test ja kood)** — lisa `morningApi.test.ts`-i testid: `GET /api/morning-summary/settings` annab `{ email: null, enabled: false, time: '06:00', weekdaysOnly: true }`; `PUT` `{ email: 'a@example.test', enabled: true, time: '07:30', weekdaysOnly: false }` → 200 ja järgmine `GET` annab samad väärtused; vigased: aadress ilma `@` → 400 „Vigane e-posti aadress“; aeg väljaspool `SUMMARY_TIME_OPTIONS` → 400 „Vigane saatmise aeg“; `enabled: true` ilma aadressita → 400 „Sisselülitamiseks sisesta e-posti aadress“; tugikasutaja (`id: 'support:1'`) → 403.

`morningApi.ts`-i lisa (väli `enabled` = aadress olemas; eraldi lippu andmebaasis pole — välja lülitamine = aadress tühjaks):

```ts
if (p === '/api/morning-summary/settings' && (req.method === 'GET' || req.method === 'PUT')) {
  if (user.id.startsWith('support:')) { sendJson(res, 403, { error: 'Tugivaates ei saa seadeid muuta' }); return true; }
  const toSettings = (u: { morningSummaryEmail: string | null; morningSummaryTime: string; morningSummaryWeekdaysOnly: boolean }): MorningSettings =>
    ({ email: u.morningSummaryEmail, enabled: u.morningSummaryEmail !== null, time: u.morningSummaryTime as SummaryTime, weekdaysOnly: u.morningSummaryWeekdaysOnly });
  if (req.method === 'GET') { sendJson(res, 200, toSettings(await authDb().user.findUniqueOrThrow({ where: { id: user.id } }))); return true; }
  const b = (await readJson(req)) as Partial<MorningSettings> | null;
  const email = typeof b?.email === 'string' ? b.email.trim() : '';
  if (email && !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email)) { sendJson(res, 400, { error: 'Vigane e-posti aadress' }); return true; }
  if (!SUMMARY_TIME_OPTIONS.includes(b?.time as SummaryTime)) { sendJson(res, 400, { error: 'Vigane saatmise aeg' }); return true; }
  if (b?.enabled && !email) { sendJson(res, 400, { error: 'Sisselülitamiseks sisesta e-posti aadress' }); return true; }
  const enabled = !!b?.enabled && !!email;
  const cur = await authDb().user.findUniqueOrThrow({ where: { id: user.id } });
  const timeChanged = cur.morningSummaryTime !== b!.time || cur.morningSummaryEmail === null;
  const sentOn = enabled ? (timeChanged ? sentOnAfterChange(new Date(), true, b!.time as string) : (cur.morningSummarySentOn ? cur.morningSummarySentOn.toISOString().slice(0, 10) : null)) : null;
  const saved = await authDb().user.update({ where: { id: user.id }, data: { morningSummaryEmail: enabled ? email : null, morningSummaryTime: b!.time as string, morningSummaryWeekdaysOnly: !!b!.weekdaysOnly, morningSummarySentOn: sentOn ? new Date(`${sentOn}T00:00:00Z`) : null } });
  sendJson(res, 200, toSettings(saved));
  return true;
}
```
(Aadress säilib välja lülitades UI-s lokaalselt — kuna `enabled` tuletatakse aadressi olemasolust, kuvab vorm pärast väljalülitamist tühja aadressi; see on teadlik lihtsustus, mitte eraldi lüliti tabelis. Muutus `sentOn` arvutuses: kui aeg ja sisselülitus ei muutunud, jääb olemasolev väärtus.)

`api.ts`:

```ts
getMorningSettings: async (): Promise<MorningSettings> => jsonOrThrow(await apiFetch('/api/morning-summary/settings')),
saveMorningSettings: async (s: MorningSettings): Promise<MorningSettings> => jsonOrThrow(await apiFetch('/api/morning-summary/settings', jsonInit('PUT', s))),
sendMorningTestMail: async (): Promise<{ to: string }> => jsonOrThrow(await apiFetch('/api/morning-summary/test-mail', { method: 'POST' })),
```

`prod.ts` — impordid ilma `.ts` laiendita, nagu seal on tavaks; käivita `server.listen` tagasikutses teiste `start*` kõrval `startMorningSummaryScheduler()` (see käivitab ka `startForecastScheduler()`).

```bash
SSH 'find src -name "._*" -delete; npx vitest run src/server/morning src/server/morningApi.test.ts && NODE_OPTIONS=--max-old-space-size=4096 npx tsc -b'
```
Oodatud: PASS, tsc vigadeta.

- [ ] **Step 4: Commit**

```bash
SSH 'git add src/server src/services/api.ts && git commit -m "feat(morning): kasutaja seaded ja hommikuse kirja ajasti

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"'
```

---

### Task 10: Vaade „Täna“

**Files:**
- Create: `src/views/MorningSummaryView.tsx`, `src/views/morning/WeatherSection.tsx`, `src/views/morning/morningFormat.ts`, `src/views/morning/morningFormat.test.ts`
- Modify: `src/components/Header.tsx`, `src/App.tsx`

**Interfaces:**
- Consumes: `api.getMorningSummary` (Task 7), tüübid (Task 1), `PageHeader`, `Card`, `Table`, `Badge`, `Alert`, `FilterSelect`, `FilterClear` (`src/components/ui/`), `formatDate`, `formatDateTimeTallinn` (`src/services/dateFormat.ts`), `formatQty` (`src/services/units.ts`).
- Produces: `MainView` täieneb väärtusega `'summary'`; `MorningSummaryView({ onNavigate }: { onNavigate: (link: SummaryLink) => void })`; `WeatherSection({ block, onSelect? })`; `morningFormat.ts`: `fmtRange(r: Range, digits?: number): string` (`'2…5'` või `'3'` kui min = max), `fmtWindows(w: SprayWindow[]): string`, `weatherAsOfLabel(asOf: string, stale: boolean): string`, `linkTarget(l: SummaryLink)` (puhas kaardistus tulemuseks `{ kind, … }` — kasutab App.tsx).

Disaini juhised (mõistete tasemel, UI tekst eesti keeles):
- Päis: `PageHeader title="Täna" helpKey="summary.overview"`; all rida „Seisuga pp.kk.aaaa HH:MM“ ja värskenda-nupp.
- Neli kaarti (`Card`): „Hoiatused“ (punane rida `Alert tone="danger"`, kollane `tone="warning"`; tühi → „Hoiatusi pole“), „Ilm ja pritsimisaknad“, „Tänased ja hilinenud tööd“, „Eile tehtud“. Ebaõnnestunud plokk näitab `Alert` teadet, mitte tühja kaarti.
- Ilm: valik `FilterSelect` + `FilterClear` (valikud: „Kõik põllud“ kui on, siis iga ruut; ruudu nimi on põldude nimed); päeva tabel „täna / homme“: temperatuur, sademed, tuul (vahemikud, `className="num"`), aknad kui `Badge tone="success"` tekst „07:00–22:00“; põhjus akna puudumisel; tolmeldajate öised aknad eraldi rida; tunnitabel (aeg, °C, mm, tuul, puhang) rohelise märgiga sobivatel tundidel; allikaviide „MET Norway (CC BY 4.0)“; `stale` → hoiatuse rida „Prognoos on vananenud“.
- Töörea klõps → `onNavigate`; numbrid paremale (`num`), pind `formatQty`.
- Laadimisolek ja veateade vaates; ühe ploki viga ei tohi vaadet maha võtta.
- Päisesse nupp „Täna“ (Sun-ikoon) menüü ette; `MainView 'summary'` ei kuulu `MAIN_VIEWS` loendisse ega taastata localStorage-ist; sügav link `/#summary` avab vaate (sama mehhanism, mis juhendi hash-marsruut `src/help/guideRoute.ts`: lisa sinna `summary` käsitlus või eraldi `src/help/summaryRoute.ts`).
- Klõpsud: `work` → `openFieldWork(id, year)`; `field` → `setEditFieldId`; `fleet` → `changeMainView('fleet')`; `stock` → `openWarehouse(warehouseId)`.

- [ ] **Step 1: Vormindaja test (kirjuta enne)** — `src/views/morning/morningFormat.test.ts`:

```ts
import { describe, it, expect } from 'vitest';
import { fmtRange, fmtWindows, weatherAsOfLabel } from './morningFormat';

describe('morningFormat', () => {
  it('vahemik: üks väärtus kui min = max; komakoht eesti keeles', () => {
    expect(fmtRange({ min: 2, max: 5 })).toBe('2…5');
    expect(fmtRange({ min: 3, max: 3 })).toBe('3');
    expect(fmtRange({ min: 0.4, max: 1.25 }, 1)).toBe('0,4…1,3');
    expect(fmtRange({ min: -2.5, max: -1.8 }, 1)).toBe('−2,5…−1,8');
  });
  it('aknad', () => {
    expect(fmtWindows([{ from: '07:00', to: '12:00' }, { from: '15:00', to: '22:00' }])).toBe('07:00–12:00, 15:00–22:00');
    expect(fmtWindows([])).toBe('aken puudub');
  });
  it('prognoosi seis: pp.kk.aaaa HH:MM Tallinna ajas, vananenud märgitud', () => {
    expect(weatherAsOfLabel('2026-12-15T04:05:00Z', false)).toBe('Prognoos 15.12.2026 06:05');
    expect(weatherAsOfLabel('2026-12-15T04:05:00Z', true)).toBe('Prognoos 15.12.2026 06:05 (vananenud, uut ei õnnestunud laadida)');
  });
});
```

```bash
SSH 'npx vitest run src/views/morning/morningFormat.test.ts'
```
Oodatud: FAIL.

- [ ] **Step 2: Vormindaja** — `src/views/morning/morningFormat.ts`:

```ts
// src/views/morning/morningFormat.ts — kokkuvõtte vaate vormindus (eesti komakoht, Tallinna aeg).
import { formatDateTimeTallinn } from '../../services/dateFormat.ts';
import type { Range, SprayWindow } from '../../types/morning.ts';

const num = (n: number, digits: number): string => {
  const r = Math.round(n * 10 ** digits) / 10 ** digits;
  return String(r).replace('-', '−').replace('.', ',');
};
export function fmtRange(r: Range, digits = 0): string {
  const a = num(r.min, digits), b = num(r.max, digits);
  return a === b ? a : `${a}…${b}`;
}
export const fmtWindows = (w: SprayWindow[]): string => (w.length ? w.map((x) => `${x.from}–${x.to}`).join(', ') : 'aken puudub');
export const weatherAsOfLabel = (asOf: string, stale: boolean): string =>
  `Prognoos ${formatDateTimeTallinn(asOf)}${stale ? ' (vananenud, uut ei õnnestunud laadida)' : ''}`;
```

(Kui `formatDateTimeTallinn` tagastab teise kuju, kohanda testi ootus selle järgi, mitte vastupidi — kuupäevaformaat on projektis fikseeritud `pp.kk.aaaa HH:MM`. `src/views`/`src/components` imporditakse ilma `.ts`-laiendita, nagu ülejäänud kliendikood; `.ts`-nõue kehtib `src/server|services|types` kohta.)

```bash
SSH 'npx vitest run src/views/morning/morningFormat.test.ts'
```
Oodatud: PASS.

- [ ] **Step 3: Vaated** — kirjuta `src/views/morning/WeatherSection.tsx` ja `src/views/MorningSummaryView.tsx` ülaltoodud disaini järgi. Sektsiooni struktuur (kopeeri `WeatherView.tsx` kaardi- ja tabelimuster ning `ui/` komponentide kasutus; ära loo uusi stiilifaile):

```tsx
// src/views/MorningSummaryView.tsx — „Täna“: hoiatused, ilm ja pritsimisaknad, tänased/hilinenud tööd, eile tehtud.
import { useEffect, useState, useCallback } from 'react';
import { api } from '../services/api';
import type { MorningSummary, SummaryLink, BlockResult } from '../types/morning';
import { PageHeader } from '../components/ui/PageHeader';
import { Card } from '../components/ui/Card';
import { Alert } from '../components/ui/Alert';
import { Button } from '../components/ui/Button';
import { formatDateTimeTallinn } from '../services/dateFormat';
import { WeatherSection } from './morning/WeatherSection';
// WarningsCard, WorksCard, YesterdayCard: samas failis kohalikud komponendid; iga rida klikitav (Button variant="link"), onNavigate(link)

function Block<T>({ title, result, children }: { title: string; result: BlockResult<T>; children: (d: T) => React.ReactNode }) {
  return (
    <Card>
      <h2 className="text-base font-semibold mb-2">{title}</h2>
      {result.ok ? children(result.data) : <Alert tone="warning">{result.message}</Alert>}
    </Card>
  );
}

export function MorningSummaryView({ onNavigate }: { onNavigate: (link: SummaryLink) => void }) {
  const [data, setData] = useState<MorningSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => { setError(null); api.getMorningSummary().then(setData).catch((e: Error) => setError(e.message)); }, []);
  useEffect(load, [load]);
  // ... päis, värskendusnupp, neli Block-i, WeatherSection
}
```
Täielik renderdus: hoiatuste read `Alert tone={r.severity === 'error' ? 'danger' : 'warning'}` (+ „… ja veel N“ kui `hidden > 0`), töötabelid `Table` (põld, töö, pind `className="num"` + `formatQty`, plaan `formatDate`, hilinenud päevad), eilne: kanded + sõidutabel (sõiduk, sõite, km, tunde, põllul ha, kütus l — kõik numbrid `num`; sõidutabel ainult kui `trips !== null`) + kontrollid. `WeatherSection` hoiab valitud ruudu võtit `useState`-is, `FilterSelect` + `FilterClear` (X lähtestab esimesele valikule), näitab valitud valiku päevi.

`Header.tsx`: lisa `'summary'` `MainView` tüüpi ja nupp „Täna“ (Sun-ikoon `lucide-react`-ist, kui projekt seda kasutab; muidu sama ikooniraamatukogu kui teised päise nupud) enne `MAIN_VIEWS` nuppe; aktiivne olek nagu teistel. `App.tsx`: `mainView === 'summary'` renderdab `MorningSummaryView` koos `onNavigate`-iga, mis kaardistab lingi olemasolevatele funktsioonidele; `summary` ei salvestata localStorage'isse; `window.location.hash === '#summary'` avab vaate käivitamisel (ja puhastab hashi pärast, nagu juhend teeb).

- [ ] **Step 4: Kontroll**

```bash
SSH 'find src -name "._*" -delete; npx vitest run src/views src/help && NODE_OPTIONS=--max-old-space-size=4096 npx tsc -b && npm run ui-audit'
```
Oodatud: PASS; tsc vigadeta; `ui-audit` ei näita uusi rikkumisi (võrdle baastasemega `git stash`-vabalt: käivita enne muudatusi `npm run ui-audit` ja märgi arv; arv ei tohi kasvada).

- [ ] **Step 5: Ekraanipildid (hele ja tume)** — ajutine vite dev-server 127.0.0.1:5173 (ainus lubatud POST-päritolu), `scripts/shot.mts` PORT=5173 all; navigeerimine `header >> text=Täna` ~3,5 s pärast laadimist; lõpus peata dev-server (ainult enda käivitatud protsess):

```bash
SSH 'nohup npx vite --host 127.0.0.1 --port 5173 > /tmp/vite-morning.log 2>&1 & echo $! > /tmp/vite-morning.pid'
SSH 'PORT=5173 npx tsx scripts/shot.mts "header >> text=Täna" morning-summary'
SSH 'kill $(cat /tmp/vite-morning.pid) && rm /tmp/vite-morning.pid'
```
(Täitja: `shot.mts` argumendid vaata skripti algusest; väljundpildid loe läbi sshfs-i ja kontrolli visuaalselt — neli kaarti, ilmatabel, numbrid paremal, tume teema loetav.)

- [ ] **Step 6: Commit**

```bash
SSH 'git add src/views src/components/Header.tsx src/App.tsx src/help && git commit -m "feat(morning): vaade Täna

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"'
```

---

### Task 11: Seadete dialoogid, pritsimisreeglite dialoog ja juhendi koht

**Files:**
- Create: `src/components/MorningSettingsDialog.tsx`, `src/components/SprayRulesDialog.tsx`, `docs/juhend/spots/summary.overview.html`
- Modify: `src/components/UserMenu.tsx`, `src/help/helpRegistry.ts`, `src/help/helpRegistry.test.ts` (ainult kui test loendab võtmeid)

**Interfaces:**
- Consumes: `api.getMorningSettings`, `api.saveMorningSettings`, `api.sendMorningTestMail`, `api.getSprayRules`, `api.saveSprayRules`, `api.resetSprayRules` (Task 7/9), `SUMMARY_TIME_OPTIONS`, `SPRAY_RULE_LIMITS`, `DEFAULT_SPRAY_RULES` (Task 1), `Dialog*`, `Select`, `NumberInput`, `CheckboxField`, `Alert`, `Button` (`src/components/ui/`).
- Produces: `MorningSettingsDialog({ open, onClose })` (kasutaja menüü: „Hommikune kokkuvõte“), `SprayRulesDialog({ open, onClose })` (ainult admin: „Pritsimise ilmatingimused“), `HELP_SPOTS['summary.overview']` koos `guideLink: 'guide.getting-started'`.

Reeglid:
- Seaded: lüliti „Saada hommikune kokkuvõte e-postile“, aadress, saatmise aeg (`Select` valikutega `SUMMARY_TIME_OPTIONS`, tekst `HH:MM`), „Ainult tööpäevadel“ (`CheckboxField`, vaikimisi sees; kõrvale selgitus „Esmaspäevases kirjas on ka laupäev ja pühapäev“), nupp „Saada testkiri“ (näitab tulemust või viga; rate-limit 429 → „Testkirja saab saata korra minutis“), salvestamisel veateade serveri tekstiga. Sisselülitamisel pärast tänast kellaaega näitab dialoog märke: „Esimene kiri tuleb homme“ (serveri loogika Task 9).
- Pritsimisreeglid: seitse `NumberInput` välja piirangutega `SPRAY_RULE_LIMITS` (ühik väljal), „Taasta vaikeväärtused“ (`resetSprayRules`), kontroll kliendis sama mis serveris (`maxGustMs ≥ maxWindMs`, `maxTempC > minTempC`); kuvab vaikeväärtused väikese tekstina.
- UserMenu: kaks uut kirjet pärast „PRIA isikukood“ (seaded kõigile; pritsimisreeglid ainult adminile, sama tingimus nagu „Ilmaandmete ühendus“); tugivaates (`supportView`) seaded keelatud (serveri 403 ja peidetud kirje).
- Abitekst: `docs/juhend/spots/summary.overview.html` (lühike eestikeelne selgitus: mida plokid tähendavad, kust ilm pärineb, kuidas aknad arvutatakse vaikereeglitega, kuidas kirja välja lülitada). `helpRegistry.test` lubab `view.*` võtmeid ainult fikseeritud loendis, seetõttu on võti `summary.overview`, mitte `view.summary`.

- [ ] **Step 1: Abiregistri kirje ja tekst** — `src/help/helpRegistry.ts`-i `HELP_SPOTS`-i lisa:

```ts
'summary.overview': { title: 'Täna', guideLink: 'guide.getting-started' },
```
(kuju kopeeri kõrvalolevatest kirjetest; väljad võivad erineda.) `docs/juhend/spots/summary.overview.html`:

```html
<p>See vaade kogub hommiku jaoks kokku vajaliku: hoiatused, ilma ja pritsimisaknad, tänased ning hilinenud tööd ja eile tehtu.</p>
<p><strong>Pritsimisaknad</strong> arvutatakse Met Norway tunniprognoosist ja ettevõtte pritsimisreeglitest (vaikimisi tuul kuni 4 m/s, puhangud kuni 7 m/s, temperatuur 5–25 °C, õhuniiskus vähemalt 50 %, pärast akent vähemalt 2 tundi ilma sajuta). Aken on vähemalt 2 tundi pikk, tavaaken jääb vahemikku 05:00–22:00.</p>
<p>Kui lähima 7 päeva plaanis on tolmeldajatele ohtlik vahend, näidatakse ka öised aknad 22:00–05:00.</p>
<p>Sama kokkuvõtte saab e-postile: kasutajamenüü → „Hommikune kokkuvõte“. Kirja saab välja lülitada ka kirjas oleva lingiga.</p>
```

- [ ] **Step 2: Testid** — `src/help/helpRegistry.test.ts` peab jääma roheliseks; lisa test (kui seal on kontroll, et iga `HELP_SPOTS` võtmele on olemas spoti fail, siis see juba katab). Käivita:

```bash
SSH 'npx vitest run src/help'
```
Oodatud: PASS. Kui test nõuab fikseeritud `view.*` loendit, ära lisa `view.summary` — vastavalt eelmisele märkusele jääb võti `summary.overview`.

- [ ] **Step 3: Dialoogid** — kirjuta `MorningSettingsDialog.tsx` ja `SprayRulesDialog.tsx` olemasolevate dialoogide (`PersonalCodeDialog.tsx`, `WeatherCredentialModal.tsx`) mustri järgi: `Dialog`/`DialogContent`/`DialogHeader`/`DialogFooter`, laadimine `useEffect`-iga avamisel, salvestus `try/catch` + veateade `Alert tone="danger"`, nupud „Salvesta“ ja „Tühista“. Numbrisisend `NumberInput` komakohaga eesti formaadis, `className="num"`. `UserMenu.tsx` saab kaks uut `onSelect` kirjet ja dialoogide oleku (`useState`).

- [ ] **Step 4: Juhendi laadija kuivkäivitus** (päris laadimine ainult kasutaja loal — pole selle ülesande osa):

```bash
SSH 'npx tsx scripts/load-guide-drafts.mts --dry-run'
```
Oodatud: väljund näitab uut spoti kirjet `summary.overview`; baasi ei kirjutata.

- [ ] **Step 5: Kontroll ja ekraanipildid** — sama dev-serveri muster nagu Task 10 (5173; peata lõpus). Nav: `header >> text=…` → kasutajamenüü → „Hommikune kokkuvõte“ ja „Pritsimise ilmatingimused“; pildid hele + tume.

```bash
SSH 'find src -name "._*" -delete; npx vitest run src/help src/views && NODE_OPTIONS=--max-old-space-size=4096 npx tsc -b && npm run ui-audit'
```
Oodatud: PASS, uusi `ui-audit` rikkumisi pole.

- [ ] **Step 6: Commit**

```bash
SSH 'git add src/components src/help docs/juhend/spots/summary.overview.html && git commit -m "feat(morning): seadete ja pritsimisreeglite dialoogid, juhendi koht

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"'
```

---

### Task 12: Lõppkontroll, väljalase ja Loisu päriskontroll

**Files:**
- Modify: `changelog/unreleased.jsonl` (läbi `npm run note`)

**Interfaces:**
- Consumes: kõik eelnevad ülesanded.
- Produces: tehtud väljalase serveris; trükitud Loisu kokkuvõte (ainult lugemine); võrdlus yr.no-ga.

- [ ] **Step 1: Väljalaskemärge**

```bash
SSH 'npm run note -- --type feature --area "Kasutajaliides" "Uus vaade Täna: hoiatused, ilm ja pritsimisaknad, tänased ja hilinenud tööd ning eile tehtu; sama kokkuvõtte saab soovi korral igal hommikul e-postile"'
```

- [ ] **Step 2: Täielik kontroll**

```bash
SSH 'find src -name "._*" -delete; npx vitest run && NODE_OPTIONS=--max-old-space-size=4096 npx tsc -b && npm run ui-audit'
```
Oodatud: kogu komplekt PASS (tenantScope'i test teab 46 tenantimudelit), tsc vigadeta, ui-audit uusi rikkumisi ei lisa.

- [ ] **Step 3: Commit ja väljalase**

```bash
SSH 'git add changelog/unreleased.jsonl && git commit -m "docs: väljalaskemärge hommikuse kokkuvõtte kohta

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"'
SSH 'npm run release'
```
Oodatud: tsc, testid ja build läbi, teenus taaskäivitub, väljalaske mustand tekib. Pärast väljalaset kontrolli `systemctl --user status`/teenuse logi: logis peab olema `[Morning]`-rida ajastite käivitumisest ning vigu pole.

- [ ] **Step 4: Loisu (`tenant-loisu-agro`) kokkuvõte, ainult lugemine** — kirjuta ajutine skript `.superpowers/tmp/morning-loisu.mts` (sshfs-i kaudu; ei lähe commit'i): see ehitab kokkuvõtte `buildMorningSummary({ tenantId: <Loisu id>, weekdaysOnly: true })`-ga ja trükib JSON-i ning e-kirja tekstiversiooni (`renderMorningMail(...).text`). Loisu id leia `authDb().tenant.findFirstOrThrow({ where: { slug: 'tenant-loisu-agro' } })` abil (kui väli nimi on teine, vaata `schema.prisma` mudelit `Tenant`). Skript EI kutsu `sendMail`-i ja ei kirjuta andmebaasi (ainult prognoosiruutude vahemälu täitub tavapäraselt).

```bash
SSH 'npx tsx .superpowers/tmp/morning-loisu.mts'
```
Oodatud: neli plokki, mõistlik hoiatuste arv, ilmaplokis aknad või põhjus, töödes tänased/hilinenud, eilne. Märgi tähelepanekud (nt põllud ilma kujuta, ootamatult palju hilinenud töid).

- [ ] **Step 5: Pritsimisakende võrdlus yr.no-ga** — vali üks Loisu põld (suurim ruudu rühm) ja võta tema ruudu keskpunkt. Ava `https://www.yr.no/en/forecast/hourly-table/<lat>,<lon>` (või leia koht yr.no otsingust) ning võrdle tunniti 24 h jooksul: temperatuur, sademed (mm), tuul (m/s) Terise tunnitabeliga. Aken peab tulema samadest andmetest (Met Norway); lubatud erinevused: yr.no ümardab ja kasutab lähimat prognoosipunkti. Kui tuul/sademed erinevad > 1 m/s või > 0,5 mm mitmel tunnil järjest, uuri ruudu keskpunkti ja kõrgust enne, kui reeglite kallal midagi muudad.

- [ ] **Step 6: PEATU — testkiri alles pärast kasutaja luba.** Täitja (alamagent) ei saada kirja kellelegi. Kontrolleri ülesanne: küsida kasutajalt, kas saata testkiri tema aadressile; ainult jaatava vastuse korral saadab kasutaja seadete dialoogi nupuga „Saada testkiri“ (või kontroller käivitab `POST /api/morning-summary/test-mail` kasutaja nimel). Ilma selleta jääb päris saatmine tegemata ja ajasti ei saada Loisu kasutajatele midagi (kõigil on `morningSummaryEmail = null`, kuni nad ise sisse lülitavad).

- [ ] **Step 7: Aruanne** — kontroller kirjutab kasutajale kokku: Loisu kokkuvõtte sisu, yr.no võrdluse tulemus, mis jäi ootele (testkiri; juhendi päris laadimine adminisse; reede töö esmaspäevases kirjas).

---

## Eneseülevaatus spec'i vastu

| Spec'i nõue | Kuhu kaetud |
|---|---|
| Vaade Terises + valikuline igapäevane e-kiri | Task 10 (vaade), Task 8–9 (kiri, ajasti, seaded) |
| Plokk 1 hoiatused (taimekaitse viga, negatiivne laojääk, PRIA viga/saatmata, müügiluba lõpeb, register vananenud; ülempiir 10, punased enne) | Task 5 |
| Plokk 2 Met Norway ilm + pritsimisaknad, täna/homme, ruutude kaupa, „Kõik põllud“ valik | Task 2 (mootor), 3 (prognoos), 4 (plokk), 10 (vaade) |
| Ettevõtte pritsimisreeglid (vaikeväärtused, admin muudab, taastamine) | Task 1 (mudel, piirid), 4 (kood), 7 (API), 11 (dialoog) |
| Tolmeldajate öised aknad | Task 4 (`pppPlans`, `withNight`), Task 2 (`nightWindows`) |
| Plokk 3 tänased + hilinenud tööd, pooleli | Task 6 |
| Plokk 4 eile tehtud + sõidud + kontrollid (TELEMETRY) | Task 6 |
| Esmaspäeva tagasivaade (laupäev + pühapäev) | Task 2 (`yesterdayRange`), 9 (ainult kirjas) |
| E-kiri: teema, hoiatuste arv, Ava Terises, lahtiütlemine, List-Unsubscribe | Task 8 |
| Aeg Tallinna ajas (suve-/talveaeg), ei saada kohe sisselülitamisel, 3 korduskatset | Task 9 |
| Ühe ploki viga ei kaota teisi; kõik ebaõnnestunud → kirja ei saadeta | Task 7, 9 |
| Met Norway reeglid (User-Agent, Expires, If-Modified-Since, paus 429/403, 203) | Task 3 |
| Litsents: kirjutuskaitsega ettevõttele ei saadeta; GET lubatud; tugivaade ainult vaatamiseks | Task 7, 9 |
| Mitme ettevõtte tugi: uus tenantitabel koos RLS-i, FK-päästikute ja tenantScope testiga; platvormitabel ilmaruutudele | Task 1 |
| Abitekst ja juhendi koht | Task 11 |
| Väljalaskemärge, kontroll, Loisu päriskontroll, testkiri ainult loal | Task 12 |

Väljaspool ulatust (spec'i järgi, plaanis ei tehta): tehisintellekti tööriist (MCP), riigipühad, isiklik kokkuvõte, push/SMS, ajalugu, kahjuriprognoosimudelid.

Lahendatud ebaselgused (kokkuvõte): esmaspäeva tagasivaade on sõnastuse järgi laupäev + pühapäev (reede töö ei kuulu kirja; konstant `MONDAY_LOOKBACK_DAYS` ühes kohas); tavapritsimise aken on 05:00–22:00, tolmeldajate aken 22:00–05:00; hilinenud tööd näidatakse kuni 30 päeva, vanemad loendurina; hoiatuste ülempiir 10; seaded: aadressi tühjendamine = väljalülitus; sisselülitamine pärast tänast kellaaega ei saada kirja kohe.
