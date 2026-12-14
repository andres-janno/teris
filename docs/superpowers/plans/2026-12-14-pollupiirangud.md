# Põllupiirangud ja drenaaž — tööplaan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Iga hooaja põllu kohta arvutatakse riigi avalikest kihtidest veekaitsevööndite, keelualade, kaitsmata põhjavee, karsti, drenaaži ja kraavide ulatus ning kasutatav pindala; kihid on kaardil, numbrid põllu kaardil, muutmise aknas, tabelis ja AI ühenduses.

**Architecture:** Uus serverikaust `src/server/restrictions/` (allikad → WFS pärija → puhas arvutus → taustatöö). Tulemused tabelis `field_season_restrictions` ja `field_seasons` uutes veergudes; aegunud hooaeg leitakse `updatedAt > restrictions_computed_at` + kuju/pindala sõrmejälje järgi. Kaardikihid tulevad otse riigi WMS-ist nagu kataster.

**Tech Stack:** Node 22, Prisma 6 (PostgreSQL, RLS), `@turf/turf` 7, `proj4`, React + Leaflet, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-14-pollupiirangud-design.md`

## Global Constraints

- Kõik käsud serveris: `ssh debian@uvn-243-120.tll07.zonevs.eu 'cd /home/debian/teris && <käsk>'` (allpool lühidalt `SSH '<käsk>'`). Kohalik kaust on sshfs-mount — faile võib muuta kohalikult, käske mitte.
- Enne `npm test`: `SSH 'find src .gemini -name "._*" -delete'`.
- `tsc`/build: `NODE_OPTIONS=--max-old-space-size=2048`.
- Riigi teenus: `https://gsavalik.envir.ee/geoserver/ows`, WFS **1.1.0**, `outputFormat=application/json`, `bbox=ymin,xmin,ymax,xmax` (EPSG:3301 telgede järjekord, ilma CRS-i liiteta). Vastuse koordinaadid on `[x, y]` EPSG:3301-s.
- EPSG:3301 proj4: `+proj=lcc +lat_1=59.33333333333334 +lat_2=58 +lat_0=57.51755393055556 +lon_0=24 +x_0=500000 +y_0=6375000 +ellps=GRS80 +towgs84=0,0,0,0,0,0,0 +units=m +no_defs`.
- Lahutatavad liigid: `WATER_PROTECTION`, `FERTILIZER_PPP_BAN` (ühend, mitte summa). Drenaažimärge: viimase hooaja `DRAINAGE_AREA ≥ 0,1 ha`. Kraavid: põllu 10 m puhvri sees. Päringu ristkülik: põld + 20 m.
- Tulemuse veerud `field_seasons`-is ja `fields."drainageSystem"` kirjutatakse **toore SQL-iga** `tenantTransaction` sees (ei muuda `updatedAt`/`updatedBy`).
- UI: kuupäevad `pp.kk.aaaa HH:MM` Tallinna ajas (`formatDateTimeTallinn`), numbrid paremale (`numeric`/`num`), kogused `formatQty`; identifikaatorid inglise keeles, kommentaarid ja UI-tekst eesti keeles; UI nimed on koodinime tõlge.
- Andmebaasi skeem: `prisma db push` ainult pärast varukoopiat; `--accept-data-loss` **keelatud** — kui Prisma seda küsib, peatu ja teata.
- Iga kliendile nähtav muudatus → `npm run note -- --type <feature|improvement|fix> --area "<Valdkond>" "<tekst>"`.
- Commiti lõppu: `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

---

## Failide kaart

| Fail | Vastutus |
|---|---|
| `prisma/schema.prisma` | enum `RestrictionKind`, mudel `FieldSeasonRestriction`, `FieldSeason` uued veerud |
| `scripts/tenancy/02-rls.sql` | `field_season_restrictions` RLS-i loendisse |
| `src/types/restrictions.ts` | jagatud tüübid ja eestikeelsed nimed (klient + server) |
| `src/server/restrictions/sources.ts` | kuue kihi seadistus ja allikainfo lugemine |
| `src/server/restrictions/projection.ts` | EPSG:3301 ↔ WGS84 geomeetriale, ristkülik varuga |
| `src/server/restrictions/wfs.ts` | WFS GetFeature, lehekülgede kaupa, vead |
| `src/server/restrictions/compute.ts` | puhas arvutus |
| `src/server/restrictions/runner.ts` | ühe hooaja arvutus + salvestus, aegunute leidmine, drenaažimärge, ajasti |
| `src/server/restrictions/restrictionsApi.ts` | `/api/field-seasons/:id/restrictions[/recompute]` |
| `src/server/apiHandler.ts` | master-fields vastusesse kokkuvõte, drenaaži käsitsi kirjutamise eemaldus, alamruuteri ühendus |
| `src/server/prod.ts`, `src/server/tenantCli.ts` | ajasti käivitus, CLI |
| `src/services/restrictionsFormat.ts` | kokkuvõtte rida ja allikateksti vormindus |
| `src/services/maaAmetLayers.ts`, `src/types/map.ts`, `src/lib/dataColors.ts`, `src/App.tsx`, `src/components/LayerControl.tsx`, `src/components/MapView.tsx` | kaardikihid ja valitud põllu viirutus |
| `src/components/FieldRestrictionsSection.tsx` | muutmise akna plokk |
| `src/components/FieldMapCard.tsx`, `src/components/FieldsTableView.tsx`, `src/types/fieldRegister.ts`, `src/types/field.ts`, `src/services/api.ts` | kokkuvõte kaardil ja tabelis |
| `src/server/mcp/tools/fields.ts`, `src/server/mcp/instructions.ts` | AI ühendus |
| `src/help/helpRegistry.ts`, `docs/juhend/spots/fields.restrictions.html` | `?`-ikoon ja tekst |

---

### Task 1: Andmebaasi skeem

**Files:**
- Modify: `prisma/schema.prisma` (FieldSeason ~162–235; uus mudel `FieldCadastralParcel` järele ~300)
- Modify: `scripts/tenancy/02-rls.sql:14`
- Create: `src/types/restrictions.ts`

**Interfaces:**
- Produces: Prisma `RestrictionKind`, `prisma.fieldSeasonRestriction` (unikaalne `fieldSeasonId_kind`), `FieldSeason.usableAreaHa|restrictionsComputedAt|restrictionsGeomHash|restrictionsError|restrictionsErrorAt`; TS `RestrictionKind`, `RESTRICTION_KINDS`, `RESTRICTION_LABEL`, `RestrictionSourceInfo`, `RestrictionItem`, `SeasonRestrictions`.

- [ ] **Step 1: Varukoopia**

```bash
SSH 'set -a && . ./.env && set +a && pg_dump -Fc -d "${PLATFORM_DATABASE_URL%%\?*}" -f ~/backups/teris-$(date +%F-%H%M)-piirangud.dump && chmod 600 ~/backups/*.dump && ls -la ~/backups | tail -2'
```
Oodatud: uus `.dump` fail, suurus > 0.

- [ ] **Step 2: Skeem**

`FieldSeason` mudelisse `priaLinkMode` rea järele:

```prisma
  usableAreaHa           Float?    @map("usable_area_ha") // pindala − (veekaitsevöönd ∪ keeluala); src/server/restrictions
  restrictionsComputedAt DateTime? @map("restrictions_computed_at") // viimane õnnestunud piirangute arvutus; NULL = arvutamata
  restrictionsGeomHash   String?   @map("restrictions_geom_hash") // arvutatud kuju + pindala sõrmejälg (sha1)
  restrictionsError      String?   @map("restrictions_error") // viimase ebaõnnestunud arvutuse viga
  restrictionsErrorAt    DateTime? @map("restrictions_error_at")
```

ja relatsioonide hulka (`tripFields` järele):

```prisma
  restrictions     FieldSeasonRestriction[]
```

Uus enum ja mudel (`FieldCadastralParcel` mudeli järele):

```prisma
// Põllupiirangu liik (riigi avalikud kihid, src/server/restrictions/sources.ts)
enum RestrictionKind {
  WATER_PROTECTION        // ranna või kalda veekaitsevöönd — lahutatakse
  FERTILIZER_PPP_BAN      // väetise ja taimekaitsevahendi keeluala — lahutatakse
  UNPROTECTED_GROUNDWATER // kaitsmata põhjavesi
  KARST                   // karstiväli
  DRAINAGE_AREA           // maaparandussüsteemi reguleeriv võrk
  DITCH                   // eesvool / kraav (joon)
}

// Hooaja põllu piirangud: üks rida liigi kohta; read kirjutab ainult src/server/restrictions/runner.ts
model FieldSeasonRestriction {
  id            Int             @id @default(autoincrement())
  tenantId      String          @default(dbgenerated("current_setting('app.tenant_id')")) @map("tenant_id")
  fieldSeasonId Int             @map("field_season_id")
  kind          RestrictionKind
  areaHa        Float           @map("area_ha") // pindala põllu sees (DITCH: 0)
  lengthM       Float?          @map("length_m") // ainult DITCH: pikkus põllu 10 m puhvri sees
  geometry      Json // põllu sisse jääv osa, GeoJSON WGS84
  sources       Json // RestrictionSourceInfo[]
  computedAt    DateTime        @map("computed_at")

  fieldSeason FieldSeason @relation(fields: [fieldSeasonId], references: [id], onDelete: Cascade)

  @@unique([fieldSeasonId, kind])
  @@index([tenantId])
  @@map("field_season_restrictions")
}
```

- [ ] **Step 3: RLS loend**

`scripts/tenancy/02-rls.sql` massiivis `'pria_year_states'` järele: `,'field_season_restrictions'`.

- [ ] **Step 4: Rakenda**

```bash
SSH 'set -a && . ./.env && set +a && npx prisma db push && npx prisma generate'
SSH 'set -a && . ./.env && set +a && psql "${MIGRATE_DATABASE_URL%%\?*}" -v ON_ERROR_STOP=1 -f scripts/tenancy/02-rls.sql && psql "${MIGRATE_DATABASE_URL%%\?*}" -v ON_ERROR_STOP=1 -f scripts/tenancy/04-privileges.sql && npx tsx scripts/tenancy/05-tenant-fk-triggers.mts'
```
Oodatud: `db push` ei hoiata andmekao eest (ainult lisamised). Kui küsib `--accept-data-loss` → **peatu**.

- [ ] **Step 5: Jagatud tüübid** — `src/types/restrictions.ts`:

```ts
// src/types/restrictions.ts — põllupiirangute tüübid (server ja klient). Liigid = Prisma enum RestrictionKind.
export const RESTRICTION_KINDS = ['WATER_PROTECTION', 'FERTILIZER_PPP_BAN', 'UNPROTECTED_GROUNDWATER', 'KARST', 'DRAINAGE_AREA', 'DITCH'] as const;
export type RestrictionKind = (typeof RESTRICTION_KINDS)[number];

/** Lahutatakse kasutatavast pindalast (ühend). */
export const DEDUCTIBLE_KINDS: readonly RestrictionKind[] = ['WATER_PROTECTION', 'FERTILIZER_PPP_BAN'];

export const RESTRICTION_LABEL: Record<RestrictionKind, string> = {
  WATER_PROTECTION: 'Veekaitsevöönd',
  FERTILIZER_PPP_BAN: 'Väetise ja taimekaitsevahendi keeluala',
  UNPROTECTED_GROUNDWATER: 'Kaitsmata põhjavesi',
  KARST: 'Karstiväli',
  DRAINAGE_AREA: 'Drenaaž',
  DITCH: 'Kraavid'
};

/** Lühinimi kokkuvõtte reale (põllu kaart). */
export const RESTRICTION_SHORT: Record<RestrictionKind, string> = {
  WATER_PROTECTION: 'Veekaitse',
  FERTILIZER_PPP_BAN: 'Keeluala',
  UNPROTECTED_GROUNDWATER: 'Põhjavesi',
  KARST: 'Karst',
  DRAINAGE_AREA: 'Drenaaž',
  DITCH: 'Kraavid'
};

export interface RestrictionSourceInfo {
  name: string | null;   // süsteemi / veekogu / eesvoolu / karstivälja nimi
  code: string | null;   // maaparandussüsteemi kood jms
  widthM: number | null; // vööndi laius
  note: string | null;   // nähtuse seletus (nt „avatud eesvool valgalaga kuni 10 km2“)
}

export interface RestrictionItem {
  kind: RestrictionKind;
  areaHa: number;
  lengthM: number | null;
  sources: RestrictionSourceInfo[];
}

