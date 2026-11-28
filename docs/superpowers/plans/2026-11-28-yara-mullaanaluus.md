# Yara/Kevili mullaanalüüsi import — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Teris loeb mullaproove lisaks PMK SHP ZIP-ile ka Yara/Megalab CSV-st, hoiab 9 uut näitajat + lõimist, proovi asukoht on valikuline punkt või kaardile joonistatav joon, kõik näitajad värvitakse Terise ühtsete piiride järgi ja AI ühendus näeb kõike.

**Architecture:** `SoilSample` saab uued veerud + GeoJSON-välja `geometry` (`Point` | `LineString` | null), mis asendab `lat`/`lng` (veerud kustutatakse viimases ülesandes kasutaja loaga). Näitajate piirid ja rühmad elavad sõltuvusteta moodulis `src/services/soilMetrics.ts` (kasutavad nii UI kui MCP server), geomeetria abifunktsioonid moodulis `src/services/soilSampleFields.ts` (serveris ka valideerimiseks). Serveri mullaproovi loogika liigub `apiHandler.ts`-ist faili `src/server/soilSamples.ts`. Joone joonistamine on App-taseme olek (`soilDraw`), MapView ainult kuvab ja edastab klikid.

**Tech Stack:** React 19 + TS, Leaflet 1.9, @turf/turf 7, Prisma 6 + Postgres (RLS), vitest, oxlint, Tailwind v4 + `src/components/ui/`, Playwright (`scripts/shot.mts`).

**Spec:** `docs/superpowers/specs/2026-11-28-yara-mullaanaluus-design.md` (siduv). Eelmise plaani vorm ja keskkonnareeglid: `docs/superpowers/plans/2026-11-22-kasutusjuhend.md`; UI reeglid: `src/components/ui/README.md`.

## Global Constraints

**Spec'i nõuded:**

- Laborid: `PMK`, `YARA`. Import tunneb ainult PMK SHP ZIP-i (nagu praegu) ja Yara/Megalab CSV-d (päises `ORDER_NO`, `FIELDREF`, `PLOT_NO`, `DATE_REC`). Üldist veergude sidumist ega käsitsi sisestusvormi ei tehta.
- Yara: `sampleNumber = orderNo = ORDER_NO`, `sampleName = PLOT_NO`, `fieldCode = FIELDREF`, `cropName = CROPNAME_1`, `year = DATE_REC aasta` (`dd/mm/yyyy`), `sampledAt = null`, `geometry = null`, `labRatings` jääb tühjaks (CSV-s pole).
- Kordusimport (upsert `tenantId + sampleNumber`) **ei kirjuta üle** olemasolevat `geometry`-t ega `sampledAt`-i, kui imporditav väärtus on null; `labRatings`-it import ei puuduta.
- Asukoht: ainult `geometry` (GeoJSON, `[lng, lat]`); 1 punkt → `Point`, ≥ 2 → `LineString`; põllust väljuv geomeetria → hoiatus, salvestamine lubatud.
- Proovi kuuluvus põllule: asukohaga proov — punkt/joone mõni tipp põllu sees; asukohata proov — `fieldCode` klapib.
- Põllu akna kokkuvõte: rühm = aasta + labor; veerud proovide arv, pH, P, K, Ca, Mg, Corg, lubjatarve. Proovi real klikk → proovi aken kõigi näitajatega, labori hinnang tekstina (kui on), proovivõtu kuupäev (`DateInput`, pp.kk.aaaa), „Joonista asukoht“ / „Muuda asukohta“ / „Eemalda asukoht“.
- Värvipiirid (reegel `väärtus ≤ max` → esimene sobiv klass, piiriväärtus kuulub madalamasse):
  S 7/15 · Cu 2/4 · Zn 2/4 · B 0,8/1,6 · Mn 10/25 · Fe 25/50 · Mo 0,3/0,6 · CEC 8/15 meq/100 g · orgaaniline aine 2/3 %. Olemasolevad (pH, P, K, Ca, Mg, Corg, lubjatarve) ei muutu. Ilma värvita: naatrium, liiv/tolm/savi, lõimiseklass.
- Kaardi näitaja valik rühmades: **Põhitoitained** (pH, P, K, Ca, Mg, S), **Mikroelemendid** (Cu, Zn, B, Mn, Fe, Mo), **Mulla omadused** (Corg, orgaaniline aine, CEC, lubjatarve, vanus).
- AI ühendus: kõik uued väljad, `lab`, `orderNo`, `sampleName`, `crop`, `sampledAt`, `location` (`point`/`line`/`none`), Terise tase iga näitaja kohta (`low`/`borderline`/`good`), `labRatings` kui on; kirjelduses hoiatus eri laborite võrreldavuse kohta. Ainult lugemine.
- Release notes: `feature`/`Põllud` „Mullaproove saab laadida ka Yara/Kevili analüüsi CSV-failist, koos väävli, tsingi, CEC, orgaanilise aine ja lõimisega“; `feature`/`Kaart` „Mullaproovi asukoha saab kaardile joonistada punkti või joonena“.
- Väljas: PDF/pildi manused, PDF-ist hinnangute lugemine.

**Projekti reeglid (memory + README):**

- Ingliskeelsed identifikaatorid, eestikeelne UI-tekst ja kommentaarid. Kuupäevad pp.kk.aaaa Tallinna ajas; natiivset `type=date` ei kasutata (`DateInput`).
- UI: ainult `src/components/ui/` komponendid ja Tailwindi skaala (vahed `0.5, 1, 1.5, 2, 2.5, 3, 4, 6, 8`; kirjad `text-2xs|xs|sm|base|lg|xl`; nurgad `rounded-sm|md|lg`); suvalisi väärtusi (`p-[7px]`) ei kasutata. Uus vaatefail, mis kasutab Tailwindi klasse, lisatakse `src/styles/app.css` `@source`-i samas commitis. **Uut CSS-reeglit ei lisata.** Numbrid paremale (`numeric` / `className="num"`), kogused `formatQty`. Korduvad klassistringid (≥ 2 kohta) → kohalik konstant.
- Serveri failid impordivad `src/`-i mooduleid **`.ts` laiendiga** (nt `'../services/soilMetrics.ts'`); seepärast ei tohi `soilMetrics.ts` ega `soilSampleFields.ts` importida midagi ilma laiendita.
- Implementeerija ei kutsu alamagente.

**Keskkond ja käsud:**

- Kood on serveris. Kõik käsud kujul `ssh -o BatchMode=yes debian@uvn-243-120.tll07.zonevs.eu 'cd /home/debian/teris && <käsk>'` (allpool `SSH '<käsk>'`). Kohalik `/Users/andresj/Progemine/teris` on sshfs-mount: Read/Edit/Write töötavad; **git, grep -r, tsc, vitest, release, build, npx ainult serveris**. Ülakomadega käsk → skriptifail `.superpowers/tmp/` alla ja `bash`. Pikk käsk (`npm run release`) → `run_in_background`.
- tsc: `SSH 'NODE_OPTIONS=--max-old-space-size=4096 npx tsc --noEmit -p tsconfig.app.json'`. Üks test: `SSH 'npx vitest run <fail>'`.
- Pärast IGAT ülesannet: commit masteril (failid nime järgi, mitte `-A`; viimane rida `Co-Authored-By: Claude <Mudel> 5.5 <noreply@anthropic.com>`) + `SSH 'NODE_OPTIONS=--max-old-space-size=4096 npm run release'` + `SSH 'systemctl is-active teris'` (oodatud `active`).
- **Skeemimuudatus (T1):** enne `prisma db push` varukoopia `pg_dump` `PLATFORM_DATABASE_URL`-iga. T1 muudatus on lisav (uued null-lubavad veerud, `lat`/`lng` muutuvad null-lubavaks) — `--accept-data-loss` ei kasutata; kui Prisma hoiatab andmekao eest, peatu ja teata. **T7 (veergude `lat`/`lng` kustutamine) ainult kasutaja „jah“ järel.**
- Pildid: `scripts/shot.mts` (hele + tume), väljund `.superpowers/tmp/shots/`. **Live-andmeid ei muudeta**: pildid ainult avamise/hõljumise seisudest; „Salvesta“, „Valmis“, „Eemalda asukoht“ ei vajutata.

---

## File Structure

| Fail | Tegu |
|---|---|
| `prisma/schema.prisma` | `SoilSample` uued veerud, `geometry`, `lat`/`lng` null-lubavaks (T1), kustutamine (T7) |
| `scripts/soil-samples/01-geometry-backfill.sql` (uus) | `lat`/`lng` → `geometry` |
| `src/services/soilSampleFields.ts` (uus) | `SoilGeometry`, `SoilLab`, `SOIL_NUMERIC_FIELDS`, `isSoilGeometry`, `toSoilGeometry`, `geometryLatLngs`, `isoDateOrNull` — sõltuvusteta |
| `src/services/soilSampleGeometry.ts` (uus) | turf: `sampleBelongsToField`, `geometryLeavesField`, `geometryBounds` |
| `src/services/soilMetrics.ts` (uus) | näitajate config, piirid, `getSoilMetricLevel`, `SOIL_METRIC_GROUPS` — sõltuvusteta |
| `src/types/soilSample.ts` | `SoilSample` tüüp uute väljadega; värvid; re-eksport `soilMetrics`-ist |
| `src/server/soilSamples.ts` (uus) | `soilSampleDto`, `buildSoilSampleUpsert`, `parseSoilSamplePatch` |
| `src/server/apiHandler.ts` | GET/import kasutavad `soilSamples.ts`-i; uus `PATCH /api/soil-samples/:id` |
| `src/services/soilSampleParser.ts` | PMK: `geometry`, `lab` |
| `src/services/soilSampleCsvParser.ts` (uus) | `parseCsvRows`, `isYaraCsvHeader`, `parseYaraSoilCsv` |
| `src/components/SoilSampleUploadModal.tsx` | ZIP + CSV, põllu seos eelvaates |
| `src/components/SoilSamplesSection.tsx` | kuuluvus, aasta + labor rühmad, proovi avamine |
| `src/components/SoilSampleDialog.tsx` (uus) | proovi aken |
| `src/components/FieldEditDialog.tsx`, `FieldsTableView.tsx` | props läbi: uuendus, joonistamise algus, avatav proov |
| `src/components/MapView.tsx` | jooned, joonistamise kiht ja riba, klikk |
| `src/components/LayerControl.tsx` | näitajad rühmades |
| `src/services/geometryEngine.ts` | „mahuta kõik“ `geometry` järgi |
| `src/App.tsx` | import → värske laadimine; `soilDraw` olek |
| `src/services/api.ts` | `updateSoilSample` |
| `src/server/mcp/soilSampleRow.ts` (uus), `tools/registers.ts`, `tools/fields.ts`, `instructions.ts` | AI ühendus |

---

### Task 1: Andmemudel, asukoha väli ja server

**Files:**
- Create: `src/services/soilSampleFields.ts`, `src/services/soilSampleFields.test.ts`, `src/server/soilSamples.ts`, `src/server/soilSamples.test.ts`, `scripts/soil-samples/01-geometry-backfill.sql`
- Modify: `prisma/schema.prisma:740-768`, `src/types/soilSample.ts:5-22`, `src/server/apiHandler.ts:1736-1790`, `src/services/soilSampleParser.ts:34-51`, `src/components/MapView.tsx:804-860` (ainult `lat`/`lng` → `geometry` kompileerumiseks), `src/components/SoilSamplesSection.tsx:34-40`, `src/services/geometryEngine.ts:147,213-217`, `src/services/geometryEngine.test.ts:11,19`, `src/App.tsx:1683-1700`, `scripts/generate-erd.mts:139`

