# Saagi kaalumine ja Kevili import: tööplaan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Põllu saagikus (t/ha) punkritest ja kaalutud tonnidest; Kevili koormate fail imporditakse kaalumisteks või laoülekanneteks.

**Architecture:** Arvutus on puhastes funktsioonides (`src/services/harvestLotRules.ts`), neid kasutavad server ja sulgemise eelvaade. Põllu saagikuse kirjutab üks koht (`src/server/harvestYield.ts`). Fail loetakse brauseris, server kontrollib ja salvestab ühe tehinguga.

**Tech Stack:** TypeScript, Prisma/Postgres (RLS), React, SheetJS (`xlsx`), vitest.

**Spec:** docs/superpowers/specs/2026-12-17-saagi-kaalumine-kevili-design.md

## Global Constraints

- Käsud serveris: `ssh -o BatchMode=yes debian@uvn-243-120.tll07.zonevs.eu 'cd /home/debian/teris && …'`; tsc/build `NODE_OPTIONS=--max-old-space-size=2048`.
- Identifikaatorid inglise keeles, kommentaarid ja UI-tekst eesti keeles. Kuupäevad pp.kk.aaaa, numbrid paremal, `formatQty`.
- Andmebaasi muudatused ainult lisanduvad; `prisma db push` ilma `--accept-data-loss`-ita.
- Tehingus ainult `tx`, mitte `prisma`. Uued tabelid `02-rls.sql` nimekirja ja `05-tenant-fk-triggers.mts` uuesti.
- Saagipartiid ja import: ainult finantsjuht ja admin.
- Arvesse läheb puhas kaal. Põllu märkimine on vabatahtlik.

---

### Task 1: Andmemudel

**Files:** `prisma/schema.prisma`, `scripts/tenancy/02-rls.sql`, `scripts/generate-erd.mts`

**Produces:** `HarvestLotWeighing.warehouseId?`, mudelid `HarvestLotWeighingField {weighingId, fieldSeasonId, bunkers?}` (unikaalne paar), `HarvestLotField {lotId, fieldSeasonId}` (unikaalne paar), `GrainLoad {waybillNo, …, weighingId?, stockDocumentId?}` (unikaalne `[tenantId, waybillNo]`).

- [ ] Skeem, RLS nimekiri, ERD kirjeldused
- [ ] `prisma db push`, `02-rls.sql`, `05-tenant-fk-triggers.mts`, `prisma generate`
- [ ] `npx vitest run src/server/tenantIsolation.test.ts src/server/tenantScope.test.ts` → PASS; commit

### Task 2: Arvutuse reeglid

**Files:** `src/services/harvestLotRules.ts`, `src/services/harvestLotRules.test.ts`

**Produces:**
- `LotWeighing { tonnes: number; fields: { key: string; bunkers: number | null }[] }`
- `taggedTonnes(weighings): Map<string, number>` — mitme põllu koorem punkrite järgi
- `splitLot(weighings, entries: LotEntryShare[], weighed: Set<string>): { ok: true; bunkerTonnes; fieldBunkerTonnes: Map<string, number> } | { ok: false; error }`
- `weighedFieldBunkerTonnes(key, tagged, entries)` — ühe kaalutud põllu punkri kaal
- `harvestedArea(entryAreas: (number | null)[], seasonAreaHa): number`
- `yieldTHa(tonnes, areaHa): number | null`
- `deviates(fieldBunkerTonnes, averageBunkerTonnes): boolean` — üle 25%
- `allocateBunkerWriteOff(fields, transfers, lotWarehouseId): { warehouseId; qty }[]`

- [ ] Testid: näited 6,67 / 4,17 / 4,40 / 6,60; 0,5 punkrit; mitme põllu koorem; märkimata osaline põld keskmises; käsitsi kanne samal põllul; jääk põlluta; pindala reeglid; mahakandmine vedudeta, osalise veoga, ahelveoga
- [ ] Punane → kood → roheline; commit