/** Hooaja piirangute kokkuvõte (master-fields vastus, MCP). */
export interface SeasonRestrictions {
  fieldSeasonId: number;
  usableAreaHa: number | null;
  computedAt: string | null; // ISO
  error: string | null;
  errorAt: string | null;    // ISO
  items: RestrictionItem[];
}
```

- [ ] **Step 6: Kontroll ja commit**

```bash
SSH 'NODE_OPTIONS=--max-old-space-size=2048 npx tsc --noEmit -p tsconfig.app.json'
SSH 'set -a && . ./.env && set +a && psql "${MIGRATE_DATABASE_URL%%\?*}" -c "select relrowsecurity, relforcerowsecurity from pg_class where relname = '"'"'field_season_restrictions'"'"'"'
```
Oodatud: tsc vigadeta; `t | t`.

```bash
SSH 'git add prisma/schema.prisma scripts/tenancy/02-rls.sql src/types/restrictions.ts && git commit -m "feat(restrictions): andmemudel põllupiirangutele

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"'
```

---

### Task 2: Allikad, projektsioon ja WFS pärija

**Files:**
- Create: `src/server/restrictions/sources.ts`, `src/server/restrictions/projection.ts`, `src/server/restrictions/wfs.ts`
- Create: `src/server/restrictions/__fixtures__/msr_vork.json`, `msr_eesvool.json`, `veekaitsevoond.json`, `exception.xml`
- Test: `src/server/restrictions/wfs.test.ts`, `src/server/restrictions/sources.test.ts`

**Interfaces:**
- Consumes: `RestrictionKind`, `RestrictionSourceInfo` (`src/types/restrictions.ts`)
- Produces:
  - `RESTRICTION_SOURCES: RestrictionSource[]`, `interface RestrictionSource { kind: RestrictionKind; typeName: string; shape: 'area' | 'line'; describe(p: Record<string, unknown>): RestrictionSourceInfo }`
  - `toWgs84(g: Geometry): Geometry`, `toLest(g: Geometry): Geometry`, `type Bbox3301 = [number, number, number, number]`, `lestBbox(g: Geometry /*WGS84*/, marginM: number): Bbox3301`
  - `fetchLayer(typeName: string, bbox: Bbox3301, opts?: { fetchFn?: typeof fetch; pageSize?: number; timeoutMs?: number }): Promise<Feature[]>` (EPSG:3301 koordinaadid), `class WfsError extends Error`, `buildGetFeatureUrl(typeName, bbox, startIndex, pageSize): string`

- [ ] **Step 1: Näidisvastused** (väike ala, kus kõigil kolmel on objekte)

```bash
SSH 'mkdir -p src/server/restrictions/__fixtures__ && cd src/server/restrictions/__fixtures__ && B="6462000,641000,6463000,642000" && U="https://gsavalik.envir.ee/geoserver/ows?service=WFS&version=1.1.0&request=GetFeature&outputFormat=application/json&maxFeatures=50&bbox=$B" && curl -s "$U&typeName=pta:msr_vork" > msr_vork.json && curl -s "$U&typeName=pta:msr_eesvool" > msr_eesvool.json && curl -s "$U&typeName=kitsendused:metsakas_kpois_RANNA_VOI_KALDA_VEEKAITSEVOOND" > veekaitsevoond.json && curl -s "https://gsavalik.envir.ee/geoserver/ows?service=WFS&version=1.1.0&request=GetFeature&typeName=pta:puudub&outputFormat=application/json" > exception.xml && for f in *.json; do python3 -c "import json,sys;print(sys.argv[1],len(json.load(open(sys.argv[1]))[\"features\"]))" $f; done; head -c 200 exception.xml'
```
Oodatud: igas JSON-is ≥ 1 objekt; `exception.xml` algab `<?xml` ja sisaldab `ExceptionText`. Kui mõni JSON on tühi, nihuta `B` (näidisala x 640000–650000, y 6460000–6470000 andis kõigile objekte) ja korda. Kui fail on > 300 kB, vähenda `maxFeatures`.

- [ ] **Step 2: Failivad testid** — `src/server/restrictions/wfs.test.ts`:

```ts
// src/server/restrictions/wfs.test.ts — WFS pärija salvestatud näidisvastustega (internetita).
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { fetchLayer, buildGetFeatureUrl, WfsError } from './wfs';
import { lestBbox, toWgs84 } from './projection';

const fx = (n: string) => readFileSync(new URL(`./__fixtures__/${n}`, import.meta.url), 'utf8');
const resp = (body: string, status = 200) => new Response(body, { status });

describe('buildGetFeatureUrl', () => {
  it('bbox on telgede järjekorras ymin,xmin,ymax,xmax', () => {
    const u = new URL(buildGetFeatureUrl('pta:msr_vork', [641000, 6462000, 642000, 6463000], 0, 1000));
    expect(u.searchParams.get('bbox')).toBe('6462000,641000,6463000,642000');
    expect(u.searchParams.get('version')).toBe('1.1.0');
    expect(u.searchParams.get('typeName')).toBe('pta:msr_vork');
    expect(u.searchParams.get('startIndex')).toBe('0');
  });
});

describe('fetchLayer', () => {
  it('loeb objektid', async () => {
    const fetchFn = (async () => resp(fx('msr_vork.json'))) as typeof fetch;
    const f = await fetchLayer('pta:msr_vork', [0, 0, 1, 1], { fetchFn });
    expect(f.length).toBeGreaterThan(0);
    expect(f[0].geometry.type).toMatch(/Polygon/);
  });
  it('käib lehekülgi läbi, kuni leht on vajaku', async () => {
    const one = JSON.parse(fx('msr_vork.json')).features[0];
    const page = (n: number) => JSON.stringify({ type: 'FeatureCollection', features: Array(n).fill(one) });
    const starts: string[] = [];
    const fetchFn = (async (url: string) => {
      const s = new URL(url).searchParams.get('startIndex')!;
      starts.push(s);
      return resp(page(s === '0' ? 2 : 1));
    }) as unknown as typeof fetch;
    const f = await fetchLayer('x', [0, 0, 1, 1], { fetchFn, pageSize: 2 });
    expect(starts).toEqual(['0', '2']);
    expect(f).toHaveLength(3);
  });
  it('XML veateade → WfsError kihi nime ja tekstiga', async () => {
    const fetchFn = (async () => resp(fx('exception.xml'))) as typeof fetch;
    await expect(fetchLayer('pta:puudub', [0, 0, 1, 1], { fetchFn })).rejects.toThrow(WfsError);
    await expect(fetchLayer('pta:puudub', [0, 0, 1, 1], { fetchFn })).rejects.toThrow(/pta:puudub/);
  });
  it('HTTP viga → WfsError', async () => {
    const fetchFn = (async () => resp('x', 503)) as typeof fetch;
    await expect(fetchLayer('a', [0, 0, 1, 1], { fetchFn })).rejects.toThrow(/503/);
  });
});

describe('projection', () => {
  it('EPSG:3301 → WGS84 Eesti piires ja ristkülik varuga', () => {
    const g = toWgs84({ type: 'Point', coordinates: [641500, 6462500] }) as { coordinates: number[] };
    expect(g.coordinates[0]).toBeGreaterThan(21); expect(g.coordinates[0]).toBeLessThan(28.5);
    expect(g.coordinates[1]).toBeGreaterThan(57.5); expect(g.coordinates[1]).toBeLessThan(59.8);
    const b = lestBbox({ type: 'Point', coordinates: g.coordinates }, 20);
    expect(b[0]).toBeCloseTo(641480, 0); expect(b[3]).toBeCloseTo(6462520, 0);
  });
});
```

`src/server/restrictions/sources.test.ts`:

```ts
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { RESTRICTION_SOURCES } from './sources';
import { RESTRICTION_KINDS } from '../../types/restrictions';

const props = (n: string) => JSON.parse(readFileSync(new URL(`./__fixtures__/${n}`, import.meta.url), 'utf8')).features[0].properties;
const src = (kind: string) => RESTRICTION_SOURCES.find((s) => s.kind === kind)!;

describe('RESTRICTION_SOURCES', () => {
  it('iga liik täpselt üks kord', () => {
    expect(RESTRICTION_SOURCES.map((s) => s.kind).sort()).toEqual([...RESTRICTION_KINDS].sort());
  });
  it('drenaaž: süsteemi nimi ja kood', () => {
    const i = src('DRAINAGE_AREA').describe(props('msr_vork.json'));
    expect(i.name).toBeTruthy(); expect(i.code).toBeTruthy(); expect(i.note).toBe('reguleeriv võrk');
  });
  it('eesvool: nähtuse seletus', () => {
    expect(src('DITCH').describe(props('msr_eesvool.json')).note).toMatch(/eesvool/);
  });
  it('veekaitsevöönd: laius meetrites', () => {
    expect(src('WATER_PROTECTION').describe(props('veekaitsevoond.json')).widthM).toBeGreaterThan(0);
  });
});
```

- [ ] **Step 3: Käivita, peab failima**

`SSH 'npx vitest run src/server/restrictions'` → FAIL (moodulid puuduvad).

- [ ] **Step 4: Teostus**

`src/server/restrictions/sources.ts`:

```ts
// src/server/restrictions/sources.ts — põllupiirangute allikad: riigi avalikud WFS kihid (gsavalik.envir.ee).
// Kontrollitud 14.12.2026; kihtide/väljade muutus annab hooajale veateate (vanad numbrid jäävad).
import type { RestrictionKind, RestrictionSourceInfo } from '../../types/restrictions.ts';

type Props = Record<string, unknown>;
const str = (v: unknown): string | null => (v == null || String(v).trim() === '' ? null : String(v).trim());
const num = (v: unknown): number | null => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));

export interface RestrictionSource {
  kind: RestrictionKind;
  typeName: string;
  shape: 'area' | 'line';
  describe(p: Props): RestrictionSourceInfo;
}

const zone = (p: Props): RestrictionSourceInfo => ({ name: str(p.objekti_nimetus), code: str(p.kood), widthM: num(p.ulatus_m), note: str(p.voondi_nimetus) });

export const RESTRICTION_SOURCES: RestrictionSource[] = [
  { kind: 'WATER_PROTECTION', typeName: 'kitsendused:metsakas_kpois_RANNA_VOI_KALDA_VEEKAITSEVOOND', shape: 'area', describe: zone },
  { kind: 'FERTILIZER_PPP_BAN', typeName: 'kitsendused:metsakas_kpois_VAETISTE_JA_TAIMEKAITSEV_KEELD', shape: 'area', describe: zone },
  { kind: 'UNPROTECTED_GROUNDWATER', typeName: 'maaamet:pv_kaitsmata', shape: 'area', describe: () => ({ name: null, code: null, widthM: null, note: null }) },
  { kind: 'KARST', typeName: 'maaamet:geol_hydrogeoloogia_allikadkarstivormid_karstivali', shape: 'area',
    describe: (p) => ({ name: str(p.nimi), code: str(p.kood), widthM: null, note: str(p.kirjeldus) ?? str(p.objekt) }) },
  { kind: 'DRAINAGE_AREA', typeName: 'pta:msr_vork', shape: 'area',
    describe: (p) => ({ name: str(p.ehitise_nimi), code: str(p.ms_kood), widthM: null, note: str(p.nahtuse_seletus_lyhi) }) },
  { kind: 'DITCH', typeName: 'pta:msr_eesvool', shape: 'line',
    describe: (p) => ({ name: str(p.vnimi) ?? str(p.ehitise_nimi), code: str(p.ms_kood), widthM: null, note: str(p.nahtuse_seletus_lyhi) }) }
];
```

`src/server/restrictions/projection.ts`:

```ts
// src/server/restrictions/projection.ts — EPSG:3301 (L-EST97) ↔ WGS84 GeoJSON geomeetriatele.
import proj4 from 'proj4';
import * as turf from '@turf/turf';
import type { Geometry, Position } from 'geojson';

proj4.defs('EPSG:3301', '+proj=lcc +lat_1=59.33333333333334 +lat_2=58 +lat_0=57.51755393055556 +lon_0=24 +x_0=500000 +y_0=6375000 +ellps=GRS80 +towgs84=0,0,0,0,0,0,0 +units=m +no_defs');
const fwd = proj4('EPSG:3301', 'EPSG:4326');

export type Bbox3301 = [minX: number, minY: number, maxX: number, maxY: number];

type Fn = (p: Position) => Position;
function mapCoords(g: Geometry, fn: Fn): Geometry {
  const m = (c: unknown): unknown => (typeof (c as number[])[0] === 'number' ? fn(c as Position) : (c as unknown[]).map(m));
  if (g.type === 'GeometryCollection') return { ...g, geometries: g.geometries.map((x) => mapCoords(x, fn)) };
  return { ...g, coordinates: m(g.coordinates) } as Geometry;
}

export const toWgs84 = (g: Geometry): Geometry => mapCoords(g, (p) => fwd.forward([p[0], p[1]]));
export const toLest = (g: Geometry): Geometry => mapCoords(g, (p) => fwd.inverse([p[0], p[1]]));

/** WGS84 geomeetria ümbritsev ristkülik EPSG:3301-s, varuga meetrites. */
export function lestBbox(g: Geometry, marginM: number): Bbox3301 {
  const [minX, minY, maxX, maxY] = turf.bbox(toLest(g));
  return [minX - marginM, minY - marginM, maxX + marginM, maxY + marginM];
}
```

`src/server/restrictions/wfs.ts`:

```ts
// src/server/restrictions/wfs.ts — riigi WFS (GeoServer) GetFeature. WFS 1.1.0 + EPSG:3301: bbox telgede järjekord
// on ymin,xmin,ymax,xmax (2.0.0 + urn CRS andis tühja vastuse). Viga tuleb XML-ina (ows:ExceptionReport).
import type { Feature } from 'geojson';
import type { Bbox3301 } from './projection.ts';

export const WFS_URL = 'https://gsavalik.envir.ee/geoserver/ows';
const MAX_PAGES = 20;