**Interfaces:**
- Produces (`src/services/soilSampleFields.ts`):
  ```ts
  export type SoilLab = 'PMK' | 'YARA';
  export type SoilGeometry =
    | { type: 'Point'; coordinates: [number, number] }          // [lng, lat]
    | { type: 'LineString'; coordinates: [number, number][] };
  export const SOIL_NUMERIC_FIELDS: readonly SoilNumericField[];
  export type SoilNumericField = 'ph' | 'phosphorus' | 'potassium' | 'calcium' | 'magnesium' | 'copper' | 'manganese' | 'boron'
    | 'organicCarbon' | 'limeRequirement' | 'sulphur' | 'iron' | 'molybdenum' | 'sodium' | 'zinc' | 'cec' | 'organicMatter'
    | 'sand' | 'silt' | 'clay';
  export function isSoilGeometry(v: unknown): v is SoilGeometry;
  export function toSoilGeometry(latLngs: [number, number][]): SoilGeometry | null; // sisend Leafleti [lat, lng]
  export function geometryLatLngs(g: SoilGeometry | null | undefined): [number, number][]; // väljund [lat, lng]
  export function isoDateOrNull(v: unknown): string | null; // 'YYYY-MM-DD' või null
  ```
- Produces (`src/types/soilSample.ts`): `SoilSample` (vt samm 5), `SoilLabRating`.
- Produces (`src/server/soilSamples.ts`): `soilSampleDto(row)`, `buildSoilSampleUpsert(input)`, `parseSoilSamplePatch(body)`.

- [ ] **Step 1: Kirjuta `soilSampleFields` test**

`src/services/soilSampleFields.test.ts`:
```ts
import { describe, expect, it } from 'vitest';
import { geometryLatLngs, isoDateOrNull, isSoilGeometry, toSoilGeometry } from './soilSampleFields';

describe('mullaproovi asukoht', () => {
  it('toSoilGeometry: 0 → null, 1 → Point, ≥2 → LineString; [lat,lng] → [lng,lat]', () => {
    expect(toSoilGeometry([])).toBeNull();
    expect(toSoilGeometry([[58.1, 25.9]])).toEqual({ type: 'Point', coordinates: [25.9, 58.1] });
    expect(toSoilGeometry([[58.1, 25.9], [58.2, 26.0]])).toEqual({ type: 'LineString', coordinates: [[25.9, 58.1], [26.0, 58.2]] });
  });
  it('geometryLatLngs pöörab tagasi [lat,lng]-ks; null → []', () => {
    expect(geometryLatLngs({ type: 'Point', coordinates: [25.9, 58.1] })).toEqual([[58.1, 25.9]]);
    expect(geometryLatLngs({ type: 'LineString', coordinates: [[25.9, 58.1], [26, 58.2]] })).toEqual([[58.1, 25.9], [58.2, 26]]);
    expect(geometryLatLngs(null)).toEqual([]);
  });
  it('isSoilGeometry lükkab tagasi vigase kuju', () => {
    expect(isSoilGeometry({ type: 'Point', coordinates: [25.9, 58.1] })).toBe(true);
    expect(isSoilGeometry({ type: 'LineString', coordinates: [[25.9, 58.1], [26, 58.2]] })).toBe(true);
    expect(isSoilGeometry({ type: 'LineString', coordinates: [[25.9, 58.1]] })).toBe(false);
    expect(isSoilGeometry({ type: 'Point', coordinates: [200, 58] })).toBe(false);
    expect(isSoilGeometry({ type: 'Polygon', coordinates: [] })).toBe(false);
    expect(isSoilGeometry(null)).toBe(false);
  });
  it('isoDateOrNull', () => {
    expect(isoDateOrNull('2025-10-30')).toBe('2025-10-30');
    expect(isoDateOrNull('2025-10-30T00:00:00.000Z')).toBe('2025-10-30');
    expect(isoDateOrNull('30.10.2025')).toBeNull();
    expect(isoDateOrNull('')).toBeNull();
    expect(isoDateOrNull(null)).toBeNull();
  });
});
```

- [ ] **Step 2: Käivita — peab kukkuma** (`SSH 'npx vitest run src/services/soilSampleFields.test.ts'`, oodatud: moodulit pole).

- [ ] **Step 3: Kirjuta `src/services/soilSampleFields.ts`**

```ts
// src/services/soilSampleFields.ts — mullaproovi väljad ja asukoha (GeoJSON) abifunktsioonid.
// Sõltuvusteta: kasutavad nii brauser kui server (server impordib .ts laiendiga).

export type SoilLab = 'PMK' | 'YARA';

export type SoilGeometry =
  | { type: 'Point'; coordinates: [number, number] }
  | { type: 'LineString'; coordinates: [number, number][] };

export type SoilNumericField =
  | 'ph' | 'phosphorus' | 'potassium' | 'calcium' | 'magnesium' | 'copper' | 'manganese' | 'boron'
  | 'organicCarbon' | 'limeRequirement' | 'sulphur' | 'iron' | 'molybdenum' | 'sodium' | 'zinc' | 'cec'
  | 'organicMatter' | 'sand' | 'silt' | 'clay';

export const SOIL_NUMERIC_FIELDS: readonly SoilNumericField[] = [
  'ph', 'phosphorus', 'potassium', 'calcium', 'magnesium', 'copper', 'manganese', 'boron',
  'organicCarbon', 'limeRequirement', 'sulphur', 'iron', 'molybdenum', 'sodium', 'zinc', 'cec',
  'organicMatter', 'sand', 'silt', 'clay'
];

export const SOIL_LAB_LABEL: Record<SoilLab, string> = { PMK: 'PMK', YARA: 'Yara' };

const isLngLat = (c: unknown): c is [number, number] =>
  Array.isArray(c) && c.length === 2 &&
  typeof c[0] === 'number' && typeof c[1] === 'number' &&
  Math.abs(c[0]) <= 180 && Math.abs(c[1]) <= 90;

export function isSoilGeometry(v: unknown): v is SoilGeometry {
  if (!v || typeof v !== 'object') return false;
  const g = v as { type?: unknown; coordinates?: unknown };
  if (g.type === 'Point') return isLngLat(g.coordinates);
  if (g.type === 'LineString') return Array.isArray(g.coordinates) && g.coordinates.length >= 2 && g.coordinates.every(isLngLat);
  return false;
}

/** Leafleti [lat, lng] punktid → GeoJSON; 1 punkt = Point, ≥ 2 = LineString. */
export function toSoilGeometry(latLngs: [number, number][]): SoilGeometry | null {
  if (latLngs.length === 0) return null;
  const coords = latLngs.map(([lat, lng]) => [lng, lat] as [number, number]);
  return coords.length === 1 ? { type: 'Point', coordinates: coords[0] } : { type: 'LineString', coordinates: coords };
}

/** GeoJSON → Leafleti [lat, lng] punktid. */
export function geometryLatLngs(g: SoilGeometry | null | undefined): [number, number][] {
  if (!g) return [];
  const coords = g.type === 'Point' ? [g.coordinates] : g.coordinates;
  return coords.map(([lng, lat]) => [lat, lng] as [number, number]);
}

export function isoDateOrNull(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const m = /^(\d{4}-\d{2}-\d{2})(T.*)?$/.exec(v.trim());
  return m ? m[1] : null;
}
```

- [ ] **Step 4: Käivita — peab läbima.**

- [ ] **Step 5: Prisma skeem**

`prisma/schema.prisma` mudelis `SoilSample` asenda `lat Float` / `lng Float` ja lisa väljad (järjekord nagu allpool, kommentaarid eesti keeles):
```prisma
  lab             String    @default("PMK") // Labor: PMK | YARA
  orderNo         String? // Labori tellimuse number (Yara ORDER_NO)
  sampleName      String? // Proovi nimi laboris ("Proov 1")
  cropName        String? // Kultuur, mille kohta labor hinnangu andis
  sampledAt       DateTime? @db.Date // Proovivõtu kuupäev (Yara CSV-s puudub, sisestatakse käsitsi)
  geometry        Json? // Asukoht GeoJSON Point | LineString ([lng, lat]); null = joonistamata
  lat             Float? // AEGUNUD: asendatud geometry-ga, kustutatakse (vt plaan T7)
  lng             Float? // AEGUNUD
```
ja pärast `limeRequirement`-i:
```prisma
  sulphur         Float? // Väävel (S) mg/kg
  iron            Float? // Raud (Fe) mg/kg
  molybdenum      Float? // Molübdeen (Mo) mg/kg
  sodium          Float? // Naatrium (Na) mg/kg
  zinc            Float? // Tsink (Zn) mg/kg
  cec             Float? // Katioonide neelamisvõime meq/100 g
  organicMatter   Float? // Orgaaniline aine % (LOI)
  sand            Float? // Liiv %
  silt            Float? // Tolm %
  clay            Float? // Savi %
  textureClass    String? // Labori lõimiseklass (Yara CSV: SALO, SASILO …)
  labRatings      Json? // { [näitaja]: { reference: number | null, rating: string } } — labori kultuurikohane hinnang
```

- [ ] **Step 6: Andmete tõstmise SQL**

`scripts/soil-samples/01-geometry-backfill.sql`:
```sql
-- Mullaproovide punktid lat/lng → geometry (GeoJSON Point [lng, lat]). Kordkäivitatav.
UPDATE soil_samples
SET geometry = jsonb_build_object('type', 'Point', 'coordinates', jsonb_build_array(lng, lat))
WHERE geometry IS NULL AND lat IS NOT NULL AND lng IS NOT NULL;
```

- [ ] **Step 7: Varukoopia, skeem, tõstmine, kontroll**

```bash
SSH 'set -a && . ./.env && set +a && mkdir -p ~/backups && pg_dump -Fc -d "${PLATFORM_DATABASE_URL%%\?*}" -f ~/backups/teris-$(date +%F-%H%M)-mullaproovid.dump && chmod 600 ~/backups/*.dump && ls -l ~/backups | tail -2'
SSH 'set -a && . ./.env && set +a && npx prisma db push && npx prisma generate && psql "${MIGRATE_DATABASE_URL%%\?*}" -v ON_ERROR_STOP=1 -f scripts/soil-samples/01-geometry-backfill.sql && psql "${MIGRATE_DATABASE_URL%%\?*}" -v ON_ERROR_STOP=1 -f scripts/tenancy/02-rls.sql && psql "${MIGRATE_DATABASE_URL%%\?*}" -v ON_ERROR_STOP=1 -f scripts/tenancy/04-privileges.sql'
```
Kontroll (skriptifailina, kuna ülakomad): `select count(*) filter (where geometry is null), count(*), count(*) filter (where lab = 'PMK') from soil_samples;` `PLATFORM_DATABASE_URL`-iga. Oodatud: `0 | 333 | 333`. Kui UPDATE teatas `UPDATE 0` ja geometry null-ide arv > 0, peatu ja teata (RLS).

- [ ] **Step 8: `SoilSample` tüüp**

`src/types/soilSample.ts` read 5–22 asenda:
```ts
import type { SoilGeometry, SoilLab } from '../services/soilSampleFields';
export type { SoilGeometry, SoilLab };

export interface SoilLabRating {
  reference: number | null; // labori võrdlusväärtus
  rating: string;           // labori hinnang (nt "Väga madal")
}

export interface SoilSample {
  id: number;
  sampleNumber: string;
  fieldCode: string;
  year: number;
  lab: SoilLab;
  orderNo?: string | null;
  sampleName?: string | null;
  cropName?: string | null;
  sampledAt?: string | null; // 'YYYY-MM-DD'
  geometry: SoilGeometry | null;
  ph?: number | null;
  phosphorus?: number | null;
  potassium?: number | null;
  calcium?: number | null;
  magnesium?: number | null;
  copper?: number | null;
  manganese?: number | null;
  boron?: number | null;
  organicCarbon?: number | null;
  limeRequirement?: number | null;
  sulphur?: number | null;
  iron?: number | null;
  molybdenum?: number | null;
  sodium?: number | null;
  zinc?: number | null;
  cec?: number | null;
  organicMatter?: number | null;
  sand?: number | null;
  silt?: number | null;
  clay?: number | null;
  textureClass?: string | null;
  labRatings?: Record<string, SoilLabRating> | null;
}
```

- [ ] **Step 9: Serveri test**

