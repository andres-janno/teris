# Andmemudel (ERD)

Genereeritud skriptiga `scripts/generate-erd.mts` failist `prisma/schema.prisma` (2026-12-25). Ära muuda käsitsi — käivita `npx tsx scripts/generate-erd.mts` pärast skeemimuudatust.

Millised vaated ja komponendid neid tabeleid loevad ja muudavad, vaata [vaated-ja-andmed.md](vaated-ja-andmed.md).

**Lugemisjuhend**
- `PK` primaarvõti, `FK` võõrvõti, `UK` unikaalne; kommentaar "valikuline" tähendab, et väli võib olla tühi.
- Seose sümbolid: `||` täpselt üks, `|o` null või üks, `o{` null või mitu. Seose nimi on võõrvõtme välja nimi.
- Iga ettevõttepõhise tabeli veerg `tenant_id` (ettevõte, Postgres RLS) ning auditiveerud `createdBy`/`updatedBy` on skeemidelt välja jäetud.
- Valdkonna skeemis on teise valdkonna tabelid kuvatud ainult võtmetega.

## Sisukord
1. [Põllud, hooajad ja kultuurid](#põllud-hooajad-ja-kultuurid)
2. [Põllutööd ja kanded](#põllutööd-ja-kanded)
3. [Artiklid](#artiklid)
4. [Masinapark, telemeetria ja objektid](#masinapark-telemeetria-ja-objektid)
5. [Laoarvestus](#laoarvestus)
6. [Ilm](#ilm)
7. [PRIA](#pria)
8. [Manused](#manused)
9. [Isikud, kasutajad ja tugi](#isikud-kasutajad-ja-tugi)
10. [Platvorm (teenusepakkuja)](#platvorm-teenusepakkuja)
11. [Kõik seosed (ülevaade)](#kõik-seosed-ülevaade)
12. [Loendid (enum)](#loendid-enum)

## Põllud, hooajad ja kultuurid

Põld on püsiv kirje; iga hooaja andmed (pindala, kultuur, piir, saak) on eraldi hooaja põllu kirjes. Katastriüksused seotakse hooaja põlluga koos omandi ja kuludega.

| Mudel | Tabel | Ettevõttepõhine | Sisu |
|---|---|---|---|
| `Season` | `seasons` | jah | Hooaeg (aasta); lukustatud hooaja andmeid ei muudeta |
| `Field` | `fields` | jah | Põld (püsiv): massiiv, nimi; PRIA põllu nr ja operaator = viimase hooaja omad. Identiteet üle aastate = massiiv + kuju kattuvus (`src/services/fieldIdentity.ts`), mitte number/operaator |
| `FieldSeason` | `field_seasons` | jah | Põllu hooaja andmed: selle aasta PRIA põllu nr (`num`) ja operaator (`operatorId`), pindala, kultuur, sort, piir (GeoJSON), saak, staatus; `weatherPointId` = lähim ilmaruut (vt [Ilm](#ilm)) |
| `CadastralParcel` | `cadastral_parcels` | jah | Katastriüksus (tunnus, nimi) |
| `FieldCadastralParcel` | `field_cadastral_parcels` | jah | Hooaja põllu ja katastriüksuse seos: põllu osa pindala, omand/rent, maamaks, rent |
| `Crop` | `crops` | jah | Kultuur (ettevõtte register; PRIA kood, talivili, värv, temperatuurisumma baas `gddBaseC`, vaikimisi 5 °C) |
| `CropVariety` | `crop_varieties` | jah | Sort kultuuri all |
| `SoilSample` | `soil_samples` | jah | Mullaproov (labor, näitajad, lõimis; asukoht punkt/joon) |
| `FieldSeasonRestriction` | `field_season_restrictions` | jah | Hooaja põllu piirang: üks rida liigi kohta; pindala põllu sees (kraavil pikkus), põllu sisse jääv kuju, allikad, arvutamise aeg |

- Mullaproovid seotakse põlluga massiivi numbri järgi (`fieldCode`) ja kaardil asukoha järgi, mitte võõrvõtmega.
- Põllupiirangute read (`field_season_restrictions`) kirjutab ainult taustaarvutus `src/server/restrictions/runner.ts`.

```mermaid
erDiagram
  Season {
    Int id PK
    Int year
    String name
    Boolean isLocked
    DateTime closedAt "valikuline"
    String closedBy "valikuline"
    String notes "valikuline"
    DateTime createdAt
    DateTime updatedAt
  }
  Field {
    Int id PK
    String num
    String name
    String fieldCode
    String cadastralCode "valikuline"
    String soilType "valikuline"
    Boolean drainageSystem
    String operatorId FK "valikuline"
    String notes "valikuline"
    DateTime createdAt
    DateTime updatedAt
  }
  FieldSeason {
    Int id PK
    Int fieldId FK
    Int seasonId FK "valikuline"
    Int year
    String num "valikuline"
    String operatorId FK "valikuline"
    Float areaHa
    Float eligibleAreaHa "valikuline"
    String areaChangeReason "valikuline"
    String crop
    String cropVariety "valikuline"
    String cropColor
    String cropId FK "valikuline"
    String varietyId FK "valikuline"
    Undersowing undersowing
    String priaCropName "valikuline"
    Float targetYieldTonsHa "valikuline"
    Float actualYieldTonsHa "valikuline"
    Float workedAreaHa
    Float workProgress
    FieldStatus status
    DateTime seedingDate "valikuline"
    DateTime harvestDate "valikuline"
    Int boundaryPointsCount "valikuline"
    Float perimeterM "valikuline"
    String notes "valikuline"
    Json geometry
    Int weatherPointId FK "valikuline"
    String priaFieldId FK "valikuline"
    PriaLinkMode priaLinkMode "valikuline"
    Float usableAreaHa "valikuline"
    DateTime restrictionsComputedAt "valikuline"
    String restrictionsGeomHash "valikuline"
    String restrictionsError "valikuline"
    DateTime restrictionsErrorAt "valikuline"
    DateTime createdAt
    DateTime updatedAt
  }
  CadastralParcel {
    Int id PK
    String cadastralCode
    String name "valikuline"
    String notes "valikuline"
    DateTime createdAt
    DateTime updatedAt
  }
  FieldCadastralParcel {
    Int id PK
    Int fieldSeasonId FK
    Int cadastralParcelId FK
    Float fieldAreaHa
    OwnershipType ownershipType
    String ownerName "valikuline"
    String ownerPartyId FK "valikuline"
    Float landTaxEurHa "valikuline"
    Float landTaxEurYear "valikuline"
    Float rentFeeEurHa "valikuline"
    Float rentFeeEurYear "valikuline"
    String notes "valikuline"
    DateTime createdAt
    DateTime updatedAt
  }
  Crop {
    String id PK
    String name
    String scientificName "valikuline"
    CropGroup group
    String color
    String icon "valikuline"
    String priaCode "valikuline"
    Float defaultSeedRateKgHa "valikuline"
    Float defaultYieldTonsHa "valikuline"
    String description "valikuline"
    Boolean isWinterCrop
    Float gddBaseC
    String priaName "valikuline"
    Boolean priaUndersowing
    String priaNameWithoutUndersowing "valikuline"
    String priaNameWithUndersowing "valikuline"
    String priaNameWithLegumeUndersowing "valikuline"
    String harvestGrain "valikuline"
    String[] pppCropLabels
    DateTime createdAt
    DateTime updatedAt
  }
  CropVariety {
    String id PK
    String cropId FK
    String name
    String breeder "valikuline"
    String maturityDays "valikuline"
    String winterHardiness "valikuline"
    Float recommendedSeedRateKgHa "valikuline"
    Float potentialYieldTonsHa "valikuline"
    String qualityClass "valikuline"
    String priaName "valikuline"
    String priaVarietyId FK "valikuline"
    String notes "valikuline"
    Boolean isActive
    DateTime createdAt
    DateTime updatedAt
  }
  SoilSample {
    Int id PK
    String sampleNumber
    String fieldCode
    Int year
    String lab
    String orderNo "valikuline"
    String sampleName "valikuline"
    String cropName "valikuline"
    DateTime sampledAt "valikuline"
    Json geometry "valikuline"
    Float ph "valikuline"
    Float phosphorus "valikuline"
    Float potassium "valikuline"
    Float calcium "valikuline"
    Float magnesium "valikuline"
    Float copper "valikuline"
    Float manganese "valikuline"
    Float boron "valikuline"
    Float organicCarbon "valikuline"
    Float limeRequirement "valikuline"
    Float sulphur "valikuline"
    Float iron "valikuline"
    Float molybdenum "valikuline"
    Float sodium "valikuline"
    Float zinc "valikuline"
    Float cec "valikuline"
    Float organicMatter "valikuline"
    Float sand "valikuline"
    Float silt "valikuline"
    Float clay "valikuline"
    String textureClass "valikuline"
    Json labRatings "valikuline"
    DateTime createdAt
    DateTime updatedAt
  }
  FieldSeasonRestriction {
    Int id PK
    Int fieldSeasonId FK
    RestrictionKind kind
    Float areaHa
    Float lengthM "valikuline"
    Json geometry
    Json sources
    DateTime computedAt
  }
  RelatedParty {
    String id PK
    String serviceArticleId FK "valikuline"
  }
  WeatherPoint {
    Int id PK
  }
  PriaField {
    String id PK
  }
  PriaVariety {
    String id PK
  }
  VehicleTripField {
    String id PK
    String tripId FK
    Int fieldSeasonId FK
  }
  Attachment {
    String id PK
    Int soilSampleId FK "valikuline"
    String workEntryId FK "valikuline"
    String vehicleId FK "valikuline"
    String implementId FK "valikuline"
    String articleId FK "valikuline"
    String stockDocumentId FK "valikuline"
    String salesInvoiceId FK "valikuline"
    String createdById FK "valikuline"
  }
  Article {
    String id PK
    String categoryId FK
    String cropVarietyId FK "valikuline"
    String cropId FK "valikuline"
    String defaultWarehouseId FK "valikuline"
    String priaPlantProtectionId FK "valikuline"
    String priaFertilizerId FK "valikuline"
  }
  WorkTemplate {
    String id PK
    String cropId FK "valikuline"
  }
  FieldWork {
    String id PK
    Int fieldSeasonId FK
    String workTypeId FK
    String finishedById FK "valikuline"
    String plannedWorkerId FK "valikuline"
  }
  Warehouse {
    String id PK
    String poiId FK,UK "valikuline"
    Int fieldId FK,UK "valikuline"
  }
  HarvestLot {
    String id PK
    String bunkerArticleId FK "valikuline"
    Int seasonId FK
    String cropId FK
    String articleId FK
    String warehouseId FK
  }
  HarvestLotWeighingField {
    String id PK
    String weighingId FK
    Int fieldSeasonId FK
  }
  HarvestLotField {
    String id PK
    String lotId FK
    Int fieldSeasonId FK
  }
  RelatedParty |o--o{ Field : "operator"
  Field ||--o{ FieldSeason : "field"
  RelatedParty |o--o{ FieldSeason : "operator"
  Season |o--o{ FieldSeason : "season"
  WeatherPoint |o--o{ FieldSeason : "weatherPoint"
  Crop |o--o{ FieldSeason : "cropEntity"
  CropVariety |o--o{ FieldSeason : "varietyEntity"
  PriaField |o--o{ FieldSeason : "priaField"
  FieldSeason ||--o{ FieldCadastralParcel : "fieldSeason"
  CadastralParcel ||--o{ FieldCadastralParcel : "cadastralParcel"
  RelatedParty |o--o{ FieldCadastralParcel : "ownerParty"
  Crop ||--o{ CropVariety : "crop"
  PriaVariety |o--o{ CropVariety : "priaVariety"
  FieldSeason ||--o{ FieldSeasonRestriction : "fieldSeason"
  FieldSeason ||--o{ VehicleTripField : "fieldSeason"
  SoilSample |o--o{ Attachment : "soilSample"
  CropVariety |o--o{ Article : "cropVariety"
  Crop |o--o{ Article : "crop"
  Crop |o--o{ WorkTemplate : "crop"
  FieldSeason ||--o{ FieldWork : "fieldSeason"
  Field |o--o| Warehouse : "field"
  Season ||--o{ HarvestLot : "season"
  Crop ||--o{ HarvestLot : "crop"
  FieldSeason ||--o{ HarvestLotWeighingField : "fieldSeason"
  FieldSeason ||--o{ HarvestLotField : "fieldSeason"
```

## Põllutööd ja kanded

Töö on hooaja põllu planeeritud tegevus (PRIA tegevus), plaaniread on planeeritud materjalid normiga. Kanne on tegelikult tehtud töö osa; kande read on tööaeg, masin, kütus, materjalid, saak ja seire leiud.

| Mudel | Tabel | Ettevõttepõhine | Sisu |
|---|---|---|---|
| `WorkType` | `work_types` | jah | Töötüüp = PRIA tegevus (29), faas, lühinimi |
| `FieldWork` | `field_works` | jah | Töö (plaan) hooaja põllul: kuupäevad, pindala, viis, teostaja, staatus, allikas |
| `FieldWorkLine` | `field_work_lines` | jah | Töö plaanirida: planeeritud materjal (norm/ha, PRIA atribuudid) või saak |
| `WorkEntry` | `work_entries` | jah | Kanne = tehtud töö osa: kuupäev, töötaja, masin, haakeriist, tunnid, kütus, pindala, finantsi olek |
| `WorkEntryLine` | `work_entry_lines` | jah | Kande rida: tööaeg, masin, haakeriist, kütus, materjal, saak, seire leid (kogus, ühik, hind) |
| `WorkTemplate` | `work_templates` | jah | Tööde mall (kasutuseta) |
| `WorkTemplateItem` | `work_template_items` | jah | Tööde malli rida (kasutuseta) |

- Töötüübid = PRIA e-põlluraamatu 29 tegevust (`priaCode`); `shortName` on ettevõtte lühinimi.
- `WorkTemplate` ja `WorkTemplateItem` (tööde mallid) on andmebaasis alles, aga rakendus neid enam ei kasuta.

```mermaid
erDiagram
  WorkType {
    String id PK
    String name
    WorkPhase phase
    WorkRepeatMode repeatMode
    Int maxRepeats "valikuline"
    Int intervalDays "valikuline"
    Boolean usesMaterials
    String priaCode "valikuline"
    String shortName "valikuline"
    Int sortOrder
    Boolean isActive
    DateTime createdAt
    DateTime updatedAt
  }
  FieldWork {
    String id PK
    Int fieldSeasonId FK
    String workTypeId FK
    WorkPhase phase
    Int sortOrder
    String plannedText "valikuline"
    Int plannedCount
    FieldWorkStatus status
    DateTime finishedAt "valikuline"
    String finishedById FK "valikuline"
    Boolean fromTemplate
    String notes "valikuline"
    DateTime plannedDateFrom "valikuline"
    DateTime plannedDateTo "valikuline"
    Float plannedAreaHa "valikuline"
    String method "valikuline"
    String plannedWorkerId FK "valikuline"
    WorkSource source
    DateTime createdAt
    DateTime updatedAt
  }
  FieldWorkLine {
    String id PK
    String fieldWorkId FK
    WorkEntryLineKind kind
    String articleId FK "valikuline"
    String label
    Float ratePerHa "valikuline"
    String unit
    String priaRegister "valikuline"
    String priaKind "valikuline"
    String priaSpec "valikuline"
    String activeIngredient "valikuline"
    Float nKgHa "valikuline"
    Float pKgHa "valikuline"
    Float kKgHa "valikuline"
    Int sortOrder
  }
  WorkEntry {
    String id PK
    String fieldWorkId FK
    DateTime date
    String workerId FK "valikuline"
    Float areaHa "valikuline"
    Float telemetryAreaHa "valikuline"
    Int occurrenceNo "valikuline"
    String vehicleId FK "valikuline"
    String implementId FK "valikuline"
    Float equipmentHours "valikuline"
    Float fuelLiters "valikuline"
    Float laborHours "valikuline"
    String startTime "valikuline"
    String endTime "valikuline"
    String notes "valikuline"
    DateTime dateTo "valikuline"
    String method "valikuline"
    Float harvestBunkers "valikuline"
    String harvestLotId FK "valikuline"
    Boolean harvestTonnesManual
    String warehouseId FK "valikuline"
    String tripId FK "valikuline"
    Boolean priaExcluded
    String priaGrowthStage "valikuline"
    Boolean priaHighPhosphorus "valikuline"
    Float priaPhosphorusContent "valikuline"
    Int priaSoilSampleYear "valikuline"
    WorkSource source
    String createdById FK "valikuline"
    FinanceStatus financeStatus
    DateTime financeConfirmedAt "valikuline"
    String financeConfirmedById FK "valikuline"
    String financeNotes "valikuline"
    DateTime createdAt
    DateTime updatedAt
  }
  WorkEntryLine {
    String id PK
    String entryId FK
    WorkEntryLineKind kind
    String vehicleId FK "valikuline"
    String implementId FK "valikuline"
    String articleId FK "valikuline"
    String label
    Float quantity
    String unit
    Decimal unitPrice "valikuline"
    Float confirmedQuantity "valikuline"
    Float ratePerHa "valikuline"
    String priaRegister "valikuline"
    String priaKind "valikuline"
    String priaSpec "valikuline"
    String activeIngredient "valikuline"
    Float nKgHa "valikuline"
    Float pKgHa "valikuline"
    Float kKgHa "valikuline"
    String warehouseId FK "valikuline"
    String priaSeedCertificate "valikuline"
    Boolean priaTreated "valikuline"
    Boolean priaResown "valikuline"
    Boolean priaCatchCrop "valikuline"
    Boolean priaUndersown "valikuline"
    Int sortOrder
  }
  WorkTemplate {
    String id PK
    String cropId FK "valikuline"
    Boolean isWinter
    DateTime createdAt
    DateTime updatedAt
  }
  WorkTemplateItem {
    String id PK
    String templateId FK
    String workTypeId FK
    Int sortOrder
    Int plannedCount "valikuline"
  }
  FieldSeason {
    Int id PK
    Int fieldId FK
    Int seasonId FK "valikuline"
    String operatorId FK "valikuline"
    String cropId FK "valikuline"
    String varietyId FK "valikuline"
    Int weatherPointId FK "valikuline"
    String priaFieldId FK "valikuline"
  }
  User {
    String id PK
  }
  RelatedParty {
    String id PK
    String serviceArticleId FK "valikuline"
  }
  Article {
    String id PK
    String categoryId FK
    String cropVarietyId FK "valikuline"
    String cropId FK "valikuline"
    String defaultWarehouseId FK "valikuline"
    String priaPlantProtectionId FK "valikuline"
    String priaFertilizerId FK "valikuline"
  }
  Vehicle {
    String id PK
    String serviceArticleId FK "valikuline"
    String fuelArticleId FK "valikuline"
  }
  Implement {
    String id PK
    String serviceArticleId FK "valikuline"
  }
  Warehouse {
    String id PK
    String poiId FK,UK "valikuline"
    Int fieldId FK,UK "valikuline"
  }
  HarvestLot {
    String id PK
    String bunkerArticleId FK "valikuline"
    Int seasonId FK
    String cropId FK
    String articleId FK
    String warehouseId FK
  }
  VehicleTrip {
    String id PK
    String deviceId FK
  }
  Crop {
    String id PK
  }
  Attachment {
    String id PK
    Int soilSampleId FK "valikuline"
    String workEntryId FK "valikuline"
    String vehicleId FK "valikuline"
    String implementId FK "valikuline"
    String articleId FK "valikuline"
    String stockDocumentId FK "valikuline"
    String salesInvoiceId FK "valikuline"
    String createdById FK "valikuline"
  }
  PriaActivitySync {
    String id PK
    String workEntryId FK "valikuline"
  }
  FieldSeason ||--o{ FieldWork : "fieldSeason"
  WorkType ||--o{ FieldWork : "workType"
  User |o--o{ FieldWork : "finishedBy"
  RelatedParty |o--o{ FieldWork : "plannedWorker"
  FieldWork ||--o{ FieldWorkLine : "fieldWork"
  Article |o--o{ FieldWorkLine : "article"
  FieldWork ||--o{ WorkEntry : "fieldWork"
  RelatedParty |o--o{ WorkEntry : "worker"
  Vehicle |o--o{ WorkEntry : "vehicle"
  Implement |o--o{ WorkEntry : "implement"
  Warehouse |o--o{ WorkEntry : "warehouse"
  User |o--o{ WorkEntry : "createdByUser"
  User |o--o{ WorkEntry : "financeConfirmedBy"
  HarvestLot |o--o{ WorkEntry : "harvestLot"
  VehicleTrip |o--o{ WorkEntry : "trip"
  WorkEntry ||--o{ WorkEntryLine : "entry"
  Warehouse |o--o{ WorkEntryLine : "warehouse"
  Vehicle |o--o{ WorkEntryLine : "vehicle"
  Implement |o--o{ WorkEntryLine : "implement"
  Article |o--o{ WorkEntryLine : "article"
  Crop |o--o{ WorkTemplate : "crop"
  WorkTemplate ||--o{ WorkTemplateItem : "template"
  WorkType ||--o{ WorkTemplateItem : "workType"
  WorkEntry |o--o{ Attachment : "workEntry"
  WorkEntry |o--o{ PriaActivitySync : "workEntry"
```

## Artiklid

Artikkel on kõik, mida põllutöödel kulutatakse või toodetakse: teenused (tööaeg), kulumaterjalid, toodang ja muu kaup. Plaani- ja kanderead, laokanded, saagipartiid ning masinate, haakeriistade ja töötajate teenused viitavad artiklile. Artikkel kuulub kategooriasse, kategooria kuulub gruppi.

| Mudel | Tabel | Ettevõttepõhine | Sisu |
|---|---|---|---|
| `ArticleCategory` | `article_categories` | jah | Artikli kategooria (grupp, süsteemne kategooria) |
| `Article` | `articles` | jah | Artikkel: teenus (tööaeg) või kaup (kulumaterjal, toodang, muu kaup) |

- Kasutajaliidese nimed: ekraanil on ingliskeelse nime tõlge — `ArticleGroup` = **grupp** (filtrinupud Teenus, Kulumaterjal, Toodang, Muu kaup), `article_categories` = **kategooria** (nupp „Kategooriad“), `systemKind` = süsteemne kategooria, `priaRegister` = **PRIA register**, `priaKind` = **PRIA täpsustus** (artiklite tabelis veerg „Täpsustus“ koos terade kultuuriga), `priaSpec` = **PRIA spetsifikatsioon** (seemne kategooria C1, C2 jne), `name` = **nimetus**.
- Reeglid (mis väli millisel kategoorial on, mis reale artikli saab panna, teenuse hind, kütuseartikkel): `src/services/articleRules.ts`. Kande artiklite leidmine: `src/server/entryArticles.ts`.

### Grupid (`ArticleGroup`)

| Grupp | Tähendus | Laoarvestus |
|---|---|---|
| `SERVICE` | Teenus: töötaja, masina, haakeriista või kuivatamise tööaeg. Ühik tavaliselt h, hind artiklil (`price`). | Ei |
| `CONSUMABLE` | Kulumaterjal: seeme, väetis, taimekaitsevahend, kütus, kuivatusõli, kasutaja kategooriad. | Jah (FIFO) |
| `PRODUCE` | Toodang: terad (saagipartii kaalumine võtab lattu hindamata). | Jah |
| `OTHER_GOODS` | Muu kaup (nt edasimüük, varuosad); ainult kasutaja loodud kategooriates. | Jah |

Kaup = iga grupp peale `SERVICE` (`isGoods`). Kategooriat ei saa teenuse ja kauba vahel ümber tõsta.

### Kategooriad (`article_categories`)

Süsteemsed kategooriad luuakse igale ettevõttele automaatselt ja neid ei saa kustutada ega teise gruppi viia; loogika käitub `systemKind` järgi. Kasutaja loodud kategoorial on `systemKind` tühi ja see käitub nagu oma grupi tavaline kategooria. Kategooria nimi on ettevõttes unikaalne; kategooria saab kustutada ainult siis, kui selles pole artikleid.

| `systemKind` | Kategooria | Grupp | Lisaväljad artiklil | Kasutus |
|---|---|---|---|---|
| `LABOR_TIME` | Töötaja tööaeg | `SERVICE` | `price` | kande tööaja rida |
| `MACHINE_TIME` | Masina tööaeg | `SERVICE` | `price` | kande masina rida |
| `IMPLEMENT_TIME` | Haakeriista tööaeg | `SERVICE` | `price` | kande haakeriista rida |
| `DRYING_TIME` | Kuivatamise tööaeg | `SERVICE` | `price` | saagipartii kuivatuskulu |
| `SEED` | Seeme | `CONSUMABLE` | PRIA (`priaRegister`, `priaKind`, `priaSpec`), sort (`cropVarietyId`) | plaani-/kande materjalirida |
| `FERTILIZER` | Väetis | `CONSUMABLE` | PRIA, N/P/K % | plaani-/kande materjalirida |
| `PLANT_PROTECTION` | Taimekaitsevahend | `CONSUMABLE` | PRIA, toimeaine (`activeIngredient`) | plaani-/kande materjalirida |
| `FUEL` | Kütus | `CONSUMABLE` | vaikimisi ladu (mahuti) | kande kütuserida (oma rida, mitte materjal) |
| `DRYING_OIL` | Kuivatusõli | `CONSUMABLE` | vaikimisi ladu | saagipartii kuivatuskulu |
| `GRAIN` | Terad | `PRODUCE` | kultuur (`cropId`) | saagipartii toodanguartikkel |

Kaubale saab määrata vaikimisi lao (`defaultWarehouseId`, valikuline; teenusel puudub). PRIA import paneb tundmatud kulumaterjalid kategooriasse „Muu kulumaterjal“ (luuakse vajadusel).

### Teenused ja hind kandel

- Igal tööaja kategoorial on üks vaikimisi teenus (`isDefaultService`); puudumisel luuakse see kategooria nimega (ühik h, hind tühi).
- Masinal, haakeriistal ja töötajal (`vehicles`, `implements`, `related_parties`) võib olla oma teenus (`serviceArticleId`) ja oma tunnihind (`hourlyRate`, näeb ainult admin/finants).
- Kande tööaja rea hind: ressursi tunnihind → ressursi teenuse hind → vaikimisi teenuse hind (`pickServicePrice`).
- Kütuserea artikkel: masina vaikimisi kütus (`fuelArticleId`), muidu ettevõtte ainus aktiivne kütus; artiklita kütuserida ei lase kannet kinnitada. Kütus kantakse maha kütuseartikli vaikimisi laost, kulumaterjal kande laost.
- Kande muutmisel jääb teenuse- ja kütusereale vana artikkel ja hind (ajalugu ei muutu tagantjärele).

### Kaubad ja ladu

- Laoseis ja väärtus arvutatakse FIFO järgi artikli ja lao kaupa (`article_stock`, vt [Laoarvestus](#laoarvestus)); kande materjali- ja kütuserea `unitPrice` = FIFO hind.
- `unit` on laoühik; laokande read on alati selles ühikus. Ühiku muutmisel teisendatakse read teguriga ja ühikuhind jagatakse sellega (`src/server/articleUnitChange.ts`); saagipartiidega artikli ühikut saab muuta ainult kaaluühikuks.
- `stockIssueCount` — kanderead, mille ühikut ei saa laoühikusse teisendada (laoarvestusest väljas).

### Asendamine ja kustutamine

- Asendamine (ühendamine) on lubatud ainult sama kategooria artikliga: kõik viited (plaani-, kande- ja laokande read, kuivatuskulud, ressursside teenused) viiakse sihtartiklile, vana nimi lisatakse sihtartikli `aliases` hulka (PRIA import tunneb selle ära) ja vana artikkel kustutatakse.
- Kasutuses olevat artiklit (plaani-, kande- või laokande read, saagipartii, kuivatuskulu) ei kustutata — see märgitakse mitteaktiivseks. Vaikimisi teenust ei saa kustutada, teise kategooriasse viia ega mitteaktiivseks muuta. Kuivatuskuludega artikli kategooriat ei saa muuta.
- Unikaalsus: nimetus on unikaalne kategooria piires (`tenantId + categoryId + name`).

```mermaid
erDiagram
  ArticleCategory {
    String id PK
    String name
    ArticleGroup group
    ArticleSystemKind systemKind "valikuline"
    Int sortOrder
    Boolean isActive
    DateTime createdAt
    DateTime updatedAt
  }
  Article {
    String id PK
    String name
    String categoryId FK
    String unit
    String manufacturer "valikuline"
    String composition "valikuline"
    String cropVarietyId FK "valikuline"
    Decimal price "valikuline"
    String cropId FK "valikuline"
    String defaultWarehouseId FK "valikuline"
    Boolean isDefaultService
    String priaRegister "valikuline"
    String priaKind "valikuline"
    String priaSpec "valikuline"
    String activeIngredient "valikuline"
    Float nPct "valikuline"
    Float pPct "valikuline"
    Float kPct "valikuline"
    String[] aliases
    String priaPlantProtectionId FK "valikuline"
    String priaFertilizerId FK "valikuline"
    Boolean priaOffRegister
    Boolean isActive
    String notes "valikuline"
    Int stockIssueCount
    DateTime createdAt
    DateTime updatedAt
  }
  CropVariety {
    String id PK
    String cropId FK
    String priaVarietyId FK "valikuline"
  }
  Crop {
    String id PK
  }
  Warehouse {
    String id PK
    String poiId FK,UK "valikuline"
    Int fieldId FK,UK "valikuline"
  }
  PriaPlantProtectionProduct {
    String id PK
  }
  PriaFertilizer {
    String id PK
  }
  RelatedParty {
    String id PK
    String serviceArticleId FK "valikuline"
  }
  Vehicle {
    String id PK
    String serviceArticleId FK "valikuline"
    String fuelArticleId FK "valikuline"
  }
  Implement {
    String id PK
    String serviceArticleId FK "valikuline"
  }
  Attachment {
    String id PK
    Int soilSampleId FK "valikuline"
    String workEntryId FK "valikuline"
    String vehicleId FK "valikuline"
    String implementId FK "valikuline"
    String articleId FK "valikuline"
    String stockDocumentId FK "valikuline"
    String salesInvoiceId FK "valikuline"
    String createdById FK "valikuline"
  }
  FieldWorkLine {
    String id PK
    String fieldWorkId FK
    String articleId FK "valikuline"
  }
  WorkEntryLine {
    String id PK
    String entryId FK
    String vehicleId FK "valikuline"
    String implementId FK "valikuline"
    String articleId FK "valikuline"
    String warehouseId FK "valikuline"
  }
  StockDocumentLine {
    String id PK
    String documentId FK
    String articleId FK
  }
  ArticleStock {
    String articleId PK,FK
    String warehouseId PK,FK
  }
  HarvestLot {
    String id PK
    String bunkerArticleId FK "valikuline"
    Int seasonId FK
    String cropId FK
    String articleId FK
    String warehouseId FK
  }
  HarvestLotCost {
    String id PK
    String lotId FK
    String articleId FK
  }
  SalesInvoiceLine {
    String id PK
    String invoiceId FK
    String articleId FK
    String grainLoadId FK "valikuline"
    String warehouseId FK "valikuline"
  }
  CropVariety |o--o{ Article : "cropVariety"
  ArticleCategory ||--o{ Article : "category"
  Crop |o--o{ Article : "crop"
  Warehouse |o--o{ Article : "defaultWarehouse"
  PriaPlantProtectionProduct |o--o{ Article : "priaPlantProtection"
  PriaFertilizer |o--o{ Article : "priaFertilizer"
  Article |o--o{ RelatedParty : "serviceArticle"
  Article |o--o{ Vehicle : "serviceArticle"
  Article |o--o{ Vehicle : "fuelArticle"
  Article |o--o{ Implement : "serviceArticle"
  Article |o--o{ Attachment : "article"
  Article |o--o{ FieldWorkLine : "article"
  Article |o--o{ WorkEntryLine : "article"
  Article ||--o{ StockDocumentLine : "article"
  Article ||--o{ ArticleStock : "article"
  Article ||--o{ HarvestLot : "article"
  Article |o--o{ HarvestLot : "bunkerArticle"
  Article ||--o{ HarvestLotCost : "article"
  Article ||--o{ SalesInvoiceLine : "article"
```

## Masinapark, telemeetria ja objektid

Masinad, haakeriistad ja telemeetriaseadmed. Seadme omand (ettevõttele kuulumise periood) ja paigaldus masinale/haakeriistale on ajaliste kirjetena; telemeetria mõõtmised ise on eraldi telemeetria andmebaasis.

| Mudel | Tabel | Ettevõttepõhine | Sisu |
|---|---|---|---|
| `Vehicle` | `vehicles` | jah | Masin (traktor, kombain jm): andmed, amortisatsioon, viimane asukoht, juht |
| `Implement` | `implements` | jah | Haakeriist (laius, tüüp) |
| `TelemetryDevice` | `telemetry_devices` | jah | Telemeetriaseade (IMEI vms); `reportsWhenParked` — saadab ka seisu ajal (sõitude vahedes toite ja vaikimise kontroll) |
| `DeviceOwnership` | `device_ownerships` | jah | Seadme kuulumine ettevõttele ajavahemikus |
| `DeviceAssignment` | `device_assignments` | jah | Seadme paigaldus masinale/haakeriistale ajavahemikus |
| `ImplementAssignment` | `implement_assignments` | jah | Haakeriista ühendus masinaga ajavahemikus |
| `VehicleTrip` | `vehicle_trips` | jah | Seadme sõit (süüde sisse → välja), tuletatud telemeetriast; põldude ha summa (`areaHa`); muudetav märkus; admin saab sõidu kustutada müraks (`deletedAt`, `deletedBy`) ja taastada, import kustutatud sõitu ei muuda ega loo selle ajale uut |
| `VehicleTripField` | `vehicle_trip_fields` | jah | Sõidu osa ühel põllul (hooajal): põllul oldud aeg, ha haakeriista laiusega põllu piires, kütus põllul ja koos teekütuse osaga; haakeriist teabena (mitte FK) |
| `VehicleTripGap` | `vehicle_trip_gaps` | jah | Kahe järjestikuse kustutamata sõidu vahe, kus on jälgimata töö märke (toide < 6 V, seade vaikis, paagitase langes, asukoht hüppas, CAN mootoritunnid kasvasid); võti järgmine sõit (`nextTripId`); tuletatud impordis; kontrolli märge (`reviewedAt`, `reviewedBy`, `reviewNote`) jääb ümberarvutusel alles, kontrollitud vahet ei kustutata |
| `TripImportState` | `trip_import_state` | jah | Seadme sõitude impordi olek (lõplik kuni, viimane viga, kohtade ja seoste sõrmejälg) |
| `PointOfInterest` | `points_of_interest` | jah | Objekt (kuivati, ladu, töökoda jm): asukoht, raadius, kontakt |

- Telemeetria (GPS, süüde, kiirus jm) on eraldi TimescaleDB andmebaasis (`measurements`), seotud seadme IMEI kaudu.

```mermaid
erDiagram
  Vehicle {
    String id PK
    String name
    VehicleType type
    String category "valikuline"
    String manufacturer "valikuline"
    String model
    Float powerKw "valikuline"
    Float acquisitionCost "valikuline"
    DateTime acquisitionDate "valikuline"
    Float depreciationRate "valikuline"
    String depreciationMethod "valikuline"
    String regNumber "valikuline"
    String serialNumber "valikuline"
    Int year "valikuline"
    Float workingWidthM
    String color
    Float fuelCapacityL "valikuline"
    String serviceArticleId FK "valikuline"
    Decimal hourlyRate "valikuline"
    String fuelArticleId FK "valikuline"
    Float lastLatitude "valikuline"
    Float lastLongitude "valikuline"
    DateTime lastActiveAt "valikuline"
    String notes "valikuline"
    DateTime createdAt
    DateTime updatedAt
  }
  Implement {
    String id PK
    String name
    ImplementType type
    String category "valikuline"
    Float workingWidthM "valikuline"
    Float acquisitionCost "valikuline"
    DateTime acquisitionDate "valikuline"
    Float depreciationRate "valikuline"
    String depreciationMethod "valikuline"
    String manufacturer "valikuline"
    String model "valikuline"
    String regNumber "valikuline"
    String serialNumber "valikuline"
    Int year "valikuline"
    String serviceArticleId FK "valikuline"
    Decimal hourlyRate "valikuline"
    String notes "valikuline"
    DateTime createdAt
    DateTime updatedAt
  }
  TelemetryDevice {
    String id PK
    DeviceConnectivity connectivityType
    String imei UK "valikuline"
    String macAddress UK "valikuline"
    String model
    String simNumber "valikuline"
    String firmware "valikuline"
    DateTime acquisitionDate "valikuline"
    DeviceStatus status
    String notes "valikuline"
    Boolean reportsWhenParked
    DateTime createdAt
    DateTime updatedAt
  }
  DeviceOwnership {
    String id PK
    DeviceIdentifierKind kind
    String identifier
    String deviceId "valikuline"
    DateTime validFrom
    DateTime validTo "valikuline"
    DateTime createdAt
  }
  DeviceAssignment {
    String id PK
    String deviceId FK
    String vehicleId FK "valikuline"
    String implementId FK "valikuline"
    DateTime startedAt
    DateTime endedAt "valikuline"
    Float lastLatitude "valikuline"
    Float lastLongitude "valikuline"
    String notes "valikuline"
    DateTime createdAt
    DateTime updatedAt
  }
  ImplementAssignment {
    String id PK
    String vehicleId FK
    String implementId FK
    DateTime startedAt
    DateTime endedAt "valikuline"
    String notes "valikuline"
    DateTime createdAt
    DateTime updatedAt
  }
  VehicleTrip {
    String id PK
    String deviceId FK
    DateTime startedAt
    DateTime endedAt
    TripStatus status
    Float startLat
    Float startLng
    Json startPlace "valikuline"
    Float endLat
    Float endLng
    Json endPlace "valikuline"
    Json visits "valikuline"
    Float distanceKm
    Float movingMinutes
    Float idleMinutes
    Int pauseCount
    Float pauseMinutes
    Float maxSpeedKmh "valikuline"
    Float avgSpeedKmh "valikuline"
    Float fuelLiters "valikuline"
    Float fuelLevelStartPct "valikuline"
    Float fuelLevelEndPct "valikuline"
    Float engineHoursStart "valikuline"
    Float engineHoursEnd "valikuline"
    Float minLat
    Float minLng
    Float maxLat
    Float maxLng
    Int pointCount
    Float areaHa "valikuline"
    Boolean manualImplement
    String implementId "valikuline"
    Float widthM "valikuline"
    String notes "valikuline"
    DateTime deletedAt "valikuline"
    String deletedBy "valikuline"
    DateTime computedAt
    DateTime createdAt
    DateTime updatedAt
  }
  VehicleTripField {
    String id PK
    String tripId FK
    Int fieldSeasonId FK
    DateTime arriveAt
    DateTime leaveAt
    Float activeMinutes
    Float areaHa "valikuline"
    String implementId "valikuline"
    Float widthM "valikuline"
    Float fuelFieldL "valikuline"
    Float fuelSharedL "valikuline"
    DateTime computedAt
  }
  VehicleTripGap {
    String id PK
    String deviceId FK
    String prevTripId FK "valikuline"
    String nextTripId FK,UK
    DateTime startedAt
    DateTime endedAt
    Float powerLostMinutes "valikuline"
    Float silentMinutes "valikuline"
    Float fuelDropPct "valikuline"
    Float jumpM "valikuline"
    Float engineHoursGrowth "valikuline"
    DateTime reviewedAt "valikuline"
    String reviewedBy "valikuline"
    String reviewNote "valikuline"
    DateTime computedAt
    DateTime createdAt
    DateTime updatedAt
  }
  TripImportState {
    String deviceId PK,FK
    DateTime finalizedUntil "valikuline"
    DateTime lastRunAt "valikuline"
    String lastError "valikuline"
    DateTime lastErrorAt "valikuline"
    String placesFingerprint "valikuline"
    DateTime placesCheckedAt "valikuline"
    String assignmentsFingerprint "valikuline"
    DateTime assignmentsCheckedAt "valikuline"
  }
  PointOfInterest {
    String id PK
    String name
    PoiCategory category
    Float latitude
    Float longitude
    Int radiusM
    String description "valikuline"
    String capacity "valikuline"
    String contactPerson "valikuline"
    String phone "valikuline"
    String accessNotes "valikuline"
    DateTime createdAt
    DateTime updatedAt
  }
  Article {
    String id PK
    String categoryId FK
    String cropVarietyId FK "valikuline"
    String cropId FK "valikuline"
    String defaultWarehouseId FK "valikuline"
    String priaPlantProtectionId FK "valikuline"
    String priaFertilizerId FK "valikuline"
  }
  FieldSeason {
    Int id PK
    Int fieldId FK
    Int seasonId FK "valikuline"
    String operatorId FK "valikuline"
    String cropId FK "valikuline"
    String varietyId FK "valikuline"
    Int weatherPointId FK "valikuline"
    String priaFieldId FK "valikuline"
  }
  Attachment {
    String id PK
    Int soilSampleId FK "valikuline"
    String workEntryId FK "valikuline"
    String vehicleId FK "valikuline"
    String implementId FK "valikuline"
    String articleId FK "valikuline"
    String stockDocumentId FK "valikuline"
    String salesInvoiceId FK "valikuline"
    String createdById FK "valikuline"
  }
  WorkEntry {
    String id PK
    String fieldWorkId FK
    String workerId FK "valikuline"
    String vehicleId FK "valikuline"
    String implementId FK "valikuline"
    String harvestLotId FK "valikuline"
    String warehouseId FK "valikuline"
    String tripId FK "valikuline"
    String createdById FK "valikuline"
    String financeConfirmedById FK "valikuline"
  }
  WorkEntryLine {
    String id PK
    String entryId FK
    String vehicleId FK "valikuline"
    String implementId FK "valikuline"
    String articleId FK "valikuline"
    String warehouseId FK "valikuline"
  }
  Warehouse {
    String id PK
    String poiId FK,UK "valikuline"
    Int fieldId FK,UK "valikuline"
  }
  Article |o--o{ Vehicle : "serviceArticle"
  Article |o--o{ Vehicle : "fuelArticle"
  Article |o--o{ Implement : "serviceArticle"
  TelemetryDevice ||--o{ DeviceAssignment : "device"
  Vehicle |o--o{ DeviceAssignment : "vehicle"
  Implement |o--o{ DeviceAssignment : "implement"
  Vehicle ||--o{ ImplementAssignment : "vehicle"
  Implement ||--o{ ImplementAssignment : "implement"
  TelemetryDevice ||--o{ VehicleTrip : "device"
  VehicleTrip ||--o{ VehicleTripField : "trip"
  FieldSeason ||--o{ VehicleTripField : "fieldSeason"
  TelemetryDevice ||--o{ VehicleTripGap : "device"
  VehicleTrip |o--o{ VehicleTripGap : "prevTrip"
  VehicleTrip ||--o| VehicleTripGap : "nextTrip"
  TelemetryDevice ||--o| TripImportState : "device"
  Vehicle |o--o{ Attachment : "vehicle"
  Implement |o--o{ Attachment : "implement"
  Vehicle |o--o{ WorkEntry : "vehicle"
  Implement |o--o{ WorkEntry : "implement"
  VehicleTrip |o--o{ WorkEntry : "trip"
  Vehicle |o--o{ WorkEntryLine : "vehicle"
  Implement |o--o{ WorkEntryLine : "implement"
  PointOfInterest |o--o| Warehouse : "poi"
```

## Laoarvestus

Kulumaterjalide laod, laokanded ja laoseisu koond. Põllutöö kande materjalid kantakse maha kande lao (`WorkEntry.warehouseId`) järgi.

| Mudel | Tabel | Ettevõttepõhine | Sisu |
|---|---|---|---|
| `Warehouse` | `warehouses` | jah | Ladu (üks põhiladu); valikuline seos huvipunktiga |
| `StockDocument` | `stock_documents` | jah | Laokanne: arvele võtmine, mahakandmine või ülekanne |
| `StockDocumentLine` | `stock_document_lines` | jah | Laokande rida: materjal, kogus, hind, FIFO kulu, hindamata kogus |
| `ArticleStock` | `article_stock` | jah | Laoseisu koond materjali ja lao kaupa (kogus, väärtus) |
| `HarvestLot` | `harvest_lots` | jah | Saagipartii: hooaja ja kultuuri koristuse kaalumine ja kuivatus |
| `HarvestLotWeighing` | `harvest_lot_weighings` | jah | Partii kaalumine (tonnid, terade lao sissetulek) |
| `HarvestLotWeighingField` | `harvest_lot_weighing_fields` | jah | Kaalumisel olnud vilja põld (vabatahtlik; mitme põllu koorem punkrite järgi) |
| `HarvestLotField` | `harvest_lot_fields` | jah | Märge „Põld kaalutud“ partiis |
| `GrainLoad` | `grain_loads` | jah | Kevili koorem (import): kaalud, niiskus, kvaliteet; seotud kaalumise või ülekandega |
| `HarvestLotCost` | `harvest_lot_costs` | jah | Partii kuivatuskulu (teenus või kaup) |
| `SalesInvoice` | `sales_invoices` | jah | Müügiarve: ostja, ladu, KM määr; salvestamine loob laokanded |
| `SalesInvoiceLine` | `sales_invoice_lines` | jah | Müügiarve rida: materjal, kogus, hind, summa km-ta; valikuline Kevili koorem |

- `warehouses` — laod; täpselt üks põhiladu (`isDefault`); valikuline seos huvipunktiga (`poiId`).
- `stock_documents` / `stock_document_lines` — laokanded: arvele võtmine (summa km-ta), mahakandmine (põhjus), ülekanne (lähte- ja sihtladu). `fifoCost` ja `shortageQty` arvutab süsteem.
- `article_stock` — laoseisu koond materjali ja lao kaupa (kogus, väärtus, hindamata kogus); kirjutab ainult ümberarvutus.
- `work_entries.warehouseId` — ladu, kust kande materjalid võetakse (tühi = põhiladu).
- `harvest_lots` — saagipartii (hooaeg + kultuur + ladu): koristuskanded viitavad partiile (`work_entries.harvestLotId`); `harvest_lot_weighings` — kaalumised (terade lao sissetulek, hindamata); `harvest_lot_costs` — kuivatuskulud (teenus või kaup); suletud partii jaotab punkri kaalu kanderidadele (`harvestTonnesManual` = käsitsi tonnid).
- `sales_invoices` / `sales_invoice_lines` — müügiarved: salvestamine loob laokanded (mahakandmine, `stock_documents.salesInvoiceId`); read võivad viidata Kevili koormale.
- FIFO: liikumised arvutatakse iga muudatuse järel materjali kaupa uuesti (`src/server/stock.ts`); põllutöö kande materjalirea `unitPrice` = FIFO hind.

```mermaid
erDiagram
  Warehouse {
    String id PK
    String name
    Boolean isDefault
    Boolean isActive
    String poiId FK,UK "valikuline"
    Int fieldId FK,UK "valikuline"
    String notes "valikuline"
    DateTime createdAt
    DateTime updatedAt
  }
  StockDocument {
    String id PK
    StockDocumentKind kind
    DateTime date
    String warehouseId FK
    String toWarehouseId FK "valikuline"
    String supplierId FK "valikuline"
    String documentNo "valikuline"
    WriteOffReason writeOffReason "valikuline"
    String notes "valikuline"
    String salesInvoiceId FK "valikuline"
    DateTime createdAt
    DateTime updatedAt
  }
  StockDocumentLine {
    String id PK
    String documentId FK
    String articleId FK
    Float quantity
    Decimal amount "valikuline"
    Decimal fifoCost "valikuline"
    Float shortageQty "valikuline"
    Float countedQty "valikuline"
    Float diffQty "valikuline"
    Int sortOrder
  }
  ArticleStock {
    String articleId PK,FK
    String warehouseId PK,FK
    Float qty
    Decimal value
    Float unpricedQty
    Float pricedQty
  }
  HarvestLot {
    String id PK
    String name
    String grainName "valikuline"
    String bunkerArticleId FK "valikuline"
    Int seasonId FK
    String cropId FK
    String articleId FK
    String warehouseId FK
    HarvestLotStatus status
    Float bunkerTonnes "valikuline"
    Float externalBunkers "valikuline"
    Float externalAreaHa "valikuline"
    String externalNotes "valikuline"
    DateTime closedAt "valikuline"
    String notes "valikuline"
    DateTime createdAt
    DateTime updatedAt
  }
  HarvestLotWeighing {
    String id PK
    String lotId FK
    DateTime date
    Float tonnes
    String warehouseId FK "valikuline"
    String notes "valikuline"
    DateTime createdAt
    DateTime updatedAt
  }
  HarvestLotWeighingField {
    String id PK
    String weighingId FK
    Int fieldSeasonId FK
    Float bunkers "valikuline"
  }
  HarvestLotField {
    String id PK
    String lotId FK
    Int fieldSeasonId FK
    DateTime createdAt
    DateTime updatedAt
  }
  GrainLoad {
    String id PK
    String waybillNo
    DateTime date
    String terminal
    String vehicleNo "valikuline"
    String goods
    String goodsDetail "valikuline"
    Float grossTonnes "valikuline"
    Float tareTonnes "valikuline"
    Float wetTonnes
    Float netTonnes
    Float moisturePct "valikuline"
    Json quality "valikuline"
    String weighingId FK,UK "valikuline"
    String stockDocumentId FK,UK "valikuline"
    DateTime createdAt
    DateTime updatedAt
  }
  HarvestLotCost {
    String id PK
    String lotId FK
    DateTime date
    String articleId FK
    Float quantity
    Decimal unitPrice "valikuline"
    String notes "valikuline"
    DateTime createdAt
    DateTime updatedAt
  }
  SalesInvoice {
    String id PK
    String invoiceNo
    DateTime date
    DateTime dueDate "valikuline"
    String buyerId FK
    String contractNo "valikuline"
    String factoringContractNo "valikuline"
    Float vatRate
    String warehouseId FK
    String creditOfId FK "valikuline"
    String notes "valikuline"
    DateTime createdAt
    DateTime updatedAt
  }
  SalesInvoiceLine {
    String id PK
    String invoiceId FK
    String articleId FK
    String description "valikuline"
    String buyerCode "valikuline"
    Float quantity "valikuline"
    Decimal unitPrice "valikuline"
    Decimal amount
    String grainLoadId FK "valikuline"
    String warehouseId FK "valikuline"
    Int sortOrder
  }
  PointOfInterest {
    String id PK
  }
  Field {
    Int id PK
    String operatorId FK "valikuline"
  }
  RelatedParty {
    String id PK
    String serviceArticleId FK "valikuline"
  }
  Article {
    String id PK
    String categoryId FK
    String cropVarietyId FK "valikuline"
    String cropId FK "valikuline"
    String defaultWarehouseId FK "valikuline"
    String priaPlantProtectionId FK "valikuline"
    String priaFertilizerId FK "valikuline"
  }
  Season {
    Int id PK
  }
  Crop {
    String id PK
  }
  FieldSeason {
    Int id PK
    Int fieldId FK
    Int seasonId FK "valikuline"
    String operatorId FK "valikuline"
    String cropId FK "valikuline"
    String varietyId FK "valikuline"
    Int weatherPointId FK "valikuline"
    String priaFieldId FK "valikuline"
  }
  Attachment {
    String id PK
    Int soilSampleId FK "valikuline"
    String workEntryId FK "valikuline"
    String vehicleId FK "valikuline"
    String implementId FK "valikuline"
    String articleId FK "valikuline"
    String stockDocumentId FK "valikuline"
    String salesInvoiceId FK "valikuline"
    String createdById FK "valikuline"
  }
  WorkEntry {
    String id PK
    String fieldWorkId FK
    String workerId FK "valikuline"
    String vehicleId FK "valikuline"
    String implementId FK "valikuline"
    String harvestLotId FK "valikuline"
    String warehouseId FK "valikuline"
    String tripId FK "valikuline"
    String createdById FK "valikuline"
    String financeConfirmedById FK "valikuline"
  }
  WorkEntryLine {
    String id PK
    String entryId FK
    String vehicleId FK "valikuline"
    String implementId FK "valikuline"
    String articleId FK "valikuline"
    String warehouseId FK "valikuline"
  }
  PointOfInterest |o--o| Warehouse : "poi"
  Field |o--o| Warehouse : "field"
  Warehouse ||--o{ StockDocument : "warehouse"
  Warehouse |o--o{ StockDocument : "toWarehouse"
  RelatedParty |o--o{ StockDocument : "supplier"
  SalesInvoice |o--o{ StockDocument : "salesInvoice"
  StockDocument ||--o{ StockDocumentLine : "document"
  Article ||--o{ StockDocumentLine : "article"
  Article ||--o{ ArticleStock : "article"
  Warehouse ||--o{ ArticleStock : "warehouse"
  Season ||--o{ HarvestLot : "season"
  Crop ||--o{ HarvestLot : "crop"
  Article ||--o{ HarvestLot : "article"
  Article |o--o{ HarvestLot : "bunkerArticle"
  Warehouse ||--o{ HarvestLot : "warehouse"
  HarvestLot ||--o{ HarvestLotWeighing : "lot"
  Warehouse |o--o{ HarvestLotWeighing : "warehouse"
  HarvestLotWeighing ||--o{ HarvestLotWeighingField : "weighing"
  FieldSeason ||--o{ HarvestLotWeighingField : "fieldSeason"
  HarvestLot ||--o{ HarvestLotField : "lot"
  FieldSeason ||--o{ HarvestLotField : "fieldSeason"
  HarvestLotWeighing |o--o| GrainLoad : "weighing"
  StockDocument |o--o| GrainLoad : "stockDocument"
  HarvestLot ||--o{ HarvestLotCost : "lot"
  Article ||--o{ HarvestLotCost : "article"
  RelatedParty ||--o{ SalesInvoice : "buyer"
  Warehouse ||--o{ SalesInvoice : "warehouse"
  SalesInvoice |o--o| SalesInvoice : "creditOf"
  SalesInvoice ||--o{ SalesInvoiceLine : "invoice"
  Article ||--o{ SalesInvoiceLine : "article"
  GrainLoad |o--o{ SalesInvoiceLine : "grainLoad"
  Warehouse |o--o{ SalesInvoiceLine : "warehouse"
  StockDocument |o--o{ Attachment : "stockDocument"
  SalesInvoice |o--o{ Attachment : "salesInvoice"
  Warehouse |o--o{ Article : "defaultWarehouse"
  Warehouse |o--o{ WorkEntry : "warehouse"
  HarvestLot |o--o{ WorkEntry : "harvestLot"
  Warehouse |o--o{ WorkEntryLine : "warehouse"
```

## Ilm

ERA5-Landi ilmaandmed ruutude (0,1° ruudustik, ~9 km) kaupa. Tabelid `WeatherPoint` ja `WeatherDaily` on **ettevõtteülesed**: neil pole `tenant_id`-d ega RLS-i, sama ruudu põllud kasutavad ühte punkti. Hooaeg seotakse ruuduga (`FieldSeason.weatherPointId`, nullimine kustutamisel), kokkuvõtted arvutatakse päevaandmetest päringu ajal ega salvestu. Tunniprognoos (`WeatherForecastCell`) on samuti ettevõtteülene; pritsimisreeglid ja CDS võti on ettevõttepõhised.

| Mudel | Tabel | Ettevõttepõhine | Sisu |
|---|---|---|---|
| `WeatherPoint` | `weather_points` | – | Ilmaruut: keskpunkt (`lat`, `lon`, unikaalne paar), `hasData` (false = üle vee), laetud vahemik (`loadedFrom`, `loadedUntil`), `finalUntil` (kuni selle päevani andmed lõplikud), laadimise olek (`lastAttemptAt`, `lastSuccessAt`, `lastError`, `failCount`) |
| `WeatherDaily` | `weather_daily` | – | Punkti päev (võti `pointId` + `date`, Tallinna kalendripäev): `tMin`, `tMax`, `tMean` °C, `precipMm`, `potEvapMm` (Makkinki valem päikesekiirgusest ja keskmisest temperatuurist), `soilMoisture1` (0–7 cm), `soilMoisture2` (7–28 cm), `isFinal` (false = ERA5T esialgne) |
| `TenantWeatherCredential` | `tenant_weather_credentials` | jah | Ettevõtte oma Copernicuse (CDS) API võti: `tenantId` (unikaalne, üks võti ettevõtte kohta), `cdsKeyEnc` (AES-256-GCM, võti `SECRETS_KEY`; kliendile ei tagastata kunagi), `updatedAt`/`updatedBy` (kes ja millal salvestas), `lastUsedAt` (viimane edukas laadimine), `lastError` (viimane 401/403 selle võtmega) |
| `WeatherForecastCell` | `weather_forecast_cells` | – | Met Norway tunniprognoos 0,05° ruudu kohta (vahemälu): tunnid, aegumine, viimane laadimisviga |
| `SprayWeatherRule` | `spray_weather_rules` | jah | Ettevõtte pritsimisreeglid (tuul, puhangud, sademed, temperatuur, niiskus, akna pikkus); rida puudub = vaikeväärtused; muudab ainult admin |

- **CDS võtme voog:** ilmaandmed on ühised, aga laadimiseks on vaja võtit. Ettevõtte admin salvestab võtme menüüs „Ilmaandmete ühendus“ (`PUT /api/weather/credential`; server kontrollib võtit CDS-is ja salvestab krüpteeritult). Laadija valib punkti jaoks võtme ettevõtete seast, kellel on (a) kehtiv `WEATHER` litsents, (b) selle punktiga seotud hooaegu ja (c) salvestatud võti; järjekord: viimati kasutatud esimesena. 401/403 märgitakse võtme `lastError`-iks ja proovitakse järgmist; edu seab `lastUsedAt`. Kui ühelgi kandidaadil võtit pole, jääb punkti `lastError` = „Ühelgi selle ruudu ettevõttel pole CDS võtit“ ja `failCount` ei kasva. Võtmeid loetakse üle ettevõtete `authDb()` kaudu (BYPASSRLS). Keskkonnamuutuja `CDS_API_KEY` ei kasutata.
- `Crop.gddBaseC` ja `CatalogCrop.gddBaseC` (Float, vaikimisi 5): temperatuurisumma (GDD) baas °C; platvormi kataloogist loodud kultuur pärib selle (nt mais 10).

```mermaid
erDiagram
  WeatherPoint {
    Int id PK
    Float lat
    Float lon
    Boolean hasData "valikuline"
    DateTime loadedFrom "valikuline"
    DateTime loadedUntil "valikuline"
    DateTime finalUntil "valikuline"
    DateTime lastAttemptAt "valikuline"
    DateTime lastSuccessAt "valikuline"
    String lastError "valikuline"
    Int failCount
    DateTime createdAt
  }
  WeatherDaily {
    Int pointId PK,FK
    DateTime date PK
    Float tMin
    Float tMax
    Float tMean
    Float precipMm
    Float potEvapMm "valikuline"
    Float soilMoisture1 "valikuline"
    Float soilMoisture2 "valikuline"
    Boolean isFinal
  }
  TenantWeatherCredential {
    String id PK
    String cdsKeyEnc
    DateTime updatedAt
    DateTime lastUsedAt "valikuline"
    String lastError "valikuline"
  }
  WeatherForecastCell {
    Int id PK
    Float lat
    Float lon
    DateTime fetchedAt
    DateTime expiresAt
    String lastModified "valikuline"
    Json hours
    String error "valikuline"
    DateTime errorAt "valikuline"
  }
  SprayWeatherRule {
    String id PK
    Float maxWindMs
    Float maxGustMs
    Int dryHoursAfter
    Float minTempC
    Float maxTempC
    Float minHumidityPct
    Int minWindowHours
    DateTime updatedAt
  }
  FieldSeason {
    Int id PK
    Int fieldId FK
    Int seasonId FK "valikuline"
    String operatorId FK "valikuline"
    String cropId FK "valikuline"
    String varietyId FK "valikuline"
    Int weatherPointId FK "valikuline"
    String priaFieldId FK "valikuline"
  }
  WeatherPoint ||--o{ WeatherDaily : "point"
  WeatherPoint |o--o{ FieldSeason : "weatherPoint"
```

## PRIA

Põlluraamatu andmevahetus PRIA-ga ja PRIA registrid. Põllud, saatmise seis ja aasta seis on ettevõttepõhised; registrid (taimekaitsevahendid, väetised, sordid, klassifikaatorid) on ettevõtteülesed.

| Mudel | Tabel | Ettevõttepõhine | Sisu |
|---|---|---|---|
| `PriaField` | `pria_fields` | jah | PRIA põld aasta kaupa, toodud PRIA päringust: põllu nr, massiiv, pindala, kultuuri kood, piir |
| `PriaActivitySync` | `pria_activity_syncs` | jah | Kande osa PRIA-sse saatmise seis: andmevahetuse ID, viimati saadetud sisu, vastus ja vead |
| `PriaYearState` | `pria_year_states` | jah | Ettevõtte PRIA aasta seis: viimane toomine, ainult PRIA-s olevad tegevused, saatmise lukk |
| `PriaPlantProtectionProduct` | `pria_plant_protection_products` | – | Taimekaitsevahendite registri toode: reg nr, toimeained, loa lõpp, kas registris kehtiv |
| `PriaPlantProtectionUse` | `pria_plant_protection_uses` | – | Taimekaitsevahendi kasutusala: kultuur, kahjustajad, kulunorm, kordade arv, intervall, ooteaeg, veekaitse puhver |
| `PriaFertilizer` | `pria_fertilizers` | – | Väetiste registri toode: reg nr, liik, N/P/K % |
| `PriaVariety` | `pria_varieties` | – | Sordiregistri sort: liik, sordilehe staatus |
| `PriaClassifier` | `pria_classifiers` | – | PRIA klassifikaatori väärtus (grupp + kood, nt tegevus, väetamise materjal) |
| `PriaRegistrySync` | `pria_registry_syncs` | – | Registri laadimise olek allika kaupa: viimane katse ja õnnestumine, ridade arv, viga |

- Üks kanne võib PRIA-sse minna mitme osana (`partNo`): väetamisel ja lupjamisel osa materjali kohta, muidu 0. Kande kustutamisel jääb saatmise rida alles (`workEntryId` tühi).
- Registrist kadunud toodet ei kustutata, vaid märgitakse `activeInRegister` = false. Taimekaitsevahendi kasutusalad kirjutab laadija iga kord uuesti (`src/server/pria/registries.ts`).

```mermaid
erDiagram
  PriaField {
    String id PK
    Int year
    String exchangeId
    String fieldNo
    String blockId "valikuline"
    Float areaHa
    String cropCode "valikuline"
    Json geometry
    Json raw
    DateTime fetchedAt
    DateTime createdAt
    DateTime updatedAt
  }
  PriaActivitySync {
    String id PK
    String workEntryId FK "valikuline"
    Int partNo
    String exchangeId
    Int year
    String priaFieldExchangeId "valikuline"
    PriaSyncStatus status
    Json sentPayload "valikuline"
    String sentHash "valikuline"
    DateTime sentAt "valikuline"
    String sentById "valikuline"
    Json lastResponse "valikuline"
    Json lastErrors "valikuline"
    DateTime createdAt
    DateTime updatedAt
  }
  PriaYearState {
    String id PK
    Int year
    DateTime fetchedAt
    String fetchedBy "valikuline"
    Json priaOnly
    DateTime sendingSince "valikuline"
    DateTime updatedAt
  }
  PriaPlantProtectionProduct {
    String id PK
    String regNo UK
    String name
    String kind "valikuline"
    String activeIngredients "valikuline"
    Boolean activeInRegister
    DateTime authorizationEndsAt "valikuline"
    DateTime inactiveSince "valikuline"
    DateTime updatedAt
  }
  PriaPlantProtectionUse {
    String id PK
    String productId FK
    String cropLabel
    String eppoCode "valikuline"
    String pests
    Float doseMin "valikuline"
    Float doseMax "valikuline"
    String unit
    String place
    Int maxApplications "valikuline"
    Int minIntervalDays "valikuline"
    Int phiDays "valikuline"
    String restrictions
    Int waterBufferM "valikuline"
    Boolean pollinatorNightOnly
  }
  PriaFertilizer {
    String id PK
    String regNo UK
    String name
    String kind "valikuline"
    String registerType "valikuline"
    Float nPct "valikuline"
    Float pPct "valikuline"
    Float kPct "valikuline"
    Boolean activeInRegister
    DateTime updatedAt
  }
  PriaVariety {
    String id PK
    Int srid UK
    String name
    String species "valikuline"
    String status "valikuline"
    Boolean activeInRegister
    DateTime updatedAt
  }
  PriaClassifier {
    String id PK
    String group
    String code
    String name
    Json extra "valikuline"
    PriaClassifierSource source
    DateTime updatedAt
  }
  PriaRegistrySync {
    String source PK
    DateTime lastAttemptAt "valikuline"
    DateTime lastSuccessAt "valikuline"
    Int rowCount
    String lastError "valikuline"
    Int unreadFields
  }
  WorkEntry {
    String id PK
    String fieldWorkId FK
    String workerId FK "valikuline"
    String vehicleId FK "valikuline"
    String implementId FK "valikuline"
    String harvestLotId FK "valikuline"
    String warehouseId FK "valikuline"
    String tripId FK "valikuline"
    String createdById FK "valikuline"
    String financeConfirmedById FK "valikuline"
  }
  FieldSeason {
    Int id PK
    Int fieldId FK
    Int seasonId FK "valikuline"
    String operatorId FK "valikuline"
    String cropId FK "valikuline"
    String varietyId FK "valikuline"
    Int weatherPointId FK "valikuline"
    String priaFieldId FK "valikuline"
  }
  CropVariety {
    String id PK
    String cropId FK
    String priaVarietyId FK "valikuline"
  }
  Article {
    String id PK
    String categoryId FK
    String cropVarietyId FK "valikuline"
    String cropId FK "valikuline"
    String defaultWarehouseId FK "valikuline"
    String priaPlantProtectionId FK "valikuline"
    String priaFertilizerId FK "valikuline"
  }
  WorkEntry |o--o{ PriaActivitySync : "workEntry"
  PriaPlantProtectionProduct ||--o{ PriaPlantProtectionUse : "product"
  PriaField |o--o{ FieldSeason : "priaField"
  PriaVariety |o--o{ CropVariety : "priaVariety"
  PriaPlantProtectionProduct |o--o{ Article : "priaPlantProtection"
  PriaFertilizer |o--o{ Article : "priaFertilizer"
```

## Manused

Kõigi manuste ühine tabel. Igal omanikutüübil on oma viiteveerg ja täidetud on täpselt üks (andmebaasi CHECK `attachments_one_owner`). Failid on serveri kettal, tabelis on ainult kirje.

| Mudel | Tabel | Ettevõttepõhine | Sisu |
|---|---|---|---|
| `Attachment` | `attachments` | jah | Manus (pilt või PDF) ühel omanikul: mullaproov, kanne, masin, haakeriist, artikkel, laokanne või müügiarve |

- Laokande ja müügiarve manuseid näeb ainult finantsjuht ja admin.

```mermaid
erDiagram
  Attachment {
    String id PK
    Int soilSampleId FK "valikuline"
    String workEntryId FK "valikuline"
    String vehicleId FK "valikuline"
    String implementId FK "valikuline"
    String articleId FK "valikuline"
    String stockDocumentId FK "valikuline"
    String salesInvoiceId FK "valikuline"
    String kind
    String fileName
    String mimeType
    Int sizeBytes
    String storageKey UK
    Boolean hasThumbnail
    Int width "valikuline"
    Int height "valikuline"
    String description "valikuline"
    DateTime takenAt "valikuline"
    Json location "valikuline"
    String pdfText "valikuline"
    String createdById FK "valikuline"
    DateTime createdAt
    DateTime updatedAt
  }
  SoilSample {
    Int id PK
  }
  WorkEntry {
    String id PK
    String fieldWorkId FK
    String workerId FK "valikuline"
    String vehicleId FK "valikuline"
    String implementId FK "valikuline"
    String harvestLotId FK "valikuline"
    String warehouseId FK "valikuline"
    String tripId FK "valikuline"
    String createdById FK "valikuline"
    String financeConfirmedById FK "valikuline"
  }
  Vehicle {
    String id PK
    String serviceArticleId FK "valikuline"
    String fuelArticleId FK "valikuline"
  }
  Implement {
    String id PK
    String serviceArticleId FK "valikuline"
  }
  Article {
    String id PK
    String categoryId FK
    String cropVarietyId FK "valikuline"
    String cropId FK "valikuline"
    String defaultWarehouseId FK "valikuline"
    String priaPlantProtectionId FK "valikuline"
    String priaFertilizerId FK "valikuline"
  }
  StockDocument {
    String id PK
    String warehouseId FK
    String toWarehouseId FK "valikuline"
    String supplierId FK "valikuline"
    String salesInvoiceId FK "valikuline"
  }
  SalesInvoice {
    String id PK
    String buyerId FK
    String warehouseId FK
    String creditOfId FK "valikuline"
  }
  User {
    String id PK
  }
  SoilSample |o--o{ Attachment : "soilSample"
  WorkEntry |o--o{ Attachment : "workEntry"
  Vehicle |o--o{ Attachment : "vehicle"
  Implement |o--o{ Attachment : "implement"
  Article |o--o{ Attachment : "article"
  StockDocument |o--o{ Attachment : "stockDocument"
  SalesInvoice |o--o{ Attachment : "salesInvoice"
  User |o--o{ Attachment : "createdByUser"
```

## Isikud, kasutajad ja tugi

Seotud isikud (töötajad, omanikud, operaatorid, partnerid) ja rakenduse kasutajad. Tugiligipääs lubab teenusepakkujal ettevõtte andmeid ajutiselt vaadata.

| Mudel | Tabel | Ettevõttepõhine | Sisu |
|---|---|---|---|
| `RelatedParty` | `related_parties` | jah | Seotud isik/ettevõte: töötaja, omanik, operaator, partner |
| `User` | `users` | jah | Rakenduse kasutaja (ettevõtte), rollid |
| `Session` | `sessions` | – | Kasutaja sessioon |
| `PasswordToken` | `password_tokens` | – | Parooli seadmise / kutse token |
| `SupportGrant` | `support_grants` | jah | Ettevõtte antud tugiligipääs teenusepakkujale |
| `SupportAccessLog` | `support_access_log` | jah | Tugiligipääsu logi |
| `ApiKey` | `api_keys` | – | AI-ühenduse (MCP) võti: räsi, algus, viimane kasutus, tühistamine |

```mermaid
erDiagram
  RelatedParty {
    String id PK
    String name
    PartyType type
    String code "valikuline"
    String vatNumber "valikuline"
    PartyRole[] roles
    String phone "valikuline"
    String email "valikuline"
    String address "valikuline"
    String bankAccount "valikuline"
    String serviceArticleId FK "valikuline"
    Decimal hourlyRate "valikuline"
    String notes "valikuline"
    DateTime createdAt
    DateTime updatedAt
  }
  User {
    String id PK
    String username UK
    String passwordHash
    String displayName "valikuline"
    String email UK "valikuline"
    Boolean isActive
    Boolean isAdmin
    Boolean mustChangePassword
    Boolean isFinanceManager
    DateTime lastLoginAt "valikuline"
    DateTime lastSeenReleaseAt "valikuline"
    Boolean receiveReleaseNotes
    Boolean morningSummaryEmail
    String morningSummaryTime
    Boolean morningSummaryWeekdaysOnly
    DateTime morningSummarySentOn "valikuline"
    String personalCode "valikuline"
    String personalCodeCountry
    DateTime createdAt
    DateTime updatedAt
  }
  Session {
    String id PK
    String userId FK
    String tokenHash UK
    DateTime expiresAt
    DateTime lastSeenAt
    String userAgent "valikuline"
    DateTime createdAt
  }
  PasswordToken {
    Int id PK
    String userId FK
    String purpose
    String tokenHash UK
    DateTime expiresAt
    DateTime usedAt "valikuline"
    DateTime createdAt
  }
  SupportGrant {
    String id PK
    String grantedByUserId FK
    DateTime validUntil
    DateTime revokedAt "valikuline"
    DateTime createdAt
  }
  SupportAccessLog {
    String id PK
    String supportGrantId FK
    String platformUsername
    DateTime startedAt
  }
  ApiKey {
    String id PK
    String userId FK
    String name
    String keyHash UK
    String keyPrefix
    DateTime lastUsedAt "valikuline"
    DateTime revokedAt "valikuline"
    DateTime createdAt
  }
  Article {
    String id PK
    String categoryId FK
    String cropVarietyId FK "valikuline"
    String cropId FK "valikuline"
    String defaultWarehouseId FK "valikuline"
    String priaPlantProtectionId FK "valikuline"
    String priaFertilizerId FK "valikuline"
  }
  Field {
    Int id PK
    String operatorId FK "valikuline"
  }
  FieldSeason {
    Int id PK
    Int fieldId FK
    Int seasonId FK "valikuline"
    String operatorId FK "valikuline"
    String cropId FK "valikuline"
    String varietyId FK "valikuline"
    Int weatherPointId FK "valikuline"
    String priaFieldId FK "valikuline"
  }
  FieldCadastralParcel {
    Int id PK
    Int fieldSeasonId FK
    Int cadastralParcelId FK
    String ownerPartyId FK "valikuline"
  }
  Attachment {
    String id PK
    Int soilSampleId FK "valikuline"
    String workEntryId FK "valikuline"
    String vehicleId FK "valikuline"
    String implementId FK "valikuline"
    String articleId FK "valikuline"
    String stockDocumentId FK "valikuline"
    String salesInvoiceId FK "valikuline"
    String createdById FK "valikuline"
  }
  FieldWork {
    String id PK
    Int fieldSeasonId FK
    String workTypeId FK
    String finishedById FK "valikuline"
    String plannedWorkerId FK "valikuline"
  }
  WorkEntry {
    String id PK
    String fieldWorkId FK
    String workerId FK "valikuline"
    String vehicleId FK "valikuline"
    String implementId FK "valikuline"
    String harvestLotId FK "valikuline"
    String warehouseId FK "valikuline"
    String tripId FK "valikuline"
    String createdById FK "valikuline"
    String financeConfirmedById FK "valikuline"
  }
  StockDocument {
    String id PK
    String warehouseId FK
    String toWarehouseId FK "valikuline"
    String supplierId FK "valikuline"
    String salesInvoiceId FK "valikuline"
  }
  SalesInvoice {
    String id PK
    String buyerId FK
    String warehouseId FK
    String creditOfId FK "valikuline"
  }
  Article |o--o{ RelatedParty : "serviceArticle"
  User ||--o{ Session : "user"
  User ||--o{ PasswordToken : "user"
  User ||--o{ SupportGrant : "grantedBy"
  SupportGrant ||--o{ SupportAccessLog : "grant"
  User ||--o{ ApiKey : "user"
  RelatedParty |o--o{ Field : "operator"
  RelatedParty |o--o{ FieldSeason : "operator"
  RelatedParty |o--o{ FieldCadastralParcel : "ownerParty"
  User |o--o{ Attachment : "createdByUser"
  User |o--o{ FieldWork : "finishedBy"
  RelatedParty |o--o{ FieldWork : "plannedWorker"
  RelatedParty |o--o{ WorkEntry : "worker"
  User |o--o{ WorkEntry : "createdByUser"
  User |o--o{ WorkEntry : "financeConfirmedBy"
  RelatedParty |o--o{ StockDocument : "supplier"
  RelatedParty ||--o{ SalesInvoice : "buyer"
```

## Platvorm (teenusepakkuja)

Ettevõtted, litsentsid, platvormi kasutajad, algkataloog uue ettevõtte jaoks, abiartiklid, väljalasketeated ja landing-lehe andmed. Need tabelid ei ole ettevõttepõhised.

| Mudel | Tabel | Ettevõttepõhine | Sisu |
|---|---|---|---|
| `Tenant` | `tenants` | – | Ettevõte (klient) |
| `TenantLicense` | `tenant_licenses` | jah | Ettevõtte litsents ja moodulid |
| `PlatformUser` | `platform_users` | – | Teenusepakkuja (admin.teris.ee) kasutaja |
| `PlatformSession` | `platform_sessions` | – | Platvormi kasutaja sessioon |
| `PlatformAuditLog` | `platform_audit_log` | – | Platvormi tegevuste logi |
| `SupportSession` | `support_sessions` | – | Tugiligipääsu sessioon |
| `HelpArticle` | `help_articles` | – | Abiartikkel (kasutusjuhend) |
| `HelpArticleVersion` | `help_article_versions` | – | Juhendi versioon; alles 50 viimast võtme kohta |
| `ReleaseNote` | `release_notes` | – | Väljalasketeade klientidele: versioon, pealkiri, punktid, olek, e-kirja sihtrühm |
| `ReleaseNoteDelivery` | `release_note_deliveries` | – | Väljalasketeate e-kirja saatmisjärjekord ja logi kasutaja kaupa |
| `CatalogCrop` | `catalog_crops` | – | Algkataloogi kultuur (kopeeritakse uuele ettevõttele) |
| `CatalogCropVariety` | `catalog_crop_varieties` | – | Algkataloogi sort |
| `CatalogWorkType` | `catalog_work_types` | – | Algkataloogi töötüüp (PRIA tegevus) |
| `CatalogWorkTemplate` | `catalog_work_templates` | – | Algkataloogi mall (kasutuseta) |
| `CatalogWorkTemplateItem` | `catalog_work_template_items` | – | Algkataloogi malli rida (kasutuseta) |
| `LandingEvent` | `landing_events` | – | Landing-lehe külastuse sündmus |
| `InterestRequest` | `interest_requests` | – | Landing-lehe huvipäring |
| `PlatformSetting` | `platform_settings` | – | Platvormi seadistus (võti/väärtus, nt AI-ühenduse juhis) |

```mermaid
erDiagram
  Tenant {
    String id PK
    String name
    String registryCode "valikuline"
    TenantStatus status
    String primaryPartyId "valikuline"
    BigInt priaClientId "valikuline"
    DateTime createdAt
    DateTime updatedAt
  }
  TenantLicense {
    String id PK
    DateTime validUntil
    LicenseModule[] modules
    DateTime updatedAt
  }
  PlatformUser {
    String id PK
    String username UK
    String passwordHash
    String totpSecretEnc
    Int totpLastStep
    Boolean isActive
    DateTime lastLoginAt "valikuline"
    DateTime createdAt
    DateTime updatedAt
  }
  PlatformSession {
    String id PK
    String platformUserId FK
    String tokenHash UK
    DateTime expiresAt
    String userAgent "valikuline"
    DateTime createdAt
  }
  PlatformAuditLog {
    String id PK
    String platformUserId "valikuline"
    String action
    String targetTenantId "valikuline"
    Json details "valikuline"
    DateTime createdAt
  }
  SupportSession {
    String id PK
    String targetTenantId
    String supportGrantId
    String platformUserId
    String handoffTokenHash UK "valikuline"
    DateTime handoffExpiresAt
    String sessionTokenHash UK "valikuline"
    DateTime expiresAt "valikuline"
    DateTime createdAt
  }
  HelpArticle {
    String key PK
    String html
    String guideLink "valikuline"
    DateTime updatedAt
    DateTime createdAt
  }
  HelpArticleVersion {
    Int id PK
    String key
    String html
    String guideLink "valikuline"
    DateTime createdAt
  }
  ReleaseNote {
    String id PK
    String version UK
    String title
    String summary "valikuline"
    Json itemsJson
    Json sourceCommitsJson "valikuline"
    String fromCommit "valikuline"
    String toCommit "valikuline"
    ReleaseNoteStatus status
    DateTime publishedAt "valikuline"
    String publishedBy "valikuline"
    ReleaseNoteAudience emailAudience "valikuline"
    DateTime emailQueuedAt "valikuline"
    DateTime createdAt
    DateTime updatedAt
  }
  ReleaseNoteDelivery {
    String id PK
    String releaseNoteId FK
    String userId
    String email
    String displayName "valikuline"
    ReleaseNoteDeliveryStatus status
    String unsubscribeTokenHash UK
    Int attempts
    String lastError "valikuline"
    DateTime sentAt "valikuline"
    DateTime createdAt
  }
  CatalogCrop {
    String id PK
    String name UK
    String scientificName "valikuline"
    CropGroup group
    String color
    String icon "valikuline"
    String priaCode "valikuline"
    Float defaultSeedRateKgHa "valikuline"
    Float defaultYieldTonsHa "valikuline"
    String description "valikuline"
    Boolean isWinterCrop
    Float gddBaseC
    String priaName "valikuline"
    Boolean priaUndersowing
    DateTime createdAt
    DateTime updatedAt
  }
  CatalogCropVariety {
    String id PK
    String catalogCropId FK
    String name
    String breeder "valikuline"
    String maturityDays "valikuline"
    String winterHardiness "valikuline"
    Float recommendedSeedRateKgHa "valikuline"
    Float potentialYieldTonsHa "valikuline"
    String qualityClass "valikuline"
    String notes "valikuline"
    Boolean isActive
  }
  CatalogWorkType {
    String id PK
    String name UK
    WorkPhase phase
    WorkRepeatMode repeatMode
    Int maxRepeats "valikuline"
    Int intervalDays "valikuline"
    Boolean usesMaterials
    String priaCode UK "valikuline"
    Int sortOrder
    Boolean isActive
  }
  CatalogWorkTemplate {
    String id PK
    String catalogCropId FK "valikuline"
    Boolean isWinter
  }
  CatalogWorkTemplateItem {
    String id PK
    String templateId FK
    String catalogWorkTypeId FK
    Int sortOrder
    Int plannedCount "valikuline"
  }
  LandingEvent {
    BigInt id PK
    DateTime ts
    String source
    String event
    String target "valikuline"
    String path
    String visitorClass
    String botName "valikuline"
    String referrerHost "valikuline"
    String utmSource "valikuline"
    String utmMedium "valikuline"
    String utmCampaign "valikuline"
    String device
    String visitorHash
  }
  InterestRequest {
    String id PK
    DateTime createdAt
    DateTime updatedAt
    String name
    String email
    String company "valikuline"
    String phone "valikuline"
    Float areaHa "valikuline"
    String message "valikuline"
    InterestStatus status
    String notes "valikuline"
    DateTime closedAt "valikuline"
    String utmSource "valikuline"
    String referrerHost "valikuline"
  }
  PlatformSetting {
    String key PK
    String value
    DateTime updatedAt
    DateTime createdAt
  }
  PlatformUser ||--o{ PlatformSession : "platformUser"
  ReleaseNote ||--o{ ReleaseNoteDelivery : "releaseNote"
  CatalogCrop ||--o{ CatalogCropVariety : "crop"
  CatalogCrop |o--o{ CatalogWorkTemplate : "crop"
  CatalogWorkTemplate ||--o{ CatalogWorkTemplateItem : "template"
  CatalogWorkType ||--o{ CatalogWorkTemplateItem : "workType"
```

## Kõik seosed (ülevaade)

Kõik tabelid ja nende seosed ühel skeemil (ilma veergudeta).

```mermaid
erDiagram
  RelatedParty |o--o{ Field : "operator"
  Field ||--o{ FieldSeason : "field"
  RelatedParty |o--o{ FieldSeason : "operator"
  Season |o--o{ FieldSeason : "season"
  WeatherPoint |o--o{ FieldSeason : "weatherPoint"
  Crop |o--o{ FieldSeason : "cropEntity"
  CropVariety |o--o{ FieldSeason : "varietyEntity"
  PriaField |o--o{ FieldSeason : "priaField"
  Article |o--o{ RelatedParty : "serviceArticle"
  FieldSeason ||--o{ FieldCadastralParcel : "fieldSeason"
  CadastralParcel ||--o{ FieldCadastralParcel : "cadastralParcel"
  RelatedParty |o--o{ FieldCadastralParcel : "ownerParty"
  FieldSeason ||--o{ FieldSeasonRestriction : "fieldSeason"
  Article |o--o{ Vehicle : "serviceArticle"
  Article |o--o{ Vehicle : "fuelArticle"
  Article |o--o{ Implement : "serviceArticle"
  TelemetryDevice ||--o{ DeviceAssignment : "device"
  Vehicle |o--o{ DeviceAssignment : "vehicle"
  Implement |o--o{ DeviceAssignment : "implement"
  TelemetryDevice ||--o{ VehicleTrip : "device"
  VehicleTrip ||--o{ VehicleTripField : "trip"
  FieldSeason ||--o{ VehicleTripField : "fieldSeason"
  TelemetryDevice ||--o{ VehicleTripGap : "device"
  VehicleTrip |o--o{ VehicleTripGap : "prevTrip"
  VehicleTrip ||--o| VehicleTripGap : "nextTrip"
  TelemetryDevice ||--o| TripImportState : "device"
  Vehicle ||--o{ ImplementAssignment : "vehicle"
  Implement ||--o{ ImplementAssignment : "implement"
  Crop ||--o{ CropVariety : "crop"
  PriaVariety |o--o{ CropVariety : "priaVariety"
  SoilSample |o--o{ Attachment : "soilSample"
  WorkEntry |o--o{ Attachment : "workEntry"
  Vehicle |o--o{ Attachment : "vehicle"
  Implement |o--o{ Attachment : "implement"
  Article |o--o{ Attachment : "article"
  StockDocument |o--o{ Attachment : "stockDocument"
  SalesInvoice |o--o{ Attachment : "salesInvoice"
  User |o--o{ Attachment : "createdByUser"
  CropVariety |o--o{ Article : "cropVariety"
  ArticleCategory ||--o{ Article : "category"
  Crop |o--o{ Article : "crop"
  Warehouse |o--o{ Article : "defaultWarehouse"
  PriaPlantProtectionProduct |o--o{ Article : "priaPlantProtection"
  PriaFertilizer |o--o{ Article : "priaFertilizer"
  Crop |o--o{ WorkTemplate : "crop"
  WorkTemplate ||--o{ WorkTemplateItem : "template"
  WorkType ||--o{ WorkTemplateItem : "workType"
  FieldSeason ||--o{ FieldWork : "fieldSeason"
  WorkType ||--o{ FieldWork : "workType"
  User |o--o{ FieldWork : "finishedBy"
  RelatedParty |o--o{ FieldWork : "plannedWorker"
  FieldWork ||--o{ FieldWorkLine : "fieldWork"
  Article |o--o{ FieldWorkLine : "article"
  FieldWork ||--o{ WorkEntry : "fieldWork"
  RelatedParty |o--o{ WorkEntry : "worker"
  Vehicle |o--o{ WorkEntry : "vehicle"
  Implement |o--o{ WorkEntry : "implement"
  Warehouse |o--o{ WorkEntry : "warehouse"
  User |o--o{ WorkEntry : "createdByUser"
  User |o--o{ WorkEntry : "financeConfirmedBy"
  HarvestLot |o--o{ WorkEntry : "harvestLot"
  VehicleTrip |o--o{ WorkEntry : "trip"
  WorkEntry ||--o{ WorkEntryLine : "entry"
  Warehouse |o--o{ WorkEntryLine : "warehouse"
  Vehicle |o--o{ WorkEntryLine : "vehicle"
  Implement |o--o{ WorkEntryLine : "implement"
  Article |o--o{ WorkEntryLine : "article"
  PointOfInterest |o--o| Warehouse : "poi"
  Field |o--o| Warehouse : "field"
  Warehouse ||--o{ StockDocument : "warehouse"
  Warehouse |o--o{ StockDocument : "toWarehouse"
  RelatedParty |o--o{ StockDocument : "supplier"
  SalesInvoice |o--o{ StockDocument : "salesInvoice"
  StockDocument ||--o{ StockDocumentLine : "document"
  Article ||--o{ StockDocumentLine : "article"
  Article ||--o{ ArticleStock : "article"
  Warehouse ||--o{ ArticleStock : "warehouse"
  Season ||--o{ HarvestLot : "season"
  Crop ||--o{ HarvestLot : "crop"
  Article ||--o{ HarvestLot : "article"
  Article |o--o{ HarvestLot : "bunkerArticle"
  Warehouse ||--o{ HarvestLot : "warehouse"
  HarvestLot ||--o{ HarvestLotWeighing : "lot"
  Warehouse |o--o{ HarvestLotWeighing : "warehouse"
  HarvestLotWeighing ||--o{ HarvestLotWeighingField : "weighing"
  FieldSeason ||--o{ HarvestLotWeighingField : "fieldSeason"
  HarvestLot ||--o{ HarvestLotField : "lot"
  FieldSeason ||--o{ HarvestLotField : "fieldSeason"
  HarvestLotWeighing |o--o| GrainLoad : "weighing"
  StockDocument |o--o| GrainLoad : "stockDocument"
  HarvestLot ||--o{ HarvestLotCost : "lot"
  Article ||--o{ HarvestLotCost : "article"
  User ||--o{ Session : "user"
  User ||--o{ ApiKey : "user"
  User ||--o{ SupportGrant : "grantedBy"
  SupportGrant ||--o{ SupportAccessLog : "grant"
  User ||--o{ PasswordToken : "user"
  PlatformUser ||--o{ PlatformSession : "platformUser"
  ReleaseNote ||--o{ ReleaseNoteDelivery : "releaseNote"
  CatalogCrop ||--o{ CatalogCropVariety : "crop"
  CatalogCrop |o--o{ CatalogWorkTemplate : "crop"
  CatalogWorkTemplate ||--o{ CatalogWorkTemplateItem : "template"
  CatalogWorkType ||--o{ CatalogWorkTemplateItem : "workType"
  WeatherPoint ||--o{ WeatherDaily : "point"
  WorkEntry |o--o{ PriaActivitySync : "workEntry"
  PriaPlantProtectionProduct ||--o{ PriaPlantProtectionUse : "product"
  RelatedParty ||--o{ SalesInvoice : "buyer"
  Warehouse ||--o{ SalesInvoice : "warehouse"
  SalesInvoice |o--o| SalesInvoice : "creditOf"
  SalesInvoice ||--o{ SalesInvoiceLine : "invoice"
  Article ||--o{ SalesInvoiceLine : "article"
  GrainLoad |o--o{ SalesInvoiceLine : "grainLoad"
  Warehouse |o--o{ SalesInvoiceLine : "warehouse"
```

## Loendid (enum)

| Loend | Väärtused |
|---|---|
| `FieldStatus` | `NOT_STARTED`, `IN_PROGRESS`, `COMPLETED` |
| `PoiCategory` | `DRYER`, `WATER_SOURCE`, `WORKSHOP`, `FUEL_STATION`, `FIELD_ENTRANCE`, `STORAGE`, `SCALE`, `OTHER` |
| `VehicleType` | `TRACTOR`, `COMBINE`, `SPRAYER`, `SPREADER`, `TRUCK`, `ATV`, `LOADER` |
| `ImplementType` | `CULTIVATOR`, `SEEDER`, `SPRAYER`, `HEADER`, `DISC_HARROW`, `PLOW`, `MOWER`, `TRAILER`, `FERTILIZER_SPREADER`, `ROLLER`, `OTHER` |
| `DeviceStatus` | `WORKING`, `MOVING`, `STOPPED`, `IDLING`, `OFFLINE` |
| `OwnershipType` | `OWNED`, `RENTED`, `UNKNOWN` |
| `PartyType` | `PERSON`, `LEGAL_ENTITY` |
| `PartyRole` | `LANDOWNER`, `DRIVER`, `OPERATOR`, `SUPPLIER`, `CUSTOMER`, `OTHER` |
| `RestrictionKind` | `WATER_PROTECTION`, `FERTILIZER_PPP_BAN`, `UNPROTECTED_GROUNDWATER`, `KARST`, `DRAINAGE_AREA`, `DITCH` |
| `DeviceConnectivity` | `CELLULAR`, `EYE_SENSOR` |
| `DeviceIdentifierKind` | `IMEI`, `MAC` |
| `TripStatus` | `ACTIVE`, `CLOSED` |
| `CropGroup` | `CEREAL`, `OILSEED`, `LEGUME`, `FORAGE_GRASS`, `FALLOW`, `OTHER` |
| `Undersowing` | `NONE`, `OTHER`, `LEGUME` |
| `WorkPhase` | `PREPARATION`, `SOWING`, `CARE`, `HARVEST` |
| `WorkRepeatMode` | `ONCE`, `UP_TO`, `INTERVAL` |
| `FieldWorkStatus` | `PLANNED`, `IN_PROGRESS`, `DONE` |
| `WorkEntryLineKind` | `LABOR`, `MACHINE`, `IMPLEMENT`, `FUEL`, `MATERIAL`, `HARVEST`, `OBSERVATION` |
| `FinanceStatus` | `PENDING`, `CONFIRMED`, `CHANGED` |
| `WorkSource` | `MANUAL`, `PRIA_IMPORT` |
| `ArticleGroup` | `SERVICE`, `CONSUMABLE`, `PRODUCE`, `OTHER_GOODS` |
| `ArticleSystemKind` | `LABOR_TIME`, `MACHINE_TIME`, `IMPLEMENT_TIME`, `DRYING_TIME`, `SEED`, `FERTILIZER`, `PLANT_PROTECTION`, `FUEL`, `DRYING_OIL`, `GRAIN`, `BUNKERS` |
| `StockDocumentKind` | `RECEIPT`, `WRITE_OFF`, `TRANSFER`, `INVENTORY` |
| `WriteOffReason` | `SPOILED`, `INVENTORY`, `SOLD`, `OTHER` |
| `HarvestLotStatus` | `OPEN`, `CLOSED` |
| `TenantStatus` | `ACTIVE`, `SUSPENDED` |
| `LicenseModule` | `TELEMETRY`, `SATELLITE`, `WEATHER` |
| `ReleaseNoteStatus` | `DRAFT`, `PUBLISHED`, `ARCHIVED` |
| `ReleaseNoteAudience` | `ALL_ACTIVE_USERS`, `TENANT_ADMINS` |
| `ReleaseNoteDeliveryStatus` | `PENDING`, `SENT`, `FAILED` |
| `InterestStatus` | `NEW`, `CONTACTED`, `CLOSED` |
| `PriaLinkMode` | `AUTO`, `CONFIRMED`, `MANUAL` |
| `PriaSyncStatus` | `SENDING`, `SENT`, `ERROR`, `PENDING_DELETE`, `DELETED` |
| `PriaClassifierSource` | `SEED`, `PRIA` |