export class WfsError extends Error {
  constructor(message: string) { super(message); this.name = 'WfsError'; }
}

export function buildGetFeatureUrl(typeName: string, [minX, minY, maxX, maxY]: Bbox3301, startIndex: number, pageSize: number): string {
  const u = new URL(WFS_URL);
  u.search = new URLSearchParams({
    service: 'WFS', version: '1.1.0', request: 'GetFeature', typeName, outputFormat: 'application/json',
    maxFeatures: String(pageSize), startIndex: String(startIndex), bbox: `${minY},${minX},${maxY},${maxX}`
  }).toString();
  return u.toString();
}

export async function fetchLayer(
  typeName: string, bbox: Bbox3301,
  opts: { fetchFn?: typeof fetch; pageSize?: number; timeoutMs?: number } = {}
): Promise<Feature[]> {
  const { fetchFn = fetch, pageSize = 1000, timeoutMs = 60_000 } = opts;
  const out: Feature[] = [];
  for (let page = 0; page < MAX_PAGES; page++) {
    let text: string;
    try {
      const res = await fetchFn(buildGetFeatureUrl(typeName, bbox, page * pageSize, pageSize), { signal: AbortSignal.timeout(timeoutMs) });
      text = await res.text();
      if (!res.ok) throw new WfsError(`${typeName}: HTTP ${res.status}`);
    } catch (e) {
      if (e instanceof WfsError) throw e;
      throw new WfsError(`${typeName}: ${(e as Error).message}`);
    }
    if (text.trimStart().startsWith('<')) {
      const msg = /<ows:ExceptionText>([\s\S]*?)<\/ows:ExceptionText>/.exec(text)?.[1]?.trim() ?? 'tundmatu viga';
      throw new WfsError(`${typeName}: ${msg}`);
    }
    let features: Feature[];
    try { features = (JSON.parse(text) as { features?: Feature[] }).features ?? []; }
    catch { throw new WfsError(`${typeName}: vastus pole JSON`); }
    out.push(...features.filter((f) => f.geometry));
    if (features.length < pageSize) return out;
  }
  throw new WfsError(`${typeName}: liiga palju objekte (> ${MAX_PAGES * pageSize})`);
}
```

- [ ] **Step 5: Testid läbi**

`SSH 'find src -name "._*" -delete; npx vitest run src/server/restrictions'` → PASS.

- [ ] **Step 6: Commit**

```bash
SSH 'git add src/server/restrictions && git commit -m "feat(restrictions): riigi WFS kihtide pärija ja allikad

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"'
```

---

### Task 3: Puhas arvutus

**Files:**
- Create: `src/server/restrictions/compute.ts`
- Test: `src/server/restrictions/compute.test.ts`

**Interfaces:**
- Consumes: `RestrictionKind`, `RestrictionSourceInfo`, `DEDUCTIBLE_KINDS`
- Produces:
  - `interface SourceFeature { kind: RestrictionKind; geometry: Geometry /*WGS84*/; info: RestrictionSourceInfo }`
  - `interface RestrictionRow { kind: RestrictionKind; areaHa: number; lengthM: number | null; geometry: Geometry; sources: RestrictionSourceInfo[] }`
  - `computeRestrictions(field: Polygon | MultiPolygon, seasonAreaHa: number, features: SourceFeature[]): { rows: RestrictionRow[]; usableAreaHa: number }`
  - `class InvalidGeometryError extends Error`, konstandid `DITCH_REACH_M = 10`

- [ ] **Step 1: Failivad testid** — `src/server/restrictions/compute.test.ts`:

```ts
// src/server/restrictions/compute.test.ts — lõikamine, liitmine, kraavid, kasutatav pindala.
import { describe, it, expect } from 'vitest';
import * as turf from '@turf/turf';
import type { Polygon } from 'geojson';
import { computeRestrictions, InvalidGeometryError, type SourceFeature } from './compute';

// ~100 m × ~100 m ruut 58,5° laiusel (1° lon ≈ 58,2 km; 1° lat ≈ 111,2 km)
const LON = 0.1 / 58.2, LAT = 0.1 / 111.2;
const rect = (x0: number, y0: number, x1: number, y1: number): Polygon => ({
  type: 'Polygon', coordinates: [[[25 + x0 * LON, 58.5 + y0 * LAT], [25 + x1 * LON, 58.5 + y0 * LAT], [25 + x1 * LON, 58.5 + y1 * LAT], [25 + x0 * LON, 58.5 + y1 * LAT], [25 + x0 * LON, 58.5 + y0 * LAT]]]
});
const FIELD = rect(0, 0, 1, 1); // ~1 ha
const info = (name: string) => ({ name, code: null, widthM: 10, note: null });
const sf = (kind: SourceFeature['kind'], geometry: SourceFeature['geometry'], name = 'x'): SourceFeature => ({ kind, geometry, info: info(name) });
const ha = (p: Polygon) => turf.area(p) / 10_000;

describe('computeRestrictions', () => {
  it('osaline kattuvus annab õige pindala ja kasutatava', () => {
    const r = computeRestrictions(FIELD, 1, [sf('WATER_PROTECTION', rect(0, 0, 0.1, 1), 'Oja')]);
    const w = r.rows.find((x) => x.kind === 'WATER_PROTECTION')!;
    expect(w.areaHa).toBeCloseTo(ha(rect(0, 0, 0.1, 1)), 2);
    expect(w.sources).toEqual([info('Oja')]);
    expect(r.usableAreaHa).toBeCloseTo(1 - w.areaHa, 2);
  });
  it('kattuvad vööndid ja keeluala ei lähe topelt', () => {
    const r = computeRestrictions(FIELD, 1, [
      sf('WATER_PROTECTION', rect(0, 0, 0.2, 1), 'A'),
      sf('WATER_PROTECTION', rect(0.1, 0, 0.3, 1), 'B'),
      sf('FERTILIZER_PPP_BAN', rect(0, 0, 0.3, 1), 'C')
    ]);
    expect(r.rows.find((x) => x.kind === 'WATER_PROTECTION')!.areaHa).toBeCloseTo(ha(rect(0, 0, 0.3, 1)), 2);
    expect(r.rows.find((x) => x.kind === 'WATER_PROTECTION')!.sources.map((s) => s.name)).toEqual(['A', 'B']);
    expect(r.usableAreaHa).toBeCloseTo(1 - ha(rect(0, 0, 0.3, 1)), 2);
  });
  it('põllust väljas olev objekt ei anna rida', () => {
    const r = computeRestrictions(FIELD, 1, [sf('KARST', rect(2, 2, 3, 3))]);
    expect(r.rows).toEqual([]);
    expect(r.usableAreaHa).toBe(1);
  });
  it('mittelahutatav liik ei vähenda kasutatavat', () => {
    const r = computeRestrictions(FIELD, 1, [sf('DRAINAGE_AREA', FIELD), sf('UNPROTECTED_GROUNDWATER', rect(0, 0, 0.5, 1))]);
    expect(r.rows.map((x) => x.kind).sort()).toEqual(['DRAINAGE_AREA', 'UNPROTECTED_GROUNDWATER']);
    expect(r.usableAreaHa).toBe(1);
  });
  it('kraav: sees, servas ≤ 10 m, kaugel', () => {
    const line = (y: number) => ({ type: 'LineString' as const, coordinates: [[25 - 0.5 * LON, 58.5 + y * LAT], [25 + 1.5 * LON, 58.5 + y * LAT]] });
    const inside = computeRestrictions(FIELD, 1, [sf('DITCH', line(0.5), 'Peakraav')]).rows[0];
    expect(inside.kind).toBe('DITCH');
    expect(inside.areaHa).toBe(0);
    expect(inside.lengthM!).toBeGreaterThan(115); expect(inside.lengthM!).toBeLessThan(125); // 100 m + 2 × 10 m puhver
    expect(computeRestrictions(FIELD, 1, [sf('DITCH', line(1.05))]).rows).toHaveLength(1); // 5 m servast
    expect(computeRestrictions(FIELD, 1, [sf('DITCH', line(1.5))]).rows).toHaveLength(0);  // 50 m servast
  });
  it('mitmeosaline põld', () => {
    const multi = { type: 'MultiPolygon' as const, coordinates: [rect(0, 0, 1, 1).coordinates, rect(3, 0, 4, 1).coordinates] };
    const r = computeRestrictions(multi, 2, [sf('WATER_PROTECTION', rect(0, 0, 4, 0.1))]);
    expect(r.rows[0].areaHa).toBeCloseTo(2 * ha(rect(0, 0, 1, 0.1)), 2);
  });
  it('iseennast lõikav põld parandatakse või visatakse InvalidGeometryError', () => {
    const bow: Polygon = { type: 'Polygon', coordinates: [[[25, 58.5], [25 + LON, 58.5 + LAT], [25 + LON, 58.5], [25, 58.5 + LAT], [25, 58.5]]] };
    let ok = false;
    try { computeRestrictions(bow, 1, [sf('KARST', FIELD)]); ok = true; } catch (e) { expect(e).toBeInstanceOf(InvalidGeometryError); ok = true; }
    expect(ok).toBe(true);
  });
  it('kasutatav ei lähe alla nulli', () => {
    expect(computeRestrictions(FIELD, 0.5, [sf('WATER_PROTECTION', FIELD)]).usableAreaHa).toBe(0);
  });
});
```

- [ ] **Step 2: Käivita, peab failima**

`SSH 'npx vitest run src/server/restrictions/compute.test.ts'` → FAIL (moodul puudub).

- [ ] **Step 3: Teostus** — `src/server/restrictions/compute.ts`:

```ts
// src/server/restrictions/compute.ts — põllu ja piirangukihtide lõikamine (WGS84, turf). Puhas funktsioon.
// Sama liigi tükid liidetakse (kattuvus üks kord); kasutatav = hooaja pindala − lahutatavate liikide ühend.
import * as turf from '@turf/turf';
import type { Feature, Geometry, LineString, MultiPolygon, Polygon } from 'geojson';
import { DEDUCTIBLE_KINDS, RESTRICTION_KINDS, type RestrictionKind, type RestrictionSourceInfo } from '../../types/restrictions.ts';

export const DITCH_REACH_M = 10;
const MIN_AREA_M2 = 1;
const MIN_LENGTH_M = 0.5;

export interface SourceFeature { kind: RestrictionKind; geometry: Geometry; info: RestrictionSourceInfo }
export interface RestrictionRow { kind: RestrictionKind; areaHa: number; lengthM: number | null; geometry: Geometry; sources: RestrictionSourceInfo[] }

export class InvalidGeometryError extends Error {
  constructor(message: string) { super(message); this.name = 'InvalidGeometryError'; }
}

type Area = Feature<Polygon | MultiPolygon>;
const round2 = (n: number) => Math.round(n * 100) / 100;

function repairField(g: Polygon | MultiPolygon): Area {
  try {
    const f = turf.cleanCoords(turf.feature(g)) as Area;
    if (turf.kinks(f).features.length === 0) return f;
    const parts = turf.flatten(f).features.flatMap((p) => turf.unkinkPolygon(p).features);
    const merged = parts.length === 1 ? parts[0] : turf.union(turf.featureCollection(parts));
    if (!merged) throw new Error('tühi');
    return merged as Area;
  } catch (e) {
    throw new InvalidGeometryError(`Põllu kuju on vigane: ${(e as Error).message}`);
  }
}

function unionAll(parts: Area[]): Area | null {
  if (!parts.length) return null;
  if (parts.length === 1) return parts[0];
  return turf.union(turf.featureCollection(parts)) as Area | null;
}

const uniqueInfos = (xs: RestrictionSourceInfo[]) => {
  const seen = new Set<string>();
  return xs.filter((x) => { const k = JSON.stringify(x); if (seen.has(k)) return false; seen.add(k); return true; });
};

/** Joone osad, mis jäävad ala sisse: tükeldatakse ala servaga, alles jäävad tükid, mille keskpunkt on sees. */
function clipLine(line: Feature<LineString>, area: Area): Feature<LineString>[] {
  const pieces = turf.flatten(area).features.flatMap((poly) => {
    const split = turf.lineSplit(line, turf.polygonToLine(poly) as Feature<LineString>).features;
    const segs = split.length ? split : [line];
    return segs.filter((s) => {
      const len = turf.length(s, { units: 'meters' });
      return len > 0 && turf.booleanPointInPolygon(turf.along(s, len / 2, { units: 'meters' }), poly);
    });
  });
  return pieces as Feature<LineString>[];
}