`src/server/soilSamples.test.ts`:
```ts
import { describe, expect, it } from 'vitest';
import { Prisma } from '@prisma/client';
import { buildSoilSampleUpsert, parseSoilSamplePatch, soilSampleDto } from './soilSamples';

const yara = {
  sampleNumber: 'KEV1-371/01', fieldCode: '61044404832', year: 2025, lab: 'YARA', orderNo: 'KEV1-371/01',
  sampleName: 'Proov 1', cropName: 'TALINISU', geometry: null, sampledAt: null, ph: 6.1, sulphur: 5, textureClass: 'SASILO'
};

describe('mullaproovi import', () => {
  it('Yara: asukohata ja kuupäevata uuendus ei kirjuta geometry-t ega sampledAt-i üle', () => {
    const { update, create } = buildSoilSampleUpsert(yara);
    expect('geometry' in update).toBe(false);
    expect('sampledAt' in update).toBe(false);
    expect(update.sulphur).toBe(5);
    expect(update.lab).toBe('YARA');
    expect(create.geometry).toBe(Prisma.DbNull);
    expect(create.sampledAt).toBeNull();
    expect(create.sampleNumber).toBe('KEV1-371/01');
    expect('labRatings' in update).toBe(false);
  });
  it('PMK: punkt kirjutatakse üle; tundmatu labor → PMK', () => {
    const { update } = buildSoilSampleUpsert({ ...yara, lab: 'XX', geometry: { type: 'Point', coordinates: [25.9, 58.1] } });
    expect(update.geometry).toEqual({ type: 'Point', coordinates: [25.9, 58.1] });
    expect(update.lab).toBe('PMK');
  });
  it('puuduv proovinumber või põllu number → viga', () => {
    expect(() => buildSoilSampleUpsert({ ...yara, sampleNumber: '' })).toThrow('proovinumber');
    expect(() => buildSoilSampleUpsert({ ...yara, fieldCode: undefined })).toThrow('põllu number');
  });
});

describe('mullaproovi muutmine', () => {
  it('geometry null eemaldab, vigane lükatakse tagasi', () => {
    expect(parseSoilSamplePatch({ geometry: null })).toEqual({ data: { geometry: Prisma.DbNull } });
    expect(parseSoilSamplePatch({ geometry: { type: 'Polygon' } })).toEqual({ error: 'Vigane asukoht' });
  });
  it('sampledAt ISO kuupäev või null; muu → viga; tühi keha → viga', () => {
    expect(parseSoilSamplePatch({ sampledAt: '2025-10-30' })).toEqual({ data: { sampledAt: new Date('2025-10-30T00:00:00Z') } });
    expect(parseSoilSamplePatch({ sampledAt: null })).toEqual({ data: { sampledAt: null } });
    expect(parseSoilSamplePatch({ sampledAt: '30.10.2025' })).toEqual({ error: 'Vigane kuupäev' });
    expect(parseSoilSamplePatch({})).toEqual({ error: 'Muudetavaid välju pole' });
  });
});

describe('soilSampleDto', () => {
  it('kuupäev YYYY-MM-DD, lat/lng ja tenantId välja', () => {
    const dto = soilSampleDto({ id: 1, tenantId: 't', lat: 58, lng: 25, sampledAt: new Date('2025-10-30T00:00:00Z'), geometry: null } as any);
    expect(dto.sampledAt).toBe('2025-10-30');
    expect('lat' in dto).toBe(false);
    expect('tenantId' in dto).toBe(false);
  });
});
```

- [ ] **Step 10: Käivita — peab kukkuma.**

- [ ] **Step 11: `src/server/soilSamples.ts`**

```ts
// src/server/soilSamples.ts — mullaproovide impordi ja muutmise andmeloogika (API kasutab).
import { Prisma, type SoilSample as SoilSampleRow } from '@prisma/client';
import { SOIL_NUMERIC_FIELDS, isSoilGeometry, isoDateOrNull, type SoilLab } from '../services/soilSampleFields.ts';

const numOrNull = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) ? v : null;
const strOrNull = (v: unknown): string | null =>
  typeof v === 'string' && v.trim() !== '' ? v.trim() : null;
const toDbDate = (iso: string) => new Date(`${iso}T00:00:00Z`);

/** API vastus: kuupäev 'YYYY-MM-DD', ilma tenantId ja aegunud lat/lng-ita. */
export function soilSampleDto(row: SoilSampleRow) {
  const { tenantId: _t, lat: _lat, lng: _lng, sampledAt, ...rest } = row;
  return { ...rest, sampledAt: sampledAt ? sampledAt.toISOString().slice(0, 10) : null };
}

/** Impordi rida → Prisma upsert'i update/create. Null asukoht/kuupäev ei kirjuta olemasolevat üle; labRatings jääb puutumata. */
export function buildSoilSampleUpsert(s: Record<string, unknown>) {
  const sampleNumber = strOrNull(s.sampleNumber);
  const fieldCode = strOrNull(s.fieldCode);
  const year = Number(s.year);
  if (!sampleNumber) throw new Error('Mullaproovil puudub proovinumber');
  if (!fieldCode) throw new Error(`Proovil ${sampleNumber} puudub põllu number`);
  if (!Number.isInteger(year)) throw new Error(`Proovil ${sampleNumber} puudub aasta`);

  const lab: SoilLab = s.lab === 'YARA' ? 'YARA' : 'PMK';
  const values = Object.fromEntries(SOIL_NUMERIC_FIELDS.map((k) => [k, numOrNull(s[k])]));
  const common = {
    fieldCode, year, lab,
    orderNo: strOrNull(s.orderNo), sampleName: strOrNull(s.sampleName), cropName: strOrNull(s.cropName),
    textureClass: strOrNull(s.textureClass),
    ...values
  };
  const geometry = isSoilGeometry(s.geometry) ? (s.geometry as Prisma.InputJsonValue) : null;
  const sampledAt = isoDateOrNull(s.sampledAt);
  return {
    update: { ...common, ...(geometry ? { geometry } : {}), ...(sampledAt ? { sampledAt: toDbDate(sampledAt) } : {}) },
    create: { sampleNumber, ...common, geometry: geometry ?? Prisma.DbNull, sampledAt: sampledAt ? toDbDate(sampledAt) : null }
  };
}

/** PATCH keha: geometry (GeoJSON | null) ja/või sampledAt ('YYYY-MM-DD' | null). */
export function parseSoilSamplePatch(body: Record<string, unknown>):
  { data: Prisma.SoilSampleUpdateInput } | { error: string } {
  const data: Prisma.SoilSampleUpdateInput = {};
  if ('geometry' in body) {
    if (body.geometry === null) data.geometry = Prisma.DbNull;
    else if (isSoilGeometry(body.geometry)) data.geometry = body.geometry as Prisma.InputJsonValue;
    else return { error: 'Vigane asukoht' };
  }
  if ('sampledAt' in body) {
    if (body.sampledAt === null) data.sampledAt = null;
    else {
      const iso = isoDateOrNull(body.sampledAt);
      if (!iso || iso !== body.sampledAt) return { error: 'Vigane kuupäev' };
      data.sampledAt = toDbDate(iso);
    }
  }
  if (Object.keys(data).length === 0) return { error: 'Muudetavaid välju pole' };
  return { data };
}
```
Märkus: kui `isoDateOrNull('2025-10-30T…')` annab kuupäeva, PATCH nõuab täpselt `YYYY-MM-DD` (`iso !== body.sampledAt` kontroll).

- [ ] **Step 12: Käivita test — peab läbima.**

- [ ] **Step 13: `apiHandler.ts`**

Impordi `import { buildSoilSampleUpsert, parseSoilSamplePatch, soilSampleDto } from './soilSamples.ts';` ja asenda plokk „8. Soil Samples“ (read ~1736–1790):
```ts
    // 8. Soil Samples (mullaproovid)
    if (pathname === '/api/soil-samples' && method === 'GET') {
      const rows = await prisma.soilSample.findMany({ orderBy: { year: 'desc' } });
      return json(res, rows.map(soilSampleDto));
    }

    if (pathname === '/api/soil-samples/import' && method === 'POST') {
      if (!isAdmin(req)) return json(res, { error: IMPORT_FORBIDDEN }, 403);
      const body = await parseBody(req);
      const list: Record<string, unknown>[] = Array.isArray(body) ? body : [body];
      let upserts;
      try {
        upserts = list.map((s) => ({ s, ...buildSoilSampleUpsert(s) }));
      } catch (e) {
        return json(res, { error: (e as Error).message }, 400);
      }
      await ensureSeasons(list.map((x) => x?.year));
      for (const { create, update } of upserts) {
        await prisma.soilSample.upsert({
          where: { tenantId_sampleNumber: { tenantId: requireTenantId(), sampleNumber: create.sampleNumber } },
          update, create
        });
      }
      return json(res, { success: true, count: upserts.length });
    }

    if (pathname.startsWith('/api/soil-samples/') && method === 'PATCH') {
      const id = Number(pathname.slice('/api/soil-samples/'.length));
      if (!Number.isInteger(id)) return json(res, { error: 'Vigane proovi id' }, 400);
      const parsed = parseSoilSamplePatch(await parseBody(req));
      if ('error' in parsed) return json(res, { error: parsed.error }, 400);
      const exists = await prisma.soilSample.findUnique({ where: { id }, select: { id: true } });
      if (!exists) return json(res, { error: 'Mullaproovi ei leitud' }, 404);
      const row = await prisma.soilSample.update({ where: { id }, data: parsed.data });
      return json(res, soilSampleDto(row));
    }
```
(Õigused: nagu põllu muutmisel — sisseloginud kasutaja; aegunud litsentsi kirjutamiskeeld kehtib üldiselt.)

- [ ] **Step 14: PMK parser**

`src/services/soilSampleParser.ts` `samples.push({...})`: eemalda `lat, lng`, lisa:
```ts
        lab: 'PMK',
        geometry: { type: 'Point', coordinates: [lng, lat] },
```

- [ ] **Step 15: Tarbijad kompileeruma (käitumine sama)**

- `src/components/SoilSamplesSection.tsx` `isInside` asenda:
  ```ts
  const isInside = (s: SoilSample, geometry: Polygon | MultiPolygon) =>
    geometryLatLngs(s.geometry).some(([lat, lng]) => {
      try { return turf.booleanPointInPolygon(turf.point([lng, lat]), geometry); } catch { return false; }
    });
  ```
  (import `geometryLatLngs` failist `../services/soilSampleFields`). T4 asendab selle.
- `src/components/MapView.tsx` 6b: `latestSoilSamples.forEach` algusesse `if (sample.geometry?.type !== 'Point') return;` ja `L.circleMarker([sample.lat, sample.lng]` → `L.circleMarker([sample.geometry.coordinates[1], sample.geometry.coordinates[0]]`. (T5 lisab jooned.)
- `src/services/geometryEngine.ts`: `soilSamples?: { lat: number; lng: number }[];` → `soilSamples?: { geometry: SoilGeometry | null }[];` ja plokk 3c:
  ```ts
  if (params.visibility.soilSamples && params.soilSamples) {
    params.soilSamples.forEach((s) => { for (const p of geometryLatLngs(s.geometry)) points.push(p); });
  }
  ```
  (impordi `geometryLatLngs`, `type SoilGeometry` failist `./soilSampleFields`). `geometryEngine.test.ts` read 11 ja 19: `{ lat: 59, lng: 24 }` → `{ geometry: { type: 'Point', coordinates: [24, 59] } }`, `{ lat: 58.0, lng: 25.0 }` → `{ geometry: { type: 'Point', coordinates: [25, 58] } }`.
- `src/App.tsx` `handleSoilSamplesImported`: pärast edukat `api.importSoilSamples(samples)` laadi värske loend serverist (server säilitas joonistatud asukohad ja kuupäevad):
  ```ts
    const fresh = await api.getSoilSamples().catch(() => null);
    if (fresh) setSoilSamples(fresh);
  ```
  ja eemalda kohalik `setSoilSamples((prev) => …)` ühendamine.
- `scripts/generate-erd.mts:139`: `'Mullaproov (labor, näitajad, lõimis; asukoht punkt/joon)'`.

- [ ] **Step 16: Kontroll**

`SSH 'NODE_OPTIONS=--max-old-space-size=4096 npx tsc --noEmit -p tsconfig.app.json'`, `SSH 'npx vitest run'`, `SSH 'npx oxlint'`. Kõik rohelised. Seejärel `SSH 'grep -rn --include=*.ts --include=*.tsx -e "\.lat\b" -e "\.lng\b" src | grep -i soil'` — oodatud tühi.

- [ ] **Step 17: Commit + release**