### Task 3: Partii, kaalumised, „Põld kaalutud“ ja saagikus serveris

**Files:** Create `src/server/harvestYield.ts`, `src/server/harvestYield.test.ts`. Modify `harvestLots.ts`, `harvestLotOps.ts`, `harvestLotApi.ts`, `fieldWorks.ts`, `apiHandler.ts`, `mcp/tools/works.ts`, olemasolevad testid.

**Produces:**
- `lotYieldSeasonIds(db, where): Promise<Set<number>>` — põllu hooajad, mille saak tuleb partiist
- `refreshFieldYields(tx, lotId, fieldSeasonIds)` — kirjutab `actualYieldTonsHa`
- `recomputeWeighedFields(tx, lotId)`, `setFieldWeighed(tx, lotId, fieldSeasonId, on)`
- `afterEntryHarvest(tx, { lotIds, fieldSeasonId, changed }): Promise<string | null>` — teade, kui märge eemaldati
- `addWeighing(…, { date, tonnes, notes, warehouseId?, fields? })`, `setWeighingFields(tx, lotId, weighingId, fields)`
- Teed: `PUT …/weighings/:wid/fields`, `POST|DELETE …/fields/:fsId/weighed`; detailis `fields`, `missingFields`, `closeWarnings`, `closeError`

- [ ] Testid (ajutine ettevõte), sh suletud partii järel uus koristus annab vea, teist partiid ei teki
- [ ] Kood; `/open` tee ja `CHOOSE_LOT_ERROR` eemaldatakse; commit

### Task 4: Laoseis

**Files:** `src/server/stock.ts`, `src/server/stockApi.ts`, `src/types/stock.ts`, `src/components/ArticleStockCard.tsx`, `src/server/fieldWarehouse.test.ts`

- [ ] Testid: kaalumine oma lattu; vedudeta sulgemine nullib põllu lao; osaline vedu; eelmise aasta partii ei puutu uut; punkriartikli laokaart avaneb
- [ ] Kood: `warehouseId ?? lot.warehouseId`; `allocateBunkerWriteOff`; viited `lotclose:<partii>:<ladu>`; laokaardi `HARVEST`/`LOT_CLOSE` read ja märge „ootab kaalumist“; commit

### Task 5: Kevili fail ja import

**Files:** Create `src/services/grainLoadParser.ts` + test, `src/services/grainLoadWorkbook.ts`, `src/types/grainLoad.ts`, `src/server/grainLoads.ts` + test. Modify `harvestLotApi.ts`, `src/services/api.ts`.

**Produces:** `parseGrainLoadRows(rows: string[][]): GrainLoadRow[]`, `matchesGoods(goods, cropName)`, `POST /api/harvest-lots/loads/preview`, `POST /api/harvest-lots/loads`.

- [ ] Parseri testid: 20 anonüümitud koormat (564,44 / 536,613), kuupäev, puuduv veerg
- [ ] Impordi testid: topelt, mitu partiid, suletud partii, ülekanne, miinus, tagasivõtmine, õigused, teine ettevõte
- [ ] Kood; commit

### Task 6: Kasutajaliides

**Files:** Create `src/components/GrainLoadImportDialog.tsx`. Modify `HarvestLotDialog.tsx`, `HarvestLotsPanel.tsx`, `FieldWorkEntryDialog.tsx`, `FieldsTableView.tsx`, `FieldEditDialog.tsx`.

- [ ] Impordi aken, partii põldude tabel, kaalumise ladu ja põllud, sulgemise eelvaade, „Selgub pärast kaalumist“
- [ ] `tsc`, `oxlint`, `ui-audit`; ekraanipildid `scripts/shot.mts`; commit

### Task 7: AI ühendus, juhend, väljalase

**Files:** `src/server/mcp/tools/{harvest,stock,fields}.ts`, `src/server/mcp/instructions.ts`, `docs/juhend/…`, `changelog/unreleased.jsonl`

- [ ] Tööriistad ja juhis, väljalasketeated, kogu testikomplekt, release, live'i kontroll