export function computeRestrictions(
  field: Polygon | MultiPolygon, seasonAreaHa: number, features: SourceFeature[]
): { rows: RestrictionRow[]; usableAreaHa: number } {
  const fieldF = repairField(field);
  const rows: RestrictionRow[] = [];
  const merged = new Map<RestrictionKind, Area>();

  for (const kind of RESTRICTION_KINDS) {
    const own = features.filter((f) => f.kind === kind);
    if (!own.length) continue;
    if (kind === 'DITCH') {
      const reach = turf.buffer(fieldF, DITCH_REACH_M, { units: 'meters' }) as Area;
      const segs: Feature<LineString>[] = [];
      const infos: RestrictionSourceInfo[] = [];
      for (const f of own) {
        const lines = turf.flatten(turf.feature(f.geometry)).features.filter((x) => x.geometry.type === 'LineString') as Feature<LineString>[];
        const inside = lines.flatMap((l) => clipLine(l, reach));
        if (inside.length) { segs.push(...inside); infos.push(f.info); }
      }
      const lengthM = segs.reduce((s, x) => s + turf.length(x, { units: 'meters' }), 0);
      if (lengthM < MIN_LENGTH_M) continue;
      rows.push({ kind, areaHa: 0, lengthM: Math.round(lengthM), geometry: { type: 'MultiLineString', coordinates: segs.map((s) => s.geometry.coordinates) }, sources: uniqueInfos(infos) });
      continue;
    }
    const pieces: Area[] = [];
    const infos: RestrictionSourceInfo[] = [];
    for (const f of own) {
      if (f.geometry.type !== 'Polygon' && f.geometry.type !== 'MultiPolygon') continue;
      let cut: Area | null;
      try { cut = turf.intersect(turf.featureCollection([fieldF, turf.cleanCoords(turf.feature(f.geometry)) as Area])) as Area | null; }
      catch (e) { throw new Error(`${kind}: lõikamine ebaõnnestus (${(e as Error).message})`); }
      if (cut && turf.area(cut) >= MIN_AREA_M2) { pieces.push(cut); infos.push(f.info); }
    }
    const m = unionAll(pieces);
    if (!m) continue;
    const areaM2 = turf.area(m);
    if (areaM2 < MIN_AREA_M2) continue;
    merged.set(kind, m);
    rows.push({ kind, areaHa: round2(areaM2 / 10_000), lengthM: null, geometry: m.geometry, sources: uniqueInfos(infos) });
  }

  const deduct = unionAll(DEDUCTIBLE_KINDS.map((k) => merged.get(k)).filter((x): x is Area => !!x));
  const deductHa = deduct ? turf.area(deduct) / 10_000 : 0;
  return { rows, usableAreaHa: Math.max(0, round2(seasonAreaHa - deductHa)) };
}
```

- [ ] **Step 4: Testid läbi**

`SSH 'find src -name "._*" -delete; npx vitest run src/server/restrictions/compute.test.ts'` → PASS. Kui kraavi pikkuse test jääb vahemikust välja, kontrolli `clipLine` lõikamist (`lineSplit` tagastab ilma lõikepunktita tühja kogu → kasutatakse tervet joont).

- [ ] **Step 5: Commit**

```bash
SSH 'git add src/server/restrictions/compute.ts src/server/restrictions/compute.test.ts && git commit -m "feat(restrictions): piirangute ja kasutatava pindala arvutus

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"'
```

---

### Task 4: Taustatöö, drenaažimärge, ajasti ja CLI

**Files:**
- Create: `src/server/restrictions/runner.ts`
- Modify: `src/server/prod.ts:15,77`, `src/server/tenantCli.ts` (päis + käsk)
- Test: `src/server/restrictions/runner.test.ts`

**Interfaces:**
- Consumes: `RESTRICTION_SOURCES`, `fetchLayer`, `lestBbox`, `toWgs84`, `computeRestrictions`, `SourceFeature`, Prisma mudelid Task 1-st, `prisma`, `authDb`, `runAsTenant`, `tenantTransaction` (`src/server/db.ts`), `licenseState`, `tallinnToday` (`src/server/license.ts`)
- Produces:
  - `type RunnerDeps = { now: () => Date; fetchLayer: (typeName: string, bbox: Bbox3301) => Promise<Feature[]> }`, `defaultRunnerDeps`
  - `seasonHash(geometry: unknown, areaHa: number): string`
  - `computeSeasonRestrictions(fieldSeasonId: number, deps?: RunnerDeps): Promise<'ok' | 'error'>` (ettevõtte kontekstis)
  - `pendingSeasonIds(now: Date): Promise<number[]>` (ettevõtte kontekstis; teeb ka sõrmejälje lühitee)
  - `resetSeasonRestrictions(fieldSeasonId: number): Promise<void>`
  - `syncFieldDrainage(fieldId: number): Promise<void>`
  - `runRestrictionsPass(deps?: RunnerDeps, opts?: { tenantId?: string; all?: boolean }): Promise<{ seasons: number; errors: number }>`
  - `startRestrictionsScheduler(): void`
  - konstandid `DRAINAGE_MIN_HA = 0.1`, `RETRY_AFTER_MS = 60 * 60_000`, `REFRESH_AFTER_MS = 7 * 24 * 60 * 60_000`

- [ ] **Step 1: Failivad testid** — `src/server/restrictions/runner.test.ts` (live-andmebaas, ajutine ettevõte; võltsitud `fetchLayer`):

```ts
// src/server/restrictions/runner.test.ts — live-andmebaas ajutise ettevõttega; riigi WFS asendatud võltsiga (EPSG:3301 objektid).
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { Feature, Polygon } from 'geojson';
import { prisma, authDb, runAsTenant, tenantTransaction } from '../db';
import { computeSeasonRestrictions, pendingSeasonIds, resetSeasonRestrictions, type RunnerDeps } from './runner';
import { toLest } from './projection';

const T = `test-tenant-restrictions-${process.pid}`;
const T2 = `test-tenant-restrictions2-${process.pid}`;
const run = <R>(fn: () => PromiseLike<R>, t = T): Promise<R> => runAsTenant(t, async () => await fn());
const LON = 0.1 / 58.2, LAT = 0.1 / 111.2;
const rect = (x0: number, y0: number, x1: number, y1: number): Polygon => ({
  type: 'Polygon', coordinates: [[[25 + x0 * LON, 58.5 + y0 * LAT], [25 + x1 * LON, 58.5 + y0 * LAT], [25 + x1 * LON, 58.5 + y1 * LAT], [25 + x0 * LON, 58.5 + y1 * LAT], [25 + x0 * LON, 58.5 + y0 * LAT]]]
});
const FIELD = rect(0, 0, 1, 1);
const lestFeature = (g: Polygon, props: Record<string, unknown>): Feature => ({ type: 'Feature', geometry: toLest(g), properties: props });

let layers: Record<string, Feature[]> = {};
let fail = false;
const deps: RunnerDeps = {
  now: () => new Date(),
  fetchLayer: async (typeName) => { if (fail) throw new Error(`${typeName}: HTTP 503`); return layers[typeName] ?? []; }
};

let fieldId = 0, oldSeason = 0, newSeason = 0, otherSeason = 0;

beforeAll(async () => {
  for (const t of [T, T2]) await authDb().tenant.create({ data: { id: t, name: 'Piirangute test' } });
  await run(async () => {
    const f = await prisma.field.create({ data: { num: '1', name: 'A', fieldCode: 'R1' } });
    fieldId = f.id;
    oldSeason = (await prisma.fieldSeason.create({ data: { fieldId, year: 2024, areaHa: 1, crop: 'Oder', geometry: FIELD } })).id;
    newSeason = (await prisma.fieldSeason.create({ data: { fieldId, year: 2025, areaHa: 1, crop: 'Oder', geometry: FIELD } })).id;
  });
  await run(async () => {
    const f = await prisma.field.create({ data: { num: '9', name: 'Z', fieldCode: 'R9' } });
    otherSeason = (await prisma.fieldSeason.create({ data: { fieldId: f.id, year: 2025, areaHa: 1, crop: 'Oder', geometry: FIELD } })).id;
  }, T2);
});

afterAll(async () => {
  for (const t of [T, T2]) {
    await run(async () => {
      await prisma.fieldSeasonRestriction.deleteMany({});
      await prisma.fieldSeason.deleteMany({});
      await prisma.field.deleteMany({});
    }, t).catch((e) => console.error('runner.test puhastus:', e));
    await authDb().tenant.delete({ where: { id: t } }).catch((e) => console.error('runner.test puhastus:', e));
  }
});

describe('computeSeasonRestrictions', () => {
  it('salvestab read, kasutatava pindala ja ei muuda updatedAt-i', async () => {
    layers = {
      'kitsendused:metsakas_kpois_RANNA_VOI_KALDA_VEEKAITSEVOOND': [lestFeature(rect(0, 0, 0.1, 1), { objekti_nimetus: 'Oja', ulatus_m: 10 })],
      'pta:msr_vork': [lestFeature(FIELD, { ehitise_nimi: 'Pakla II', ms_kood: '123', nahtuse_seletus_lyhi: 'reguleeriv võrk' })]
    };
    fail = false;
    const before = await run(() => prisma.fieldSeason.findUniqueOrThrow({ where: { id: newSeason } }));
    expect(await run(() => computeSeasonRestrictions(newSeason, deps))).toBe('ok');
    const s = await run(() => prisma.fieldSeason.findUniqueOrThrow({ where: { id: newSeason }, include: { restrictions: true } }));
    expect(s.updatedAt).toEqual(before.updatedAt);
    expect(s.restrictionsComputedAt).not.toBeNull();
    expect(s.usableAreaHa).toBeCloseTo(0.9, 1);
    expect(s.restrictions.map((r) => r.kind).sort()).toEqual(['DRAINAGE_AREA', 'WATER_PROTECTION']);
  });
  it('drenaažimärge tuleb viimase hooaja järgi', async () => {
    expect((await run(() => prisma.field.findUniqueOrThrow({ where: { id: fieldId } }))).drainageSystem).toBe(true);
    layers = {};
    await run(() => computeSeasonRestrictions(oldSeason, deps)); // vana hooaeg drenaažita — märge jääb
    expect((await run(() => prisma.field.findUniqueOrThrow({ where: { id: fieldId } }))).drainageSystem).toBe(true);
  });
  it('vea korral jääb eelmine tulemus ja salvestatakse viga', async () => {
    fail = true;
    expect(await run(() => computeSeasonRestrictions(newSeason, deps))).toBe('error');
    const s = await run(() => prisma.fieldSeason.findUniqueOrThrow({ where: { id: newSeason }, include: { restrictions: true } }));
    expect(s.restrictions).toHaveLength(2);
    expect(s.restrictionsError).toMatch(/503/);
    expect(s.restrictionsErrorAt).not.toBeNull();
    fail = false;
  });
});

describe('pendingSeasonIds', () => {
  it('viga ootab tunni; muudetud kuju on aegunud; sama kuju ainult märgitakse', async () => {
    await run(() => resetSeasonRestrictions(newSeason));
    expect(await run(() => pendingSeasonIds(new Date()))).toContain(newSeason);
    await run(() => computeSeasonRestrictions(newSeason, deps));
    expect(await run(() => pendingSeasonIds(new Date()))).not.toContain(newSeason);
    // salvestus sama kujuga (nagu põllu salvestus) → lühitee, mitte arvutus
    await run(() => prisma.fieldSeason.update({ where: { id: newSeason }, data: { notes: 'x' } }));
    expect(await run(() => pendingSeasonIds(new Date()))).not.toContain(newSeason);
    // kuju muutub → aegunud
    await run(() => prisma.fieldSeason.update({ where: { id: newSeason }, data: { geometry: rect(0, 0, 1, 0.5) } }));
    expect(await run(() => pendingSeasonIds(new Date()))).toContain(newSeason);
  });
  it('teise ettevõtte hooaegu ei näe', async () => {
    expect(await run(() => pendingSeasonIds(new Date()))).not.toContain(otherSeason);
  });
  it('vana arvutus jooksval/eelmisel aastal uueneb ainult esmaspäeva öösel', async () => {
    await run(() => computeSeasonRestrictions(newSeason, deps));
    await run(() => tenantTransaction((tx) => tx.$executeRaw`UPDATE field_seasons SET restrictions_computed_at = now() - interval '8 days', "updatedAt" = now() - interval '9 days', year = EXTRACT(YEAR FROM now())::int WHERE id = ${newSeason}`));
    const monday4 = new Date('2026-12-21T02:00:00Z'); // E 04:00 Tallinnas
    const tuesday4 = new Date('2026-12-22T02:00:00Z');
    expect(await run(() => pendingSeasonIds(monday4))).toContain(newSeason);
    expect(await run(() => pendingSeasonIds(tuesday4))).not.toContain(newSeason);
  });
});
```

- [ ] **Step 2: Käivita, peab failima**

`SSH 'npx vitest run src/server/restrictions/runner.test.ts'` → FAIL (moodul puudub).

- [ ] **Step 3: Teostus** — `src/server/restrictions/runner.ts`:

```ts
// src/server/restrictions/runner.ts — hooaja põllu piirangute arvutus ja salvestus, aegunute leidmine ja ajasti.
// Aegunud = arvutamata või updatedAt > restrictions_computed_at. Põllu salvestus kirjutab hooaja alati üle, seetõttu
// võrreldakse kuju + pindala sõrmejälge: sama → ainult aja märge. Vea korral jääb eelmine tulemus; uus katse tunni pärast.
// Tulemuse veerud kirjutatakse toore SQL-iga, et updatedAt/updatedBy (kasutaja muudatus) ei muutuks.
import { createHash } from 'crypto';
import type { Feature, MultiPolygon, Polygon } from 'geojson';
import { prisma, authDb, runAsTenant, tenantTransaction } from '../db.ts';
import { licenseState, tallinnToday } from '../license.ts';
import { RESTRICTION_SOURCES } from './sources.ts';
import { fetchLayer as wfsFetchLayer } from './wfs.ts';
import { lestBbox, toWgs84, type Bbox3301 } from './projection.ts';
import { computeRestrictions, type SourceFeature } from './compute.ts';