```bash
SSH 'git add prisma/schema.prisma scripts/soil-samples/01-geometry-backfill.sql src/services/soilSampleFields.ts src/services/soilSampleFields.test.ts src/server/soilSamples.ts src/server/soilSamples.test.ts src/server/apiHandler.ts src/types/soilSample.ts src/services/soilSampleParser.ts src/components/SoilSamplesSection.tsx src/components/MapView.tsx src/services/geometryEngine.ts src/services/geometryEngine.test.ts src/App.tsx scripts/generate-erd.mts && git commit -m "feat(soil-samples): asukoht GeoJSON-iks, uued näitajad ja proovi muutmise API

Co-Authored-By: Claude <Mudel> 5.5 <noreply@anthropic.com>"'
```
Release + `systemctl is-active teris`. Release notes rida pole (kasutajale nähtavat muudatust veel pole).

---

### Task 2: Näitajate piirid ja rühmad, kaardi näitaja valik

**Files:**
- Create: `src/services/soilMetrics.ts`, `src/services/soilMetrics.test.ts`
- Modify: `src/types/soilSample.ts:24-168`, `src/types/soilSample.test.ts`, `src/components/LayerControl.tsx:225-237`

**Interfaces:**
- Produces (`src/services/soilMetrics.ts`):
  ```ts
  export type SoilLevel = 'bad' | 'warn' | 'good';
  export type SoilSampleMetricKey = 'ph' | 'phosphorus' | 'potassium' | 'calcium' | 'magnesium' | 'sulphur'
    | 'copper' | 'zinc' | 'boron' | 'manganese' | 'iron' | 'molybdenum'
    | 'organicCarbon' | 'organicMatter' | 'cec' | 'limeRequirement' | 'age';
  export const SOIL_METRIC_CONFIG: Record<SoilSampleMetricKey, { label: string; short: string; unit: string; thresholds?: { max: number; level: SoilLevel }[] }>;
  export const SOIL_METRIC_GROUPS: { label: string; keys: SoilSampleMetricKey[] }[];
  export function getSoilMetricLevel(metric: SoilSampleMetricKey, value?: number | null): SoilLevel | 'none';
  ```
- `src/types/soilSample.ts` re-ekspordib need (olemasolevad importijad ei muutu) ja jätab endale `SOIL_LEVEL_COLOR`, `AGE_MAX_YEARS`, `getSoilMetricColor`, `getSoilMetricValue`.

- [ ] **Step 1: Test**

`src/services/soilMetrics.test.ts`:
```ts
import { describe, expect, it } from 'vitest';
import { SOIL_METRIC_CONFIG, SOIL_METRIC_GROUPS, getSoilMetricLevel, type SoilSampleMetricKey } from './soilMetrics';

describe('uute näitajate piirid (≤ max → klass)', () => {
  const cases: [SoilSampleMetricKey, number, string][] = [
    ['sulphur', 5, 'bad'], ['sulphur', 7, 'bad'], ['sulphur', 10, 'warn'], ['sulphur', 16, 'good'],
    ['copper', 1.7, 'bad'], ['copper', 3, 'warn'], ['copper', 4.1, 'good'],
    ['zinc', 1.3, 'bad'], ['zinc', 3, 'warn'], ['zinc', 5, 'good'],
    ['boron', 0.7, 'bad'], ['boron', 0.93, 'warn'], ['boron', 1.7, 'good'],
    ['manganese', 8, 'bad'], ['manganese', 20, 'warn'], ['manganese', 50, 'good'],
    ['iron', 20, 'bad'], ['iron', 40, 'warn'], ['iron', 358, 'good'],
    ['molybdenum', 0.05, 'bad'], ['molybdenum', 0.5, 'warn'], ['molybdenum', 0.7, 'good'],
    ['cec', 7, 'bad'], ['cec', 8.4, 'warn'], ['cec', 16, 'good'],
    ['organicMatter', 1.5, 'bad'], ['organicMatter', 2.3, 'warn'], ['organicMatter', 3.1, 'good']
  ];
  it.each(cases)('%s %d → %s', (k, v, level) => expect(getSoilMetricLevel(k, v)).toBe(level));
  it('olemasolevad piirid ei muutunud', () => {
    expect(getSoilMetricLevel('ph', 6.0)).toBe('warn');
    expect(getSoilMetricLevel('calcium', 1600)).toBe('warn');
    expect(getSoilMetricLevel('limeRequirement', 5)).toBe('bad');
  });
  it('iga näitaja on täpselt ühes rühmas ja rühmi on kolm', () => {
    const all = SOIL_METRIC_GROUPS.flatMap((g) => g.keys);
    expect(SOIL_METRIC_GROUPS.map((g) => g.label)).toEqual(['Põhitoitained', 'Mikroelemendid', 'Mulla omadused']);
    expect(new Set(all).size).toBe(all.length);
    expect([...all].sort()).toEqual((Object.keys(SOIL_METRIC_CONFIG) as SoilSampleMetricKey[]).sort());
  });
});
```

- [ ] **Step 2: Käivita — peab kukkuma.**

- [ ] **Step 3: `src/services/soilMetrics.ts`**

Tõsta `src/types/soilSample.ts`-ist siia `SoilSampleMetricKey`, `SoilMetricThreshold`, `SoilMetricConfig`, `SOIL_METRIC_CONFIG` ja `getSoilMetricLevel` (`SoilLevel` tüüp defineeri siin: `export type SoilLevel = 'bad' | 'warn' | 'good';` — `src/lib/dataColors.ts` `SoilLevel` jääb samaks ja on struktuurilt sama). Lisa igale config-kirjele `short` (lühinimi tabelitesse: `pH`, `P`, `K`, `Ca`, `Mg`, `S`, `Cu`, `Zn`, `B`, `Mn`, `Fe`, `Mo`, `Corg`, `OA`, `CEC`, `Lubi`, `Vanus`). Config järjekord = rühmade järjekord. Uued kirjed:
```ts
const t = (bad: number, warn: number): SoilMetricThreshold[] => [
  { max: bad, level: 'bad' }, { max: warn, level: 'warn' }, { max: Infinity, level: 'good' }
];
  sulphur: { label: 'Väävel (S)', short: 'S', unit: 'mg/kg', thresholds: t(7, 15) },
  copper: { label: 'Vask (Cu)', short: 'Cu', unit: 'mg/kg', thresholds: t(2, 4) },
  zinc: { label: 'Tsink (Zn)', short: 'Zn', unit: 'mg/kg', thresholds: t(2, 4) },
  boron: { label: 'Boor (B)', short: 'B', unit: 'mg/kg', thresholds: t(0.8, 1.6) },
  manganese: { label: 'Mangaan (Mn)', short: 'Mn', unit: 'mg/kg', thresholds: t(10, 25) },
  iron: { label: 'Raud (Fe)', short: 'Fe', unit: 'mg/kg', thresholds: t(25, 50) },
  molybdenum: { label: 'Molübdeen (Mo)', short: 'Mo', unit: 'mg/kg', thresholds: t(0.3, 0.6) },
  organicMatter: { label: 'Orgaaniline aine', short: 'OA', unit: '%', thresholds: t(2, 3) },
  cec: { label: 'Katioonide neelamisvõime (CEC)', short: 'CEC', unit: 'meq/100 g', thresholds: t(8, 15) },
```
ja
```ts
export const SOIL_METRIC_GROUPS: { label: string; keys: SoilSampleMetricKey[] }[] = [
  { label: 'Põhitoitained', keys: ['ph', 'phosphorus', 'potassium', 'calcium', 'magnesium', 'sulphur'] },
  { label: 'Mikroelemendid', keys: ['copper', 'zinc', 'boron', 'manganese', 'iron', 'molybdenum'] },
  { label: 'Mulla omadused', keys: ['organicCarbon', 'organicMatter', 'cec', 'limeRequirement', 'age'] }
];
```
Faili päises kommentaar: „Sõltuvusteta (MCP server impordib .ts laiendiga). Piirid: Terise ühtne skaala; uute näitajate rohelise alampiir = Yara võrdlusväärtus (vt spec 2026-11-28).“

- [ ] **Step 4: `src/types/soilSample.ts`** — eemalda tõstetud osad ja lisa:
```ts
import { SOIL_METRIC_CONFIG, getSoilMetricLevel, type SoilSampleMetricKey } from '../services/soilMetrics';
export { SOIL_METRIC_CONFIG, SOIL_METRIC_GROUPS, getSoilMetricLevel, type SoilSampleMetricKey } from '../services/soilMetrics';
```
`getSoilMetricValue` jääb: `if (metric === 'age') return new Date().getFullYear() - sample.year; return sample[metric];` (kõik metric-võtmed peale `age` on `SoilSample` väljad — tsc kontrollib).

- [ ] **Step 5: LayerControl rühmades**

`src/components/LayerControl.tsx` `RadioGroup` sisu asenda:
```tsx
{SOIL_METRIC_GROUPS.map((g) => (
  <React.Fragment key={g.label}>
    <span className={LAYER_SUBTEXT}>{g.label}</span>
    {g.keys.map((key) => (
      <RadioField key={key} value={key} label={SOIL_METRIC_CONFIG[key].label} labelClassName="gap-1.5" />
    ))}
  </React.Fragment>
))}
```
(import `SOIL_METRIC_GROUPS` failist `../types/soilSample`). `LAYER_SUBTEXT` on failis olemas.

- [ ] **Step 6: Kontroll** — tsc, täis vitest (`soilSample.test.ts` peab endiselt läbima), oxlint, `npm run ui-audit -- --details` (uusi rikkumisi pole).

- [ ] **Step 7: Pilt** — `scripts/shot.mts` kaardivaade, kihipaneel lahti, mullaproovid sees (hele + tume); vaata, et rühmad on loetavad ja paneel ei lähe ekraanist välja. Kui paneel on liiga pikk, teata kontrollerile (ära lisa uut CSS-i).

- [ ] **Step 8: Commit + release.** Sõnum `feat(soil-samples): uute näitajate piirid ja kaardi näitajad rühmades`. Release notes rida veel pole (tuleb T3/T5).

---

### Task 3: Yara CSV parser ja impordiaken

**Files:**
- Create: `src/services/soilSampleCsvParser.ts`, `src/services/soilSampleCsvParser.test.ts`
- Modify: `src/components/SoilSampleUploadModal.tsx`, `src/App.tsx` (modaalile põllunimed), `changelog/unreleased.jsonl` (`npm run note`)

**Interfaces:**
- Consumes: `SoilSample` (T1), `SOIL_NUMERIC_FIELDS` (T1).
- Produces:
  ```ts
  export function parseCsvRows(text: string): string[][];
  export function isYaraCsvHeader(header: string[]): boolean;
  export function parseYaraSoilCsv(text: string): SoilSample[]; // viskab eestikeelse Error-i
  ```
- `SoilSampleUploadModal` uus prop: `fieldNamesByCode: Map<string, string>` (põllu number → „nr nimi“).

- [ ] **Step 1: Test** (`src/services/soilSampleCsvParser.test.ts`; näidis = kasutaja fail 20251216_3138995_1.csv read 1 ja 4)

```ts
import { describe, expect, it } from 'vitest';
import { isYaraCsvHeader, parseCsvRows, parseYaraSoilCsv } from './soilSampleCsvParser';

const HEADER = '"ORDER_NO","DATE_REC","DISTRIBUTOR","DIST_ADDRESS","DIST_ID","CROPNAME_1","FIELDREF","PLOT_NO","FARMER","FARMER_ADDRESS","CUST_ID","DAN","CUST_ORD_NO","pH-KCl","Boron (ppm)","Calcium (ppm)","Copper (ppm)","Iron (ppm)","Potassium (ppm)","K_INDEX","Magnesium (ppm)","MG_INDEX","Manganese (ppm)","Molybdenum (ppm)","Sodium (ppm)","Sulphur (ppm)","Zinc (ppm)","C.E.C. (meq/100g)","Sand (%)","Silt (%)","Clay (%)","Texture Class","Organic Matter (LOI) (%)","Phosphorus (ppm)","Organic Carbon (LOI) (%)"';
const ROW1 = '"KEV1-371/01","27/11/2025","KEVILI PÜ","Poovivõtja - MEELIS VÄRNIK","ES0008","TALINISU","61044404832","Proov 1","Loisu Agro OU","Reti Torva vald, Valgamaa","3205924","","","6.1","1.05","1206","1.8","533","144","","97","","68","0.05","14","5","1.3","8.4","48.51","42.93","8.56","SASILO","2.3","114","1.4"';
const ROW4 = '"KEV1-371/04","27/11/2025","KEVILI PÜ","Poovivõtja - MEELIS VÄRNIK","ES0008","TALINISU","61044404832","Proov 4","Loisu Agro OU","Reti Torva vald, Valgamaa","3205924","","","6.2","1.20","1553","1.7","458","143","","95","","55","0.02","16","5","1.7","11.3","54.67","39.26","6.07","SALO","3.1","164","1.8"';
const CSV = `﻿${HEADER}\r\n${ROW1}\r\n${ROW4}\r\n`;

describe('CSV read', () => {
  it('jutumärgid, koma väljas, kahekordne jutumärk, tühjad read', () => {
    expect(parseCsvRows('"a","b, c","d ""e"""\n\n1,2,3\n')).toEqual([['a', 'b, c', 'd "e"'], ['1', '2', '3']]);
  });
});

describe('Yara CSV', () => {
  it('tunneb päise ära', () => {
    expect(isYaraCsvHeader(parseCsvRows(HEADER)[0])).toBe(true);
    expect(isYaraCsvHeader(['proovnr', 'xy_id'])).toBe(false);
  });
  it('loeb kasutaja näidisfaili', () => {
    const [s1, s4] = parseYaraSoilCsv(CSV);
    expect(s1).toMatchObject({
      sampleNumber: 'KEV1-371/01', orderNo: 'KEV1-371/01', sampleName: 'Proov 1', fieldCode: '61044404832',
      year: 2025, lab: 'YARA', cropName: 'TALINISU', geometry: null, sampledAt: null,
      ph: 6.1, boron: 1.05, calcium: 1206, copper: 1.8, iron: 533, potassium: 144, magnesium: 97, manganese: 68,
      molybdenum: 0.05, sodium: 14, sulphur: 5, zinc: 1.3, cec: 8.4, sand: 48.51, silt: 42.93, clay: 8.56,
      textureClass: 'SASILO', organicMatter: 2.3, phosphorus: 114, organicCarbon: 1.4, limeRequirement: null
    });
    expect(s4.sampleName).toBe('Proov 4');
    expect(s4.phosphorus).toBe(164);
  });
  it('vigane päis ja tühi fail annavad selge vea', () => {
    expect(() => parseYaraSoilCsv('a,b\n1,2')).toThrow('Yara');
    expect(() => parseYaraSoilCsv(HEADER)).toThrow('ühtegi proovi');
  });
});
```

- [ ] **Step 2: Käivita — peab kukkuma.**

- [ ] **Step 3: `src/services/soilSampleCsvParser.ts`**

```ts
// src/services/soilSampleCsvParser.ts — Yara Megalab (Kevili PÜ) mullaanalüüsi CSV → SoilSample[].
// Asukohta ja labori hinnanguid CSV-s pole; proovivõtu kuupäev on ainult PDF-is.
import type { SoilSample } from '../types/soilSample';
import type { SoilNumericField } from './soilSampleFields';

/** Lihtne RFC 4180 lugeja: jutumärgid, "" paoks, koma ja reavahetus jutumärkides, BOM, tühjad read välja. */
export function parseCsvRows(text: string): string[][] {
  const src = text.replace(/^﻿/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.some((c) => c !== '')) rows.push(row);
      row = [];
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((c) => c !== '')) rows.push(row);
  return rows;
}

const REQUIRED = ['ORDER_NO', 'DATE_REC', 'FIELDREF', 'PLOT_NO'] as const;

const NUMERIC_COLUMNS: Record<string, SoilNumericField> = {
  'pH-KCl': 'ph',
  'Phosphorus (ppm)': 'phosphorus',
  'Potassium (ppm)': 'potassium',
  'Calcium (ppm)': 'calcium',
  'Magnesium (ppm)': 'magnesium',
  'Copper (ppm)': 'copper',
  'Manganese (ppm)': 'manganese',
  'Boron (ppm)': 'boron',
  'Iron (ppm)': 'iron',
  'Molybdenum (ppm)': 'molybdenum',
  'Sodium (ppm)': 'sodium',
  'Sulphur (ppm)': 'sulphur',
  'Zinc (ppm)': 'zinc',
  'C.E.C. (meq/100g)': 'cec',
  'Organic Matter (LOI) (%)': 'organicMatter',
  'Organic Carbon (LOI) (%)': 'organicCarbon',
  'Sand (%)': 'sand',
  'Silt (%)': 'silt',
  'Clay (%)': 'clay'
};

export function isYaraCsvHeader(header: string[]): boolean {
  const set = new Set(header.map((h) => h.trim()));
  return REQUIRED.every((h) => set.has(h));
}

const num = (raw: string | undefined): number | null => {
  const t = (raw ?? '').trim().replace(',', '.');
  if (t === '') return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
};

const yearOf = (dateRec: string): number | null => {
  const m = /^\d{1,2}\/\d{1,2}\/(\d{4})$/.exec(dateRec.trim());
  return m ? Number(m[1]) : null;
};

export function parseYaraSoilCsv(text: string): SoilSample[] {
  const rows = parseCsvRows(text);
  const header = (rows[0] ?? []).map((h) => h.trim());
  if (!isYaraCsvHeader(header)) {
    throw new Error('See ei ole Yara/Kevili mullaanalüüsi CSV (puuduvad veerud ORDER_NO, DATE_REC, FIELDREF, PLOT_NO).');
  }
  const col = (r: string[], name: string) => r[header.indexOf(name)]?.trim() ?? '';
  const samples: SoilSample[] = [];
  for (const r of rows.slice(1)) {
    const orderNo = col(r, 'ORDER_NO');
    const fieldCode = col(r, 'FIELDREF');
    const year = yearOf(col(r, 'DATE_REC'));
    if (!orderNo || !fieldCode || year === null) {
      throw new Error(`Rida „${orderNo || '?'}“: puudub tellimuse number, põllu number või kuupäev (DATE_REC pp/kk/aaaa).`);
    }
    const s: SoilSample = {
      id: 0, sampleNumber: orderNo, orderNo, fieldCode, year, lab: 'YARA',
      sampleName: col(r, 'PLOT_NO') || null,
      cropName: col(r, 'CROPNAME_1') || null,
      textureClass: col(r, 'Texture Class') || null,
      sampledAt: null, geometry: null, limeRequirement: null
    };
    for (const [column, field] of Object.entries(NUMERIC_COLUMNS)) s[field] = header.includes(column) ? num(col(r, column)) : null;
    samples.push(s);
  }
  if (samples.length === 0) throw new Error('CSV-failist ei leitud ühtegi proovi.');
  return samples;
}
```

- [ ] **Step 4: Käivita — peab läbima.**

- [ ] **Step 5: Impordiaken**

`src/components/SoilSampleUploadModal.tsx`:
- Prop `fieldNamesByCode: Map<string, string>`.
- `handleFileProcess`: 
  ```ts
  const name = file.name.toLowerCase();
  let samples: SoilSample[];
  if (name.endsWith('.zip')) samples = await parseSoilSampleShapefileZip(await file.arrayBuffer());
  else if (name.endsWith('.csv')) samples = parseYaraSoilCsv(await file.text());
  else throw new Error('Vali PMK proovipunktide .ZIP või Yara/Kevili analüüsi .CSV fail.');
  if (samples.length === 0) throw new Error('Failist ei leitud mullaproove.');
  ```
- `accept=".zip,.csv"`. Pealkiri „Impordi mullaproovid“, kirjeldus „PMK proovipunktide .ZIP (Shapefile, WGS84) või Yara/Kevili analüüsi .CSV“. Töötlemise tekst „Loen faili…“. Vormingumärgid: `.ZIP (PMK)`, `.CSV (Yara)`. Lohistamise tekst „Lohista mullaproovide .ZIP või .CSV fail siia“.
- Edu-olekus: „Loetud {n} mullaproovi“, „{distinctFields} põllu numbrit“.
- Puuduvad põllud (eelvaate kohal):
  ```tsx
  const missingCodes = parsedPreview ? [...new Set(parsedPreview.map((s) => s.fieldCode))].filter((c) => !fieldNamesByCode.has(c)) : [];
  {missingCodes.length > 0 && (
    <Alert tone="warning"><AlertCircle size={18} /><span>Terises pole põlde numbritega {missingCodes.join(', ')} — need proovid imporditakse, aga põllu aknas neid ei näe enne, kui põld on olemas.</span></Alert>
  )}
  ```
  (kontrolli `Alert` `tone` väärtusi failist `src/components/ui/Alert.tsx`; kui `warning` pole, kasuta lähimat olemasolevat).
- Eelvaate rida:
  ```tsx
  <strong>{fieldNamesByCode.get(s.fieldCode) ?? `Põld ${s.fieldCode}`}</strong>
  <span className={previewCropClass}>{s.sampleName ? `${s.sampleName} · ${s.sampleNumber}` : `Proov ${s.sampleNumber}`} ({s.year})</span>
  …
  <div className={previewValueClass}>pH {s.ph ?? '-'}{!s.geometry && <Badge>asukoht joonistamata</Badge>}</div>
  ```
- `src/App.tsx`: arvuta `const soilFieldNames = React.useMemo(() => new Map(masterFields.map((f) => [f.fieldCode, [f.num, f.name].filter(Boolean).join(' ')])), [masterFields]);` ja anna modaalile `fieldNamesByCode={soilFieldNames}`. Impordi viga serverist (400) näita: `api.importSoilSamples` viska `new Error(await errorMessage(res, 'Mullaproovide import ebaõnnestus'))` (sama muster kui `deleteCrop`), App püüab ja näitab olemasoleva teate mehhanismiga (vaata, kuidas `handleSoilSamplesImported` lähedased handlerid vigu näitavad; kui teavitust pole, jäta `console.error` ja modaal lahti).

- [ ] **Step 6: Kontroll** — tsc, täis vitest, oxlint, ui-audit.

- [ ] **Step 7: Pilt** — Põllud → „Impordi mullaproovid“ aken tühjana (hele + tume). Faili ei laadita live'i (andmeid ei muudeta).

- [ ] **Step 8: Release note + commit + release**

```bash
SSH 'npm run note -- --type feature --area "Põllud" "Mullaproove saab laadida ka Yara/Kevili analüüsi CSV-failist, koos väävli, tsingi, CEC, orgaanilise aine ja lõimisega"'
```
Commit `feat(soil-samples): Yara/Kevili CSV import` (failid + `changelog/unreleased.jsonl`), release.

---

### Task 4: Põllu aken — kuuluvus, rühmad ja proovi aken

**Files:**
- Create: `src/services/soilSampleGeometry.ts`, `src/services/soilSampleGeometry.test.ts`, `src/components/SoilSampleDialog.tsx`
- Modify: `src/components/SoilSamplesSection.tsx`, `src/components/FieldEditDialog.tsx:47-75,612-625`, `src/components/FieldsTableView.tsx` (props läbi), `src/App.tsx` (props), `src/services/api.ts:765-773`, `src/styles/app.css` (`@source '../components/SoilSampleDialog.tsx';`)

**Interfaces:**
- Consumes: `SoilSample`, `geometryLatLngs`, `SOIL_LAB_LABEL` (T1), `SOIL_METRIC_CONFIG`, `SOIL_METRIC_GROUPS`, `getSoilMetricLevel` (T2).
- Produces:
  ```ts
  // soilSampleGeometry.ts
  export function sampleBelongsToField(s: SoilSample, fieldCode: string | undefined, field: Polygon | MultiPolygon | null): boolean;
  export function geometryLeavesField(g: SoilGeometry, field: Polygon | MultiPolygon): boolean;
  export function fieldBounds(field: Polygon | MultiPolygon): [[number, number], [number, number]]; // Leafleti [[S,W],[N,E]]
  // api.ts
  updateSoilSample(id: number, patch: { geometry?: SoilGeometry | null; sampledAt?: string | null }): Promise<SoilSample>;
  // FieldEditDialog / FieldsTableView / SoilSamplesSection uued props:
  onSoilSampleUpdated?: (s: SoilSample) => void;
  onStartSoilDraw?: (s: SoilSample, fieldId: number | string, field: Polygon | MultiPolygon) => void;
  initialSoilSampleId?: number | null; // avab proovi akna kohe (pärast joonistamist)
  ```