export const DRAINAGE_MIN_HA = 0.1;
export const RETRY_AFTER_MS = 60 * 60_000;
export const REFRESH_AFTER_MS = 7 * 24 * 60 * 60_000;
const BBOX_MARGIN_M = 20;
const PARALLEL = 2;
const PAUSE_MS = 200;
const TICK_MS = 2 * 60_000;
const MAX_ERROR_LEN = 500;

export type RunnerDeps = { now: () => Date; fetchLayer: (typeName: string, bbox: Bbox3301) => Promise<Feature[]> };
export const defaultRunnerDeps: RunnerDeps = { now: () => new Date(), fetchLayer: (t, b) => wfsFetchLayer(t, b) };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export const seasonHash = (geometry: unknown, areaHa: number): string =>
  createHash('sha1').update(JSON.stringify(geometry)).update(`|${areaHa}`).digest('hex');

async function fetchAll(bbox: Bbox3301, deps: RunnerDeps): Promise<SourceFeature[]> {
  const out: SourceFeature[] = [];
  const queue = [...RESTRICTION_SOURCES];
  const worker = async () => {
    for (let src = queue.shift(); src; src = queue.shift()) {
      const features = await deps.fetchLayer(src.typeName, bbox);
      for (const f of features) out.push({ kind: src.kind, geometry: toWgs84(f.geometry), info: src.describe((f.properties ?? {}) as Record<string, unknown>) });
      await sleep(PAUSE_MS);
    }
  };
  await Promise.all(Array.from({ length: PARALLEL }, worker));
  return out;
}

export async function syncFieldDrainage(fieldId: number): Promise<void> {
  const latest = await prisma.fieldSeason.findFirst({ where: { fieldId }, orderBy: { year: 'desc' }, select: { id: true, restrictionsComputedAt: true } });
  if (!latest?.restrictionsComputedAt) return;
  const row = await prisma.fieldSeasonRestriction.findUnique({ where: { fieldSeasonId_kind: { fieldSeasonId: latest.id, kind: 'DRAINAGE_AREA' } }, select: { areaHa: true } });
  const has = (row?.areaHa ?? 0) >= DRAINAGE_MIN_HA;
  await tenantTransaction((tx) => tx.$executeRaw`UPDATE fields SET "drainageSystem" = ${has} WHERE id = ${fieldId} AND "drainageSystem" IS DISTINCT FROM ${has}`);
}

export async function computeSeasonRestrictions(fieldSeasonId: number, deps: RunnerDeps = defaultRunnerDeps): Promise<'ok' | 'error'> {
  const s = await prisma.fieldSeason.findUniqueOrThrow({ where: { id: fieldSeasonId }, select: { id: true, fieldId: true, areaHa: true, geometry: true } });
  const now = deps.now();
  const hash = seasonHash(s.geometry, s.areaHa);
  let result: ReturnType<typeof computeRestrictions>;
  try {
    const g = s.geometry as unknown as Polygon | MultiPolygon;
    if (!g || (g.type !== 'Polygon' && g.type !== 'MultiPolygon')) throw new Error('Põllul pole kuju');
    result = computeRestrictions(g, s.areaHa, await fetchAll(lestBbox(g, BBOX_MARGIN_M), deps));
  } catch (err) {
    const msg = String((err as Error).message ?? err).slice(0, MAX_ERROR_LEN);
    console.error(`restrictions: hooaeg ${fieldSeasonId}:`, msg);
    await tenantTransaction((tx) => tx.$executeRaw`UPDATE field_seasons SET restrictions_error = ${msg}, restrictions_error_at = ${now} WHERE id = ${fieldSeasonId}`);
    return 'error';
  }
  await tenantTransaction(async (tx) => {
    await tx.fieldSeasonRestriction.deleteMany({ where: { fieldSeasonId } });
    if (result.rows.length) {
      await tx.fieldSeasonRestriction.createMany({
        data: result.rows.map((r) => ({ fieldSeasonId, kind: r.kind, areaHa: r.areaHa, lengthM: r.lengthM, geometry: r.geometry as object, sources: r.sources as object[], computedAt: now }))
      });
    }
    await tx.$executeRaw`UPDATE field_seasons SET usable_area_ha = ${result.usableAreaHa}, restrictions_computed_at = ${now},
      restrictions_geom_hash = ${hash}, restrictions_error = NULL, restrictions_error_at = NULL WHERE id = ${fieldSeasonId}`;
  });
  await syncFieldDrainage(s.fieldId);
  return 'ok';
}

/** Tühjendab arvutuse aja ja vea (käsitsi „Arvuta uuesti“). */
export async function resetSeasonRestrictions(fieldSeasonId: number): Promise<void> {
  await tenantTransaction((tx) => tx.$executeRaw`UPDATE field_seasons SET restrictions_computed_at = NULL, restrictions_error_at = NULL WHERE id = ${fieldSeasonId}`);
}

const isWeeklyWindow = (now: Date): boolean => {
  const t = new Date(now.toLocaleString('en-US', { timeZone: 'Europe/Tallinn' }));
  return t.getDay() === 1 && t.getHours() >= 3 && t.getHours() <= 6;
};

export async function pendingSeasonIds(now: Date): Promise<number[]> {
  const retryBefore = new Date(now.getTime() - RETRY_AFTER_MS);
  const refreshBefore = new Date(now.getTime() - REFRESH_AFTER_MS);
  const weekly = isWeeklyWindow(now);
  const minYear = Number(tallinnToday(now).slice(0, 4)) - 1;
  const rows = await tenantTransaction((tx) => tx.$queryRaw<{ id: number; year: number; geometry: unknown; areaHa: number; computed: Date | null; hash: string | null }[]>`
    SELECT id, year, geometry, "areaHa", restrictions_computed_at AS computed, restrictions_geom_hash AS hash
    FROM field_seasons
    WHERE (restrictions_error_at IS NULL OR restrictions_error_at < ${retryBefore})
      AND (restrictions_computed_at IS NULL OR "updatedAt" > restrictions_computed_at
           OR (${weekly} AND year >= ${minYear} AND restrictions_computed_at < ${refreshBefore}))
    ORDER BY year DESC, id`);
  const out: number[] = [];
  const touch: number[] = [];
  for (const r of rows) {
    // Nädalane uuendus ainult aknas; muul ajal otsustab sõrmejälg (sama kuju → ainult aja märge)
    const stale = !r.computed || (weekly && r.year >= minYear && r.computed < refreshBefore);
    if (!stale && r.hash === seasonHash(r.geometry, r.areaHa)) touch.push(r.id);
    else out.push(r.id);
  }
  if (touch.length) await tenantTransaction((tx) => tx.$executeRaw`UPDATE field_seasons SET restrictions_computed_at = ${now} WHERE id = ANY(${touch})`);
  return out;
}

let running = false;

export async function runRestrictionsPass(deps: RunnerDeps = defaultRunnerDeps, opts: { tenantId?: string; all?: boolean } = {}): Promise<{ seasons: number; errors: number }> {
  if (running) return { seasons: 0, errors: 0 };
  running = true;
  let seasons = 0, errors = 0;
  try {
    const now = deps.now();
    const today = tallinnToday(now);
    const licenses = await authDb().tenantLicense.findMany({ where: opts.tenantId ? { tenantId: opts.tenantId } : {}, select: { tenantId: true, modules: true, validUntil: true } });
    for (const l of licenses.filter((x) => !licenseState(x, today).readOnly)) {
      try {
        await runAsTenant(l.tenantId, async () => {
          const ids = opts.all ? (await prisma.fieldSeason.findMany({ select: { id: true }, orderBy: [{ year: 'desc' }, { id: 'asc' }] })).map((r) => r.id) : await pendingSeasonIds(now);
          for (const id of ids) {
            seasons++;
            if ((await computeSeasonRestrictions(id, deps)) === 'error') errors++;
          }
        });
      } catch (err) { console.error(`restrictions: ettevõte ${l.tenantId} ebaõnnestus:`, err); }
    }
  } finally {
    running = false;
  }
  return { seasons, errors };
}

export function startRestrictionsScheduler(): void {
  const tick = () => { runRestrictionsPass().catch((err) => console.error('restrictions pass failed:', err)); };
  setTimeout(tick, 5 * 60_000).unref(); // mitte kohe käivitusel (kiired taaskäivitused)
  setInterval(tick, TICK_MS).unref();
}
```

- [ ] **Step 4: Testid läbi**

`SSH 'find src -name "._*" -delete; npx vitest run src/server/restrictions'` → PASS. Kui `ANY(${touch})` annab tüübivea, kasuta `WHERE id IN (${Prisma.join(touch)})` (`import { Prisma } from '@prisma/client'`).

- [ ] **Step 5: Ajasti ja CLI**

`src/server/prod.ts`: impordi `import { startRestrictionsScheduler } from './restrictions/runner';` ja lisa `startWeatherScheduler();` järele `startRestrictionsScheduler();`.

`src/server/tenantCli.ts`: päisesse rida
```ts
//   npm run tenant -- restrictions:run [<ettevõtte-id>] [--all]  (põllupiirangud: aegunud hooajad; --all = kõik)
```
import `import { runRestrictionsPass } from './restrictions/runner';` ja käskude juurde (samas stiilis nagu `weather:load`):
```ts
    case 'restrictions:run': {
      const tenantId = args[1] && !args[1].startsWith('--') ? args[1] : undefined;
      const r = await runRestrictionsPass(undefined, { tenantId, all: args.includes('--all') });
      console.log(`Piirangud: ${r.seasons} hooaega, ${r.errors} viga`);
      break;
    }
```
(muutujate nimed `args` vms võta faili olemasolevast `switch`-ist).

- [ ] **Step 6: Tüübid ja commit**

```bash
SSH 'NODE_OPTIONS=--max-old-space-size=2048 npx tsc --noEmit -p tsconfig.app.json'
SSH 'git add src/server/restrictions src/server/prod.ts src/server/tenantCli.ts && git commit -m "feat(restrictions): taustaarvutus, drenaažimärge, ajasti ja CLI

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"'
```

---

### Task 5: API

**Files:**
- Create: `src/server/restrictions/restrictionsApi.ts`
- Modify: `src/server/apiHandler.ts` (~343 `fieldUpdateData`, ~600–660 master-fields GET, ~484 alamruuterid)
- Modify: `src/types/fieldRegister.ts` (`FieldYearlyRecord`), `src/services/api.ts`
- Test: `src/server/restrictions/restrictionsApi.test.ts`

**Interfaces:**
- Consumes: `computeSeasonRestrictions`, `resetSeasonRestrictions` (Task 4), `SeasonRestrictions`, `RestrictionItem` (Task 1)
- Produces:
  - `seasonRestrictionsSummary(fs: { id: number; usableAreaHa: number | null; restrictionsComputedAt: Date | null; restrictionsError: string | null; restrictionsErrorAt: Date | null; restrictions: { kind: string; areaHa: number; lengthM: number | null; sources: unknown }[] }): SeasonRestrictions`
  - `handleRestrictions(req, res, pathname, method): Promise<boolean>` — `GET /api/field-seasons/:id/restrictions` → `{ summary: SeasonRestrictions; geometries: { kind: RestrictionKind; geometry: Geometry }[] }`; `POST …/recompute` → sama pärast arvutust
  - `FieldYearlyRecord.restrictions?: SeasonRestrictions`, `FieldProperties.restrictions?: SeasonRestrictions`
  - `api.getSeasonRestrictions(id)`, `api.recomputeSeasonRestrictions(id)`: `Promise<SeasonRestrictionsDetail>`; tüüp `SeasonRestrictionsDetail` `src/types/restrictions.ts`-is

- [ ] **Step 1: Tüüp** — `src/types/restrictions.ts` lõppu:

```ts
/** Ühe hooaja piirangud koos põllu sisse jäävate tükkidega (põllu muutmise aken, kaardi viirutus). */
export interface SeasonRestrictionsDetail {
  summary: SeasonRestrictions;
  geometries: { kind: RestrictionKind; geometry: import('geojson').Geometry }[];
}
```

- [ ] **Step 2: Failiv test** — `src/server/restrictions/restrictionsApi.test.ts`:

```ts
// src/server/restrictions/restrictionsApi.test.ts — kokkuvõtte vormindus (puhas).
import { describe, it, expect } from 'vitest';
import { seasonRestrictionsSummary } from './restrictionsApi';