- [ ] **Step 1: Test** (`src/services/soilSampleGeometry.test.ts`)

```ts
import { describe, expect, it } from 'vitest';
import type { Polygon } from 'geojson';
import { fieldBounds, geometryLeavesField, sampleBelongsToField } from './soilSampleGeometry';
import type { SoilSample } from '../types/soilSample';

const field: Polygon = { type: 'Polygon', coordinates: [[[25, 58], [26, 58], [26, 59], [25, 59], [25, 58]]] };
const base: SoilSample = { id: 1, sampleNumber: 'X', fieldCode: '610', year: 2025, lab: 'YARA', geometry: null };

describe('proovi kuuluvus põllule', () => {
  it('asukohata: põllu numbri järgi', () => {
    expect(sampleBelongsToField(base, '610', field)).toBe(true);
    expect(sampleBelongsToField(base, '611', field)).toBe(false);
  });
  it('asukohaga: kuju järgi, põllu number ei loe (massiiv võib olla mitu põldu)', () => {
    const outside = { ...base, geometry: { type: 'Point' as const, coordinates: [27, 58.5] as [number, number] } };
    expect(sampleBelongsToField(outside, '610', field)).toBe(false);
    const line = { ...base, fieldCode: '999', geometry: { type: 'LineString' as const, coordinates: [[24, 58.5], [25.5, 58.5]] as [number, number][] } };
    expect(sampleBelongsToField(line, '610', field)).toBe(true);
  });
  it('kujuta põld: ainult numbri järgi', () => {
    const pt = { ...base, geometry: { type: 'Point' as const, coordinates: [25.5, 58.5] as [number, number] } };
    expect(sampleBelongsToField(pt, '610', null)).toBe(false);
    expect(sampleBelongsToField(base, '610', null)).toBe(true);
  });
});

describe('geometryLeavesField / fieldBounds', () => {
  it('mõni tipp väljas → true', () => {
    expect(geometryLeavesField({ type: 'LineString', coordinates: [[25.2, 58.2], [25.8, 58.8]] }, field)).toBe(false);
    expect(geometryLeavesField({ type: 'LineString', coordinates: [[25.2, 58.2], [26.5, 58.8]] }, field)).toBe(true);
  });
  it('piirid Leafleti kujul', () => {
    expect(fieldBounds(field)).toEqual([[58, 25], [59, 26]]);
  });
});
```

- [ ] **Step 2: Käivita — peab kukkuma.**

- [ ] **Step 3: `src/services/soilSampleGeometry.ts`**

```ts
// src/services/soilSampleGeometry.ts — mullaproovi asukoht vs põllu kuju (turf; ainult brauser).
import * as turf from '@turf/turf';
import type { MultiPolygon, Polygon } from 'geojson';
import type { SoilSample } from '../types/soilSample';
import { geometryLatLngs, type SoilGeometry } from './soilSampleFields';

const inside = (lat: number, lng: number, field: Polygon | MultiPolygon) => {
  try { return turf.booleanPointInPolygon(turf.point([lng, lat]), field); } catch { return false; }
};

/** Asukohaga proov: mõni tipp põllu sees. Asukohata proov: põllu number klapib. */
export function sampleBelongsToField(s: SoilSample, fieldCode: string | undefined, field: Polygon | MultiPolygon | null): boolean {
  const pts = geometryLatLngs(s.geometry);
  if (pts.length === 0) return !!fieldCode && s.fieldCode === fieldCode;
  return !!field && pts.some(([lat, lng]) => inside(lat, lng, field));
}

export function geometryLeavesField(g: SoilGeometry, field: Polygon | MultiPolygon): boolean {
  return geometryLatLngs(g).some(([lat, lng]) => !inside(lat, lng, field));
}

export function fieldBounds(field: Polygon | MultiPolygon): [[number, number], [number, number]] {
  const [w, s, e, n] = turf.bbox(field);
  return [[s, w], [n, e]];
}
```

- [ ] **Step 4: Käivita — peab läbima.**

- [ ] **Step 5: API klient** (`src/services/api.ts`, `importSoilSamples` järel):
```ts
  async updateSoilSample(id: number, patch: { geometry?: SoilGeometry | null; sampledAt?: string | null }): Promise<SoilSample> {
    const res = await apiFetch(`/api/soil-samples/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch)
    });
    if (!res.ok) throw new Error(await errorMessage(res, 'Mullaproovi salvestamine ebaõnnestus'));
    return res.json();
  },
```
(import `type SoilGeometry` failist `../types/soilSample`).

- [ ] **Step 6: `SoilSampleDialog.tsx`**

Ehitus ainult `./ui` komponentidest (`Dialog`, `DialogContent`, `DialogHeader`, `DialogBody`, `DialogFooter`, `Table*`, `Button`, `Field`, `DateInput`, `Alert`, `Badge`). Sisu:
```tsx
// src/components/SoilSampleDialog.tsx — ühe mullaproovi kõik näitajad, labori hinnang, proovivõtu kuupäev ja asukoht.
import React, { useState } from 'react';
import { FlaskConical, PenLine, Trash2, AlertCircle } from 'lucide-react';
import type { SoilSample } from '../types/soilSample';
import { SOIL_METRIC_CONFIG, SOIL_METRIC_GROUPS, getSoilMetricLevel, type SoilSampleMetricKey } from '../types/soilSample';
import { SOIL_LAB_LABEL } from '../services/soilSampleFields';
import { api } from '../services/api';
import { formatDate } from '../services/dateFormat';
import { Alert, Badge, Button, DateInput, Dialog, DialogBody, DialogContent, DialogFooter, DialogHeader, Field,
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow, soilValueClass } from './ui';

interface Props {
  sample: SoilSample;
  fieldLabel: string;
  onClose: () => void;
  onSaved: (s: SoilSample) => void;
  onStartDraw?: () => void; // puudub, kui põllul pole kuju
}

const fmt = (n: number | null | undefined) =>
  n === null || n === undefined ? '–' : String(Math.round(n * 100) / 100).replace('.', ',');

// Värvita lisaread (spec: naatrium, lõimis)
const EXTRA_ROWS: { label: string; unit: string; get: (s: SoilSample) => number | null | undefined }[] = [
  { label: 'Naatrium (Na)', unit: 'mg/kg', get: (s) => s.sodium },
  { label: 'Liiv', unit: '%', get: (s) => s.sand },
  { label: 'Tolm', unit: '%', get: (s) => s.silt },
  { label: 'Savi', unit: '%', get: (s) => s.clay }
];

export const SoilSampleDialog: React.FC<Props> = ({ sample, fieldLabel, onClose, onSaved, onStartDraw }) => {
  const [sampledAt, setSampledAt] = useState(sample.sampledAt ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const title = sample.sampleName ?? `Proov ${sample.sampleNumber}`;
  const location = sample.geometry?.type === 'LineString' ? 'joon' : sample.geometry ? 'punkt' : null;

  const save = async (patch: Parameters<typeof api.updateSoilSample>[1]) => {
    setBusy(true); setError(null);
    try { onSaved(await api.updateSoilSample(sample.id, patch)); }
    catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  };

  const metricRow = (key: Exclude<SoilSampleMetricKey, 'age'>) => {
    const cfg = SOIL_METRIC_CONFIG[key];
    const v = sample[key];
    const rating = sample.labRatings?.[key];
    return (
      <TableRow key={key}>
        <TableCell>{cfg.label}</TableCell>
        <TableCell numeric className={soilValueClass} data-level={getSoilMetricLevel(key, v)}>{fmt(v)}</TableCell>
        <TableCell>{cfg.unit}</TableCell>
        <TableCell>{rating ? `${SOIL_LAB_LABEL[sample.lab]}: ${rating.rating.toLowerCase()}${rating.reference !== null ? ` (võrdlus ${fmt(rating.reference)})` : ''}` : ''}</TableCell>
      </TableRow>
    );
  };

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent size="md" dismissible={!busy}>
        <DialogHeader
          icon={<FlaskConical size={22} />}
          title={`${title} · ${fieldLabel}`}
          description={[SOIL_LAB_LABEL[sample.lab], sample.orderNo ?? sample.sampleNumber, String(sample.year), sample.cropName].filter(Boolean).join(' · ')}
        />
        <DialogBody>
          <Table dense bordered>
            <TableHeader>
              <TableRow><TableHead>Näitaja</TableHead><TableHead numeric>Väärtus</TableHead><TableHead>Ühik</TableHead><TableHead>Labori hinnang</TableHead></TableRow>
            </TableHeader>
            <TableBody>
              {SOIL_METRIC_GROUPS.map((g) => (
                <React.Fragment key={g.label}>
                  <TableRow tone="muted"><TableCell colSpan={4}><strong>{g.label}</strong></TableCell></TableRow>
                  {g.keys.filter((k): k is Exclude<SoilSampleMetricKey, 'age'> => k !== 'age').map(metricRow)}
                </React.Fragment>
              ))}
              <TableRow tone="muted"><TableCell colSpan={4}><strong>Muu</strong></TableCell></TableRow>
              {EXTRA_ROWS.map((r) => (
                <TableRow key={r.label}><TableCell>{r.label}</TableCell><TableCell numeric>{fmt(r.get(sample))}</TableCell><TableCell>{r.unit}</TableCell><TableCell /></TableRow>
              ))}
              <TableRow><TableCell>Lõimis</TableCell><TableCell colSpan={3}>{sample.textureClass ?? '–'}</TableCell></TableRow>
            </TableBody>
          </Table>

          <Field htmlFor="soil-sampled-at" label="Proovivõtu kuupäev">
            <DateInput id="soil-sampled-at" value={sampledAt} onChange={setSampledAt} disabled={busy} />
          </Field>

          <div className="flex flex-wrap items-center gap-2">
            <span>Asukoht:</span>
            {location ? <Badge>{location}</Badge> : <Badge>joonistamata</Badge>}
            {onStartDraw && (
              <Button size="sm" variant="ghost" onClick={onStartDraw} disabled={busy}>
                <PenLine size={14} /><span>{location ? 'Muuda asukohta' : 'Joonista asukoht'}</span>
              </Button>
            )}
            {location && (
              <Button size="sm" variant="ghost" onClick={() => save({ geometry: null })} disabled={busy}>
                <Trash2 size={14} /><span>Eemalda asukoht</span>
              </Button>
            )}
          </div>

          {error && <Alert tone="error"><AlertCircle size={18} /><span>{error}</span></Alert>}
        </DialogBody>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} disabled={busy}>Sulge</Button>
          <Button variant="primary" disabled={busy || sampledAt === (sample.sampledAt ?? '')}
            onClick={() => save({ sampledAt: sampledAt || null })}>
            Salvesta kuupäev
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
```
Kontrolli enne kirjutamist `ui` API-d (`Field` propid, `TableRow tone`, `TableCell colSpan`, `Badge`, `DialogContent size`) failidest `src/components/ui/*.tsx` ja kohanda; `formatDate` import eemalda, kui ei kasuta. `soilValueClass` on `ui`-st juba eksporditud (kasutab `SoilSamplesSection`).

- [ ] **Step 7: `SoilSamplesSection.tsx`**

- Props: `{ fieldId: number | string; fieldCode?: string; fieldLabel: string; geometry: Polygon | MultiPolygon | null; samples: SoilSample[]; onSampleUpdated?; onStartDraw?; initialSampleId?: number | null }`.
- Filter: `samples.filter((s) => sampleBelongsToField(s, fieldCode, geometry))`.
- Rühm: võti `${year}|${lab}`, sort aasta kahanevalt, siis labor. Esimene veerg: `{year} · {SOIL_LAB_LABEL[lab]}` (+ vanuse täpp nagu praegu). Veerg „Punkte“ → „Proove“.
- `METRICS` asenda kokkuvõtte võtmetega `['ph','phosphorus','potassium','calcium','magnesium','organicCarbon','limeRequirement']` ja päises `SOIL_METRIC_CONFIG[k].short`.
- Proovi rida: tekst `s.sampleName ?? \`Proov ${s.sampleNumber}\``, `onClick={() => setOpenSampleId(s.id)}`, `title="Ava proov"`; kui `!s.geometry`, lisa `<Badge>asukohata</Badge>`.
- Olek `const [openSampleId, setOpenSampleId] = useState<number | null>(initialSampleId ?? null);` ning `useEffect(() => { if (initialSampleId != null) { setOpenSampleId(initialSampleId); setOpenYears(…rühm, kus proov on, lahti) } }, [initialSampleId])`.
- Avatud proov: `const open = samples.find((s) => s.id === openSampleId)` → `<SoilSampleDialog sample={open} fieldLabel={fieldLabel} onClose={() => setOpenSampleId(null)} onSaved={(s) => onSampleUpdated?.(s)} onStartDraw={geometry && onStartDraw ? () => { setOpenSampleId(null); onStartDraw(open, fieldId, geometry); } : undefined} />`.
- Tühja teksti muuda: „Sellel põllul pole mullaproove.“ Joonealune märkus: „Keskmised; P, K, Ca, Mg mg/kg · Corg % · lubjatarve t/ha. Proovi real klõpsates näed kõiki näitajaid.“

- [ ] **Step 8: `FieldEditDialog.tsx`**

- Uued props `onSoilSampleUpdated`, `onStartSoilDraw`, `initialSoilSampleId` (vt Interfaces).
- Sektsioon renderdub, kui `seasonGeometry || field.fieldCode`:
  ```tsx
  {(seasonGeometry || field.fieldCode) && (
    <div className={INSIGHTS_CLASS}>
      <SoilSamplesSection fieldId={field.id} fieldCode={field.fieldCode} fieldLabel={[field.num, field.name].filter(Boolean).join(' ')}
        geometry={seasonGeometry} samples={recentSoilSamples}
        onSampleUpdated={onSoilSampleUpdated} onStartDraw={onStartSoilDraw} initialSampleId={initialSoilSampleId} />
    </div>
  )}
  ```
  Kommentaar „Ainult vaatamiseks …“ → „Mullaproovid kuni 6 aastat tagasi valitud hooajast: asukohaga põllu kuju järgi, asukohata põllu numbri järgi“.
- `FieldsTableView.tsx`: lisa samad kaks callbacki props-idesse ja anna `FieldEditDialog`-ile edasi.
- `src/App.tsx`: 
  ```ts
  const handleSoilSampleUpdated = React.useCallback((s: SoilSample) =>
    setSoilSamples((prev) => prev.map((x) => (x.id === s.id ? s : x))), []);
  ```
  anna `FieldsTableView`-le ja App-taseme `FieldEditDialog`-ile `onSoilSampleUpdated={handleSoilSampleUpdated}`. `onStartSoilDraw` ja `initialSoilSampleId` ühendatakse T5-s (siin jäta andmata — nupp „Joonista asukoht“ siis ei paista).

- [ ] **Step 9: Kontroll** — tsc, täis vitest, oxlint, ui-audit; `app.css` `@source` lisatud.

- [ ] **Step 10: Pildid** — Põllud → põld nr 1 „Tauli vastas“ muutmise aken, mullaproovide plokk (hele + tume); klõps PMK proovi real → proovi aken (hele + tume). Ära vajuta „Salvesta kuupäev“ ega „Eemalda asukoht“. (Yara proove live'is veel pole, kuni kasutaja ise impordib.)

- [ ] **Step 11: Commit + release.** `feat(soil-samples): proovi aken kõigi näitajatega, asukohata proovid põllu numbri järgi`. Release notes: lisa `improvement`/`Põllud` „Põllu aknas saab mullaproovi avada ja näha kõiki näitajaid ning sisestada proovivõtu kuupäeva“.

---

### Task 5: Kaart — jooned ja joone joonistamine

**Files:**
- Modify: `src/components/MapView.tsx` (props, 6b kiht, klikk, joonistamise kiht ja riba), `src/App.tsx` (`soilDraw` olek, Esc, ühendused), `changelog/unreleased.jsonl`

**Interfaces:**
- Consumes: `toSoilGeometry`, `geometryLatLngs` (T1), `geometryLeavesField`, `fieldBounds` (T4), `api.updateSoilSample` (T4), `FieldEditDialog` props `onStartSoilDraw`, `initialSoilSampleId` (T4).
- Produces (MapView props):
  ```ts
  soilDraw?: { label: string; points: [number, number][]; leavesField: boolean } | null;
  onSoilDrawClick?: (latLng: [number, number]) => void;
  onSoilDrawUndo?: () => void;
  onSoilDrawFinish?: () => void;
  onSoilDrawCancel?: () => void;
  ```

- [ ] **Step 1: App olek**

```ts
// Mullaproovi asukoha joonistamine kaardil (punkt või joon)
const [soilDraw, setSoilDraw] = useState<{
  sample: SoilSample; fieldId: number | string; field: Polygon | MultiPolygon; points: [number, number][]; saving: boolean
} | null>(null);
const [reopenSoilSampleId, setReopenSoilSampleId] = useState<number | null>(null);

const handleStartSoilDraw = React.useCallback((sample: SoilSample, fieldId: number | string, field: Polygon | MultiPolygon) => {
  setEditFieldId(null);
  setReopenSoilSampleId(null);
  changeMainView('map');
  setVisibility((prev) => ({ ...prev, fields: true, soilSamples: true }));
  const bounds = fieldBounds(field);
  setFocusedTarget({ coords: [(bounds[0][0] + bounds[1][0]) / 2, (bounds[0][1] + bounds[1][1]) / 2], bounds });
  setSoilDraw({ sample, fieldId, field, points: sample.geometry ? geometryLatLngs(sample.geometry) : [], saving: false });
}, [changeMainView]);

const endSoilDraw = (reopen: boolean) => {
  const d = soilDraw;
  setSoilDraw(null);
  if (d && reopen) { setEditFieldId(Number(d.fieldId)); setReopenSoilSampleId(d.sample.id); }
};

const handleSoilDrawFinish = async () => {
  if (!soilDraw || soilDraw.points.length === 0 || soilDraw.saving) return;
  setSoilDraw({ ...soilDraw, saving: true });
  try {
    const saved = await api.updateSoilSample(soilDraw.sample.id, { geometry: toSoilGeometry(soilDraw.points) });
    handleSoilSampleUpdated(saved);
    endSoilDraw(true);
  } catch (err) {
    console.error('Mullaproovi asukoha salvestamine ebaõnnestus:', err);
    setSoilDraw((d) => (d ? { ...d, saving: false } : d));
  }
};
```
- `changeMainView` peab olema stabiilne või kasuta seda ilma `useCallback`-ita (vaata, kuidas `handleStartPickLocation` seda kasutab — sama muster).
- `setEditFieldId` tüüp on `number | null`; kui `fieldId` võib olla string, kasuta `Number(...)` nagu ülal (`editFieldMaster` võrdleb `String(f.id) === String(editFieldId)`).
- Esc: lisa `useEffect` sama mustriga nagu `isAddPoiMode` puhul: `if (!soilDraw) return; Esc → endSoilDraw(true)` (tühistamine avab proovi akna tagasi, asukoht jääb vanaks).
- Ühendused: `FieldsTableView` ja App-taseme `FieldEditDialog` saavad `onStartSoilDraw={handleStartSoilDraw}`; App-taseme `FieldEditDialog` saab `initialSoilSampleId={reopenSoilSampleId}` ja `closeEditField` nullib ka `setReopenSoilSampleId(null)`.
- MapView props:
  ```tsx
  soilDraw={soilDraw ? {
    label: soilDraw.sample.sampleName ?? `Proov ${soilDraw.sample.sampleNumber}`,
    points: soilDraw.points,
    leavesField: soilDraw.points.length > 0 && geometryLeavesField(toSoilGeometry(soilDraw.points)!, soilDraw.field)
  } : null}
  onSoilDrawClick={(p) => setSoilDraw((d) => (d && !d.saving ? { ...d, points: [...d.points, p] } : d))}
  onSoilDrawUndo={() => setSoilDraw((d) => (d ? { ...d, points: d.points.slice(0, -1) } : d))}
  onSoilDrawFinish={handleSoilDrawFinish}
  onSoilDrawCancel={() => endSoilDraw(true)}
  ```
- „Muuda asukohta“ alustab olemasolevatest punktidest (kasutaja saab „Võta tagasi“-ga eemaldada); see on teadlik valik.

- [ ] **Step 2: MapView — klikk ja kiht**

- Kliki efekt (rida ~275): 
  ```ts
  const handleMapClick = (e: L.LeafletMouseEvent) => {
    if (soilDraw && onSoilDrawClick) { onSoilDrawClick([e.latlng.lat, e.latlng.lng]); return; }
    if (isAddPoiMode) onMapClickAddPoi([e.latlng.lat, e.latlng.lng]);
  };
  ```
  sõltuvustesse `soilDraw`, `onSoilDrawClick`. Joonistamise ajal ei tohi põllu klikk avada põllu kasti: leia põllukihi `click` käsitleja (otsi `fieldMenu`/`onSelectField`) ja lisa algusesse `if (soilDrawActiveRef.current) return;` kus `soilDrawActiveRef` on `useRef(false)`, mida efekt uuendab `soilDrawActiveRef.current = !!soilDraw`. Põllukihi klikk peab siis jõudma kaardi `click`-ini: kui põllukiht kutsub `L.DomEvent.stopPropagation`, kutsu joonistamise ajal `onSoilDrawClick` otse põllukihi käsitlejast.
- Joonistamise kiht: uus `soilDrawLayerRef = useRef<L.LayerGroup | null>(null)`, loo kaardi init-is `L.layerGroup().addTo(map)` (nagu `soilSampleLayerGroupRef`). Efekt:
  ```ts
  useEffect(() => {
    const g = soilDrawLayerRef.current;
    if (!g) return;
    g.clearLayers();
    if (!soilDraw) return;
    if (soilDraw.points.length >= 2) L.polyline(soilDraw.points, { color: '#ffffff', weight: 8, opacity: 0.9, dashArray: undefined }).addTo(g);
    if (soilDraw.points.length >= 2) L.polyline(soilDraw.points, { color: '#2563eb', weight: 4, dashArray: '6 6' }).addTo(g);
    soilDraw.points.forEach((p) => L.circleMarker(p, { radius: 5, weight: 2, color: '#ffffff', fillColor: '#2563eb', fillOpacity: 1 }).addTo(g));
  }, [soilDraw]);
  ```
  (värvid: kui `src/lib/dataColors.ts`-is on joonistamise/valiku sinine konstant, kasuta seda).
- Kursor: `cn('leaflet-map-container h-full w-full', (isAddPoiMode || soilDraw) && 'cursor-crosshair')`.
- Riba (POI riba kõrvale, sama `Card` klassid, ilma `animate-pulse`-ita):
  ```tsx
  {soilDraw && (
    <Card variant="floating" padding="sm" className="absolute top-4 left-1/2 z-900 flex -translate-x-1/2 flex-wrap items-center gap-3 text-base font-medium leading-natural">
      <span>{soilDraw.label}: klõpsa joone punktid ({soilDraw.points.length})</span>
      {soilDraw.leavesField && <Badge>väljub põllu piiridest</Badge>}
      <Button type="button" size="sm" variant="ghost" onClick={onSoilDrawUndo} disabled={soilDraw.points.length === 0}>Võta tagasi</Button>
      <Button type="button" size="sm" variant="primary" onClick={onSoilDrawFinish} disabled={soilDraw.points.length === 0}>Valmis</Button>
      <Button type="button" size="sm" onClick={onSoilDrawCancel} title="Tühista (Esc)">Tühista</Button>
    </Card>
  )}
  ```
  Kui POI riba klassistring kordub sõna-sõnalt, tõsta ühisosa kohalikku konstanti `MAP_BANNER_CLASS`.
- „Mahuta kõik“ ei tohi joonistamise ajal käivituda: efektis rida ~987 lisa `|| soilDraw` tingimusse nagu `isAddPoiMode`.

- [ ] **Step 3: MapView — proovide kiht jooned**

6b efektis asenda T1 ajutine `if (sample.geometry?.type !== 'Point') return;`:
```ts
if (!sample.geometry) return; // asukohata proov on ainult põllu keskmises
const latLngs = geometryLatLngs(sample.geometry);
const layer = sample.geometry.type === 'Point'
  ? L.circleMarker(latLngs[0], { radius: 8, weight: 2, color: '#ffffff', fillColor: color, fillOpacity: 0.9 })
  : L.featureGroup([
      L.polyline(latLngs, { color: '#ffffff', weight: 9, opacity: 0.9 }),
      L.polyline(latLngs, { color, weight: 5, opacity: 1 })
    ]);
```
ja `marker.bindTooltip` → `layer.bindTooltip`, `marker.addTo` → `layer.addTo`. Tooltipis:
- `<p class="poi-desc">${sample.sampleName ?? \`Proov ${sample.sampleNumber}\`} &bull; ${SOIL_LAB_LABEL[sample.lab]} ${sample.year}</p>`
- `fieldName` fallback `Põld ${sample.fieldCode}`.
- `siblingCount` teade: „Sellel põllul veel {n} proovi {aasta}. aastal“.
Joonistamise ajal jäta joonistatav proov kihist välja (`if (soilDraw && sample.id === soilDrawSampleId) return;` — lisa MapView propsi `soilDraw`-le `sampleId: number` ja App-is `sampleId: soilDraw.sample.id`).

- [ ] **Step 4: Kontroll** — tsc, täis vitest, oxlint, ui-audit.

- [ ] **Step 5: Pildid** — kaart mullaproovide kihiga (hele + tume). Joonistamise riba: ava põllu aken → proov → „Joonista asukoht“, klõpsa kaks punkti, pildista riba ja mustandjoont, siis **„Tühista“** (mitte „Valmis“). Kontrolli, et Esc tühistab ja proovi aken avaneb tagasi.

- [ ] **Step 6: Release note + commit + release**

```bash
SSH 'npm run note -- --type feature --area "Kaart" "Mullaproovi asukoha saab kaardile joonistada punkti või joonena"'
```
Commit `feat(soil-samples): proovi asukoha joonistamine kaardil, jooned kihil`, release.

---

### Task 6: AI ühendus

**Files:**
- Create: `src/server/mcp/soilSampleRow.ts`, `src/server/mcp/soilSampleRow.test.ts`
- Modify: `src/server/mcp/tools/registers.ts:14-66`, `src/server/mcp/tools/fields.ts:112-140`, `src/server/mcp/instructions.ts:18`, `changelog/unreleased.jsonl`

**Interfaces:**
- Consumes: `SOIL_METRIC_CONFIG`, `getSoilMetricLevel`, `SoilSampleMetricKey` (`src/services/soilMetrics.ts`, T2), `geometry` (T1).
- Produces: `soilSampleMcpRow(s: SoilSampleRow): Record<string, unknown>`.

- [ ] **Step 1: Test** (`src/server/mcp/soilSampleRow.test.ts`)

```ts
import { describe, expect, it } from 'vitest';
import { soilSampleMcpRow } from './soilSampleRow';

const row = {
  id: 1, tenantId: 't', sampleNumber: 'KEV1-371/01', fieldCode: '61044404832', year: 2025, lab: 'YARA',
  orderNo: 'KEV1-371/01', sampleName: 'Proov 1', cropName: 'TALINISU', sampledAt: new Date('2025-10-30T00:00:00Z'),
  geometry: { type: 'LineString', coordinates: [[25.9, 58.1], [25.91, 58.11]] }, lat: null, lng: null,
  ph: 6.1, phosphorus: 114, potassium: 144, calcium: 1206, magnesium: 97, copper: 1.8, manganese: 68, boron: 1.05,
  organicCarbon: 1.4, limeRequirement: null, sulphur: 5, iron: 533, molybdenum: 0.05, sodium: 14, zinc: 1.3,
  cec: 8.4, organicMatter: 2.3, sand: 48.51, silt: 42.93, clay: 8.56, textureClass: 'SASILO', labRatings: null,
  createdAt: new Date(), updatedAt: new Date(), createdBy: null, updatedBy: null
} as const;

describe('MCP mullaproovi rida', () => {
  it('väljad, asukoha liik ja Terise tasemed', () => {
    const r = soilSampleMcpRow(row as any);
    expect(r).toMatchObject({
      sampleNumber: 'KEV1-371/01', lab: 'YARA', sampleName: 'Proov 1', crop: 'TALINISU', location: 'line',
      s: 5, zn: 1.3, cec: 8.4, organicMatterPct: 2.3, sandPct: 48.51, textureClass: 'SASILO', p: 114
    });
    expect(r.sampledAt).toBe('30.10.2025');
    expect(r.levels).toMatchObject({ sulphur: 'low', boron: 'borderline', iron: 'good', cec: 'borderline' });
    expect(r.levels).not.toHaveProperty('limeRequirement'); // väärtus puudub
    expect(r).not.toHaveProperty('labRatings'); // tühi → välja
  });
  it('asukohata → none', () => {
    expect(soilSampleMcpRow({ ...row, geometry: null } as any).location).toBe('none');
  });
});
```
(Kontrolli `fmtDate` väljundi vormingut failist `src/server/mcp/format.ts:20` ja kohanda oodatud `sampledAt` sellega.)

- [ ] **Step 2: Käivita — peab kukkuma.**

- [ ] **Step 3: `src/server/mcp/soilSampleRow.ts`**

```ts
// src/server/mcp/soilSampleRow.ts — mullaproov AI ühenduse vastuses (list_soil_samples, põllu detail).
import type { SoilSample as SoilSampleRow } from '@prisma/client';
import { SOIL_METRIC_CONFIG, getSoilMetricLevel, type SoilSampleMetricKey } from '../../services/soilMetrics.ts';
import { fmtDate, round2 } from './format.ts';

const LEVEL_WORD = { bad: 'low', warn: 'borderline', good: 'good' } as const;

export function soilSampleMcpRow(s: SoilSampleRow) {
  const geometryType = (s.geometry as { type?: string } | null)?.type;
  const levels: Record<string, string> = {};
  for (const key of Object.keys(SOIL_METRIC_CONFIG) as SoilSampleMetricKey[]) {
    if (key === 'age') continue;
    const level = getSoilMetricLevel(key, s[key]);
    if (level !== 'none') levels[key] = LEVEL_WORD[level];
  }
  const ratings = s.labRatings && typeof s.labRatings === 'object' && Object.keys(s.labRatings).length > 0 ? s.labRatings : undefined;
  return {
    sampleNumber: s.sampleNumber, lab: s.lab, orderNo: s.orderNo, sampleName: s.sampleName, crop: s.cropName,
    year: s.year, sampledAt: fmtDate(s.sampledAt),
    location: geometryType === 'LineString' ? 'line' : geometryType === 'Point' ? 'point' : 'none',
    ph: round2(s.ph), p: round2(s.phosphorus), k: round2(s.potassium), ca: round2(s.calcium), mg: round2(s.magnesium),
    s: round2(s.sulphur), cu: round2(s.copper), zn: round2(s.zinc), b: round2(s.boron), mn: round2(s.manganese),
    fe: round2(s.iron), mo: round2(s.molybdenum), na: round2(s.sodium),
    cOrg: round2(s.organicCarbon), organicMatterPct: round2(s.organicMatter), cec: round2(s.cec),
    limeRequirementTHa: round2(s.limeRequirement),
    sandPct: round2(s.sand), siltPct: round2(s.silt), clayPct: round2(s.clay), textureClass: s.textureClass,
    levels,
    ...(ratings ? { labRatings: ratings } : {})
  };
}
```
Kontrolli, et `fmtDate` vormindab `@db.Date` väärtuse Tallinna ajas õigeks päevaks (UTC südaöö → sama päev); kui mitte, vorminda `s.sampledAt.toISOString().slice(0, 10)` → `pp.kk.aaaa`.

- [ ] **Step 4: Käivita — peab läbima.**

- [ ] **Step 5: Tööriistad**

- `registers.ts` `list_soil_samples`: `rows: out.rows.map((s) => ({ ...soilSampleMcpRow(s), fieldCode: s.fieldCode, fields: fieldsByCode.get(s.fieldCode) ?? [] }))`. Kirjeldus:
  `'Mullaproovid: pH, P, K, Ca, Mg, S, Cu, Zn, B, Mn, Fe, Mo, Na (mg/kg), Corg ja orgaaniline aine (%), CEC (meq/100 g), lubjatarve (t/ha), lõimis (liiv/tolm/savi %). Labor (PMK/YARA), proovi nimi, kultuur, proovivõtu kuupäev, asukoht (point/line/none). levels = Terise ühtne tase (low/borderline/good); labRatings = labori kultuurikohane hinnang, kui olemas. NB: eri laborite väärtused ei pruugi olla otse võrreldavad (erinev ekstraktsioonimeetod). Seotud põlluga PRIA massiivi numbri (fieldCode) kaudu.'`
  Sisendisse lisa `lab: z.enum(['PMK', 'YARA']).optional().describe('Labor')` ja `where`-i `...(a.lab ? { lab: a.lab } : {})`.
- `fields.ts` read 132–137: `soilSamples: soilSamples.map(soilSampleMcpRow),`.
- `instructions.ts:18`: „mullaproovid (list_soil_samples; laborid PMK ja YARA — väärtused pole otse võrreldavad)“.
- `mcp.test.ts` olemasolev `list_soil_samples` test peab läbima muutmata.

- [ ] **Step 6: Kontroll** — tsc, täis vitest (sh `mcp.test.ts`), oxlint.

- [ ] **Step 7: Release note + commit + release**

```bash
SSH 'npm run note -- --type improvement --area "AI ühendus" "AI näeb mullaproovide uusi näitajaid, laborit, proovi asukohta ja Terise hinnangut iga näitaja kohta"'
```
Commit `feat(mcp): mullaproovide uued näitajad, labor ja tasemed`, release.

---

### Task 7: Aegunud `lat`/`lng` veergude kustutamine (ainult kasutaja „jah“ järel)

**Files:**
- Modify: `prisma/schema.prisma` (read `lat`, `lng` välja), `src/server/soilSamples.ts` (`soilSampleDto` destruktureerimine), `src/server/soilSamples.test.ts`, `src/server/mcp/soilSampleRow.test.ts` (`lat`, `lng` välja)

- [ ] **Step 1: Kontroller küsib kasutajalt loa** („Kustutan mullaproovide vanad koordinaadiveerud; andmed on juba asukohaväljas. Varukoopia tehakse enne. Kas jätkan?“). Ilma „jah“-ita peatu.

- [ ] **Step 2: Kontrolli, et kood neid ei kasuta**: `SSH 'grep -rn --include=*.ts --include=*.tsx -e "lat:" -e "\.lat\b" src/server/soilSamples.ts src/server/mcp src/types/soilSample.ts'` ning et kõigil ridadel on asukoht: `select count(*) from soil_samples where lat is not null and geometry is null;` → `0`.

- [ ] **Step 3: Eemalda skeemist read `lat`/`lng`**, `soilSampleDto`-st `lat: _lat, lng: _lng`, testidest `lat`/`lng`.

- [ ] **Step 4: Varukoopia + db push loaga**

```bash
SSH 'set -a && . ./.env && set +a && pg_dump -Fc -d "${PLATFORM_DATABASE_URL%%\?*}" -f ~/backups/teris-$(date +%F-%H%M)-mullaproovid-latlng.dump && chmod 600 ~/backups/*.dump'
SSH 'set -a && . ./.env && set +a && npx prisma db push --accept-data-loss && npx prisma generate && psql "${MIGRATE_DATABASE_URL%%\?*}" -v ON_ERROR_STOP=1 -f scripts/tenancy/04-privileges.sql'
```

- [ ] **Step 5: Kontroll** — tsc, täis vitest, oxlint. Commit `chore(soil-samples): eemalda aegunud lat/lng veerud`, release. Release notes rida pole.

---

## Lõpukontroll (kontroller)

- Kasutaja impordib oma `20251216_3138995_1.csv` live'is ise (või kontroller tema „jah“ järel): 4 proovi seostuvad põlluga nr 1 „Tauli vastas“; põllu aknas rühm „2025 · Yara“; proovi aknas S, Cu, Zn, Mo punased, B ja CEC kollased.
- Memory: uuenda/lisa kirje mullaproovide kohta (laborid, geometry, joonistamine, `lat`/`lng` seis).