describe('seasonRestrictionsSummary', () => {
  it('vormindab kuupäevad ISO-ks ja järjestab liigid kindlas järjekorras', () => {
    const s = seasonRestrictionsSummary({
      id: 7, usableAreaHa: 9.5, restrictionsComputedAt: new Date('2026-12-14T10:00:00Z'), restrictionsError: null, restrictionsErrorAt: null,
      restrictions: [
        { kind: 'DITCH', areaHa: 0, lengthM: 320, sources: [] },
        { kind: 'WATER_PROTECTION', areaHa: 0.1, lengthM: null, sources: [{ name: 'Oja', code: null, widthM: 10, note: null }] }
      ]
    });
    expect(s).toEqual({
      fieldSeasonId: 7, usableAreaHa: 9.5, computedAt: '2026-12-14T10:00:00.000Z', error: null, errorAt: null,
      items: [
        { kind: 'WATER_PROTECTION', areaHa: 0.1, lengthM: null, sources: [{ name: 'Oja', code: null, widthM: 10, note: null }] },
        { kind: 'DITCH', areaHa: 0, lengthM: 320, sources: [] }
      ]
    });
  });
});
```

`SSH 'npx vitest run src/server/restrictions/restrictionsApi.test.ts'` → FAIL.

- [ ] **Step 3: Teostus** — `src/server/restrictions/restrictionsApi.ts`:

```ts
// src/server/restrictions/restrictionsApi.ts — hooaja põllupiirangud: vaatamine ja käsitsi ümberarvutus.
import type { IncomingMessage, ServerResponse } from 'http';
import type { Geometry } from 'geojson';
import { prisma } from '../db.ts';
import { json } from '../http.ts';
import { RESTRICTION_KINDS, type RestrictionKind, type RestrictionSourceInfo, type SeasonRestrictions, type SeasonRestrictionsDetail } from '../../types/restrictions.ts';
import { computeSeasonRestrictions, resetSeasonRestrictions } from './runner.ts';

type SummaryInput = {
  id: number; usableAreaHa: number | null; restrictionsComputedAt: Date | null; restrictionsError: string | null; restrictionsErrorAt: Date | null;
  restrictions: { kind: string; areaHa: number; lengthM: number | null; sources: unknown }[];
};

export function seasonRestrictionsSummary(fs: SummaryInput): SeasonRestrictions {
  const order = (k: string) => RESTRICTION_KINDS.indexOf(k as RestrictionKind);
  return {
    fieldSeasonId: fs.id,
    usableAreaHa: fs.usableAreaHa,
    computedAt: fs.restrictionsComputedAt?.toISOString() ?? null,
    error: fs.restrictionsError,
    errorAt: fs.restrictionsErrorAt?.toISOString() ?? null,
    items: [...fs.restrictions].sort((a, b) => order(a.kind) - order(b.kind))
      .map((r) => ({ kind: r.kind as RestrictionKind, areaHa: r.areaHa, lengthM: r.lengthM, sources: (r.sources ?? []) as RestrictionSourceInfo[] }))
  };
}

export const RESTRICTIONS_SELECT = {
  id: true, usableAreaHa: true, restrictionsComputedAt: true, restrictionsError: true, restrictionsErrorAt: true,
  restrictions: { select: { kind: true, areaHa: true, lengthM: true, sources: true } }
} as const;

async function detail(id: number): Promise<SeasonRestrictionsDetail | null> {
  const fs = await prisma.fieldSeason.findUnique({ where: { id }, select: { ...RESTRICTIONS_SELECT, restrictions: { select: { kind: true, areaHa: true, lengthM: true, sources: true, geometry: true } } } });
  if (!fs) return null;
  return { summary: seasonRestrictionsSummary(fs), geometries: fs.restrictions.map((r) => ({ kind: r.kind as RestrictionKind, geometry: r.geometry as unknown as Geometry })) };
}

const ROUTE = /^\/api\/field-seasons\/(\d+)\/restrictions(\/recompute)?$/;

export async function handleRestrictions(_req: IncomingMessage, res: ServerResponse, pathname: string, method: string): Promise<boolean> {
  const m = ROUTE.exec(pathname);
  if (!m) return false;
  const id = Number(m[1]);
  if (m[2] && method === 'POST') {
    if (!(await prisma.fieldSeason.findUnique({ where: { id }, select: { id: true } }))) { json(res, { error: 'Hooaega ei leitud' }, 404); return true; }
    await resetSeasonRestrictions(id);
    await computeSeasonRestrictions(id);
  } else if (m[2] || method !== 'GET') {
    json(res, { error: 'Meetod pole lubatud' }, 405);
    return true;
  }
  const d = await detail(id);
  if (!d) { json(res, { error: 'Hooaega ei leitud' }, 404); return true; }
  json(res, d);
  return true;
}
```

- [ ] **Step 4: Ühenda `apiHandler.ts`-iga**

1. Import: `import { handleRestrictions, seasonRestrictionsSummary, RESTRICTIONS_SELECT } from './restrictions/restrictionsApi.ts';`
2. `handleWeather` rea (~484) järele: `if (await handleRestrictions(req, res, pathname, method)) return;`
3. master-fields GET päringus `fieldSeasons` `include`-i lisa `restrictions: RESTRICTIONS_SELECT.restrictions` ja `history` kaardistusse (`geometry: fs.geometry` ette):
```ts
          restrictions: seasonRestrictionsSummary(fs),
```
(kui `fieldSeasons` kasutab `include`, on skalaarväljad `usableAreaHa` jt juba kaasas).
4. `saveMasterFieldItem` `fieldUpdateData`-st (~343) eemalda `drainageSystem: Boolean(item.drainageSystem),` — märge on nüüd tuletatud (Task 4). Uue põllu `create` saab Prisma vaikeväärtuse `false`.

- [ ] **Step 5: Klient**

`src/types/fieldRegister.ts` `FieldYearlyRecord`-isse `geometry` rea ette:
```ts
  restrictions?: SeasonRestrictions; // põllupiirangud ja kasutatav pindala (serverist; ainult lugemiseks)
```
koos `import type { SeasonRestrictions } from './restrictions';`.

`src/services/api.ts` (`getWeatherSeason` kõrvale, sama stiil):
```ts
  async getSeasonRestrictions(fieldSeasonId: number): Promise<SeasonRestrictionsDetail> {
    const res = await apiFetch(`/api/field-seasons/${fieldSeasonId}/restrictions`);
    if (!res.ok) throw new Error(await errorMessage(res, 'Piirangud pole saadaval'));
    return res.json();
  },
  async recomputeSeasonRestrictions(fieldSeasonId: number): Promise<SeasonRestrictionsDetail> {
    const res = await apiFetch(`/api/field-seasons/${fieldSeasonId}/restrictions/recompute`, { method: 'POST' });
    if (!res.ok) throw new Error(await errorMessage(res, 'Ümberarvutus ebaõnnestus'));
    return res.json();
  },
```
(import `SeasonRestrictionsDetail` `../types/restrictions`-ist; `apiFetch` POST-i kuju vaata faili teistest POST-idest).

Kaardi andmevoog (vajalik Task 6 viirutusele ja Task 7-le): `src/types/field.ts` `FieldProperties`-isse `restrictions?: SeasonRestrictions; // põllupiirangud (hooaja kokkuvõte)` + import; `src/types/fieldRegister.ts` `getFieldFeatureForYear` `properties`-isse `status` järele `restrictions: yearRecord.restrictions,` (fallback-objektil välja pole — jääb `undefined`).

- [ ] **Step 6: Testid, tüübid, commit**

```bash
SSH 'find src -name "._*" -delete; npx vitest run src/server/restrictions src/server/apiHandler && NODE_OPTIONS=--max-old-space-size=2048 npx tsc --noEmit -p tsconfig.app.json'
SSH 'git add -A src/server/restrictions src/server/apiHandler.ts src/types src/services/api.ts && git commit -m "feat(restrictions): API ja põldude vastusesse piirangute kokkuvõte

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"'
```

---

### Task 6: Kaardikihid ja valitud põllu viirutus

**Files:**
- Modify: `src/services/maaAmetLayers.ts`, `src/types/map.ts:19-37`, `src/lib/dataColors.ts:26-36`, `src/App.tsx:189-205,1410-1425`, `src/components/LayerControl.tsx:205-260`, `src/components/MapView.tsx:150,369-394` (+ valitud põllu efekt)
- Test: `src/services/maaAmetLayers.test.ts`

**Interfaces:**
- Consumes: `api.getSeasonRestrictions`, `FieldProperties.restrictions` (Task 5)
- Produces: `LayerVisibility.restrictions|restrictionsWater|restrictionsGroundwater|restrictionsKarst|drainage|drainageAreas|drainageDitches: boolean`; `RESTRICTION_WMS`, `wmsLayersFor(v: LayerVisibility, group: 'restrictions' | 'drainage'): string` (tühi string = kiht maha)

- [ ] **Step 1: Failiv test** — `src/services/maaAmetLayers.test.ts`:

```ts
import { describe, it, expect } from 'vitest';
import { wmsLayersFor } from './maaAmetLayers';

const base = { restrictions: true, restrictionsWater: true, restrictionsGroundwater: false, restrictionsKarst: true, drainage: true, drainageAreas: false, drainageDitches: true } as any;

describe('wmsLayersFor', () => {
  it('ühendab sisse lülitatud alamkihid', () => {
    expect(wmsLayersFor(base, 'restrictions')).toBe('kitsendused:metsakas_kpois_RANNA_VOI_KALDA_VEEKAITSEVOOND,kitsendused:metsakas_kpois_VAETISTE_JA_TAIMEKAITSEV_KEELD,maaamet:geol_hydrogeoloogia_allikadkarstivormid_karstivali');
    expect(wmsLayersFor(base, 'drainage')).toBe('pta:msr_eesvool');
  });
  it('rühm väljas → tühi', () => {
    expect(wmsLayersFor({ ...base, drainage: false }, 'drainage')).toBe('');
  });
});
```
`SSH 'npx vitest run src/services/maaAmetLayers.test.ts'` → FAIL.

- [ ] **Step 2: Teostus**

`src/types/map.ts` `LayerVisibility` lõppu:
```ts
  restrictions: boolean;            // Piirangud (riigi kihid)
  restrictionsWater: boolean;       // Piirangud → Veekaitsevööndid ja keelualad
  restrictionsGroundwater: boolean; // Piirangud → Kaitsmata põhjavesi
  restrictionsKarst: boolean;       // Piirangud → Karstiväljad
  drainage: boolean;                // Maaparandus
  drainageAreas: boolean;           // Maaparandus → Drenaažiga alad
  drainageDitches: boolean;         // Maaparandus → Kraavid ja eesvoolud
```

`src/services/maaAmetLayers.ts` lõppu:
```ts
import type { LayerVisibility } from '../types/map';

/** Põllupiirangute ja maaparanduse WMS (sama server mis kataster ja serveri arvutus, src/server/restrictions/sources.ts). */
export const RESTRICTION_WMS = {
  url: 'https://gsavalik.envir.ee/geoserver/ows',
  format: 'image/png',
  transparent: true,
  version: '1.1.1',
  minZoom: 12,
  maxZoom: 20,
  attribution: '&copy; <a href="https://geoportaal.maaruum.ee" target="_blank" rel="noreferrer">Maa- ja Ruumiamet</a>, Keskkonnaagentuur'
};

const RESTRICTION_LAYERS: Record<'restrictions' | 'drainage', [keyof LayerVisibility, string[]][]> = {
  restrictions: [
    ['restrictionsWater', ['kitsendused:metsakas_kpois_RANNA_VOI_KALDA_VEEKAITSEVOOND', 'kitsendused:metsakas_kpois_VAETISTE_JA_TAIMEKAITSEV_KEELD']],
    ['restrictionsGroundwater', ['maaamet:pv_kaitsmata']],
    ['restrictionsKarst', ['maaamet:geol_hydrogeoloogia_allikadkarstivormid_karstivali']]
  ],
  drainage: [
    ['drainageAreas', ['pta:msr_vork']],
    ['drainageDitches', ['pta:msr_eesvool']]
  ]
};

/** Rühma WMS `layers` parameeter; tühi string = kiht kaardilt maha. */
export function wmsLayersFor(v: LayerVisibility, group: 'restrictions' | 'drainage'): string {
  if (!v[group]) return '';
  return RESTRICTION_LAYERS[group].filter(([k]) => v[k]).flatMap(([, l]) => l).join(',');
}
```
(`import` vii faili algusesse).

`src/lib/dataColors.ts` `LAYER_SWATCH`-i: `restrictions: '#2563eb',` ja `drainage: '#0891b2',` (vali enne `ui-audit` jooksutamist riigi serveri pildi järgi: `curl` GetMap Step 6-s ja vaata värvi; kui erineb, muuda).

`src/App.tsx` `DEFAULT_VISIBILITY`-sse: `restrictions: false, restrictionsWater: true, restrictionsGroundwater: true, restrictionsKarst: true, drainage: false, drainageAreas: true, drainageDitches: true,` ning asukoha valimise režiimi (~1414) objekti `restrictions: false, drainage: false,`.

`src/components/LayerControl.tsx` „Mullaproovid“ `LayerRow` järele (sama muster nagu Põllud alamvalikutega):
```tsx
            <LayerRow swatch={LAYER_SWATCH.restrictions} label="Piirangud" checked={visibility.restrictions} onToggle={() => onToggleLayer('restrictions')}>
              {visibility.restrictions && (
                <div className={LAYER_SUB_OPTIONS}>
                  <CheckboxField className={LAYER_OPTION} checked={visibility.restrictionsWater} onCheckedChange={() => onToggleLayer('restrictionsWater')} label="Veekaitsevööndid ja keelualad" />
                  <CheckboxField className={LAYER_OPTION} checked={visibility.restrictionsGroundwater} onCheckedChange={() => onToggleLayer('restrictionsGroundwater')} label="Kaitsmata põhjavesi" />
                  <CheckboxField className={LAYER_OPTION} checked={visibility.restrictionsKarst} onCheckedChange={() => onToggleLayer('restrictionsKarst')} label="Karstiväljad" />
                  <span className={LAYER_SUBTEXT}>Nähtav suurendusel 12+</span>
                </div>
              )}
            </LayerRow>
            <LayerRow swatch={LAYER_SWATCH.drainage} label="Maaparandus" checked={visibility.drainage} onToggle={() => onToggleLayer('drainage')}>
              {visibility.drainage && (
                <div className={LAYER_SUB_OPTIONS}>
                  <CheckboxField className={LAYER_OPTION} checked={visibility.drainageAreas} onCheckedChange={() => onToggleLayer('drainageAreas')} label="Drenaažiga alad" />
                  <CheckboxField className={LAYER_OPTION} checked={visibility.drainageDitches} onCheckedChange={() => onToggleLayer('drainageDitches')} label="Kraavid ja eesvoolud" />
                </div>
              )}
            </LayerRow>
```
(kui Põllud-rida kasutab teistsugust tingimust alamvalikute näitamiseks, järgi seda).

`src/components/MapView.tsx`: katastri efekti (~369–394) järele uus efekt, üks WMS kiht rühma kohta:
```tsx
  const restrictionWmsRef = useRef<Record<'restrictions' | 'drainage', L.TileLayer.WMS | null>>({ restrictions: null, drainage: null });
  const restrictionLayers = wmsLayersFor(visibility, 'restrictions');
  const drainageLayers = wmsLayersFor(visibility, 'drainage');
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    for (const [group, layers] of [['restrictions', restrictionLayers], ['drainage', drainageLayers]] as const) {
      const cur = restrictionWmsRef.current[group];
      if (!layers) { if (cur && map.hasLayer(cur)) map.removeLayer(cur); continue; }
      if (!cur) {
        restrictionWmsRef.current[group] = L.tileLayer.wms(RESTRICTION_WMS.url, { ...RESTRICTION_WMS, layers }).addTo(map);
      } else {
        cur.setParams({ layers } as L.WMSParams);
        if (!map.hasLayer(cur)) cur.addTo(map);
      }
    }
  }, [restrictionLayers, drainageLayers, visibility.baseMap]);
```
(kaardi viite nimi — `mapRef`/`mapInstance` — võta katastri efektist; import `RESTRICTION_WMS, wmsLayersFor`).

Valitud põllu viirutus — samas failis, efekt, mis sõltub valitud põllust:
```tsx
  const hatchLayerRef = useRef<L.GeoJSON | null>(null);
  const selectedSeasonId = selectedField?.properties.restrictions?.fieldSeasonId ?? null;
  useEffect(() => {
    const map = mapRef.current;
    hatchLayerRef.current?.remove();
    hatchLayerRef.current = null;
    if (!map || !selectedSeasonId || !visibility.fields) return;
    let cancelled = false;
    api.getSeasonRestrictions(selectedSeasonId).then((d) => {
      if (cancelled) return;
      const deducted = d.geometries.filter((g) => g.kind === 'WATER_PROTECTION' || g.kind === 'FERTILIZER_PPP_BAN');
      if (!deducted.length) return;
      hatchLayerRef.current = L.geoJSON({ type: 'FeatureCollection', features: deducted.map((g) => ({ type: 'Feature', geometry: g.geometry, properties: {} })) } as any, {
        interactive: false,
        style: { color: '#dc2626', weight: 1, dashArray: '3 3', fillColor: 'url(#restriction-hatch)', fillOpacity: 1 }
      }).addTo(map);
    }).catch(() => { /* viirutus on lisainfo; vea korral jääb ära */ });
    return () => { cancelled = true; };
  }, [selectedSeasonId, visibility.fields]);
```
ja komponendi JSX-i (kaardi konteineri sisse, üks kord) SVG muster:
```tsx
      <svg width="0" height="0" className="absolute" aria-hidden="true">
        <defs>
          <pattern id="restriction-hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <rect width="6" height="6" fill="rgba(220,38,38,0.12)" />
            <line x1="0" y1="0" x2="0" y2="6" stroke="#dc2626" strokeWidth="2" />
          </pattern>
        </defs>
      </svg>
```

- [ ] **Step 3: Testid ja audit**

```bash
SSH 'find src -name "._*" -delete; npx vitest run src/services/maaAmetLayers.test.ts && npm run ui-audit && NODE_OPTIONS=--max-old-space-size=2048 npx tsc --noEmit -p tsconfig.app.json'
```
Oodatud: PASS, ui-audit ilma uute vigadeta.

- [ ] **Step 4: Commit**

```bash
SSH 'git add src/services/maaAmetLayers.ts src/services/maaAmetLayers.test.ts src/types/map.ts src/lib/dataColors.ts src/App.tsx src/components/LayerControl.tsx src/components/MapView.tsx && git commit -m "feat(map): piirangute ja maaparanduse kaardikihid, valitud põllu viirutus

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"'
```

---

### Task 7: Põllu kaart, muutmise aken ja põldude tabel

**Files:**
- Create: `src/services/restrictionsFormat.ts`, `src/components/FieldRestrictionsSection.tsx`
- Modify: `src/types/field.ts` (`FieldProperties`), `src/types/fieldRegister.ts` (`getFieldFeatureForYear`), `src/components/FieldMapCard.tsx:39-41`, `src/components/FieldEditDialog.tsx:36,620-640`, `src/components/FieldsTableView.tsx` (~200–210 CSV, ~337–353 päis, read, ~420–440 jalus)
- Test: `src/services/restrictionsFormat.test.ts`

**Interfaces:**
- Consumes: `SeasonRestrictions`, `RESTRICTION_LABEL`, `RESTRICTION_SHORT`, `api.getSeasonRestrictions`, `api.recomputeSeasonRestrictions`
- Produces: `restrictionSummaryLine(r: SeasonRestrictions | undefined): string`, `sourceText(s: RestrictionSourceInfo): string`, `showUsable(areaHa: number, r: SeasonRestrictions | undefined): boolean`, `restrictionCsvColumns(r): (number | string)[]`, `RESTRICTION_CSV_HEADERS: string[]`

- [ ] **Step 1: Failiv test** — `src/services/restrictionsFormat.test.ts`:

```ts
import { describe, it, expect } from 'vitest';
import { restrictionSummaryLine, sourceText, showUsable, restrictionCsvColumns, RESTRICTION_CSV_HEADERS } from './restrictionsFormat';
import type { SeasonRestrictions } from '../types/restrictions';

const r: SeasonRestrictions = {
  fieldSeasonId: 1, usableAreaHa: 9.9, computedAt: '2026-12-14T10:00:00Z', error: null, errorAt: null,
  items: [
    { kind: 'WATER_PROTECTION', areaHa: 0.1, lengthM: null, sources: [{ name: 'Oja', code: null, widthM: 10, note: 'Ranna või kalda veekaitsevöönd' }] },
    { kind: 'UNPROTECTED_GROUNDWATER', areaHa: 1.2, lengthM: null, sources: [] },
    { kind: 'DRAINAGE_AREA', areaHa: 8.4, lengthM: null, sources: [{ name: 'Pakla II', code: '6105', widthM: null, note: 'reguleeriv võrk' }] },
    { kind: 'DITCH', areaHa: 0, lengthM: 320, sources: [] }
  ]
};

describe('restrictionsFormat', () => {
  it('kokkuvõtte rida', () => {
    expect(restrictionSummaryLine(r)).toBe('Veekaitse 0,10 ha · Põhjavesi 1,20 ha · Drenaaž 8,40 ha · Kraavid 320 m');
    expect(restrictionSummaryLine(undefined)).toBe('');
  });
  it('allika tekst', () => {
    expect(sourceText(r.items[0].sources[0])).toBe('Oja, 10 m');
    expect(sourceText(r.items[2].sources[0])).toBe('Pakla II (6105)');
  });
  it('kasutatav ainult kui erineb', () => {
    expect(showUsable(10, r)).toBe(true);
    expect(showUsable(9.9, r)).toBe(false);
    expect(showUsable(10, undefined)).toBe(false);
  });
  it('CSV veerud liikide järjekorras', () => {
    expect(RESTRICTION_CSV_HEADERS[0]).toBe('Kasutatav (ha)');
    expect(restrictionCsvColumns(r)).toEqual([9.9, 0.1, '', 1.2, '', 8.4, 320]);
    expect(restrictionCsvColumns(undefined)).toEqual(['', '', '', '', '', '', '']);
  });
});
```
`SSH 'npx vitest run src/services/restrictionsFormat.test.ts'` → FAIL.

- [ ] **Step 2: Teostus** — `src/services/restrictionsFormat.ts`:

```ts
// src/services/restrictionsFormat.ts — põllupiirangute tekstid (põllu kaart, muutmise aken, tabel, CSV).
import { formatQty } from './units';
import { RESTRICTION_KINDS, RESTRICTION_LABEL, RESTRICTION_SHORT, type RestrictionSourceInfo, type SeasonRestrictions } from '../types/restrictions';

const qty = (n: number) => `${formatQty(n)} ha`;

export function restrictionSummaryLine(r: SeasonRestrictions | undefined): string {
  if (!r) return '';
  return r.items.map((i) => `${RESTRICTION_SHORT[i.kind]} ${i.kind === 'DITCH' ? `${Math.round(i.lengthM ?? 0)} m` : qty(i.areaHa)}`).join(' · ');
}

export function sourceText(s: RestrictionSourceInfo): string {
  const head = [s.name, s.code ? `(${s.code})` : null].filter(Boolean).join(' ');
  return [head || s.note, s.widthM ? `${s.widthM} m` : null].filter(Boolean).join(', ');
}

export function showUsable(areaHa: number, r: SeasonRestrictions | undefined): boolean {
  return r?.usableAreaHa != null && Math.abs(r.usableAreaHa - areaHa) >= 0.005;
}

export const RESTRICTION_CSV_HEADERS = ['Kasutatav (ha)', ...RESTRICTION_KINDS.map((k) => (k === 'DITCH' ? `${RESTRICTION_LABEL[k]} (m)` : `${RESTRICTION_LABEL[k]} (ha)`))];

export function restrictionCsvColumns(r: SeasonRestrictions | undefined): (number | string)[] {
  const byKind = new Map(r?.items.map((i) => [i.kind, i]) ?? []);
  return [r?.usableAreaHa ?? '', ...RESTRICTION_KINDS.map((k) => {
    const i = byKind.get(k);
    return i ? (k === 'DITCH' ? Math.round(i.lengthM ?? 0) : i.areaHa) : '';
  })];
}
```
`formatQty` peab andma `0,10` kujul (kontrolli `src/services/units.ts`; kui annab muu kuju, kohanda testi ootust, mitte vormindajat).

- [ ] **Step 3: Andmevoog** — tehtud Task 5 Step 5-s (`FieldProperties.restrictions`); kontrolli, et on olemas.

- [ ] **Step 4: Põllu kaart** — `src/components/FieldMapCard.tsx` „Pindala“ `KeyValueRow` järele:

```tsx
        {showUsable(p.areaHa || 0, p.restrictions) && (
          <KeyValueRow label="Kasutatav"><strong>{formatQty(p.restrictions!.usableAreaHa!)}</strong> ha</KeyValueRow>
        )}
        {restrictionSummaryLine(p.restrictions) && (
          <div className="text-sm text-muted-foreground">{restrictionSummaryLine(p.restrictions)}</div>
        )}
```
(import `showUsable, restrictionSummaryLine` `../services/restrictionsFormat`-ist).

- [ ] **Step 5: Muutmise akna plokk** — `src/components/FieldRestrictionsSection.tsx`:

```tsx
// src/components/FieldRestrictionsSection.tsx — hooaja põllupiirangud: liigid, allikad, arvutuse aeg, ümberarvutus.
import React, { useEffect, useState } from 'react';
import { ShieldAlert, RefreshCw } from 'lucide-react';
import { api } from '../services/api';
import { formatQty } from '../services/units';
import { formatDateTimeTallinn } from '../services/dateFormat';
import { sourceText } from '../services/restrictionsFormat';
import { RESTRICTION_LABEL, type SeasonRestrictions } from '../types/restrictions';
import { Button, HelpHint, SectionTitle, Table, TableBody, TableCell, TableHead, TableHeader, TableRow, detailSectionClass, notesTextClass } from './ui';

interface Props { fieldSeasonId: number | undefined; onUpdated?: (r: SeasonRestrictions) => void }

export const FieldRestrictionsSection: React.FC<Props> = ({ fieldSeasonId, onUpdated }) => {
  const [r, setR] = useState<SeasonRestrictions | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setR(null); setError(null);
    if (!fieldSeasonId) return;
    let cancelled = false;
    api.getSeasonRestrictions(fieldSeasonId)
      .then((d) => { if (!cancelled) setR(d.summary); })
      .catch((e) => { if (!cancelled) setError(e.message || 'Piirangud pole saadaval'); });
    return () => { cancelled = true; };
  }, [fieldSeasonId]);
  if (!fieldSeasonId) return null;

  const recompute = async () => {
    setBusy(true); setError(null);
    try { const d = await api.recomputeSeasonRestrictions(fieldSeasonId); setR(d.summary); onUpdated?.(d.summary); }
    catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  };

  return (
    <section className={detailSectionClass}>
      <SectionTitle ruled>
        <ShieldAlert size={14} />
        <span>Piirangud</span>
        <HelpHint helpKey="fields.restrictions" inline />
        <Button type="button" variant="ghost" size="sm" className="ml-auto" disabled={busy} onClick={recompute}>
          <RefreshCw size={12} /><span>{busy ? 'Arvutan…' : 'Arvuta uuesti'}</span>
        </Button>
      </SectionTitle>
      {error && <p className={notesTextClass}>{error}</p>}
      {r && !r.computedAt && !r.error && <p className={notesTextClass}>Arvutamata — tulemus tekib mõne minuti jooksul.</p>}
      {r?.error && (
        <p className={notesTextClass}>
          Viimane arvutus ebaõnnestus ({formatDateTimeTallinn(r.errorAt)}): {r.error}
          {r.computedAt && <> Näidatud on tulemus {formatDateTimeTallinn(r.computedAt)} seisuga.</>}
        </p>
      )}
      {r?.computedAt && (
        r.items.length === 0
          ? <p className={notesTextClass}>Põllul piiranguid ega maaparandust pole.</p>
          : (
            <Table>
              <TableHeader>
                <TableRow><TableHead>Liik</TableHead><TableHead numeric>Ulatus</TableHead><TableHead>Allikas</TableHead></TableRow>
              </TableHeader>
              <TableBody>
                {r.items.map((i) => (
                  <TableRow key={i.kind}>
                    <TableCell>{RESTRICTION_LABEL[i.kind]}</TableCell>
                    <TableCell numeric>{i.kind === 'DITCH' ? `${Math.round(i.lengthM ?? 0)} m` : `${formatQty(i.areaHa)} ha`}</TableCell>
                    <TableCell>{i.sources.map(sourceText).filter(Boolean).join('; ') || '—'}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )
      )}
      {r?.computedAt && (
        <p className={notesTextClass}>
          {r.usableAreaHa != null && <>Kasutatav pindala {formatQty(r.usableAreaHa)} ha. </>}
          Arvutatud {formatDateTimeTallinn(r.computedAt)}. Etiketipõhised puhvrid (nt SPe3) pole arvestatud.
        </p>
      )}
    </section>
  );
};
```
(kui `detailSectionClass`/`notesTextClass`/`HelpHint` ekspordi nimed `./ui`-s erinevad, võta `WeatherSeasonSection.tsx`-ist kasutusel olevad).

`src/components/FieldEditDialog.tsx`:
- `DRAINAGE_AUTO_HINT` (rida 36) → `'Tuleb maaparandussüsteemide andmetest automaatselt (viimase hooaja põld, vähemalt 0,1 ha drenaažiga alal).'`; drenaaživälja `placeholder` → `'Ei'`; väärtus `field.drainageSystem ? 'Jah' : 'Ei'`.
- `WeatherSeasonSection` ploki järele:
```tsx
      <div className={INSIGHTS_CLASS}>
        <FieldRestrictionsSection fieldSeasonId={seasonRec?.fieldSeasonId} />
      </div>
```
(import `FieldRestrictionsSection`).

- [ ] **Step 6: Põldude tabel** — `src/components/FieldsTableView.tsx`:
- Päisesse „Kultuur“ ette: `<TableHead numeric title="Pindala miinus veekaitsevööndid ja keelualad">Kasutatav</TableHead>`.
- Ridadesse samale kohale: `<TableCell numeric>{rec.restrictions?.usableAreaHa != null ? fmtHa(rec.restrictions.usableAreaHa) : '—'}</TableCell>` (`rec` = rea hooaja kirje; vaata pindala lahtri muutujat).
- `totals` (~191) lisa `usableHa: acc.usableHa + (r.rec.restrictions?.usableAreaHa ?? r.rec.areaHa ?? 0)` ja algväärtusse `usableHa: 0`; jaluses samale veerule `<strong className="tabular-nums">{fmtHa(totals.usableHa)} ha</strong>`.
- CSV (~202): `headers`-i lõppu `...RESTRICTION_CSV_HEADERS`, iga rea lõppu `...restrictionCsvColumns(r.rec.restrictions)`.

- [ ] **Step 7: Testid, audit, ekraanipildid**

```bash
SSH 'find src -name "._*" -delete; npx vitest run src/services/restrictionsFormat.test.ts && npm run ui-audit && NODE_OPTIONS=--max-old-space-size=2048 npx tsc --noEmit -p tsconfig.app.json'
```
Ekraanipildid (`scripts/shot.mts` serveris, hele + tume): põllu kaart, muutmise aken, põldude tabel — pärast Task 9 esimest täitmist testkliendil, et numbrid oleksid olemas.

- [ ] **Step 8: Commit**

```bash
SSH 'git add src/services/restrictionsFormat.ts src/services/restrictionsFormat.test.ts src/components/FieldRestrictionsSection.tsx src/components/FieldMapCard.tsx src/components/FieldEditDialog.tsx src/components/FieldsTableView.tsx src/types && git commit -m "feat(fields): piirangud ja kasutatav pindala põllu kaardil, aknas ja tabelis

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"'
```

---

### Task 8: AI ühendus

**Files:**
- Modify: `src/server/mcp/tools/fields.ts` (`get_field` ~87–140; `list_fields` ~49–85)
- Modify: `src/server/mcp/instructions.ts:12`
- Test: `src/server/mcp/mcp.test.ts` (olemasolev `get_field` test)

**Interfaces:**
- Consumes: `RESTRICTIONS_SELECT`, `seasonRestrictionsSummary` (Task 5), `RESTRICTION_LABEL`
- Produces: `get_field` vastuses `restrictions: { usableAreaHa, computedAt, error, items: [{ kind, label, areaHa, lengthM, sources }] }`; `list_fields` ridadel `usableAreaHa`

- [ ] **Step 1: Failiv test** — `mcp.test.ts` olemasolevasse `get_field` testi (või uus `it` samas `describe`-is, sama testettevõtte abil) lisa:

```ts
    expect(out.restrictions).toEqual({ usableAreaHa: null, computedAt: null, error: null, items: [] });
```
(`out` = `get_field` tulemuse JSON selles testis; testi hooaeg on arvutamata).
`SSH 'npx vitest run src/server/mcp/mcp.test.ts -t get_field'` → FAIL.

- [ ] **Step 2: Teostus**

`get_field` `include`-i: `restrictions: RESTRICTIONS_SELECT.restrictions,` ja vastusesse `drainage` rea järele:
```ts
        restrictions: (() => {
          const r = seasonRestrictionsSummary(s);
          return {
            usableAreaHa: round2(r.usableAreaHa), computedAt: r.computedAt ? fmtDateTime(r.computedAt) : null, error: r.error,
            items: r.items.map((i) => ({ kind: i.kind, label: RESTRICTION_LABEL[i.kind], areaHa: round2(i.areaHa), lengthM: i.lengthM, sources: i.sources }))
          };
        })(),
```
(`fmtDateTime` — kasuta `src/server/mcp/format.ts` olemasolevat kuupäev-kellaaja vormindajat; kui seda pole, `fmtDate`).
`list_fields` `select`-i `usableAreaHa: true` ja reale `usableAreaHa: round2(r.usableAreaHa),`.

`instructions.ts` rea 12 (Põld ja hooaja põld) lõppu:
```
 Hooaja põllul on piirangud (get_field.restrictions): riigi avalikest kihtidest arvutatud veekaitsevöönd ja väetise/taimekaitsevahendi keeluala (lahutatakse — usableAreaHa = pindala miinus nende ühend), kaitsmata põhjavesi ja karst (piiratud osa toimeaineid, ei lahutata), drenaažiga ala ja kraavid põllu 10 m sees (teadmiseks). Uuendatakse kuju muutumisel ja kord nädalas; error tähendab, et näidatud on viimane õnnestunud tulemus. Etiketipõhised puhvrid (SPe3 jms) pole arvestatud — ütle seda, kui küsitakse pritsimise kohta.
```

- [ ] **Step 3: Testid läbi**

`SSH 'find src -name "._*" -delete; npx vitest run src/server/mcp'` → PASS (ka `instructions.test.ts`: pikkuse piir ja tööriistade nimed; uut tööriista ei lisandu).

- [ ] **Step 4: Commit**

```bash
SSH 'git add src/server/mcp && git commit -m "feat(mcp): põllupiirangud ja kasutatav pindala põldude tööriistades

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"'
```

---

### Task 9: Juhend, muudatuste nimekiri, esimene täitmine, kontroll ja live

**Files:**
- Modify: `src/help/helpRegistry.ts`
- Create: `docs/juhend/spots/fields.restrictions.html`
- Modify: `changelog/unreleased.jsonl` (`npm run note` kaudu)

- [ ] **Step 1: `?`-ikoon** — `src/help/helpRegistry.ts` `fields.register.*` kirjete juurde:

```ts
  'fields.restrictions': { area: 'Põllud', label: 'Piirangud', where: 'Põllud → põllu muutmise aken → Piirangud', guideLink: 'guide.fields' },
```

`docs/juhend/spots/fields.restrictions.html`:
```html
<p>Teris arvutab iga hooaja põllu kohta riigi avalikest kaardikihtidest (Maa- ja Ruumiamet, Keskkonnaagentuur), mitu hektarit jääb piirangutesse.</p>
<ul>
  <li><strong>Veekaitsevöönd</strong> ja <strong>väetise ja taimekaitsevahendi keeluala</strong> — seal on väetise ja taimekaitsevahendi kasutamine keelatud; need lahutatakse ja tulemus on <strong>kasutatav pindala</strong>.</li>
  <li><strong>Kaitsmata põhjavesi</strong> ja <strong>karstiväli</strong> — piiratud on osa toimeaineid; näidatakse eraldi, ei lahutata.</li>
  <li><strong>Drenaaž</strong> ja <strong>kraavid</strong> — maaparandussüsteemide andmed teadmiseks; kraavid põllu sees või kuni 10 m servast.</li>
</ul>
<p>Arvutus uueneb mõne minuti jooksul pärast põllu kuju muutmist ja kord nädalas. Etiketipõhised puhvrid (nt SPe3) pole veel arvestatud.</p>
```
Laadi mustand: vaata `src/server/guideDrafts.ts` CLI-d/laadijat (kirjutab ainult tühja kohta) ja käivita see nagu varasemad juhendi mustandid.

- [ ] **Step 2: Muudatuste nimekiri**

```bash
SSH 'npm run note -- --type feature --area "Põllud" "Põllul on näha veekaitsevööndid, kaitsmata põhjavesi, karst, drenaaž ja kraavid ning kasutatav pindala; drenaažimärge täitub automaatselt" && npm run note -- --type feature --area "Kaart" "Kaardil uued kihid Piirangud ja Maaparandus; valitud põllul viirutatud ala, mis kasutatavast pindalast maha arvati" && npm run note -- --type feature --area "AI ühendus" "Põldude tööriistad näitavad põllupiiranguid ja kasutatavat pindala"'
```

- [ ] **Step 3: Kogu testikomplekt ja commit**

```bash
SSH 'find src .gemini -name "._*" -delete; npm test && npm run ui-audit && NODE_OPTIONS=--max-old-space-size=2048 npx tsc --noEmit -p tsconfig.app.json'
SSH 'git add src/help/helpRegistry.ts docs/juhend/spots/fields.restrictions.html changelog/unreleased.jsonl && git commit -m "docs: põllupiirangute juhend ja muudatuste kirjed

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"'
```
`changelog/unreleased.jsonl`-is oli enne seda tööd juba commitimata muudatus — vaata `git diff changelog/unreleased.jsonl` enne `add`; kui seal on võõraid ridu, küsi kasutajalt, kas need lähevad samasse commiti.

- [ ] **Step 4: Live**

```bash
SSH 'git push && NODE_OPTIONS=--max-old-space-size=2048 npm run release'
```
Oodatud: tsc, testid ja build läbi, teenus taaskäivitatud.

- [ ] **Step 5: Esimene täitmine testkliendil ja ajamõõt**

```bash
SSH 'time npm run tenant -- restrictions:run <testkliendi-id> --all'
```
(testkliendi id: `npm run tenant -- list`, Loisu koopia). Oodatud: `Piirangud: N hooaega, 0 viga`, aeg < 15 min. Vigade korral vaata `restrictions_error` väärtusi ja paranda enne edasiminekut.

- [ ] **Step 6: Päris andmete kontroll**

- Vali 2–3 põldu, millel on veekaitsevöönd või drenaaž; võrdle riigi kaardirakendusega (https://xgis.maaamet.ee/ — kitsenduste ja maaparanduse kihid): kas vöönd on samas kohas, kas hektarid on mõistlikud.
- Ekraanipildid `scripts/shot.mts`-iga (hele + tume): kihtide paneel kihtidega sees, valitud põld viirutusega, põllu kaart, muutmise aken, põldude tabel.
- Kontrolli kihtide värvimärgid riigi WMS pildi vastu (Task 6 Step 2) ja paranda vajadusel.

- [ ] **Step 7: Kõik ettevõtted**

Ainult pärast kasutaja kinnitust Step 6 tulemustele: `SSH 'npm run tenant -- restrictions:run --all'` (ilma ettevõtte id-ta). Muidu täidab ajasti aegunud hooajad ise 2 min sammudega.
