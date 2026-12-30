# Vaated, komponendid ja andmed

See dokument näitab, millised TERISe vaated ja komponendid kuvavad, lisavad, muudavad või kustutavad andmeid millistes andmebaasi tabelites. Ahel on alati sama: **vaade → komponent → API päring (`src/services/api.ts`) → serveri käsitleja (`src/server/*`) → Prisma mudel (tabel)**. Mudelite ja tabelite nimed on samad mis andmemudeli dokumendis [andmemudel.md](andmemudel.md).

Koostatud koodi põhjal, seis 25.12.2026. Uuendatakse käsitsi: `npm run erd:check` kontrollib ainult andmemudelit, mitte seda dokumenti.

**Lugemisjuhend**
- `R` = loeb, `C` = lisab, `U` = muudab, `D` = kustutab.
- Tabelid on toodud Prisma mudeli nimega (nt `FieldSeason` = tabel `field_seasons`).
- „Kaskaad“ tähendab, et kustutamise teeb andmebaas võõrvõtme reegli (`onDelete: Cascade`) järgi; „nullimine“ tähendab, et seotud kirjetes pannakse viide tühjaks (`onDelete: SetNull`), mida loetakse muutmiseks (`U`).
- `tsdb measurements` on telemeetria eraldi andmebaas (TimescaleDB), mitte Prisma mudel.
- Iga sisselogitud päring loeb lisaks sessiooni (`Session` R, aeg-ajalt U libiseva aegumise jaoks, ja `User` U viimase sisselogimise aja jaoks), ettevõtte oleku (`Tenant` R) ja litsentsi (`TenantLicense` R). Neid ei korrata allpool iga vaate juures.
- Ettevõtte piiritlus (`tenant_id`, RLS) ja auditiveerud (`createdBy`/`updatedBy`) täidetakse serveris automaatselt ega ole tabelites eraldi välja toodud.

## Sisukord
1. [Ülevaade](#ülevaade)
2. [Täna (hommikune kokkuvõte)](#täna-hommikune-kokkuvõte)
3. [Kaart](#kaart)
4. [Põllu infokast kaardil ja selle dialoogid](#põllu-infokast-kaardil-ja-selle-dialoogid)
5. [Hooajad](#hooajad)
6. [Põllud ja impordid](#põllud-ja-impordid)
7. [Kultuurid](#kultuurid)
8. [Külvikord](#külvikord)
9. [Põllutööd ja finantsid](#põllutööd-ja-finantsid)
10. [PRIA eksport](#pria-eksport)
11. [Taimekaitse kontroll](#taimekaitse-kontroll)
12. [Laoarvestus](#laoarvestus)
13. [Tehnika (masinapark)](#tehnika-masinapark)
14. [Taristu](#taristu)
15. [Ilm](#ilm)
16. [Isikud](#isikud)
17. [Manused](#manused)
18. [Konto: sisselogimine, kasutajad ja kasutajatugi](#konto-sisselogimine-kasutajad-ja-kasutajatugi)
19. [Juhend ja väljalasketeated](#juhend-ja-väljalasketeated)
20. [AI ühendus](#ai-ühendus)
21. [Platvormi haldus (admin.teris.ee)](#platvormi-haldus-adminterisee)
22. [Avaleht (landing)](#avaleht-landing)
23. [API → tabelid](#api--tabelid)
24. [CRUD-maatriks](#crud-maatriks)
25. [Rakenduse käivitusel laetavad andmed](#rakenduse-käivitusel-laetavad-andmed)
26. [Taustatööd ja laoseisu ümberarvutus](#taustatööd-ja-laoseisu-ümberarvutus)
27. [Tähelepanekud ja ebakindlused](#tähelepanekud-ja-ebakindlused)

## Ülevaade

Peamenüü vaated on failis `src/components/Header.tsx` (`NAV_ITEMS`), vaade valitakse failis `src/App.tsx` (`mainView`). „Täna“ ja „Juhend“ avanevad URL-i hash’iga (`#summary`, `#guide…`). Viimane veerg näitab kuni kaheksat kõige rohkem muudetavat tabelit; täielik loetelu on [CRUD-maatriksis](#crud-maatriks).

| Vaade | Peakomponent | Kirjeldus | Peamised tabelid |
|---|---|---|---|
| Täna (`summary`) | `MorningSummaryView` | Hoiatused, ilm ja pritsimisaknad, tänased ja hilinenud tööd, eilne; avaneb ka hommikuse e-kirja lingist | `SprayWeatherRule` RCUD, `WeatherForecastCell` RCU, `User` RU, `PriaClassifier` RC |
| Kaart (`map`) | `MapView`, `LayerControl` | Põllud, asukohad, mullaproovid, masinad ja rajad, piirangud, pildid; sajuradar ja satelliidipilt | `SoilSample` RU |
| Põllu infokast | `FieldMapCard`, `FieldEditDialog` | Kaardil valitud põld; põllu muutmine, mullaproovid, piirangud ja hooaja ilm | `FieldCadastralParcel` RCUD, `Attachment` RCUD, `FieldSeason` RCU, `FieldSeasonRestriction` RCD, `Season` RC, `CadastralParcel` CU, `Field` RU, `SoilSample` RU |
| Põllud (`fields`) | `FieldsTableView` | Põldude register ja impordid (PRIA põllud, mullaproovid, põlluraamat) | `Field` RCUD, `FieldSeason` RCUD, `FieldWork` RCUD, `FieldCadastralParcel` RUD, `SoilSample` RCU, `Article` RCU, `FieldWorkLine` RCD, `WorkEntryLine` RCU |
| Kultuurid (`crops`) | `CropRegisterModal` | Kultuuride ja sortide register | `Crop` RCUD, `CropVariety` RCUD, `Warehouse` RCU, `ArticleStock` RCD, `HarvestLot` RUD, `HarvestLotField` RUD, `FieldSeason` RU, `Article` RU |
| Külvikord (`rotation`) | `FieldManagerModal` | Põldude kultuurid aastate kaupa | `FieldCadastralParcel` RCUD, `FieldSeason` RCU, `Season` RC, `CadastralParcel` CU, `Field` RU |
| Põllutööd (`works`) | `WorksTabs`: `FieldWorksBoard`, `FinanceModal`, `PriaExportView` | Tööde tahvel, plaanid ja kanded, finantsid, PRIA eksport, taimekaitse kontroll | `Attachment` RCUD, `WorkType` RCUD, `FieldWork` RCUD, `WorkEntry` RCUD, `WorkEntryLine` RCUD, `PriaField` RCUD, `PriaActivitySync` RCUD, `PriaClassifier` RCUD |
| Laoarvestus (`stock`) | `ArticlesView` | Artiklid, laokanded, inventuur, laod, saagipartiid, müügiarved | `Attachment` RCUD, `ArticleCategory` RCUD, `Article` RCUD, `Warehouse` RCUD, `StockDocument` RCUD, `StockDocumentLine` RCUD, `HarvestLot` RCUD, `HarvestLotWeighing` RCUD |
| Tehnika (`fleet`) | `VehicleTracker` | Masinad, haakeriistad, seadmed, seosed, sõidud | `Vehicle` RCUD, `Implement` RCUD, `TelemetryDevice` RCUD, `DeviceAssignment` RCUD, `VehicleTripField` RCUD, `VehicleTripGap` RCUD, `ImplementAssignment` RCUD, `Attachment` RCUD |
| Taristu (`infrastructure`) | `PoiManagerModal` | Muud asukohad (kuivatid, laod, tanklad jm) | `PointOfInterest` RCUD, `Warehouse` RU |
| Isikud (`parties`) | `RelatedPartiesModal` | Töötajad, maaomanikud, operaatorid, partnerid | `RelatedParty` RCUD, `Article` RCU, `FieldCadastralParcel` RU, `ArticleCategory` RC |
| Ilm (`weather`) | `WeatherView` | ERA5-Landi ajalooline ilm; ainult mooduliga `WEATHER` | `TenantWeatherCredential` RCUD, `WeatherPoint` RCU, `WeatherDaily` RCD, `FieldSeason` RU |
| Hooajad (`seasons`) | `SeasonManagerModal` | Hooaegade loomine ja lukustamine | `Season` RCU, `FieldSeason` RC, `FieldCadastralParcel` RC |
| Manused | `src/components/attachments/` | Pildid ja PDF-id mullaproovil, kandel, tehnikal, artiklil, laokandel ja müügiarvel | `Attachment` RCUD, `FieldWork` RCU, `Warehouse` RCU, `WorkEntry` RC |
| Konto | `AuthGate`, `UserMenu`, `UsersAdminModal` | Sisselogimine, kasutajad, kasutajatoe ligipääs | `User` RCUD, `Session` RCUD, `SupportGrant` RCUD, `PasswordToken` RCUD, `SupportAccessLog` RCD, `SupportSession` RUD, `Attachment` U, `FieldWork` U |
| Juhend (`guide`) | `GuideView`, `ReleaseNotesModal` | Kasutusjuhend, ?-ikoonid ja väljalasketeated | `User` RU, `ReleaseNoteDelivery` RU |
| AI ühendus | `AiConnectionModal`, `src/server/mcp/` | Ühenduse võtmed ja AI tööriistad | `FieldWork` RCUD, `StockDocument` RCUD, `StockDocumentLine` RCUD, `HarvestLot` RCUD, `HarvestLotWeighing` RCUD, `HarvestLotField` RCUD, `HarvestLotCost` RCUD, `RelatedParty` RCU |
| Platvormi haldus | `src/admin/AdminApp.tsx` | Ettevõtted, litsentsid, kataloog, registrid, juhend, teated | `Tenant` RCUD, `TenantLicense` RCUD, `HelpArticle` RCUD, `PlatformSetting` RCUD, `ReleaseNote` RCUD, `ReleaseNoteDelivery` RCUD, `CatalogCrop` RCUD, `CatalogCropVariety` RCUD |
| Avaleht | `src/landing/` | Avalik tutvustusleht | `LandingEvent` CD, `InterestRequest` CD |

## Täna (hommikune kokkuvõte)

Vaade „Täna“ (`MorningSummaryView`, avaneb ka e-kirja lingilt `#summary`) näitab hoiatusi, ilma ja pritsimisaknaid, tänaseid, hilinenud ja pooleli töid ning eile tehtut. Kokkuvõtet ei salvestata, see arvutatakse iga kord uuesti; ühe ploki viga teisi ei peata. Sõitude ja sõidukontrollide osa on ainult litsentsimooduliga `TELEMETRY`. Kasutajamenüüst avanevad e-kirja seaded (`MorningSettingsDialog`, peidetud tugivaates) ja pritsimisreeglid (`SprayRulesDialog`, menüüs ainult adminile).

```mermaid
flowchart LR
  V["Täna"] --> MSV["MorningSummaryView"]
  MSV --> WS["morning/WeatherSection"]
  UM["Kasutajamenüü"] --> MSD["MorningSettingsDialog"]
  UM --> SRD["SprayRulesDialog"]
  MSV --> A1["GET /api/morning-summary"]
  MSD --> A2["GET, PUT settings; POST test-mail"]
  SRD --> A3["GET, PUT, DELETE spray-rules"]
  A1 -->|R| T1["FieldWork, FieldWorkLine, WorkEntry, WorkEntryLine, FieldSeason, Field, WorkType, Article"]
  A1 -->|R| T2["ArticleStock, Warehouse, PRIA ja taimekaitse tabelid"]
  A1 -->|R| T3["VehicleTrip, VehicleTripField, VehicleTripGap, DeviceAssignment, ImplementAssignment"]
  A1 -->|R| T4["SprayWeatherRule"]
  A1 -->|RCU| T5["WeatherForecastCell"]
  A1 --> EXT["Väline: Met Norway"]
  A2 -->|RU| T6["User"]
  A3 -->|RCUD| T4
```

| Komponent | Tegevus (kasutaja vaates) | API | Tabelid (R/C/U/D) |
|---|---|---|---|
| `MorningSummaryView` | hoiatused: taimekaitsekontrolli vead (kanded 14 päeva, plaanid 30 päeva tagant kuni 7 päeva ette) | `GET /api/morning-summary` | `WorkEntry` R, `WorkEntryLine` R, `FieldWork` R, `FieldWorkLine` R, `WorkType` R, `FieldSeason` R, `Field` R, `Crop` R, `FieldSeasonRestriction` R, `Article` R, `PriaPlantProtectionProduct` R, `PriaPlantProtectionUse` R, `PriaRegistrySync` R |
| `MorningSummaryView` | hoiatused: miinuses laojääk, lõppev müügiluba, vananenud taimekaitseregister | `GET /api/morning-summary` | `ArticleStock` R, `Article` R, `Warehouse` R, `FieldWork` R, `FieldWorkLine` R, `FieldSeason` R, `Field` R, `PriaPlantProtectionProduct` R, `PriaPlantProtectionUse` R, `PriaRegistrySync` R |
| `MorningSummaryView` | hoiatused: PRIA saatmise vead ja üle 7 päeva saatmata kanded (ainult kui PRIA režiim pole väljas) | `GET /api/morning-summary` | `PlatformSetting` R, `WorkEntry` R, `WorkEntryLine` R, `FieldWork` R, `WorkType` R, `FieldSeason` R, `Field` R, `PriaField` R, `RelatedParty` R, `Article` R, `PriaPlantProtectionProduct` R, `PriaFertilizer` R, `CropVariety` R, `PriaVariety` R, `PriaActivitySync` R, `PriaYearState` R, `PriaClassifier` RC, `Tenant` R |
| `MorningSummaryView` (`morning/WeatherSection`) | ilm ja pritsimisaknad täna ja homme, 0,05° ruutude kaupa | `GET /api/morning-summary` | `FieldSeason` R, `Field` R, `FieldWork` R, `FieldWorkLine` R, `Article` R, `PriaPlantProtectionProduct` R, `PriaPlantProtectionUse` R, `SprayWeatherRule` R, `WeatherForecastCell` RCU (Met Norway vahemälu) |
| `MorningSummaryView` | tänased, hilinenud ja pooleli tööd | `GET /api/morning-summary` | `FieldWork` R, `FieldSeason` R, `Field` R, `WorkType` R, `WorkEntry` R, `FieldWorkLine` R, `Article` R |
| `MorningSummaryView` | eile tehtud kanded; mooduliga ka sõidud sõiduki kaupa ja kontrollid (sõit ilma kandeta, kanne ilma sõiduta, ülevaatamata jälgimata töö) | `GET /api/morning-summary` | `WorkEntry` R, `WorkEntryLine` R, `FieldWork` R, `WorkType` R, `FieldSeason` R, `Field` R, `Article` R, `VehicleTrip` R, `VehicleTripField` R, `VehicleTripGap` R, `DeviceAssignment` R, `ImplementAssignment` R, `Vehicle` R, `Implement` R |
| `MorningSettingsDialog` | oma e-kirja seaded: sees/väljas, kellaaeg, ainult tööpäevadel | `GET`/`PUT /api/morning-summary/settings` | `User` RU |
| `MorningSettingsDialog` | saadab proovikirja enda aadressile (kord minutis) | `POST /api/morning-summary/test-mail` | `User` R |
| `SprayRulesDialog` | pritsimisakna piirid (tuul, puhangud, temperatuur jm); muudab ja taastab vaikeväärtused ainult admin | `GET`/`PUT`/`DELETE /api/morning-summary/spray-rules` | `SprayWeatherRule` RCUD |

Proovikiri koostab enne saatmist sama kokkuvõtte (loeb ja täidab samu tabeleid nagu vaade).

**Taustatööd** (käivitab `startMorningSummaryScheduler`, `src/server/morning/schedule.ts`):

- **Hommikune e-kiri** (iga 5 min): kasutajad, kellel on kiri sees, aeg käes ja täna saatmata. Loeb `User`, `Tenant`, `TenantLicense` (peatatud või aegunud litsentsiga ettevõtted jäävad vahele), koostab kokkuvõtte ja kirjutab saatmise päeva (`User` U). Ebaõnnestumisel kuni 3 katset 15 min vahega. Kirja lahtiütlemise link (`/api/morning-summary/unsubscribe`, ilma sisselogimiseta) lülitab kirja välja.
- **Prognoosi laadija** (`forecastLoader.ts`, öösel 04.30–08.00 Tallinna aja järgi): aktiivsete ja kehtiva litsentsiga ettevõtete põldude ruudud (`TenantLicense`, `Tenant`, `FieldSeason`, `Field` R) ja Met Norway prognoos tabelisse `WeatherForecastCell` (RCU). Tabel on ettevõtteülene.

## Kaart

Kaardivaade kuvab käivitusel laetud andmeid (põllud valitud hooaja järgi, muud asukohad, mullaproovid, masinate register). Masinate asukohad, rajad, sajuradar, satelliidipilt ja pildipank laaditakse alles kihi sisselülitamisel; telemeetria, satelliit ja radar ainult siis, kui litsentsis on moodul (`TELEMETRY`, `SATELLITE`, `WEATHER`). Aluskaardid, kataster, piirangute ja maaparanduse kihid tulevad brauserisse otse riigi teenustest. Kaardilt saab andmeid muuta kolmel viisil: mullaproovi asukoha joonistamine, kande lisamine põllu kontekstimenüüst ja pildi kirjelduse muutmine või kustutamine (vt Manused). Muu asukoha koha valimine kaardil lõpeb salvestamisega Taristu vaates.

```mermaid
flowchart LR
  V["Kaart"] --> MV["MapView"]
  V --> LC["LayerControl"]
  V --> CC["CultivationControl"]
  V --> MYS["MapYearSelector"]
  MV --> SP["SatellitePanel"]
  V --> ST["Käivituse andmed (App)"]
  LC --> A1["GET /api/fleet"]
  LC --> A2["GET /api/telemetry/history"]
  CC --> A2
  MV --> A3["GET /api/weather/radar"]
  MV --> A6["GET /api/field-seasons/id/restrictions"]
  MV --> A7["GET /api/attachments/map"]
  MV --> A8["PATCH /api/soil-samples/id"]
  SP --> A4["GET /api/satellite/dates"]
  SP --> A5["POST /api/satellite/cloud-check"]
  ST --> T1["Field, FieldSeason"]
  ST --> T2["PointOfInterest, SoilSample"]
  A1 -->|R| T3["Vehicle, Implement, TelemetryDevice"]
  A1 -->|R| T4["DeviceAssignment, ImplementAssignment, DeviceOwnership"]
  A1 -->|R| TS["tsdb measurements"]
  A2 -->|R| T4
  A2 -->|R| TS
  A6 -->|R| T5["FieldSeason, FieldSeasonRestriction"]
  A7 -->|R| T6["Attachment ja omanikud"]
  A8 -->|RU| T7["SoilSample"]
  A3 --> EXT["Väline: KAIA radar"]
  A4 --> EXT2["Väline: Satiladu"]
  A5 --> EXT2
```

| Komponent | Tegevus (kasutaja vaates) | API | Tabelid (R/C/U/D) |
|---|---|---|---|
| `MapView` | näitab valitud hooaja põlde, muid asukohti (koos seotud laoga), mullaproove ja masinaid; asukoha aknast saab avada lao | — (käivituse andmed) | `Field` R, `FieldSeason` R, `PointOfInterest` R, `Warehouse` R, `SoilSample` R, `Vehicle` R |
| `MapView` (valitud põld) | viirutab mahaarvatavad alad (veekaitsevöönd, väetamis- ja taimekaitsekeeld) | `GET /api/field-seasons/:id/restrictions` | `FieldSeason` R, `FieldSeasonRestriction` R |
| `MapView` (mullaproovi joonistamine) | salvestab proovi asukoha (punkt või joon) | `PATCH /api/soil-samples/:id` | `SoilSample` RU, `Attachment` R (arv) |
| `MapView` (pildipank) | näitab valitud aasta asukohaga pilte; pildi aknast saab avada omaniku | `GET /api/attachments/map` | `Attachment` R, `SoilSample` R, `WorkEntry` R, `FieldWork` R, `WorkType` R, `FieldSeason` R, `Field` R, `Vehicle` R, `Implement` R |
| `MapView` (sajuradar) | sajuradari kaadrid | `GET /api/weather/radar`, `GET /api/weather/radar.png` | — |
| `LayerControl` | lülitab kihid ja aluskaardi | — | — |
| `LayerControl` (kiht „Masinapark“) | loeb sisselülitamisel seadmete viimased asukohad | `GET /api/fleet` | `Vehicle` R, `Implement` R, `TelemetryDevice` R, `DeviceAssignment` R, `ImplementAssignment` R, `DeviceOwnership` R, `Attachment` R (arv), tsdb R |
| `LayerControl` (kiht „Põllutööd“) | näitab masinate vähemalt 48 h rajad | `GET /api/telemetry/history` (iga masina kohta) | `DeviceAssignment` R, `TelemetryDevice` R, `ImplementAssignment` R, `Implement` R, `DeviceOwnership` R, tsdb R |
| `CultivationControl` | ühe masina raja taasesitus valitud ajavahemikus | `GET /api/telemetry/history` | `DeviceAssignment` R, `TelemetryDevice` R, `ImplementAssignment` R, `Implement` R, `DeviceOwnership` R, tsdb R |
| `SatellitePanel` | satelliidipiltide kuupäevad ja pilvisus põldude kohal | `GET /api/satellite/dates`, `POST /api/satellite/cloud-check` | — |
| `MapYearSelector` | hooaja valik ja kultuuride legend | — (käivituse andmed) | `Season` R, `FieldSeason` R |

## Põllu infokast kaardil ja selle dialoogid

`FieldMapCard` avaneb põllu klõpsamisel. Näitab nime, pindala, kultuuri ja piirangute kokkuvõtet valitud hooajal; satelliidikihi korral arvutab brauser Maa- ja Ruumiameti piltidest põllu NDVI (`FieldNdviBlock`). „Ava põllutööd“ viib tööde tahvlile, „Muuda põldu“ avab `FieldEditDialog`-i. Paremklõps põllul avab `FieldContextMenu`, kust saab lisada kande lahtisele tööle. Kandedialoogi `FieldWorkEntryDialog` ja põllutööde API-d kirjeldab jaotis „Põllutööd ja finantsid“.

```mermaid
flowchart LR
  V["Põllu infokast"] --> FMC["FieldMapCard"]
  FMC --> NDVI["FieldNdviBlock"]
  FMC --> FED["FieldEditDialog"]
  FCM["FieldContextMenu"] --> FWE["FieldWorkEntryDialog"]
  FED --> SSS["SoilSamplesSection, SoilSampleDialog"]
  FED --> FRS["FieldRestrictionsSection"]
  FED --> WSS["WeatherSeasonSection"]
  FED --> A1["POST /api/master-fields"]
  SSS --> A2["PATCH /api/soil-samples/id"]
  SSS --> A3["/api/attachments"]
  FRS --> A4["GET restrictions, POST recompute"]
  WSS --> A5["GET /api/weather/season/id"]
  FCM --> A6["GET /api/field-works"]
  A1 -->|RCU| T1["Field, FieldSeason, Season"]
  A1 -->|CUD| T2["CadastralParcel, FieldCadastralParcel"]
  A2 -->|RU| T3["SoilSample"]
  A3 -->|RCUD| T4["Attachment"]
  A4 -->|RCUD| T5["FieldSeasonRestriction"]
  A5 -->|R| T6["WeatherPoint, WeatherDaily"]
  A6 -->|R| T7["FieldWork, WorkEntry"]
  NDVI --> EXT["Väline: Sentinel-2 WMS"]
```

| Komponent | Tegevus (kasutaja vaates) | API | Tabelid (R/C/U/D) |
|---|---|---|---|
| `FieldMapCard` | näitab valitud põllu andmeid; viib tööde tahvlile või põllu muutmisele | — (käivituse andmed) | — |
| `FieldNdviBlock` | põllu NDVI valitud satelliidikuupäeval | — (väline pilditeenus) | — |
| `FieldContextMenu` | näitab põllu lahtisi töid kande lisamiseks | `GET /api/field-works?year&fieldId` | `Crop` R, `FieldSeason` R, `FieldWork` R, `FieldWorkLine` R, `WorkType` R, `WorkEntry` R, `WorkEntryLine` R, `RelatedParty` R, `Vehicle` R, `Implement` R, `HarvestLot` R, `Attachment` R (arv) |
| App (`ensureWorkRefs`) | laeb kandedialoogi valikud | `GET /api/work-types`, `GET /api/articles` | vt „Põllutööd ja finantsid“ |
| `FieldShapeModal` | näitab põllu hooaja kuju väikesel kaardil (põldude, külvikorra ja tööde vaatest) | — (käivituse andmed) | — |
| `FieldEditDialog` | muudab põllu põhiandmeid ja hooaja andmeid (pindala, kultuur, sort, allakülv, saagid, katastriüksused); lukus hooaega ei salvestata | `POST /api/master-fields` | `Field` RU, `FieldSeason` RCU, `Season` RC, `Crop` R, `CropVariety` R, `CadastralParcel` CU, `FieldCadastralParcel` RCUD, `RelatedParty` R, `WorkEntry` R, `WorkEntryLine` R |
| `SoilSamplesSection` | näitab põllu piiridesse jäävaid mullaproove | — (käivituse andmed) | `SoilSample` R |
| `SoilSampleDialog` | proovi näitajad; kuupäeva muutmine, asukoha kustutamine, asukoha joonistamine kaardil | `PATCH /api/soil-samples/:id` | `SoilSample` RU, `Attachment` R (arv) |
| `SoilSampleDialog` | proovi pildid ja labori PDF; Yara PDF täidab labori hinnangud | `/api/attachments*`, `GET /api/soil-samples` | `Attachment` RCUD, `SoilSample` RU |
| `FieldRestrictionsSection` | näitab hooaja piiranguid; „arvuta uuesti“ | `GET /api/field-seasons/:id/restrictions`, `POST /api/field-seasons/:id/restrictions/recompute` | `FieldSeason` RU, `FieldSeasonRestriction` RCD, `Field` U (drenaaži märge) |
| `WeatherSeasonSection` (ilmamoodul) | hooaja ilmakokkuvõte ja viie eelmise aasta võrdlus | `GET /api/weather/season/:id`, `GET /api/weather/season/:id/history` | `FieldSeason` R, `WeatherPoint` R, `WeatherDaily` R, `Crop` R, `WorkEntry` R |

## Hooajad

`SeasonManagerModal` kasutab käivitusel laetud hooaegu ja põlde. Uue hooaja loomisel kopeeritakse põllud kohe uude aastasse (operaatori filtri korral ainult filtrisse jäävad).

```mermaid
flowchart LR
  V["Hooajad"] --> SM["SeasonManagerModal"]
  SM --> A1["POST /api/seasons"]
  SM --> A3["POST /api/seasons/:year/fields"]
  SM --> A2["GET /api/seasons"]
  SM --> ST["Käivituse andmed: masterFields"]
  A1 -->|RCU| T1["Season"]
  A2 -->|R| T1
  A3 -->|RC| T3["Season, FieldSeason, FieldCadastralParcel"]
  A3 -->|R| T4["Field"]
  ST --> T2["Field, FieldSeason"]
```

| Komponent | Tegevus (kasutaja vaates) | API | Tabelid (R/C/U/D) |
|---|---|---|---|
| `SeasonManagerModal` | loob uue hooaja ja põldude kirjed: kopeerib iga põllu viimase varasema aasta pindala, piiri ja katastriüksused, kultuur jääb määramata | `POST /api/seasons`, `POST /api/seasons/:year/fields` | `Season` RCU, `Field` R, `FieldSeason` RC, `FieldCadastralParcel` RC |
| `SeasonManagerModal` | muudab nime või märkusi | `POST /api/seasons` | `Season` RU |
| `SeasonManagerModal` | lukustab või avab hooaja (sulgemise aja ja sulgeja paneb server) | `POST /api/seasons` | `Season` RU |
| `SeasonManagerModal` | näitab hooaja põldude arvu ja pindala | — (käivituse andmed) | `Field` R, `FieldSeason` R |

## Põllud ja impordid

`FieldsTableView` on põldude register: muutmine, kustutamine, CSV eksport brauseris ja adminile kolm importi. Siit avatakse ka Isikute ja Kultuuride aknad.

```mermaid
flowchart LR
  V["Põllud"] --> FTV["FieldsTableView"]
  FTV --> FED["FieldEditDialog"]
  FTV --> FUM["FieldUploadModal"]
  FTV --> SSU["SoilSampleUploadModal"]
  FTV --> FBU["FieldBookUploadModal"]
  FED --> A1["POST /api/master-fields"]
  FUM --> A5["POST /api/master-fields/import"]
  FTV --> A2["DELETE /api/master-fields/id"]
  SSU --> A3["POST /api/soil-samples/import"]
  FBU --> A4["POST /api/field-book/import"]
  A1 -->|RCU| T1["Field, FieldSeason"]
  A1 -->|RC| T3["Season"]
  A1 -->|CUD| T4["CadastralParcel, FieldCadastralParcel"]
  A5 -->|RCU| T1
  A5 -->|RC| T3
  A5 -->|D asendamisel| T2["FieldSeason ja alamkirjed"]
  A2 -->|D| T1
  A2 -->|D kaskaad| T5["FieldSeason, FieldWork jt"]
  A3 -->|CU| T6["SoilSample"]
  A3 -->|C| T3
  A4 -->|RC| T3
  A4 -->|RU| T1
  A4 -->|RC| T7["WorkType, Article, RelatedParty"]
  A4 -->|RCU| T8["FieldWork, WorkEntry ja read"]
  A4 -->|CD| T9["ArticleStock"]
```

| Komponent | Tegevus (kasutaja vaates) | API | Tabelid (R/C/U/D) |
|---|---|---|---|
| `FieldsTableView` | näitab põlde valitud hooaja andmetega, sh saagikus, saadud tonnid ja piirangud | — (käivituse andmed) | `Field` R, `FieldSeason` R, `FieldSeasonRestriction` R, `FieldCadastralParcel` R, `RelatedParty` R, `Crop` R, `WorkEntry` R |
| `FieldsTableView` (ilmamoodul) | temperatuurisumma ja sademete veerud | `GET /api/weather/seasons` | `FieldSeason` R, `WeatherPoint` R, `WeatherDaily` R, `Crop` R, `FieldWork` R, `WorkEntry` R |
| `FieldsTableView` | kontrollib kandeid, lukus hooaegu ja plaanitud töid; kandega või lukus hooaja kirjega põldu ei kustutata, muidu küsib kinnitust (looja või admin) | `GET /api/master-fields/:id/delete-check`, `DELETE /api/master-fields/:id` | `Field` RD, `Season` R, `FieldSeason` R, `FieldWork` R, `WorkEntry` R; kaskaad: `FieldSeason` D, `FieldCadastralParcel` D, `FieldSeasonRestriction` D, `FieldWork` D, `FieldWorkLine` D, `VehicleTripField` D, `HarvestLotField` D, `HarvestLotWeighingField` D; nullimine: `Warehouse` U |
| `FieldUploadModal` (admin) | impordib PRIA põldude SHP-faili valitud aastasse; vaste olemasoleva põlluga massiivi ja kuju järgi; lukus hooaega ei impordita, salvestub tervikuna või üldse mitte | `POST /api/master-fields/import`, seejärel `GET /api/master-fields`, `GET /api/seasons` | `Field` RCU, `FieldSeason` RCU, `Season` RC, `Crop` R, `CropVariety` R, `FieldCadastralParcel` RU, `RelatedParty` R, `WorkEntry` R, `WorkEntryLine` R |
| `FieldUploadModal` (valik „Asenda“) | eemaldab failist puuduvate põldude selle aasta kirjed sama operaatori piires; töödega kirjed jäävad | `POST /api/master-fields/import` (`replace`, samas tehingus) | `Season` R, `Field` R, `FieldSeason` RD, `FieldWork` R; kaskaad: `FieldCadastralParcel` D, `FieldSeasonRestriction` D, `VehicleTripField` D, `HarvestLotField` D, `HarvestLotWeighingField` D |
| `SoilSampleUploadModal` (admin) | impordib mullaproovid (PMK ZIP või Yara/Kevili CSV) | `POST /api/soil-samples/import`, seejärel `GET /api/soil-samples` | `SoilSample` RCU, `Season` C, `Attachment` R (arv) |
| `FieldBookUploadModal` (admin) | impordib e-PRIA põlluraamatu: tööd, kanded, artiklid, soovi korral puuduvad teostajad; saagid ja kuupäevad hooajale; arvutab laoseisu uuesti | `POST /api/field-book/import`, seejärel `GET /api/master-fields`, `GET /api/seasons`, `GET /api/parties` | `Season` RC, `Field` R, `FieldSeason` RU, `RelatedParty` RC, `WorkType` RC, `ArticleCategory` RC, `Article` RCU, `PriaClassifier` RC, `FieldWork` RCU, `FieldWorkLine` RC, `WorkEntry` RC, `WorkEntryLine` RCU, `Warehouse` RCU, `ArticleStock` CD, `StockDocument` R, `StockDocumentLine` RU, `HarvestLot` R, `HarvestLotWeighing` R, `HarvestLotCost` RU |

## Kultuurid

`CropRegisterModal` haldab kultuure ja sorte; sordid salvestatakse koos kultuuriga täisnimekirjana. Sama aken avaneb põldude vaatest ja põllu muutmise dialoogist. Kultuuri salvestamine kirjutab üle ka hooaegade andmed: värvi, registriseose ja nime ning tuletatud PRIA nimetuse. Saagipartii vilja muutmine (finantsõigus) liidab sama hooaja lahtised sama vilja partiid.

```mermaid
flowchart LR
  V["Kultuurid"] --> CRM["CropRegisterModal"]
  CRM --> A1["POST /api/crops"]
  CRM --> A2["DELETE /api/crops/id"]
  CRM --> A3["POST /api/crops/grain-preview"]
  CRM --> A4["GET /api/ppp/crop-labels"]
  CRM --> A5["GET /api/pria/registry"]
  CRM --> ST["Käivituse andmed: crops, masterFields"]
  A1 -->|RCU| T1["Crop"]
  A1 -->|CUD| T2["CropVariety"]
  A1 -->|RU| T3["FieldSeason"]
  A1 -->|RUD| T5["HarvestLot ja seotud kirjed"]
  A2 -->|D| T1
  A2 -->|D kaskaad| T4["CropVariety, WorkTemplate"]
  A2 -->|U| T6["FieldSeason, Article"]
  A3 -->|R| T5
  A4 -->|R| T7["PriaPlantProtectionUse"]
  A5 -->|R| T8["PriaVariety"]
  ST --> T3
```

| Komponent | Tegevus (kasutaja vaates) | API | Tabelid (R/C/U/D) |
|---|---|---|---|
| `CropRegisterModal` | näitab kultuure, sorte ja pindala valitud hooajal | — (käivituse andmed) | `Crop` R, `CropVariety` R, `PriaVariety` R, `FieldSeason` R |
| `CropRegisterModal` | valikud: sordiregistri kirje ja taimekaitseregistri kultuurid | `GET /api/pria/registry`, `GET /api/ppp/crop-labels` | `PriaVariety` R, `PriaPlantProtectionUse` R, `PriaRegistrySync` R |
| `CropRegisterModal` | lisab või muudab kultuuri koos sortidega (nimekirjast puuduvad sordid kustutatakse) | `POST /api/crops` | `Crop` RCU, `CropVariety` RCUD, `PriaVariety` R, `FieldSeason` RU, `Season` R; kaskaad ja nullimine sordi kustutamisel: `FieldSeason` U, `Article` U |
| `CropRegisterModal` | saagipartii vilja muutmine: eelvaade, kinnitus, partiide liitmine ja laoseisu ümberarvutus | `POST /api/crops/grain-preview`, `POST /api/crops` | `Crop` RU, `Season` R, `HarvestLot` RUD, `HarvestLotWeighing` RU, `HarvestLotCost` RU, `HarvestLotField` RUD, `WorkEntry` RU, `WorkEntryLine` RU, `FieldSeason` U, `FieldWork` R, `Field` R, `Article` RU, `ArticleStock` RCD, `Warehouse` RCU, `StockDocument` R, `StockDocumentLine` RU |
| `CropRegisterModal` | kustutab kultuuri (looja või admin); saagipartiiga kultuuri ei saa | `DELETE /api/crops/:id` | `Crop` RD, `HarvestLot` R, `CropVariety` R, `FieldSeason` RU; kaskaad: `CropVariety` D, `WorkTemplate` D, `WorkTemplateItem` D; nullimine: `FieldSeason` U, `Article` U |

## Külvikord

`FieldManagerModal` näitab põldude kultuure aastate kaupa ja võimaldab hooaja kultuuri, sorti ja allakülvi muuta.

```mermaid
flowchart LR
  V["Külvikord"] --> FMM["FieldManagerModal"]
  FMM --> FSM["FieldShapeModal"]
  FMM --> A1["POST /api/master-fields"]
  FMM --> ST["Käivituse andmed: masterFields, crops, seasons"]
  A1 -->|RU| T1["Field"]
  A1 -->|RCU| T2["FieldSeason"]
  A1 -->|RC| T3["Season"]
  A1 -->|CUD| T4["CadastralParcel, FieldCadastralParcel"]
  ST --> T2
  ST --> T5["Crop"]
```

| Komponent | Tegevus (kasutaja vaates) | API | Tabelid (R/C/U/D) |
|---|---|---|---|
| `FieldManagerModal` | näitab põldude kultuure aastate kaupa | — (käivituse andmed) | `Field` R, `FieldSeason` R, `Crop` R, `Season` R |
| `FieldManagerModal` | muudab või tühjendab põllu hooaja kultuuri (saadetakse ainult muudetud aasta) | `POST /api/master-fields` | `Field` RU, `FieldSeason` RCU, `Season` RC, `Crop` R, `CropVariety` R, `CadastralParcel` CU, `FieldCadastralParcel` RCUD, `RelatedParty` R, `WorkEntry` R, `WorkEntryLine` R |
| `FieldShapeModal` | näitab põllu piiri | — (käivituse andmed) | `FieldSeason` R |

## Põllutööd ja finantsid

Tööde tahvel (`FieldWorksBoard`, vaheleht „Tööd“; `WorksTabs` lisab vahelehe „PRIA“, kui PRIA režiim pole väljas) näitab hooaja põldude töid. Tööle klõpsates avaneb töö aken (`FieldWorkDialog`): plaan (`FieldWorkPlanForm`), kanded (`FieldWorkEntryDialog`) ja finantsid (`FinanceModal`, ainult admin ja finantsjuht). Sama töö aken avaneb PRIA vaatest ja sõidu aknast; kande aken ka kaardi kontekstimenüüst. Telefonis saab päise kaameranupust lisada pildi põllu tänasele seirekandele (kiire seire). Lukus hooaja töid tahvlil muuta ei saa; lõpetatud tööd ja selle kandeid saab muuta alles pärast uuesti avamist.

Kande salvestus ja kustutamine arvutab samas tehingus ümber laoseisu (`ArticleStock`, kanderidade ja laokannete maksumused), koristuskandel ka saagipartii ja põllu tegeliku saagikuse. Saagipartiide, artiklite ja sõitude vaated on kirjeldatud eraldi jaotistes, manused samuti.

```mermaid
flowchart LR
  V["Põllutööd"] --> WT["WorksTabs"]
  WT --> FWB["FieldWorksBoard"]
  FWB --> AFW["AddFieldWorkDialog"]
  FWB --> FWD["FieldWorkDialog"]
  FWB --> FIN["FinanceModal"]
  FWD --> FPF["FieldWorkPlanForm"]
  FWD --> FWE["FieldWorkEntryDialog"]
  FWD --> FIN
  FPF --> PLE["PriaLinesEditor"]
  FWE --> PLE
  WRM["WorkRegisterModal"] --> A9["/api/work-types GET, POST, DELETE"]
  QP["Kiire seire (QuickPhotoDialog)"] --> A8["POST /api/field-works/quick-monitoring"]
  FWB --> A1["GET /api/field-works, POST clear"]
  AFW --> A2["POST /api/field-works"]
  FPF --> A2
  FPF --> A3["PATCH, DELETE /api/field-works/id"]
  FWD --> A3
  FWE --> A4["POST, PUT /api/work-entries"]
  FWD --> A5["DELETE /api/work-entries/id"]
  FWE --> A6["telemetry-suggestions, harvest-defaults, soil-phosphorus"]
  FIN --> A7["/api/finance/entries, field-results"]
  A1 -->|RD| T1["FieldWork, FieldWorkLine"]
  A2 -->|C| T1
  A3 -->|UCD| T1
  A4 -->|CU| T2["WorkEntry, WorkEntryLine"]
  A4 -->|U| T1
  A4 -->|CUD| T3["ArticleStock, HarvestLot, FieldSeason"]
  A5 -->|D| T2
  A5 -->|CUD| T3
  A6 -->|R| T4["VehicleTrip, WorkEntry, FieldSeason, SoilSample"]
  A7 -->|RU| T2
  A8 -->|RC| T2
  A8 -->|RCU| T1
  A9 -->|RCUD| T5["WorkType"]
```

| Komponent | Tegevus (kasutaja vaates) | API | Tabelid (R/C/U/D) |
|---|---|---|---|
| `WorksTabs` | vahelehed „Tööd“ ja „PRIA“ | — | — |
| `FieldWorksBoard` | näitab hooaja põldude töid ja kandeid, ka järgmise hooaja sügistöid | `GET /api/field-works?year=` | `FieldWork` R, `FieldWorkLine` R, `FieldSeason` R, `Crop` R, `WorkType` R, `WorkEntry` R, `WorkEntryLine` R, `RelatedParty` R, `Vehicle` R, `Implement` R, `HarvestLot` R, `Attachment` R |
| `FieldWorksBoard` | laeb tööliigid ja artiklid dialoogidele | `GET /api/work-types`, `GET /api/articles` | `WorkType` R, `FieldWork` R, `Article` RCU, `ArticleCategory` RC, `PriaPlantProtectionProduct` R, `PriaFertilizer` R, `CropVariety` R, `PriaVariety` R, `ArticleStock` R |
| `FieldWorksBoard` | taimekaitse hoiatused ja filter; väetamisviisi nimed | `GET /api/ppp/checks`, `GET /api/pria/classifier` | `FieldSeason` R, `FieldWork` R, `FieldWorkLine` R, `WorkEntry` R, `WorkEntryLine` R, `WorkType` R, `Article` R, `Crop` R, `FieldSeasonRestriction` R, `PriaPlantProtectionProduct` R, `PriaPlantProtectionUse` R, `PriaRegistrySync` R, `PriaClassifier` RC |
| `FieldWorksBoard` | eemaldab põllu kultuuri või järgmise kultuuri sügistööd (kui kandeid pole; teiste loodud töid ainult admin) | `POST /api/field-works/clear` | `FieldSeason` R, `Season` R, `WorkEntry` R, `FieldWork` RD; kaskaad: `FieldWorkLine` D |
| `AddFieldWorkDialog` | lisab põllule töö | `POST /api/field-works` | `WorkType` R, `FieldWork` RC |
| `FieldWorkDialog` | laeb töö, kannete PRIA oleku, tööliigid ja artiklid | `GET /api/field-works`, `GET /api/pria/entry-states`, `GET /api/work-types`, `GET /api/articles` | `FieldWork` R, `FieldWorkLine` R, `WorkEntry` R, `WorkEntryLine` R, `FieldSeason` R, `WorkType` R, `Article` RCU, `ArticleCategory` RC, `ArticleStock` R, `PriaActivitySync` R, `PriaClassifier` RC, `Attachment` R |
| `FieldWorkDialog` | märgib töö tehtuks või avab uuesti | `PATCH /api/field-works/:id` | `FieldWork` RU, `WorkEntry` R |
| `FieldWorkDialog` | eemaldab töö või põllu kõik tööd (kui kandeid pole; looja või admin) | `DELETE /api/field-works/:id`, `POST /api/field-works/clear` | `FieldWork` RD, `WorkEntry` R, `FieldSeason` R, `Season` R; kaskaad: `FieldWorkLine` D |
| `FieldWorkDialog` | kustutab kande (looja või admin; kinnitatud kande ainult finantsjuht või admin) | `DELETE /api/work-entries/:id` | `WorkEntry` RUD, `FieldWork` RU, `FieldSeason` RU, `Season` R, `HarvestLot` RU, `HarvestLotField` D, `HarvestLotWeighing` R, `HarvestLotWeighingField` R, `ArticleStock` CD, `Article` RCU, `ArticleCategory` RC, `Warehouse` RC, `WorkEntryLine` RU, `StockDocumentLine` RU, `StockDocument` R, `HarvestLotCost` RU, `Field` R, `Crop` R; kaskaad: `WorkEntryLine` D, `Attachment` D; triger: `PriaActivitySync` UD; nullimine: `PriaActivitySync` U |
| `FieldWorkPlanForm` | näitab ja muudab töö plaani (kuupäevad, pindala, tegija, viis, materjalid) või lisab uue töö | `PATCH /api/field-works/:id`, `POST /api/field-works`, `GET /api/pria/classifier` | `FieldWork` RCU, `FieldWorkLine` CD, `WorkType` R, `Article` R, `ArticleCategory` R, `WorkEntry` R, `FieldSeason` RU, `PriaClassifier` RC |
| `FieldWorkEntryDialog` | avamisel: laod, saagi vaikeväärtused, viimase mullaproovi fosfor | `GET /api/warehouses`, `GET /api/field-seasons/:id/harvest-defaults`, `GET /api/field-seasons/:id/soil-phosphorus`, `GET /api/pria/classifier` | `Warehouse` RC (põhiladu puudumisel), `PointOfInterest` R, `FieldSeason` R, `Field` R, `FieldWork` R, `WorkEntry` R, `WorkEntryLine` R, `SoilSample` R, `PriaClassifier` RC |
| `FieldWorkEntryDialog` | pakub selle põllu sõite kande täitmiseks (moodul `TELEMETRY`) | `GET /api/field-works/telemetry-suggestions` | `FieldSeason` R, `VehicleTripField` R, `VehicleTrip` R, `WorkEntry` R, `FieldWork` R, `DeviceAssignment` R, `ImplementAssignment` R, `Vehicle` R, `Implement` R |
| `FieldWorkEntryDialog` | lisab või muudab kande (materjalid, tunnid, masin, kütus, saak, tähelepanekud, sõidu seos, PRIA väljad); võib töö lõpetada | `POST /api/work-entries`, `PUT /api/work-entries/:id` | `WorkEntry` RCU, `WorkEntryLine` RCUD, `FieldWork` RU, `FieldSeason` RU, `RelatedParty` R, `Vehicle` R, `Implement` R, `Article` RCU, `ArticleCategory` RC, `ArticleStock` CD, `Warehouse` RC, `PriaClassifier` RC, `VehicleTripField` R, `VehicleTrip` R, `HarvestLot` RCU, `HarvestLotField` D, `HarvestLotWeighing` R, `HarvestLotWeighingField` R, `HarvestLotCost` RU, `StockDocumentLine` RU, `StockDocument` R, `Season` RC, `Crop` R, `Field` R, `Attachment` R |
| `FieldWorkEntryDialog` | kande pildid ja failid (uuel kandel laetakse üles pärast salvestust) | `/api/attachments` | `Attachment` RCUD, `WorkEntry` R |
| `FieldWorkEntryDialog` (`ArticleFormDialog`) | materjalirealt avab artikli muutmise (vt Laoarvestus) | `POST /api/articles` | `Article` RU, `ArticleCategory` R |
| `PriaLinesEditor` | materjali-, külvi- ja saagiridade sisestus plaanil ja kandel; valikute nimekirjad | `GET /api/pria/classifier` | `PriaClassifier` RC |
| `FinanceModal` | kannete loend ja read | `GET /api/finance/entries` | `WorkEntry` R, `WorkEntryLine` R, `FieldWork` R, `FieldSeason` R, `Field` R, `WorkType` R, `RelatedParty` R, `Vehicle` R, `Implement` R, `HarvestLot` R, `Attachment` R |
| `FinanceModal` | sisestab tööaja ja muude ridade hinnad ning kinnitab kande (materjali ja kütuse hind tuleb laost) | `PATCH /api/finance/entries/:id` | `WorkEntry` RU, `WorkEntryLine` RU |
| `FinanceModal` | põldude tulemus kinnitatud kannete ja saagipartii kuivatuskulu järgi | `GET /api/finance/field-results` | `Crop` R, `FieldSeason` R, `Field` R, `FieldWork` R, `WorkEntry` R, `WorkEntryLine` R, `HarvestLot` R, `HarvestLotCost` R, `Season` R |
| `WorkRegisterModal` | tööliikide register: lisab, muudab, kustutab (kustutab looja või admin; kasutusel tööliiki ei saa) | `GET`/`POST /api/work-types`, `DELETE /api/work-types/:id` | `WorkType` RCUD, `FieldWork` R, `WorkTemplateItem` D |
| `QuickPhotoButton` / `QuickPhotoDialog` | kiire seire: pilt põllu tänasele „Seire“ kandele (puudumisel luuakse töö ja kanne) või masinale/haakeriistale | `GET /api/fleet`, `POST /api/field-works/quick-monitoring`, `POST`/`PATCH /api/attachments` | `Vehicle` R, `Implement` R, `TelemetryDevice` R, `DeviceAssignment` R, `ImplementAssignment` R, `DeviceOwnership` R, `RelatedParty` R, `WorkType` R, `FieldSeason` R, `FieldWork` RCU, `WorkEntry` RC, `Warehouse` RC, `Attachment` CU |

## PRIA eksport

Põllutööde vaheleht „PRIA“ (`PriaExportView`) saadab kanded PRIA e-põlluraamatusse. Vaheleht ja isikukoodi menüükirje on nähtavad ainult siis, kui PRIA ühenduse režiim (platvormi seade) pole väljas. PRIA-ga suhtlemiseks peab kasutajal olema isikukood ja PRIA-s õigus ettevõtte andmetele; toomiseks piisab vaatamisõigusest, saatmiseks on vaja sisestamise või suuremat õigust. PRIA kliendi valib ja registrivasted kinnitab admin. Iga kande olekut (saadetav, muutunud, saadetud, viga, takistus, ootab kustutamist, välja jäetud) arvutatakse päringu ajal.

```mermaid
flowchart LR
  V["PRIA vaheleht"] --> PEV["PriaExportView"]
  PEV --> FLD["PriaFieldLinkDialog, ShapePreview"]
  PEV --> PCD["PersonalCodeDialog"]
  FWE["FieldWorkEntryDialog"] --> PEP["PriaEntryPanel"]
  ART["Artiklite vaade"] --> AMD["PriaArticleMatchDialog"]
  FORM["Artikli ja kultuuri vorm"] --> REG["PriaRegistrySelect"]
  PEV --> A1["GET access, overview"]
  PEV --> A2["POST client, fetch, send"]
  FLD --> A3["GET, PUT field-links"]
  PCD --> A4["PUT personal-code"]
  PEP --> A5["GET entry/id"]
  AMD --> A6["GET, POST registry-matches"]
  REG --> A7["GET registry"]
  A1 -->|R| T1["WorkEntry, FieldWork, FieldSeason, PriaActivitySync, PriaYearState"]
  A1 -->|R| T9["PlatformSetting, Tenant"]
  A2 -->|RCUD| T2["PriaField, PriaActivitySync, PriaYearState, PriaClassifier"]
  A2 -->|RU| T3["FieldSeason, WorkEntry, Tenant"]
  A3 -->|RU| T4["FieldSeason, PriaField"]
  A4 -->|U| T5["User"]
  A5 -->|R| T1
  A6 -->|RU| T6["Article, CropVariety"]
  A7 -->|R| T7["PriaPlantProtectionProduct, PriaFertilizer, PriaVariety"]
  A2 --> EXT["Väline: PRIA X-tee"]
```

| Komponent | Tegevus (kasutaja vaates) | API | Tabelid (R/C/U/D) |
|---|---|---|---|
| `PriaExportView` | näitab, kas kasutaja saab PRIA-ga suhelda (ainsa sobiva PRIA kliendi salvestab ettevõttele automaatselt) | `GET /api/pria/access` | `PlatformSetting` R, `Tenant` RU |
| `PriaExportView` | valib ettevõtte PRIA kliendi (admin) | `POST /api/pria/client` | `PlatformSetting` R, `Tenant` U |
| `PriaExportView` | hooaja kannete koondvaade olekute, takistuste ja vigadega; ainult PRIA-s olevad tegevused | `GET /api/pria/overview` | `WorkEntry` R, `WorkEntryLine` R, `FieldWork` R, `WorkType` R, `FieldSeason` R, `Field` R, `PriaField` R, `RelatedParty` R, `Article` R, `PriaPlantProtectionProduct` R, `PriaFertilizer` R, `CropVariety` R, `PriaVariety` R, `Tenant` R, `PriaActivitySync` R, `PriaYearState` R, `PriaClassifier` RC |
| `PriaExportView` | „Too PRIA andmed“: PRIA põllud, automaatne sidumine, klassifikaatorid, PRIA tegevuste sidumine kannetega, fosforiandmed | `POST /api/pria/fetch` | `PlatformSetting` R, `Tenant` RU, `PriaField` RCUD, `FieldSeason` RU, `PriaActivitySync` RC, `PriaYearState` CU, `WorkEntry` RU, `PriaClassifier` RCUD, `PriaRegistrySync` RCU, `WorkEntryLine` R, `FieldWork` R, `WorkType` R, `Field` R, `RelatedParty` R, `Article` R, `PriaPlantProtectionProduct` R, `PriaFertilizer` R, `CropVariety` R, `PriaVariety` R |
| `PriaExportView` | saadab valitud kanded PRIA-sse (lisab, muudab, kustutab tegevusi) | `POST /api/pria/send` | `PlatformSetting` R, `Tenant` RU, `PriaYearState` RU, `PriaActivitySync` RCU, `PriaClassifier` RC, `WorkEntry` R, `WorkEntryLine` R, `FieldWork` R, `WorkType` R, `FieldSeason` R, `Field` R, `PriaField` R, `RelatedParty` R, `Article` R, `PriaPlantProtectionProduct` R, `PriaFertilizer` R, `CropVariety` R, `PriaVariety` R |
| `PriaFieldLinkDialog` (`ShapePreview`) | seob Terise põllud PRIA põldudega, näitab mõlema kuju ja pakkumisi (muudab ainult admin, lukus hooaega mitte) | `GET /api/pria/field-links`, `PUT /api/pria/field-links/:seasonId` | `FieldSeason` RU, `Field` R, `PriaField` R, `Season` R |
| `PersonalCodeDialog` | salvestab või eemaldab kasutaja isikukoodi | `PUT /api/pria/personal-code` | `User` U |
| `PriaEntryPanel` | ühe kande PRIA olek, takistused ja vead kande aknas | `GET /api/pria/entry/:id` | `WorkEntry` R, `WorkEntryLine` R, `FieldWork` R, `WorkType` R, `FieldSeason` R, `Field` R, `PriaField` R, `RelatedParty` R, `Article` R, `PriaPlantProtectionProduct` R, `PriaFertilizer` R, `CropVariety` R, `PriaVariety` R, `Tenant` R, `PriaActivitySync` R, `PriaClassifier` RC |
| `PriaStatusBadge` | oleku märgis | — | — |
| `PriaArticleMatchDialog` | artiklite ja sortide nimevasted PRIA registritega; admin kinnitab | `GET`/`POST /api/pria/registry-matches` | `Article` RU, `CropVariety` RU, `PriaPlantProtectionProduct` R, `PriaFertilizer` R, `PriaVariety` R, `PriaClassifier` RC |
| `PriaRegistrySelect` | otsib toodet või sorti registrist (artikli ja kultuuri vormis) | `GET /api/pria/registry` | `PriaPlantProtectionProduct` R, `PriaFertilizer` R, `PriaVariety` R |
| `usePriaClassifier` | klassifikaatorite valikud vormidel | `GET /api/pria/classifier` | `PriaClassifier` RC |

Kande kustutamisel (ka kaskaadina) märgib andmebaasi triger PRIA-s olla võivad osad kustutamist ootavaks ja eemaldab PRIA-le teadmata read (`PriaActivitySync` UD, `scripts/pria/01-entry-delete-trigger.sql`); PRIA-st kustutatakse need järgmisel saatmisel.

**Taustatöö: PRIA registrite laadija** (`startPriaRegistryScheduler`, `src/server/pria/registries.ts`; kord tunnis kella 4–6 Tallinna aja järgi, allikat ei laeta uuesti 20 tunni jooksul): taimekaitsevahendite, väetiste ja sortide avaandmed tabelitesse `PriaPlantProtectionProduct` (RCU; registrist kadunud toode märgitakse mitteaktiivseks), `PriaPlantProtectionUse` (RCD), `PriaFertilizer` (CU), `PriaVariety` (CU); laadimise olek `PriaRegistrySync` (RCU). X-tee režiimis värskendatakse ka `PriaClassifier` (CUD, seaded `PlatformSetting` R). Admin saab laadimise käivitada platvormi halduses.

## Taimekaitse kontroll

Kontroll võrdleb taimekaitsetöö kannet või plaani registri kasutusaladega (kultuur, norm, kordade arv, vahemik, ooteaeg koristuseni, veekaitse, mesilaste ööaeg). See ainult hoiatab, salvestamist ei keela, ja tulemust ei salvestata. Põllu veepiirangud võetakse arvutatud piirangutest (`FieldSeasonRestriction`).

```mermaid
flowchart LR
  FWB["FieldWorksBoard"] --> A2["GET /api/ppp/checks"]
  FPF["FieldWorkPlanForm, FieldWorkEntryDialog"] --> PCP["PppCheckPanel"]
  PCP --> A1["POST /api/ppp/check"]
  PCP --> PUD["PppUsesDialog"]
  PUD --> A3["GET /api/ppp/uses"]
  CRM["CropRegisterModal"] --> PCL["PppCropLabelsSelect"]
  CRM --> A4["GET /api/ppp/crop-labels"]
  A1 -->|R| T1["FieldSeason, FieldWork, WorkEntry, Article, Crop, FieldSeasonRestriction"]
  A2 -->|R| T1
  A1 -->|R| T2["PriaPlantProtectionProduct, PriaPlantProtectionUse, PriaRegistrySync"]
  A2 -->|R| T2
  A3 -->|R| T2
  A4 -->|R| T2
```

| Komponent | Tegevus (kasutaja vaates) | API | Tabelid (R/C/U/D) |
|---|---|---|---|
| `PppCheckPanel` (`usePppCheck`) | kontrollib plaani või kande mustandit sisestamise ajal | `POST /api/ppp/check` | `FieldSeason` R, `Crop` R, `FieldSeasonRestriction` R, `FieldWork` R, `FieldWorkLine` R, `WorkEntry` R, `WorkEntryLine` R, `WorkType` R, `Article` R, `PriaPlantProtectionProduct` R, `PriaPlantProtectionUse` R, `PriaRegistrySync` R |
| `FieldWorksBoard` | hooaja kannete ja plaanide hoiatused | `GET /api/ppp/checks?year=` | `FieldSeason` R, `Crop` R, `FieldSeasonRestriction` R, `FieldWork` R, `FieldWorkLine` R, `WorkEntry` R, `WorkEntryLine` R, `WorkType` R, `Article` R, `PriaPlantProtectionProduct` R, `PriaPlantProtectionUse` R, `PriaRegistrySync` R |
| `PppUsesDialog` | toote lubatud kasutusalad (avaneb kontrollipaneelilt ja artikli vormist) | `GET /api/ppp/uses` | `PriaPlantProtectionProduct` R, `PriaPlantProtectionUse` R, `PriaRegistrySync` R |
| `CropRegisterModal` / `PppCropLabelsSelect` | kultuuri vaste registri kultuuridega (automaatne või käsitsi valitud) | `GET /api/ppp/crop-labels` | `PriaPlantProtectionUse` R, `PriaRegistrySync` R |

## Laoarvestus

Laoarvestus (`ArticlesView`) peab artiklite registrit (kulumaterjalid, kütus, teenused, terad, punkrid) koos hooaja plaanitud ja kasutatud koguste ning laoseisuga. Laoseisu kogust näevad kõik; laoväärtus, laokanded, ladude muutmine, saagipartiid ja müügiarved on ainult adminile ja finantsjuhile. Kogu laoliikumine (laokanne, põllutöö kanne, saagi kaalumine, kuivatuskulu, müügiarve, import) arvutab samas tehingus puudutatud artiklite laoseisu (`ArticleStock`), FIFO maksumused ja ühikuhinnad uuesti.

```mermaid
flowchart LR
  V["Laoarvestus"] --> AV["ArticlesView"]
  AV --> AF["ArticleFormDialog, ArticleMergeDialog, ArticleCategoriesDialog"]
  AV --> SC["ArticleStockCard"]
  AV --> SD["StockDocumentsPanel, InventoryDialog"]
  AV --> WH["WarehousesPanel"]
  AV --> HL["HarvestLotsPanel, HarvestLotDialog, GrainLoadImportDialog"]
  AV --> SI["SalesInvoicesPanel, SalesInvoiceDialog"]
  AF --> A1["/api/articles, /api/article-categories"]
  SC --> A2["/api/stock/articles/id/movements"]
  SD --> A3["/api/stock/documents"]
  WH --> A4["/api/warehouses"]
  HL --> A5["/api/harvest-lots"]
  SI --> A6["/api/sales-invoices"]
  A1 --> T1["Article, ArticleCategory"]
  A2 --> RC["Laoseisu ümberarvutus ja liikumised"]
  A3 --> T3["StockDocument, StockDocumentLine"]
  A4 --> T4["Warehouse"]
  A5 --> T5["HarvestLot, HarvestLotWeighing, HarvestLotCost, GrainLoad"]
  A6 --> T6["SalesInvoice, SalesInvoiceLine"]
  A3 --> RC
  A5 --> RC
  A6 --> T3
  RC --> T7["ArticleStock, StockDocumentLine, WorkEntryLine, HarvestLotCost"]
```

| Komponent | Tegevus (kasutaja vaates) | API | Tabelid (R/C/U/D) |
|---|---|---|---|
| `ArticlesView` | näitab artikleid koos laoseisu, hooaja plaanitud ja kasutatud kogustega; filtrid ja CSV eksport | `GET /api/articles?year=&warehouseId=` | `Article` RCU, `ArticleCategory` RC, `PriaPlantProtectionProduct` R, `PriaFertilizer` R, `CropVariety` R, `PriaVariety` R, `WorkEntryLine` R, `ArticleStock` R, `FieldWorkLine` R, `FieldWork` R, `FieldSeason` R, `WorkEntry` R |
| `ArticlesView` | laeb filtrite ja täpsustuse valikud | `GET /api/article-categories`, `GET /api/warehouses`, `GET /api/crops` | `ArticleCategory` RC, `Article` R, `Warehouse` RCU, `PointOfInterest` R, `Crop` R, `CropVariety` R, `PriaVariety` R |
| `ArticlesView` | kustutab artikli (looja või admin, ainult kasutamata) | `DELETE /api/articles/:id` | `Article` RD, `WorkEntryLine` R, `FieldWorkLine` R, `StockDocumentLine` R, `HarvestLot` R, `HarvestLotCost` R, `SalesInvoiceLine` R; kaskaad: `ArticleStock` D, `Attachment` D; nullimine: `Vehicle` U, `Implement` U, `RelatedParty` U |
| `PriaArticleMatchDialog` | admin seob artiklid ja sordid PRIA registri kirjetega | `GET`/`POST /api/pria/registry-matches` | `Article` RU, `CropVariety` RU, `PriaPlantProtectionProduct` R, `PriaFertilizer` R, `PriaVariety` R |
| `ArticleFormDialog` | lisab või muudab artikli; ühiku muutmisel teisendab kõik read | `POST /api/articles` | `ArticleCategory` R, `PriaClassifier` RC, `PriaPlantProtectionProduct` R, `PriaFertilizer` R, `PriaVariety` R, `Crop` R, `CropVariety` RCU, `Article` RCU, `HarvestLot` R, `FieldWorkLine` RU, `SalesInvoiceLine` RU, `Warehouse` RCU, `StockDocument` R, `StockDocumentLine` RU, `WorkEntry` R, `WorkEntryLine` RU, `HarvestLotWeighing` R, `HarvestLotCost` RU, `FieldWork` R, `FieldSeason` R, `Field` R, `ArticleStock` CD |
| `ArticleFormDialog` | laeb vormi valikud (tootjad, ühikud, kategooriad, kultuurid, laod) | `GET /api/articles`, `GET /api/article-categories`, `GET /api/crops`, `GET /api/warehouses` | `Article` RCU, `ArticleCategory` RC, `PriaPlantProtectionProduct` R, `PriaFertilizer` R, `CropVariety` R, `PriaVariety` R, `WorkEntryLine` R, `ArticleStock` R, `FieldWorkLine` R, `FieldWork` R, `FieldSeason` R, `WorkEntry` R, `Crop` R, `Warehouse` RCU, `PointOfInterest` R |
| `ArticleFormDialog` | PRIA klassifikaatorid, registrikirje otsing ja taimekaitsevahendi kasutusalad | `GET /api/pria/classifier`, `GET /api/pria/registry`, `GET /api/ppp/uses` | `PriaClassifier` RC, `PriaPlantProtectionProduct` R, `PriaFertilizer` R, `PriaVariety` R, `PriaPlantProtectionUse` R, `PriaRegistrySync` R |
| `ArticleFormDialog` | artikli dokumendid; admin/finantsjuht näeb ka artikliga laokannete manuseid | `/api/attachments`, `GET /api/attachments/article-documents` | `Attachment` RCUD, `Article` R, `StockDocument` R, `StockDocumentLine` R, `RelatedParty` R |
| `ArticleMergeDialog` | asendab artikli sama kategooria teisega (looja või admin) | `POST /api/articles/:id/merge` | `ArticleCategory` R, `FieldWorkLine` RU, `StockDocumentLine` RUD, `HarvestLotCost` RU, `SalesInvoiceLine` RU, `HarvestLot` RU, `Vehicle` U, `Implement` U, `RelatedParty` U, `Attachment` U, `Article` RUD, `Warehouse` RCU, `StockDocument` R, `WorkEntry` R, `WorkEntryLine` RU, `HarvestLotWeighing` R, `FieldWork` R, `FieldSeason` R, `Field` R, `ArticleStock` CD; kaskaad: `ArticleStock` D |
| `ArticleCategoriesDialog` | kategooriate register; muudavad admin ja finantsjuht | `GET`/`POST /api/article-categories`, `DELETE /api/article-categories/:id` | `ArticleCategory` RCUD, `Article` R |
| `ArticleStockCard` | artikli liikumised, jooksev seis ja lõpetamata tööde plaanitud kulu | `GET /api/stock/articles/:id/movements` | `Article` R, `ArticleCategory` R, `Warehouse` RCU, `StockDocument` R, `StockDocumentLine` R, `WorkEntry` R, `WorkEntryLine` R, `HarvestLot` R, `HarvestLotWeighing` R, `HarvestLotCost` R, `FieldWork` R, `FieldSeason` R, `Field` R, `WorkType` R, `RelatedParty` R, `FieldWorkLine` R |
| `ArticleStockCard` | avab realt laokande, inventuuri või saagipartii (admin/finantsjuht) | `GET /api/stock/documents/:id` | `StockDocument` R, `StockDocumentLine` R, `Warehouse` R, `RelatedParty` R, `Article` R, `SalesInvoice` R |
| `StockDocumentsPanel` | laokannete register filtritega; tarnijate valik | `GET /api/stock/documents`, `GET /api/parties` | `StockDocument` R, `StockDocumentLine` R, `Warehouse` R, `RelatedParty` R, `Article` R, `SalesInvoice` R |
| `StockDocumentsPanel` | kustutab laokande | `DELETE /api/stock/documents/:id` | `SalesInvoice` R, `StockDocument` RD, `StockDocumentLine` RUD, `Article` RU, `ArticleCategory` R, `Warehouse` RCU, `WorkEntry` R, `WorkEntryLine` RU, `HarvestLot` R, `HarvestLotWeighing` R, `HarvestLotCost` RU, `FieldWork` R, `FieldSeason` R, `Field` R, `ArticleStock` CD; kaskaad: `StockDocumentLine` D, `Attachment` D, `GrainLoad` D; nullimine: `SalesInvoiceLine` U |
| `StockDocumentDialog` | näitab valitud lao seisu | `GET /api/stock/levels` | `ArticleStock` R |
| `StockDocumentDialog` | lisab või muudab arvelevõtu, mahakandmise või ülekande | `POST /api/stock/documents`, `PUT /api/stock/documents/:id` | `RelatedParty` R, `SalesInvoice` R, `Warehouse` RCU, `Article` RU, `ArticleCategory` R, `StockDocument` RCU, `StockDocumentLine` RCUD, `WorkEntry` R, `WorkEntryLine` RU, `HarvestLot` R, `HarvestLotWeighing` R, `HarvestLotCost` RU, `FieldWork` R, `FieldSeason` R, `Field` R, `ArticleStock` CD |
| `StockDocumentDialog` | laokande manused | `/api/attachments` | `Attachment` RCUD, `StockDocument` R |
| `InventoryDialog` | arvestuslik seis kuupäeva lõpus ja tegeliku seisu sisestamine; vahe arvutab ümberarvutus | `GET /api/stock/inventory-preview`, `POST /api/stock/documents`, `PUT /api/stock/documents/:id` | `Article` RU, `ArticleCategory` R, `Warehouse` RCU, `StockDocument` RCU, `StockDocumentLine` RCUD, `WorkEntry` R, `WorkEntryLine` RU, `HarvestLot` R, `HarvestLotWeighing` R, `HarvestLotCost` RU, `FieldWork` R, `FieldSeason` R, `Field` R, `RelatedParty` R, `SalesInvoice` R, `ArticleStock` CD |
| `WarehousesPanel` | ladude register: lisab, muudab, märgib põhilaoks või mitteaktiivseks, seob huvipunktiga | `GET /api/warehouses`, `POST /api/warehouses`, `GET /api/poi` | `Warehouse` RCU, `PointOfInterest` R |
| `WarehousesPanel` | kustutab kasutamata lao | `DELETE /api/warehouses/:id` | `Warehouse` RCUD, `StockDocument` R, `WorkEntry` R, `WorkEntryLine` RU, `HarvestLot` R, `HarvestLotWeighing` R, `SalesInvoice` R, `SalesInvoiceLine` R, `Article` RU, `ArticleCategory` R, `StockDocumentLine` RU, `HarvestLotCost` RU, `FieldWork` R, `FieldSeason` R, `Field` R, `ArticleStock` CD; kaskaad: `ArticleStock` D; nullimine: `Article` U |
| `HarvestLotsPanel` | saagipartiide loend hooaja ja oleku järgi | `GET /api/harvest-lots` | `HarvestLot` R, `Season` R, `Crop` R, `Article` R, `Warehouse` R, `HarvestLotWeighing` R, `WorkEntry` R |
| `HarvestLotsPanel` | kustutab kandeta partii | `DELETE /api/harvest-lots/:id` | `HarvestLot` RD, `WorkEntry` R, `HarvestLotCost` RU, `Article` RU, `ArticleCategory` R, `Warehouse` RCU, `StockDocument` R, `StockDocumentLine` RU, `WorkEntryLine` RU, `HarvestLotWeighing` R, `FieldWork` R, `FieldSeason` R, `Field` R, `ArticleStock` CD; kaskaad: `HarvestLotWeighing` D, `HarvestLotWeighingField` D, `HarvestLotField` D, `HarvestLotCost` D, `GrainLoad` D; nullimine: `SalesInvoiceLine` U |
| `HarvestLotDialog` | partii detail, põldude tabel ja sulgemise eelvaade | `GET /api/harvest-lots/:id`, `GET /api/crops` | `HarvestLot` R, `WorkEntry` R, `WorkEntryLine` R, `FieldSeason` R, `FieldWork` R, `Field` R, `Crop` R, `Season` R, `HarvestLotWeighing` R, `HarvestLotWeighingField` R, `HarvestLotField` R, `Article` R, `ArticleCategory` R, `Warehouse` R, `GrainLoad` R, `HarvestLotCost` R, `CropVariety` R, `PriaVariety` R |
| `HarvestLotDialog` | loob või muudab partii; märgib importimata põllud | `POST /api/harvest-lots`, `PUT /api/harvest-lots/:id/external` | `Warehouse` RCU, `HarvestLot` RCU, `Crop` R, `Season` RC, `Article` RCU, `ArticleCategory` RC, `HarvestLotWeighing` R, `WorkEntry` R, `StockDocument` R, `StockDocumentLine` RU, `WorkEntryLine` RU, `HarvestLotCost` RU, `FieldWork` R, `FieldSeason` R, `Field` R, `ArticleStock` CD |
| `HarvestLotDialog` | sulgeb („Kultuur koristatud ja kaalutud“) või avab partii | `POST /api/harvest-lots/:id/close`, `POST /api/harvest-lots/:id/reopen` | `HarvestLot` RU, `WorkEntry` RU, `WorkEntryLine` RU, `FieldSeason` RU, `FieldWork` R, `Field` R, `Crop` R, `Season` R, `HarvestLotWeighing` R, `HarvestLotWeighingField` R, `HarvestLotField` R, `Article` RCU, `ArticleCategory` RC, `Warehouse` RCU, `StockDocument` R, `StockDocumentLine` RU, `HarvestLotCost` RU, `ArticleStock` CD |
| `HarvestLotDialog` | lisab, muudab, kustutab kaalumisi ja koorma põlde | `POST`/`PUT`/`DELETE /api/harvest-lots/:id/weighings` | `HarvestLot` R, `WorkEntry` RU, `WorkEntryLine` RU, `FieldSeason` RU, `FieldWork` R, `Field` R, `Crop` R, `Season` R, `HarvestLotWeighing` RCUD, `HarvestLotWeighingField` RCD, `HarvestLotField` RD, `Warehouse` RCU, `Article` RU, `ArticleCategory` R, `StockDocument` R, `StockDocumentLine` RU, `HarvestLotCost` RU, `ArticleStock` CD, `GrainLoad` R; kaskaad: `HarvestLotWeighingField` D, `GrainLoad` D; nullimine: `SalesInvoiceLine` U |
| `HarvestLotDialog` | märgib Kevili koorma salvest viiduks | `POST /api/harvest-lots/:id/weighings/:wid/to-store` | `HarvestLot` R, `WorkEntry` RU, `WorkEntryLine` RU, `FieldSeason` RU, `FieldWork` R, `Field` R, `Crop` R, `Season` R, `HarvestLotWeighing` RD, `HarvestLotWeighingField` R, `HarvestLotField` RD, `GrainLoad` RU, `Warehouse` RCU, `Article` RU, `ArticleCategory` R, `StockDocument` RC, `StockDocumentLine` RCU, `HarvestLotCost` RU, `ArticleStock` CD; kaskaad: `HarvestLotWeighingField` D |
| `HarvestLotDialog` | märgib põllu kaalutuks või võtab märke maha | `POST`/`DELETE /api/harvest-lots/:id/fields/:fieldSeasonId/weighed` | `HarvestLot` R, `WorkEntry` RU, `WorkEntryLine` RU, `FieldSeason` RU, `FieldWork` R, `Field` R, `Crop` R, `Season` R, `HarvestLotWeighing` R, `HarvestLotWeighingField` R, `HarvestLotField` RCD |
| `HarvestLotDialog` | lisab või kustutab kuivatuskulu | `POST /api/harvest-lots/:id/costs`, `DELETE /api/harvest-lots/:id/costs/:cid` | `HarvestLot` R, `Article` RCU, `ArticleCategory` RC, `HarvestLotCost` RCUD, `Warehouse` RCU, `StockDocument` R, `StockDocumentLine` RU, `WorkEntry` R, `WorkEntryLine` RU, `HarvestLotWeighing` R, `FieldWork` R, `FieldSeason` R, `Field` R, `ArticleStock` CD |
| `WeighingFieldsInput` | koorma põldude ja punkrite sisestus (salvestab kutsuv dialoog) | — | — |
| `GrainLoadImportDialog` | loeb Kevili faili, kontrollib koormaid ja pakub partiid | `POST /api/harvest-lots/loads/preview` | `GrainLoad` R, `Crop` R, `HarvestLot` R, `Season` R, `Article` R, `ArticleStock` R, `WorkEntry` R, `FieldWork` R, `FieldSeason` R, `Field` R, `HarvestLotWeighing` R, `StockDocument` R |
| `GrainLoadImportDialog` | impordib koormad kaalumiste ja ülekannetena | `POST /api/harvest-lots/loads` | `HarvestLot` R, `WorkEntry` RU, `WorkEntryLine` RU, `FieldSeason` RU, `FieldWork` R, `Field` R, `Crop` R, `Season` R, `HarvestLotWeighing` RC, `HarvestLotWeighingField` RC, `HarvestLotField` RD, `GrainLoad` RC, `Article` RU, `Warehouse` RCU, `ArticleCategory` R, `StockDocument` RC, `StockDocumentLine` RCU, `HarvestLotCost` RU, `ArticleStock` CD |
| `SalesInvoicesPanel` | müügiarvete register koos FIFO omahinna ja kattega; ostjate valik | `GET /api/sales-invoices`, `GET /api/parties` | `SalesInvoice` R, `SalesInvoiceLine` R, `RelatedParty` R, `Warehouse` R, `Article` R, `GrainLoad` R, `StockDocument` R, `StockDocumentLine` R |
| `SalesInvoicesPanel` | kustutab müügiarve | `DELETE /api/sales-invoices/:id` | `SalesInvoice` D, `StockDocument` RD, `StockDocumentLine` RUD, `Article` RU, `ArticleCategory` R, `Warehouse` RCU, `WorkEntry` R, `WorkEntryLine` RU, `HarvestLot` R, `HarvestLotWeighing` R, `HarvestLotCost` RU, `FieldWork` R, `FieldSeason` R, `Field` R, `ArticleStock` CD; kaskaad: `SalesInvoiceLine` D, `Attachment` D; nullimine: `SalesInvoice` U |
| `SalesInvoiceDialog` | loeb arve ja sama ostja arved (kreeditarve algarve) | `GET /api/sales-invoices/:id`, `GET /api/sales-invoices` | `SalesInvoice` R, `SalesInvoiceLine` R, `RelatedParty` R, `Warehouse` R, `Article` R, `GrainLoad` R, `StockDocument` R, `StockDocumentLine` R |
| `SalesInvoiceDialog` | eeltäidab arve PDF-ist | `POST /api/sales-invoices/parse-pdf` | `RelatedParty` R, `GrainLoad` R, `HarvestLotWeighing` R, `HarvestLot` R, `StockDocument` R, `StockDocumentLine` R, `SalesInvoiceLine` R, `SalesInvoice` R |
| `SalesInvoiceDialog` | salvestab arve; kaup kantakse laost maha või võetakse tagasi | `POST /api/sales-invoices`, `PUT /api/sales-invoices/:id` | `SalesInvoice` RCU, `SalesInvoiceLine` RCD, `RelatedParty` R, `Warehouse` RCU, `Article` RU, `GrainLoad` R, `StockDocument` RCUD, `StockDocumentLine` RCUD, `ArticleCategory` R, `WorkEntry` R, `WorkEntryLine` RU, `HarvestLot` R, `HarvestLotWeighing` R, `HarvestLotCost` RU, `FieldWork` R, `FieldSeason` R, `Field` R, `ArticleStock` CD; kaskaad: `Attachment` D |
| `SalesInvoiceDialog` | arve manused | `/api/attachments` | `Attachment` RCUD, `SalesInvoice` R |
| `MapView` | lao asukoha hüpikus „Ava laoseis“ avab laoarvestuse selle lao filtriga | — (käivituse andmed, `GET /api/poi`) | `PointOfInterest` R, `Warehouse` R |

## Tehnika (masinapark)

Tehnika vaade (`VehicleTracker`) haldab masinaid, haakeriistu, telemeetriaseadmeid, nende seoseid ja sõitude registrit. Haakimise ja seadmete seoste registrid on seoste ainus tõeallikas. Seadmed, seadmete seosed ja sõidud nõuavad litsentsi moodulit `TELEMETRY`. Masinate, haakeriistade ja seadmete salvestamine käib App-taseme käsitlejate kaudu.

```mermaid
flowchart LR
  V["Tehnika"] --> VT["VehicleTracker, ResourceCostFields"]
  VT --> DAR["DeviceAssignmentRegister"]
  VT --> TR["TripRegister, TripDialog, TripGapReviewDialog"]
  VT --> A1["/api/fleet, vehicles, implements, devices"]
  VT --> A2["/api/fleet/implement-assignments"]
  DAR --> A3["/api/fleet/device-assignments"]
  TR --> A4["/api/fleet/trips"]
  A1 --> T1["Vehicle, Implement, TelemetryDevice, DeviceOwnership"]
  A2 --> T2["ImplementAssignment"]
  A3 --> T3["DeviceAssignment"]
  A4 --> T4["VehicleTrip, VehicleTripField, VehicleTripGap, TripImportState"]
  IMP["Taustaimport"] --> T4
  A1 --> TS["tsdb measurements"]
  IMP --> TS
```

| Komponent | Tegevus (kasutaja vaates) | API | Tabelid (R/C/U/D) |
|---|---|---|---|
| `VehicleTracker` | näitab masinaid, haakeriistu ja seadmeid koos seoste ja viimase asukohaga | `GET /api/fleet` | `Vehicle` R, `Implement` R, `Attachment` R, `TelemetryDevice` R, `DeviceAssignment` R, `ImplementAssignment` R, `DeviceOwnership` R |
| `VehicleTracker` | lisab või muudab masina | `POST /api/fleet/vehicles` | `Vehicle` RCU, `Article` R, `ArticleCategory` R |
| `VehicleTracker` | kustutab masina (looja või admin) | `DELETE /api/fleet/vehicles/:id` | `Vehicle` RD; kaskaad: `ImplementAssignment` D, `Attachment` D; nullimine: `DeviceAssignment` U, `WorkEntry` U, `WorkEntryLine` U |
| `VehicleTracker` | lisab või muudab haakeriista | `POST /api/fleet/implements` | `Implement` RCU, `Article` R, `ArticleCategory` R |
| `VehicleTracker` | kustutab haakeriista (looja või admin) | `DELETE /api/fleet/implements/:id` | `Implement` RD; kaskaad: `ImplementAssignment` D, `Attachment` D; nullimine: `DeviceAssignment` U, `WorkEntry` U, `WorkEntryLine` U |
| `VehicleTracker` | masina ja haakeriista pildid ja dokumendid | `/api/attachments` | `Attachment` RCUD, `Vehicle` R, `Implement` R |
| `ResourceCostFields` | tööaja teenuse, tunnihinna ja kütuse valik; artiklid laeb `VehicleTracker`, salvestab masina või haakeriista vorm | `GET /api/articles` | `Article` RCU, `ArticleCategory` RC, `PriaPlantProtectionProduct` R, `PriaFertilizer` R, `CropVariety` R, `PriaVariety` R, `WorkEntryLine` R, `ArticleStock` R, `FieldWorkLine` R, `FieldWork` R, `FieldSeason` R, `WorkEntry` R |
| `VehicleTracker` | lisab või muudab telemeetriaseadme | `POST /api/fleet/devices` | `TelemetryDevice` RCU, `DeviceOwnership` CU, `TripImportState` U |
| `VehicleTracker` | kustutab seadme koos selle sõitudega (looja või admin) | `DELETE /api/fleet/devices/:id` | `TelemetryDevice` RD, `DeviceOwnership` U; kaskaad: `DeviceAssignment` D, `VehicleTrip` D, `VehicleTripField` D, `VehicleTripGap` D, `TripImportState` D; nullimine: `WorkEntry` U |
| `VehicleTracker` | haagib, vahetab või haagib lahti haakeriista | `POST /api/fleet/implements/assign` | `ImplementAssignment` RCU |
| `VehicleTracker` | haakimise register | `GET`/`POST /api/fleet/implement-assignments`, `PUT`/`DELETE /api/fleet/implement-assignments/:id` | `ImplementAssignment` RCUD, `Vehicle` R, `Implement` R |
| `VehicleTracker` | paigaldab või eemaldab seadme | `POST /api/fleet/devices/assign` | `TelemetryDevice` R, `DeviceAssignment` RCU, `DeviceOwnership` R, `Vehicle` U |
| `DeviceAssignmentRegister` | seadmete seoste register | `GET`/`POST /api/fleet/device-assignments`, `PUT`/`DELETE /api/fleet/device-assignments/:id` | `DeviceAssignment` RCUD, `TelemetryDevice` R, `Vehicle` R, `Implement` R |
| `TripRegister` | sõitude register põldude, kannete ja vahede hoiatustega; impordi olek | `GET /api/fleet/trips`, `GET /api/fleet/trips/import-status` | `VehicleTrip` R, `VehicleTripField` R, `VehicleTripGap` R, `TelemetryDevice` R, `DeviceAssignment` R, `ImplementAssignment` R, `Vehicle` R, `Implement` R, `FieldSeason` R, `Field` R, `WorkEntry` R, `FieldWork` R, `WorkType` R, `TripImportState` R |
| `TripRegister` | avab kontrollitud hoiatuse uuesti | `PATCH /api/fleet/trips/gaps/:id` | `VehicleTripGap` RU |
| `TripGapReviewDialog` | märgib sõitude vahe kontrollituks koos selgitusega | `PATCH /api/fleet/trips/gaps/:id` | `VehicleTripGap` RU |
| `TripDialog` | sõidu rada ja põllulõigud | `GET /api/fleet/trips/:id/track` | `VehicleTrip` R, `TelemetryDevice` R, `DeviceOwnership` R, `VehicleTripField` R, `FieldSeason` R |
| `TripDialog` | muudab märkust, haakeriista või töölaiust | `PATCH /api/fleet/trips/:id` | `VehicleTrip` RU, `VehicleTripField` RCUD, `VehicleTripGap` R, `TelemetryDevice` R, `DeviceAssignment` R, `ImplementAssignment` R, `Vehicle` R, `Implement` R, `FieldSeason` R, `Field` R, `WorkEntry` R, `FieldWork` R, `WorkType` R, `PointOfInterest` R, `DeviceOwnership` R |
| `TripDialog` | admin kustutab (peidab) või taastab sõidu | `DELETE /api/fleet/trips/:id`, `POST /api/fleet/trips/:id/restore` | `VehicleTrip` RU, `VehicleTripField` R, `VehicleTripGap` RCUD, `TelemetryDevice` R, `DeviceAssignment` R, `ImplementAssignment` R, `Vehicle` R, `Implement` R, `FieldSeason` R, `Field` R, `WorkEntry` R, `FieldWork` R, `WorkType` R, `DeviceOwnership` R |
| `TripRouteView` | näitab sõidu alguse, lõpu ja peatuste kohad; API päringuid ei tee | — | — |

**Taustaimport** (`tripImport.ts`, serveris iga 15 min; käsitsi `npm run tenant -- trips:import`) käib läbi TELEMETRY mooduliga ettevõtete mobiilivõrgu seadmed ja teeb telemeetria punktidest (`measurements`, ainult seadme omandiperioodis) sõidud.

- Loeb: `TelemetryDevice` R, `DeviceOwnership` R, `DeviceAssignment` R, `ImplementAssignment` R, `Vehicle` R, `Implement` R, `FieldSeason` R, `Field` R, `PointOfInterest` R.
- Kirjutab: `VehicleTrip` RCUD, `VehicleTripField` CD, `VehicleTripGap` RCUD, `TripImportState` RCU, `WorkEntry` RU. Liitunud sõidu kanne tõstetakse uuele sõidule.
- Lõplikud sõidud arvutatakse uuesti, kui põllud, huvipunktid või seosed muutuvad. Admini kustutatud sõitu import ei taasta.
- Vahed (`tripGapStore.ts`): toitekadu, seadme vaikimine, kütuse kadu, asukoha hüpe ja mootoritundide kasv kahe sõidu vahel. Kontrollitud vahet ümberarvutus ei kustuta.

## Taristu

Taristu vaade (`PoiManagerModal`) haldab muid asukohti (kuivatid, laod, tanklad jm). Asukoha valimiseks lülitub rakendus ajutiselt kaardile. Salvestamine käib App-taseme käsitlejate kaudu. Asukoha muutmise järel arvutab sõitude taustaimport puudutatud sõitude kohad uuesti.

```mermaid
flowchart LR
  V["Taristu"] --> PMM["PoiManagerModal"]
  PMM --> MAP["Kaart: asukoha valik"]
  PMM --> A1["GET, POST, DELETE /api/poi"]
  A1 --> T1["PointOfInterest"]
  A1 --> T2["Warehouse"]
```

| Komponent | Tegevus (kasutaja vaates) | API | Tabelid (R/C/U/D) |
|---|---|---|---|
| `PoiManagerModal` | näitab asukohti koos seotud laoga; JSON eksport | — (käivituse andmed, `GET /api/poi`) | `PointOfInterest` R, `Warehouse` R |
| `PoiManagerModal` | lisab või muudab asukoha (nimi, liik, koordinaadid, raadius, kontakt) | `POST /api/poi` | `PointOfInterest` RCU |
| `PoiManagerModal` | kustutab asukoha (looja või admin); seotud ladu jääb ilma asukohata | `DELETE /api/poi/:id` | `PointOfInterest` RD; nullimine: `Warehouse` U |

## Ilm

Ilmavaade võrdleb aastaid, kuid ja kuhjuvaid näitajaid ERA5-Land andmete põhjal; põllu aknas on sama põllu hooaja ilm. Moodul WEATHER. Andmed laaditakse öösel taustal (kell 3–6) ettevõtte enda CDS võtmega; vaade ise loeb ainult andmebaasist ja seob vajadusel põllud ilmapunktidega.

```mermaid
flowchart LR
    V["WeatherView"] --> C["WeatherCharts, WeatherPointMap"]
    S["WeatherSeasonSection (põllu aknas)"] --> A
    C --> A["/api/weather/*"]
    M["WeatherCredentialModal"] --> K["/api/weather/credential"]
    A --> T["WeatherPoint, WeatherDaily, FieldSeason"]
    K --> U["TenantWeatherCredential"]
    W["öölaadija"] --> T
    W --> U
```

| Komponent | Tegevus (kasutaja vaates) | API | Tabelid (R/C/U/D) |
|---|---|---|---|
| `WeatherView` | Ilmapunktide loend ja viimase laadimise seis; sidumata põllud seotakse punktiga | `GET /api/weather/points` | `FieldSeason` RU, `Field` R, `WeatherPoint` RC |
| `WeatherView` → `WeatherPointMap` | Põldude ja ilmapunktide kaart (kaardikomponent ise API-t ei kutsu) | `GET /api/weather/map` | `FieldSeason` R, `Field` R |
| `WeatherView` → `WeatherCharts` | Aastate võrdlus, kuude jaotus ja kuhjuvad näitajad (kasvuperiood, talv või aasta; GDD baas) | `GET /api/weather/years`, `/months`, `/cumulative` | `FieldSeason` RU, `WeatherPoint` RC, `WeatherDaily` R |
| `WeatherSeasonSection` | Põllu hooaja ilmakokkuvõte külvist koristuseni (kultuuri GDD baas; külvikuupäeva puudumisel külvikandest) | `GET /api/weather/season/:id` | `FieldSeason` R, `Crop` R, `WeatherPoint` R, `WorkEntry` R, `FieldWork` R, `WeatherDaily` R |
| `WeatherSeasonSection` | Sama põllu eelmise viie hooaja võrdlus | `GET /api/weather/season/:id/history` | `FieldSeason` R, `Crop` R, `WorkEntry` R, `FieldWork` R, `WeatherDaily` R |
| `FieldsTableView` | Põldude tabeli GDD ja sademete veerud | `GET /api/weather/seasons` | `FieldSeason` R, `FieldWork` R, `WorkEntry` R, `Crop` R, `WeatherPoint` R, `WeatherDaily` R |
| `WeatherCredentialModal` | Admin vaatab CDS võtme seisu | `GET /api/weather/credential` | `TenantWeatherCredential` R |
| `WeatherCredentialModal` | Admin salvestab või eemaldab CDS võtme (salvestamisel kontrollitakse võtit; tugivaates keelatud) | `PUT`, `DELETE /api/weather/credential` | `TenantWeatherCredential` RCUD |
| Taustaprotsess (öölaadija) | Seob põllud punktidega, laadib päevaandmed ja märgib võtme kasutuse; ERA5T viimased 90 päeva kirjutatakse esmaspäeviti üle | — | `TenantLicense` R, `Tenant` R, `FieldSeason` RU, `WeatherPoint` RCU, `WeatherDaily` CD, `TenantWeatherCredential` RU |

- **Ruuduga sidumine:** hooaeg seotakse oma keskpunktile lähima andmetega ERA5-Landi ruuduga öises töös ja ilmavaate avamisel. Põllu salvestus ega import sidumist ei muuda.
- **Laadimine** (`src/server/weather/loader.ts`): öösel kell 3–6 Tallinna aja järgi, ainult kehtiva `WEATHER` litsentsiga ettevõtete ruudud. Esmalaadimine alates 01.01.2015 aasta kaupa, edasi ainult puuduvad päevad; viimased 90 päeva on esialgsed (ERA5T) ja kirjutatakse hiljem lõplike väärtustega üle.
- **Võtme valik** (`src/server/weather/credentials.ts`): ilmaandmed on ettevõtteülesed, ruudu laeb mistahes ettevõtte Copernicuse võti, kellel on kehtiv `WEATHER` litsents ja selle ruuduga seotud hooaegu.

## Isikud

Seotud isikute register (maaomanikud, rentnikud, töötajad, tarnijad, ostjad). Isikud laetakse rakenduse käivitusel; aken avaneb täisvaatena või dialoogina.

```mermaid
flowchart LR
    V["RelatedPartiesModal"] --> H["App: handleSaveParty, handleDeleteParty"]
    H --> A["/api/parties"]
    V --> M["/api/articles"]
    A --> T["RelatedParty, FieldCadastralParcel"]
    M --> U["Article"]
```

| Komponent | Tegevus (kasutaja vaates) | API | Tabelid (R/C/U/D) |
|---|---|---|---|
| App → `RelatedPartiesModal` | Isikute nimekiri koos kasutusloendusega (operaator, omanik, teostaja, tarnija, ostja); tunnihind ainult finantsõigusega. Seotud maatükid ja ha arvutatakse brauseris põldude andmetest omaniku nime järgi | `GET /api/parties` | `RelatedParty` R, `FieldCadastralParcel` R, `Field` R, `FieldSeason` R, `WorkEntry` R, `FieldWork` R, `StockDocument` R, `SalesInvoice` R |
| `RelatedPartiesModal` | Töötaja teenusartikli valik | `GET /api/articles` | `Article` RCU, `ArticleCategory` RC, `ArticleStock` R, `WorkEntryLine` R, `PriaPlantProtectionProduct` R, `PriaFertilizer` R, `CropVariety` R, `PriaVariety` R |
| `RelatedPartiesModal` | Isiku lisamine ja muutmine; nime muutmisel uueneb omaniku nimi lukustamata hooaegade katastriseostel ja omandivorm arvutatakse uuesti | `POST /api/parties` | `RelatedParty` RCU, `Article` R, `ArticleCategory` R, `FieldCadastralParcel` RU, `FieldSeason` R, `Season` R, `Field` R |
| `RelatedPartiesModal` | Isiku kustutamine (looja või admin). Kasutuses isikut ei kustutata: vaade näitab seoseid, server keeldub | `DELETE /api/parties/:id` | `RelatedParty` RD, `Field` R, `FieldSeason` R, `FieldCadastralParcel` R, `FieldWork` R, `WorkEntry` R, `StockDocument` R, `SalesInvoice` R |

## Manused

Pildid ja PDF-id seitsme omaniku küljes: mullaproov, põllutöö kanne, masin, haakeriist, artikkel, laokanne, müügiarve. Fail on serveri kettal, kirje tabelis `Attachment`. Laokande ja müügiarve manuseid näeb ainult finantsjuht või admin. Kustutada saab looja või admin; kirjeldust saab muuta iga kasutaja, kellel on omanikule ligipääs. Omaniku kustutamisel kustutab andmebaas manuse kirje kaskaadina. Öine korrastus kustutab kettalt kirjeta failid 7 päeva pärast (loeb kõigi ettevõtete `Attachment` kirjeid).

```mermaid
flowchart LR
  V["Omaniku aken"] --> AP["OwnerAttachments, AttachmentsPanel"]
  H["Päis: kiirfoto"] --> QP["QuickPhotoButton, QuickPhotoDialog"]
  K["Kaardi pildipank"] --> MPV["MapPhotoViewer"]
  AF["Artikli aken"] --> LA["LinkedAttachments"]
  AP --> A1["GET, POST /api/attachments"]
  AP --> A2["PATCH, DELETE /api/attachments/id"]
  QP --> A1
  QP --> A3["POST /api/field-works/quick-monitoring"]
  MPV --> A1
  MPV --> A2
  LA --> A4["GET /api/attachments/article-documents"]
  LA --> A2
  A1 -->|RC| T1["Attachment"]
  A2 -->|RUD| T1
  A3 -->|C| T2["FieldWork, WorkEntry"]
  A4 -->|R| T3["Attachment, StockDocument"]
  C["Öine korrastus"] -->|R| T1
```

| Komponent | Tegevus (kasutaja vaates) | API | Tabelid (R/C/U/D) |
|---|---|---|---|
| `OwnerAttachments` / `AttachmentsPanel` / `AttachmentViewer` | omaniku piltide ja PDF-ide loetelu, lisamine, vaatamine, allalaadimine | `GET /api/attachments`, `POST /api/attachments`, `GET /api/attachments/:id/file`, `.../thumb` | `Attachment` RC, `User` R, `SoilSample` R, `WorkEntry` R, `Vehicle` R, `Implement` R, `Article` R, `StockDocument` R, `SalesInvoice` R (omaniku kontroll) |
| `AttachmentViewer` | muudab kirjeldust või kustutab manuse | `PATCH /api/attachments/:id`, `DELETE /api/attachments/:id` | `Attachment` RUD, `User` R |
| `AttachmentCount` | manuste arv mullaproovi, masina, haakeriista ja kande juures | — (arv tuleb omaniku loendiga) | `Attachment` R |
| `LinkedAttachments` (finants) | artikli aknas nende laokannete manused, mille ridadel artikkel on | `GET /api/attachments/article-documents`, `DELETE /api/attachments/:id` | `Attachment` RD, `StockDocument` R, `StockDocumentLine` R, `RelatedParty` R, `User` R |
| `MapPhotoViewer` | kaardilt avatud pildi vaatamine, muutmine, kustutamine | `GET /api/attachments`, `PATCH /api/attachments/:id`, `DELETE /api/attachments/:id` | `Attachment` RUD, `User` R |
| `QuickPhotoButton` / `QuickPhotoDialog` | kiirfoto masinale või haakeriistale (lähimad eespool) | `GET /api/fleet?telemetry=0`, `POST /api/attachments` | `Vehicle` R, `Implement` R, `TelemetryDevice` R, `DeviceAssignment` R, `ImplementAssignment` R, `Attachment` RC |
| `QuickPhotoDialog` (seire) | kiirfoto põllule: loob vajadusel tänase seiretöö ja kande ning lisab pildi kandele | `POST /api/field-works/quick-monitoring`, `POST /api/attachments` | `WorkType` R, `FieldSeason` R, `FieldWork` RCU, `WorkEntry` RC, `Warehouse` RCU, `Attachment` C |

## Konto: sisselogimine, kasutajad ja kasutajatugi

Sisselogimine, parooli seadmine kutse- või taastelingiga, ettevõtte kasutajate haldus (admin) ja teenusepakkuja ajutine tugiligipääs. Tugivaade on alati ainult lugemiseks.

```mermaid
flowchart LR
    G["AuthGate"] --> L["LoginPage, SetPasswordPage, ChangePasswordModal"]
    L --> A["/api/auth/*"]
    M["UserMenu"] --> L
    M --> U["UsersAdminModal → SupportAccessPanel"]
    U --> B["/api/admin/users, /api/support-grants"]
    A --> T["User, Session, PasswordToken"]
    B --> T
    B --> S["SupportGrant, SupportAccessLog"]
    LB["LicenseBanner"] --> A
```

| Komponent | Tegevus (kasutaja vaates) | API | Tabelid (R/C/U/D) |
|---|---|---|---|
| `AuthGate` | Kasutaja, litsentsi ja tugivaate seis käivitusel | `GET /api/auth/me` | `Session` RU, `User` RU, `Tenant` R, `TenantLicense` R, `PlatformSetting` R, `SupportSession` R, `SupportGrant` R, `PlatformUser` R |
| `LoginPage` | Sisselogimine (katsete piirang); aegunud sessioonid kustutatakse | `POST /api/auth/login` | `User` RU, `Tenant` R, `Session` CD |
| `LoginPage` | Unustatud parooli link e-kirjaga | `POST /api/auth/forgot` | `User` R, `Tenant` R, `PasswordToken` CD |
| `SetPasswordPage` | Lingi kontroll ja uue parooli seadmine | `POST /api/auth/token`, `POST /api/auth/set-password` | `PasswordToken` RUD, `User` RU, `Tenant` R, `Session` D |
| `AuthGate` | Teenusepakkuja tugiligipääsu avamine ühekordse lingiga | `POST /api/auth/support-login` | `SupportSession` RUD, `SupportGrant` R, `Tenant` R, `PlatformUser` R, `SupportAccessLog` C, `Session` R |
| `UserMenu` | Väljalogimine | `POST /api/auth/logout` | `Session` D, `SupportSession` D |
| `UserMenu` → `ChangePasswordModal` | Parooli vahetamine (ka sunnitud vahetus AuthGate kaudu); teised sessioonid lõpetatakse | `POST /api/auth/password` | `User` RU, `Session` D, `PasswordToken` D |
| `LicenseBanner` | Litsentsi hoiatusriba (andmed kasutaja seisust, oma päringut pole) | — | — |
| `UsersAdminModal` | Kasutajate nimekiri (admin) | `GET /api/admin/users` | `User` R, `Session` R |
| `UsersAdminModal` | Uue kasutaja lisamine; paroolita kasutajale saadetakse kutse | `POST /api/admin/users` | `User` RC, `PasswordToken` CD |
| `UsersAdminModal` | Rolli, nime, e-posti või aktiivsuse muutmine | `PATCH /api/admin/users/:id` | `User` RU, `Session` RD, `PasswordToken` D |
| `UsersAdminModal` | Kasutaja kustutamine (viimast admini ei saa) | `DELETE /api/admin/users/:id` | `User` RD; kaskaad: `Session` D, `ApiKey` D, `SupportGrant` D, `PasswordToken` D, `SupportAccessLog` D; nullimine: `FieldWork` U, `WorkEntry` U, `Attachment` U |
| `UsersAdminModal` | Parooli lähtestamine või parooli lingi saatmine | `POST /api/admin/users/:id/password`, `/send-link` | `User` RU, `Session` D, `PasswordToken` CD |
| `SupportAccessPanel` | Tugiligipääsu lubade ja logi vaatamine (admin) | `GET /api/support-grants`, `GET /api/support-access-log` | `SupportGrant` R, `User` R, `SupportAccessLog` R |
| `SupportAccessPanel` | Tugiligipääsu lubamine | `POST /api/support-grants` | `SupportGrant` RC, `User` R |
| `SupportAccessPanel` | Tugiligipääsu tühistamine (avatud tugisessioon lõpeb) | `POST /api/support-grants/:id/revoke` | `SupportGrant` RU, `SupportSession` D |

## Juhend ja väljalasketeated

Kasutusjuhendi peatükid ja ?-ikoonide tekstid (kirjutatakse admin-lehel) ning rakenduse uuenduste teated.

```mermaid
flowchart LR
    G["GuideView"] --> H["helpStore"]
    Q["HelpHint (PageHeader, kaardikihid, põldude aknad)"] --> H
    H --> A["/api/help"]
    R["ReleaseNotesModal"] --> P["App"]
    P --> B["/api/release-notes"]
    A --> T["HelpArticle"]
    B --> U["ReleaseNote, User"]
    M["e-kirja saatja"] --> D["ReleaseNoteDelivery"]
```

| Komponent | Tegevus (kasutaja vaates) | API | Tabelid (R/C/U/D) |
|---|---|---|---|
| `GuideView` | Juhendi peatükid (moodulita peatükke ei näidata); tekst laaditakse iga avamisega uuesti | `GET /api/help` | `HelpArticle` R |
| `HelpHint` | ?-ikooni tekst (ühine vahemälu, laaditakse esimese ikooni kuvamisel) | `GET /api/help` | `HelpArticle` R |
| App → `ReleaseNotesModal` | Avaldatud teated ja lugemata märge (ka käivitusel) | `GET /api/release-notes` | `ReleaseNote` R, `User` R |
| App → `ReleaseNotesModal` | Teadete märkimine loetuks (mitte tugivaates) | `POST /api/release-notes/seen` | `User` U |
| `ReleaseNotesModal` | E-kirja teavituse sisse- ja väljalülitamine | `PATCH /api/release-notes/preferences` | `User` U |
| E-kirja link (avalik) | Teadete e-kirjadest loobumine | `GET`, `POST /api/release-notes/unsubscribe` | `ReleaseNoteDelivery` R, `User` U |
| Taustaprotsess | Järjekorras olevate teatekirjade saatmine | — | `ReleaseNoteDelivery` RU, `ReleaseNote` R |

## AI ühendus

Kasutaja loob isikliku võtme ja ühendab oma AI-abilise. Tööriistad tegutsevad kasutaja õigustes; kirjutavad tööriistad puuduvad ainult lugemise litsentsiga. Laoseisu muutvad tööriistad arvutavad FIFO seisu samas tehingus uuesti. Komponendi veerus on tööriista nimi.

```mermaid
flowchart LR
    M["AiConnectionModal"] --> K["/api/api-keys"]
    K --> T["ApiKey"]
    AI["AI-abiline"] --> P["POST /mcp/võti"]
    P --> T
    P --> R["registrid: põllud, tööd, ladu, partiid, arved, masinad"]
    AI --> U["/upload/token"]
    U --> X["Attachment"]
```

| Komponent | Tegevus (kasutaja vaates) | API | Tabelid (R/C/U/D) |
|---|---|---|---|
| `AiConnectionModal` | Võtmete nimekiri (tugivaates keelatud) | `GET /api/api-keys` | `ApiKey` R |
| `AiConnectionModal` | Uue võtme loomine (kuni 5) | `POST /api/api-keys` | `ApiKey` RC |
| `AiConnectionModal` | Võtme tühistamine | `DELETE /api/api-keys/:id` | `ApiKey` U |
| MCP käsitleja | Iga päringu tuvastus, litsents ja juhise tekst; viimase kasutuse aeg | `POST /mcp/<võti>` | `ApiKey` RU, `User` R, `Tenant` R, `TenantLicense` R, `PlatformSetting` R |
| whoami | Ühenduse kasutaja, õigused ja moodulid | `POST /mcp/<võti>` | — |
| `list_seasons` | Hooajad | `POST /mcp/<võti>` | `Season` R |
| `get_daily_summary` | Päeva kokkuvõte: hoiatused, ilm ja pritsimisaknad (Met Norway), tööd, eilne | `POST /mcp/<võti>` | `FieldSeason` R, `Crop` R, `FieldSeasonRestriction` R, `FieldWork` R, `WorkType` R, `FieldWorkLine` R, `WorkEntry` R, `WorkEntryLine` R, `Article` R, `PriaPlantProtectionProduct` R, `PriaPlantProtectionUse` R, `PriaRegistrySync` R, `Tenant` R, `TenantLicense` R, `PlatformSetting` R, `ArticleStock` R, `Warehouse` R, `PriaActivitySync` R, `PriaYearState` R, `PriaField` R, `PriaClassifier` RC, `PriaFertilizer` R, `PriaVariety` R, `CropVariety` R, `RelatedParty` R, `SprayWeatherRule` R, `WeatherForecastCell` RCU, `VehicleTrip` R, `VehicleTripField` R, `VehicleTripGap` R, `DeviceAssignment` R, `ImplementAssignment` R, `Vehicle` R, `Implement` R, `Field` R |
| `get_pria_overview` | PRIA põlluraamatu seis aasta kohta | `POST /mcp/<võti>` | `Tenant` R, `WorkEntry` R, `WorkEntryLine` R, `FieldWork` R, `WorkType` R, `FieldSeason` R, `Field` R, `RelatedParty` R, `Article` R, `CropVariety` R, `PriaVariety` R, `PriaPlantProtectionProduct` R, `PriaFertilizer` R, `PriaField` R, `PriaActivitySync` R, `PriaClassifier` RC, `PriaYearState` R |
| `list_fields` | Hooaja põllud | `POST /mcp/<võti>` | `FieldSeason` R, `Field` R, `RelatedParty` R, `WorkEntry` R, `FieldWork` R |
| `get_field` | Põllu täisvaade (piirangud, maaüksused, tööd, kanded, mullaproovid) | `POST /mcp/<võti>` | `FieldSeason` R, `Field` R, `RelatedParty` R, `FieldSeasonRestriction` R, `FieldCadastralParcel` R, `CadastralParcel` R, `FieldWork` R, `WorkType` R, `FieldWorkLine` R, `WorkEntry` R, `Vehicle` R, `Implement` R, `HarvestLot` R, `Warehouse` R, `WorkEntryLine` R, `Article` R, `Attachment` R, `SoilSample` R, `PriaClassifier` RC |
| `update_field_target_yields` | Saagi sihi muutmine (kehtiv litsents) | `POST /mcp/<võti>` | `Season` R, `FieldSeason` RU, `Field` R |
| `get_crop_rotation` | Külvikord aastate kaupa | `POST /mcp/<võti>` | `Field` R, `FieldSeason` R |
| `summarize_field_results` | Põldude kulud, tulu ja tulem (finantsõigus) | `POST /mcp/<võti>` | `Crop` R, `FieldSeason` R, `Field` R, `FieldWork` R, `WorkEntry` R, `WorkEntryLine` R, `HarvestLot` R, `HarvestLotCost` R |
| `get_user_guide` | Kasutusjuhendi tekst ja otsing | `POST /mcp/<võti>` | `HelpArticle` R |
| `list_field_works` | Plaanitud tööd | `POST /mcp/<võti>` | `FieldWork` R, `FieldSeason` R, `Field` R, `WorkType` R, `RelatedParty` R, `User` R, `FieldWorkLine` R, `WorkEntry` R, `PriaClassifier` RC |
| `create_field_work` | Põllutöö plaani loomine; taimekaitsetööl registrikontroll | `POST /mcp/<võti>` | `FieldSeason` R, `Crop` R, `FieldSeasonRestriction` R, `FieldWork` RC, `WorkType` R, `FieldWorkLine` RC, `WorkEntry` R, `WorkEntryLine` R, `Article` R, `PriaPlantProtectionProduct` R, `PriaPlantProtectionUse` R, `PriaRegistrySync` R, `Season` R, `Field` R, `RelatedParty` R, `ArticleCategory` R, `PriaClassifier` RC |
| `update_field_work` | Plaani muutmine, lõpetamine või avamine | `POST /mcp/<võti>` | `FieldSeason` RU, `Crop` R, `FieldSeasonRestriction` R, `FieldWork` RU, `WorkType` R, `FieldWorkLine` RCD, `WorkEntry` R, `WorkEntryLine` R, `Article` R, `PriaPlantProtectionProduct` R, `PriaPlantProtectionUse` R, `PriaRegistrySync` R, `Season` R, `Field` R, `RelatedParty` R, `ArticleCategory` R, `User` R, `PriaClassifier` RC |
| `delete_field_work` | Kandeta ja lõpetamata töö kustutamine (looja või admin) | `POST /mcp/<võti>` | `FieldWork` RD, `FieldSeason` R, `Field` R, `Season` R, `WorkType` R, `WorkEntry` R, `RelatedParty` R, `User` R, `FieldWorkLine` R, `PriaClassifier` RC; kaskaad: `FieldWorkLine` D |
| `create_work_entry` | Kande lisamine: materjalid, kütus, tööaeg, saak; uuendab laoseisu, töö olekut ja saagipartiid | `POST /mcp/<võti>` | `FieldSeason` RU, `Crop` R, `FieldSeasonRestriction` R, `FieldWork` RU, `WorkType` R, `FieldWorkLine` R, `WorkEntry` RCU, `WorkEntryLine` RCU, `Article` RCU, `PriaPlantProtectionProduct` R, `PriaPlantProtectionUse` R, `PriaRegistrySync` R, `ArticleCategory` RC, `StockDocumentLine` RU, `StockDocument` R, `Field` R, `HarvestLot` RCU, `HarvestLotWeighing` R, `HarvestLotCost` RU, `ArticleStock` CD, `Warehouse` RCU, `HarvestLotWeighingField` R, `HarvestLotField` RD, `Season` RC, `RelatedParty` R, `Vehicle` R, `Implement` R, `PriaClassifier` RC |
| `list_work_entries` | Põlluraamatu kanded koos PRIA oleku ja taimekaitsekontrolliga | `POST /mcp/<võti>` | `FieldSeason` R, `Crop` R, `FieldSeasonRestriction` R, `FieldWork` R, `WorkType` R, `FieldWorkLine` R, `WorkEntry` R, `WorkEntryLine` R, `Article` R, `PriaPlantProtectionProduct` R, `PriaPlantProtectionUse` R, `PriaRegistrySync` R, `Tenant` R, `Field` R, `RelatedParty` R, `CropVariety` R, `PriaVariety` R, `PriaFertilizer` R, `PriaField` R, `PriaActivitySync` R, `PriaClassifier` RC, `Season` R, `Vehicle` R, `Implement` R, `HarvestLot` R, `Warehouse` R, `User` R, `Attachment` R |
| `summarize_article_usage` | Materjalikulu põllu või kultuuri kaupa | `POST /mcp/<võti>` | `WorkEntry` R, `WorkEntryLine` R, `FieldWork` R, `FieldSeason` R, `Field` R, `Vehicle` R, `WorkType` R |
| `list_stock_levels` | Laoseis | `POST /mcp/<võti>` | `ArticleStock` R, `Article` R, `ArticleCategory` R, `Warehouse` R |
| `list_stock_movements` | Laoliikumised (finantsõigus) | `POST /mcp/<võti>` | `Warehouse` R, `StockDocumentLine` R, `StockDocument` R, `Article` R, `RelatedParty` R, `WorkEntryLine` R, `WorkEntry` R, `FieldWork` R, `WorkType` R, `FieldSeason` R, `Field` R, `HarvestLotWeighing` R, `HarvestLot` R, `GrainLoad` R, `HarvestLotCost` R, `ArticleCategory` R |
| `list_warehouses` | Laod | `POST /mcp/<võti>` | `Warehouse` R, `PointOfInterest` R, `Field` R |
| `get_stock_document` | Ühe laokande detailid | `POST /mcp/<võti>` | `StockDocument` R, `Warehouse` R, `RelatedParty` R, `StockDocumentLine` R, `Article` R, `Attachment` R |
| `create_stock_receipt` | Sissetulek; uus tarnija lisatakse või saab tarnija rolli | `POST /mcp/<võti>` | `Article` RU, `ArticleCategory` R, `StockDocumentLine` RCUD, `StockDocument` RCU, `WorkEntryLine` RU, `WorkEntry` R, `FieldWork` R, `FieldSeason` R, `Field` R, `HarvestLot` R, `HarvestLotWeighing` R, `HarvestLotCost` RU, `ArticleStock` CD, `Warehouse` RCU, `RelatedParty` RCU, `Attachment` R |
| `create_stock_inventory`, `create_stock_write_off`, `create_stock_transfer` | Inventuur, mahakandmine ja ülekanne (finantsõigus) | `POST /mcp/<võti>` | `Article` RU, `ArticleCategory` R, `StockDocumentLine` RCUD, `StockDocument` RCU, `WorkEntryLine` RU, `WorkEntry` R, `FieldWork` R, `FieldSeason` R, `Field` R, `HarvestLot` R, `HarvestLotWeighing` R, `HarvestLotCost` RU, `ArticleStock` RCD, `Warehouse` RCU, `RelatedParty` R, `Attachment` R |
| `update_stock_document` | Laokande muutmine (müügiarvest loodud kannet ei saa) | `POST /mcp/<võti>` | `Article` RU, `ArticleCategory` R, `StockDocumentLine` RCUD, `StockDocument` RCU, `WorkEntryLine` RU, `WorkEntry` R, `FieldWork` R, `FieldSeason` R, `Field` R, `HarvestLot` R, `HarvestLotWeighing` R, `HarvestLotCost` RU, `ArticleStock` CD, `Warehouse` RCU, `SalesInvoice` R, `RelatedParty` RU, `Attachment` R |
| `delete_stock_document` | Laokande kustutamine | `POST /mcp/<võti>` | `Article` RU, `ArticleCategory` R, `StockDocumentLine` RU, `StockDocument` RD, `WorkEntryLine` RU, `WorkEntry` R, `FieldWork` R, `FieldSeason` R, `Field` R, `HarvestLot` R, `HarvestLotWeighing` R, `HarvestLotCost` RU, `ArticleStock` CD, `Warehouse` RCU, `SalesInvoice` R; kaskaad: `StockDocumentLine` D, `Attachment` D, `GrainLoad` D |
| `list_harvest_lots`, `get_harvest_lot` | Saagipartiid, kaalumised ja kulud (finantsõigus) | `POST /mcp/<võti>` | `HarvestLot` R, `HarvestLotWeighing` R, `HarvestLotWeighingField` R, `HarvestLotField` R, `Season` R, `Crop` R, `WorkEntry` R, `WorkEntryLine` R, `FieldWork` R, `FieldSeason` R, `Field` R, `Article` R, `ArticleCategory` R, `Warehouse` R, `GrainLoad` R, `HarvestLotCost` R |
| `create_harvest_lot`, `update_harvest_lot` | Partii loomine, muutmine, sulgemine ja avamine | `POST /mcp/<võti>` | `Article` RCU, `ArticleCategory` RC, `StockDocumentLine` RU, `StockDocument` R, `WorkEntryLine` RU, `WorkEntry` RU, `FieldWork` R, `FieldSeason` RU, `Field` R, `HarvestLot` RCU, `HarvestLotWeighing` R, `HarvestLotCost` RU, `ArticleStock` CD, `Warehouse` RCU, `HarvestLotWeighingField` R, `HarvestLotField` R, `Season` RC, `Crop` R |
| `set_harvest_lot_external_fields` | Importimata põldude punkrid ja pindala | `POST /mcp/<võti>` | `HarvestLot` RU, `HarvestLotWeighing` R, `HarvestLotWeighingField` R, `HarvestLotField` R, `Season` R, `Crop` R, `WorkEntry` R, `WorkEntryLine` R, `FieldWork` R, `FieldSeason` R, `Field` R |
| `delete_harvest_lot` | Kandeta partii kustutamine | `POST /mcp/<võti>` | `Article` RU, `ArticleCategory` R, `StockDocumentLine` RU, `StockDocument` R, `WorkEntryLine` RU, `WorkEntry` R, `FieldWork` R, `FieldSeason` R, `Field` R, `HarvestLot` RD, `HarvestLotWeighing` R, `HarvestLotCost` RU, `ArticleStock` CD, `Warehouse` RCU; kaskaad: `HarvestLotWeighing` D, `HarvestLotWeighingField` D, `HarvestLotField` D, `HarvestLotCost` D, `GrainLoad` D |
| `create_harvest_lot_weighing` | Kaalumise lisamine | `POST /mcp/<võti>` | `Article` RU, `ArticleCategory` R, `StockDocumentLine` RU, `StockDocument` R, `WorkEntryLine` RU, `WorkEntry` RU, `FieldWork` R, `FieldSeason` RU, `Field` R, `HarvestLot` R, `HarvestLotWeighing` RC, `HarvestLotCost` RU, `ArticleStock` CD, `Warehouse` RCU, `HarvestLotWeighingField` RC, `HarvestLotField` RD, `Season` R, `Crop` R |
| `set_harvest_lot_fields` | Koorma põldude või põllu kaalutuks märkimine | `POST /mcp/<võti>` | `HarvestLot` R, `HarvestLotWeighing` R, `HarvestLotWeighingField` RCD, `HarvestLotField` RCD, `Season` R, `Crop` R, `WorkEntry` RU, `WorkEntryLine` RU, `FieldWork` R, `FieldSeason` RU, `Field` R |
| `move_harvest_lot_weighing_to_store` | Kevili koorem salvest viiduks: kaalumine asendub laoülekandega | `POST /mcp/<võti>` | `Article` RU, `ArticleCategory` R, `StockDocumentLine` RCUD, `StockDocument` RCU, `WorkEntryLine` RU, `WorkEntry` RU, `FieldWork` R, `FieldSeason` RU, `Field` R, `HarvestLot` R, `HarvestLotWeighing` RD, `HarvestLotCost` RU, `ArticleStock` CD, `Warehouse` RCU, `HarvestLotWeighingField` R, `HarvestLotField` RD, `Season` R, `Crop` R, `GrainLoad` RU; kaskaad: `HarvestLotWeighingField` D |
| `delete_harvest_lot_weighing` | Kaalumise kustutamine | `POST /mcp/<võti>` | `Article` RU, `ArticleCategory` R, `StockDocumentLine` RU, `StockDocument` R, `WorkEntryLine` RU, `WorkEntry` RU, `FieldWork` R, `FieldSeason` RU, `Field` R, `HarvestLot` R, `HarvestLotWeighing` RD, `HarvestLotCost` RU, `ArticleStock` CD, `Warehouse` RCU, `HarvestLotWeighingField` R, `HarvestLotField` RD, `Season` R, `Crop` R; kaskaad: `HarvestLotWeighingField` D, `GrainLoad` D |
| `create_harvest_lot_cost`, `delete_harvest_lot_cost` | Kuivatuskulu lisamine ja kustutamine (kaup läheb laost, teenus hinnaga) | `POST /mcp/<võti>` | `Article` RCU, `ArticleCategory` RC, `StockDocumentLine` RU, `StockDocument` R, `WorkEntryLine` RU, `WorkEntry` R, `FieldWork` R, `FieldSeason` R, `Field` R, `HarvestLot` R, `HarvestLotWeighing` R, `HarvestLotCost` RCUD, `ArticleStock` CD, `Warehouse` RCU |
| `set_crop_harvest_grain` | Kultuuri partiivilja määramine ja lahtiste partiide liitmine | `POST /mcp/<võti>` | `Article` RU, `ArticleCategory` R, `StockDocumentLine` RU, `StockDocument` R, `WorkEntryLine` RU, `WorkEntry` RU, `FieldWork` R, `FieldSeason` RU, `Field` R, `HarvestLot` RUD, `HarvestLotWeighing` RU, `HarvestLotCost` RU, `ArticleStock` RCD, `Warehouse` RCU, `HarvestLotWeighingField` R, `HarvestLotField` RCUD, `Season` R, `Crop` RU |
| `list_sales_invoices`, `get_sales_invoice` | Müügiarved koos FIFO omahinnaga (finantsõigus) | `POST /mcp/<võti>` | `SalesInvoice` R, `SalesInvoiceLine` R, `RelatedParty` R, `Warehouse` R, `Article` R, `GrainLoad` R, `StockDocument` R, `StockDocumentLine` R |
| `save_sales_invoice` | Müügiarve loomine või asendamine; laokanded ehitatakse uuesti | `POST /mcp/<võti>` | `Article` RU, `ArticleCategory` R, `StockDocumentLine` RCUD, `StockDocument` RCUD, `WorkEntryLine` RU, `WorkEntry` R, `FieldWork` R, `FieldSeason` R, `Field` R, `HarvestLot` R, `HarvestLotWeighing` R, `HarvestLotCost` RU, `ArticleStock` CD, `Warehouse` RCU, `RelatedParty` R, `SalesInvoice` RCU, `SalesInvoiceLine` RCD, `GrainLoad` R; kaskaad: `Attachment` D, `GrainLoad` D |
| `create_sales_invoice_from_pdf` | Arve ettepanek PDF-manusest ja kinnitamisel salvestamine | `POST /mcp/<võti>` | `Article` RU, `ArticleCategory` R, `StockDocumentLine` RCUD, `StockDocument` RCU, `WorkEntryLine` RU, `WorkEntry` R, `FieldWork` R, `FieldSeason` R, `Field` R, `HarvestLot` R, `HarvestLotWeighing` R, `HarvestLotCost` RU, `ArticleStock` CD, `Warehouse` RCU, `Attachment` R, `RelatedParty` R, `GrainLoad` R, `SalesInvoice` RC, `SalesInvoiceLine` RC |
| `list_soil_samples` | Mullaproovid | `POST /mcp/<võti>` | `SoilSample` R, `Field` R, `Attachment` R |
| `list_related_parties` | Isikud | `POST /mcp/<võti>` | `RelatedParty` R, `Article` R |
| `list_points_of_interest` | Muud asukohad | `POST /mcp/<võti>` | `PointOfInterest` R, `Warehouse` R |
| `list_crops` | Kultuurid ja sordid | `POST /mcp/<võti>` | `Crop` R, `CropVariety` R |
| `list_articles` | Artiklid koos laoseisuga | `POST /mcp/<võti>` | `Article` R, `ArticleCategory` R, `Crop` R, `CropVariety` R, `Warehouse` R, `ArticleStock` R, `Attachment` R, `PriaClassifier` RC |
| `create_article` | Uue artikli lisamine | `POST /mcp/<võti>` | `ArticleCategory` R, `Warehouse` R, `Crop` R, `CropVariety` R, `PriaClassifier` RC, `Article` C |
| `list_work_types` | Tööliigid | `POST /mcp/<võti>` | `WorkType` R, `WorkTemplate` R, `WorkTemplateItem` R, `Crop` R |
| `list_vehicles` | Masinad ja haakeriistad | `POST /mcp/<võti>` | `Vehicle` R, `Implement` R, `ImplementAssignment` R, `Article` R, `Attachment` R |
| `get_vehicle_activity` | Masina kanded ja telemeetria töötunnid | `POST /mcp/<võti>` | `Vehicle` R, `WorkEntry` R, `Implement` R, `FieldWork` R, `WorkType` R, `FieldSeason` R, `Field` R, `DeviceAssignment` R, `TelemetryDevice` R, `PointOfInterest` R |
| `list_trips`, `list_trip_gaps` | Sõitude register ja jälgimata töö märgid (TELEMETRY) | `POST /mcp/<võti>` | `VehicleTrip` R, `VehicleTripField` R, `VehicleTripGap` R, `FieldSeason` R, `Field` R, `WorkEntry` R, `Vehicle` R, `Implement` R, `DeviceAssignment` R, `ImplementAssignment` R |
| `list_telemetry_devices` | Telemeetriaseadmed ja seosed | `POST /mcp/<võti>` | `TelemetryDevice` R, `DeviceAssignment` R, `Vehicle` R, `Implement` R |
| `list_satellite_images`, `get_field_ndvi` | Satelliidipildi päevad ja põllu NDVI (SATELLITE) | `POST /mcp/<võti>` | `FieldSeason` R, `Field` R |
| `weather_summary` | Ilmakokkuvõte (WEATHER) | `POST /mcp/<võti>` | `FieldSeason` RU, `WeatherPoint` RC, `Field` R, `WeatherDaily` R, `Crop` R, `WorkEntry` R, `FieldWork` R |
| `check_plant_protection` | Taimekaitsekande kontroll registri nõuete vastu | `POST /mcp/<võti>` | `FieldSeason` R, `Crop` R, `FieldSeasonRestriction` R, `FieldWork` R, `WorkType` R, `FieldWorkLine` R, `WorkEntry` R, `WorkEntryLine` R, `Article` R, `PriaPlantProtectionProduct` R, `PriaPlantProtectionUse` R, `PriaRegistrySync` R |
| `get_plant_protection_uses` | Taimekaitsevahendi kasutusalad | `POST /mcp/<võti>` | `PriaPlantProtectionProduct` R, `PriaPlantProtectionUse` R |
| `list_attachments`, `get_attachment` | Manused ja nende sisu (laokande ja arve omad finantsõigusega) | `POST /mcp/<võti>` | `Attachment` R, `Article` R, `Field` R, `SoilSample` R, `WorkEntry` R, `FieldWork` R, `FieldSeason` R, `Vehicle` R, `Implement` R, `StockDocument` R, `StockDocumentLine` R, `SalesInvoice` R |
| `create_attachment_upload_link` | Tunniajane faili lisamise link | `POST /mcp/<võti>` | `WorkEntry` R, `StockDocument` R, `SalesInvoice` R, `SoilSample` R, `Vehicle` R, `Implement` R, `Article` R |
| Üleslaadimisleht | Faili lisamine lingilt; labori PDF uuendab mullaproovi hinnanguid | `GET`, `POST /upload/<token>` | `ApiKey` R, `User` R, `TenantLicense` R, `Attachment` C, `WorkEntry` R, `StockDocument` R, `SalesInvoice` R, `SoilSample` RU, `Vehicle` R, `Implement` R, `Article` R |

## Platvormi haldus (admin.teris.ee)

Teenusepakkuja eraldi rakendus (`src/admin`) oma kasutajate ja sessioonidega; töötab platvormi andmebaasirolliga üle kõigi ettevõtete. Muutvad tegevused kirjutatakse auditilogisse (erand: ilmapunkti uuesti laadimine).

```mermaid
flowchart LR
    A["AdminApp, LoginView"] --> V["TenantsView, TenantDetail, DevicesView, AuditView"]
    A --> C["CatalogView, HelpView, ReleaseNotesView, AiInstructionsView"]
    A --> O["WeatherAdminView, PriaAdminView, LandingStatsView, InterestView"]
    V --> P["/api/platform/*"]
    C --> P
    O --> P
    P --> T["Tenant, TenantLicense, PlatformAuditLog"]
    P --> K["kataloog, juhend, teated, registrid"]
```

| Komponent | Tegevus (kasutaja vaates) | API | Tabelid (R/C/U/D) |
|---|---|---|---|
| `LoginView` | Teenusepakkuja sisselogimine | `POST /api/platform/auth/login` | `PlatformUser` RU, `PlatformSession` CD, `PlatformAuditLog` C |
| `AdminApp` | Väljalogimine | `POST /api/platform/auth/logout` | `PlatformSession` D |
| `AdminApp` | Sisselogitud kasutaja | `GET /api/platform/auth/me` | `PlatformSession` R, `PlatformUser` R |
| `TenantsView` | Ettevõtete nimekiri litsentside ja mahtudega | `GET /api/platform/tenants` | `Tenant` R, `TenantLicense` R, `User` R, `Field` R, `FieldSeason` R |
| `NewTenantForm` | Uue ettevõtte loomine: operaator, litsentsid, kultuurid ja tööliigid kataloogist, artikliliigid, administraator ja kutse | `POST /api/platform/tenants` | `Tenant` CU, `RelatedParty` C, `TenantLicense` C, `CatalogCrop` R, `CatalogCropVariety` R, `CatalogWorkType` R, `Crop` C, `CropVariety` C, `WorkType` C, `ArticleCategory` C, `User` C, `PasswordToken` CD, `PlatformAuditLog` C |
| `TenantDetail` | Ettevõtte detailid ja tugiload | `GET /api/platform/tenants/:id` | `Tenant` R, `TenantLicense` R, `User` R, `Field` R, `FieldSeason` R, `SupportGrant` R |
| `TenantDetail` → `LicenseCell` | Mooduli litsentsi muutmine | `PATCH /api/platform/tenants/:id/license` | `Tenant` R, `TenantLicense` RCU, `PlatformAuditLog` C |
| `TenantDetail` | Ettevõtte peatamine ja taastamine | `POST /api/platform/tenants/:id/suspend ja /activate` | `Tenant` RU, `Session` D, `PlatformAuditLog` C |
| `TenantDetail` | Peatatud ettevõtte ja kõigi andmete jäädav kustutamine (nime kinnitusega) | `DELETE /api/platform/tenants/:id` | `Season` D, `CadastralParcel` D, `Field` D, `FieldSeason` D, `RelatedParty` D, `FieldCadastralParcel` D, `FieldSeasonRestriction` D, `PointOfInterest` D, `Vehicle` D, `Implement` D, `TelemetryDevice` D, `DeviceOwnership` D, `DeviceAssignment` D, `VehicleTrip` D, `VehicleTripField` D, `VehicleTripGap` D, `TripImportState` D, `ImplementAssignment` D, `Crop` D, `CropVariety` D, `SoilSample` D, `Attachment` D, `ArticleCategory` D, `WorkType` D, `Article` D, `WorkTemplate` D, `WorkTemplateItem` D, `FieldWork` D, `FieldWorkLine` D, `WorkEntry` D, `WorkEntryLine` D, `Warehouse` D, `StockDocument` D, `StockDocumentLine` D, `ArticleStock` D, `HarvestLot` D, `HarvestLotWeighing` D, `HarvestLotWeighingField` D, `HarvestLotField` D, `GrainLoad` D, `HarvestLotCost` D, `User` D, `SupportGrant` D, `SupportAccessLog` D, `TenantLicense` D, `SprayWeatherRule` D, `TenantWeatherCredential` D, `PriaField` D, `PriaActivitySync` D, `PriaYearState` D, `SalesInvoice` D, `SalesInvoiceLine` D, `Tenant` RD, `SupportSession` D, `PlatformAuditLog` C; kaskaad: `Session` D, `ApiKey` D, `PasswordToken` D |
| `TenantDetail` | Tugisessiooni avamine ettevõttesse (kehtiva loaga) | `POST /api/platform/tenants/:id/support-session` | `Tenant` R, `SupportGrant` R, `SupportSession` C, `PlatformAuditLog` C |
| `TenantDetail` | Kutse uuesti saatmine | `POST /api/platform/tenants/:id/resend-invite` | `Tenant` R, `User` R, `PasswordToken` CD, `PlatformAuditLog` C |
| `AuditView` | Platvormi tegevuste logi (ettevõtete nimed nimekirja päringust) | `GET /api/platform/audit` | `PlatformAuditLog` R, `PlatformUser` R |
| `DevicesView` | Seadmed ja registreeringud | `GET /api/platform/devices ja /devices/registrations` | `TelemetryDevice` R, `Tenant` R, `DeviceOwnership` R |
| `DevicesView` | Seadme vabastamine ettevõttelt | `POST /api/platform/devices/:id/release` | `TelemetryDevice` RU, `DeviceOwnership` U, `PlatformAuditLog` C |
| `WeatherAdminView` | Ilmapunktid ja võtmete seis | `GET /api/platform/weather` | `WeatherPoint` R, `FieldSeason` R, `TenantWeatherCredential` R, `TenantLicense` R, `Tenant` R |
| `WeatherAdminView` | Ilmapunkti uuesti laadimine | `POST /api/platform/weather/:id/reload` | `WeatherPoint` RU, `TenantWeatherCredential` RU, `TenantLicense` R, `Tenant` R, `FieldSeason` R, `WeatherDaily` CD |
| `PriaAdminView` | PRIA ühenduse seaded ja registrite seis | `GET /api/platform/pria` | `PlatformSetting` R, `PriaRegistrySync` R |
| `PriaAdminView` | Seadete salvestamine ja ühenduse test | `PUT /api/platform/pria/settings ja POST /pria/test` | `PlatformSetting` RCU |
| `PriaAdminView` | Riigiregistrite uuesti laadimine taustal (ka öine ajakava) | `POST /api/platform/pria/registries/reload` | `PriaRegistrySync` RCU, `PriaVariety` CU, `PriaFertilizer` CU, `PriaPlantProtectionProduct` RCU, `PriaPlantProtectionUse` CD, `PriaClassifier` CUD, `PlatformSetting` R |
| `CatalogView` | Vaikekataloog | `GET /api/platform/catalog` | `CatalogCrop` R, `CatalogCropVariety` R, `CatalogWorkType` R |
| `CatalogView` | Kataloogi kultuuri lisamine ja muutmine | `POST /api/platform/catalog/crops ja PATCH /crops/:id` | `CatalogCrop` RCU, `PlatformAuditLog` C |
| `CatalogView` | Kataloogi kultuuri kustutamine | `DELETE /api/platform/catalog/crops/:id` | `CatalogCrop` RD, `PlatformAuditLog` C; kaskaad: `CatalogCropVariety` D, `CatalogWorkTemplate` D, `CatalogWorkTemplateItem` D |
| `CatalogView` | Kataloogi sortide haldus | `POST, PATCH, DELETE /api/platform/catalog sordid` | `CatalogCrop` R, `CatalogCropVariety` RCUD, `PlatformAuditLog` C |
| `CatalogView` | Kataloogi tööliikide haldus | `POST, PATCH, DELETE /api/platform/catalog/work-types` | `CatalogWorkType` RCUD, `PlatformAuditLog` C; kaskaad: `CatalogWorkTemplateItem` D |
| `HelpView` → `RichTextEditor`, `ChapterLinkDialog`, `GuideLinkPicker` | Juhendi tekstide loend | `GET /api/platform/help` | `HelpArticle` R |
| `HelpView` | Teksti salvestamine (tühi kustutab), versioon ajalukku (kuni 50) | `PUT /api/platform/help/:key` | `HelpArticle` CUD, `HelpArticleVersion` CD, `PlatformAuditLog` C |
| `HelpView` → `HelpHistory` | Versioonide nimekiri ja sisu | `GET /api/platform/help/:key/versions ja /versions/:id` | `HelpArticleVersion` R |
| `HelpView` → `HelpHistory` | Vana versiooni taastamine | `POST /api/platform/help/:key/versions/:id/restore` | `HelpArticleVersion` RCD, `HelpArticle` CUD, `PlatformAuditLog` C |
| `AiInstructionsView` | AI ühenduse juhise vaatamine, muutmine ja vaikimisi tekstile tagasi | `GET, PUT, DELETE /api/platform/mcp-instructions` | `PlatformSetting` RCUD, `PlatformAuditLog` C |
| `ReleaseNotesView` | Teadete nimekiri, sisu ja saadetised | `GET /api/platform/release-notes, /:id ja /:id/deliveries` | `ReleaseNote` R, `ReleaseNoteDelivery` R, `User` R, `Tenant` R |
| `ReleaseNotesView` | Mustandi loomine ja muutmine | `POST /api/platform/release-notes ja PUT /:id` | `ReleaseNote` RCU, `ReleaseNoteDelivery` R, `PlatformAuditLog` C |
| `ReleaseNotesView` | Mustandi kustutamine | `DELETE /api/platform/release-notes/:id` | `ReleaseNote` RD, `PlatformAuditLog` C; kaskaad: `ReleaseNoteDelivery` D |
| `ReleaseNotesView` | Avaldamine ja e-kirjade järjekorda panek | `POST /api/platform/release-notes/:id/publish ja /send-email` | `ReleaseNote` RU, `Tenant` R, `User` R, `ReleaseNoteDelivery` RC, `PlatformAuditLog` C |
| `ReleaseNotesView` | Ebaõnnestunud kirjade uuesti järjekorda panek | `POST /api/platform/release-notes/:id/retry-failed` | `ReleaseNote` R, `ReleaseNoteDelivery` U, `PlatformAuditLog` C |
| `ReleaseNotesView` | Testkirja saatmine | `POST /api/platform/release-notes/:id/test-email` | `ReleaseNote` R |
| `LandingStatsView` → `VisitsChart` | Avalehe külastuste statistika | `GET /api/platform/landing/stats` | `LandingEvent` R |
| `InterestView` | Huvisoovide nimekiri | `GET /api/platform/interest` | `InterestRequest` R |
| `InterestView` | Huvisoovi muutmine | `PATCH /api/platform/interest/:id` | `InterestRequest` RU, `PlatformAuditLog` C |
| `InterestView` | Huvisoovi kustutamine | `DELETE /api/platform/interest/:id` | `InterestRequest` D, `PlatformAuditLog` C |

## Avaleht (landing)

Avalik tutvustusleht teris.ee: staatiline HTML (`render.ts`, sisu `content.et.ts`), külastuste loendus ja huvisoovi vorm. Säilitusaeg: sündmused 13 kuud, huvisoovid 24 kuud.

```mermaid
flowchart LR
    L["landing.ts"] --> E["/api/landing/event"]
    L --> I["/api/landing/interest"]
    G["GET / ja avalikud failid"] --> T["LandingEvent"]
    E --> T
    I --> U["InterestRequest"]
    S["päevane puhastus"] --> T
    S --> U
```

| Komponent | Tegevus (kasutaja vaates) | API | Tabelid (R/C/U/D) |
|---|---|---|---|
| Server (avaleht, privaatsusleht, llms.txt, robots.txt, sitemap.xml) | Külastuse loendamine; avalehel kontrollitakse, kas kasutajal on sessioon | `GET /`, `/privacy` jt | `Session` R, `LandingEvent` C |
| landing.ts | Lehe sündmuste saatmine (piiranguga) | `POST /api/landing/event` | `LandingEvent` C |
| landing.ts | Huvisoovi saatmine (roboti lõks, teade e-postiga) | `POST /api/landing/interest` | `InterestRequest` C |
| Taustaprotsess | Aegunud andmete päevane kustutamine | — | `LandingEvent` D, `InterestRequest` D |

## API → tabelid

Ettevõtte API. Iga sisselogitud päring loeb lisaks `Session`, `Tenant` ja `TenantLicense` tabelit (vt lugemisjuhend).

| Meetod + tee | Tabelid R | Tabelid C/U/D | Märkus |
|---|---|---|---|
| `GET /api/status` | `Season`, `Field`, `FieldSeason`, `PointOfInterest`, `Vehicle`, `Crop` | — | ühenduse kontroll, ainult loendid |
| `GET /api/seasons` | `Season` | — | |
| `POST /api/seasons` | `Season` | C: `Season`; U: `Season` | upsert aasta järgi; sulgemise aeg ja sulgeja serverist |
| `POST /api/seasons/:year/fields` | `Season`, `Field`, `FieldSeason`, `FieldCadastralParcel` | C: `Season`, `FieldSeason`, `FieldCadastralParcel` | kopeerib põllu viimase varasema aasta kirje; lukus aasta → 403 |
| `GET /api/master-fields` | `Field`, `FieldSeason`, `FieldSeasonRestriction`, `FieldCadastralParcel`, `CadastralParcel`, `RelatedParty`, `FieldWork`, `WorkEntry`, `WorkEntryLine`, `Season` | — | koos saadud tonnide ja saagikuse päritoluga |
| `POST /api/master-fields` | `Field`, `FieldSeason`, `Season`, `Crop`, `CropVariety`, `FieldCadastralParcel`, `RelatedParty`, `WorkEntry`, `WorkEntryLine` | C: `Field`, `FieldSeason`, `Season`, `CadastralParcel`, `FieldCadastralParcel`; U: `Field`, `FieldSeason`, `CadastralParcel`, `FieldCadastralParcel`; D: `FieldCadastralParcel` | üks põld; lukus aasta → 403, üks tehing; katastriseosed asendatakse ainult siis, kui klient need saatis |
| `POST /api/master-fields/import` | `Field`, `FieldSeason`, `Season`, `Crop`, `CropVariety`, `FieldCadastralParcel`, `RelatedParty`, `FieldWork`, `WorkEntry`, `WorkEntryLine` | C: `Field`, `FieldSeason`, `Season`; U: `Field`, `FieldSeason`, `FieldCadastralParcel`; D: `FieldSeason`; kaskaad D: `FieldCadastralParcel`, `FieldSeasonRestriction`, `VehicleTripField`, `HarvestLotField`, `HarvestLotWeighingField` | PRIA põldude import; ainult admin; üks aasta ja üks tehing; lukus aasta → 403; kustutab ainult asendamisel, töödega kirjed jäävad |
| `GET /api/master-fields/:id/delete-check` | `FieldSeason`, `FieldWork`, `WorkEntry`, `Season` | — | kanded aastate kaupa, lukus hooajad ja plaanitud tööde arv |
| `DELETE /api/master-fields/:id` | `Field`, `FieldSeason`, `FieldWork`, `WorkEntry`, `Season` | D: `Field`; kaskaad D: `FieldSeason`, `FieldCadastralParcel`, `FieldSeasonRestriction`, `FieldWork`, `FieldWorkLine`, `VehicleTripField`, `HarvestLotField`, `HarvestLotWeighingField`; nullimine U: `Warehouse` | looja või admin; kandega või lukus hooaja kirjega põld → 409 |
| `GET /api/poi` | `PointOfInterest`, `Warehouse` | — |  |
| `GET /api/satellite/dates` | — | — | väline Satiladu; moodul SATELLITE |
| `POST /api/satellite/cloud-check` | — | — | väline Satiladu; ainult lugev POST, lubatud ka aegunud litsentsiga; moodul SATELLITE |
| `GET /api/telemetry/history` | `DeviceAssignment`, `TelemetryDevice`, `Implement`, `ImplementAssignment`, `DeviceOwnership` | — | ka tsdb measurements; moodul TELEMETRY |
| `GET /api/weather/radar` | — | — | väline KAIA; moodul WEATHER |
| `GET /api/weather/radar.png` | — | — | serveri vahemälu; moodul WEATHER |
| `GET /api/crops` | `Crop`, `CropVariety`, `PriaVariety` | — | |
| `POST /api/crops/grain-preview` | `Crop`, `Season`, `HarvestLot`, `HarvestLotWeighing`, `Article` | — | finantsõigus; POST, seega aegunud litsentsiga keelatud |
| `POST /api/crops` | `Crop`, `CropVariety`, `PriaVariety`, `FieldSeason`, `Season`, `HarvestLot`, `HarvestLotWeighing`, `HarvestLotCost`, `HarvestLotField`, `WorkEntry`, `WorkEntryLine`, `FieldWork`, `Field`, `Article`, `ArticleStock`, `Warehouse`, `StockDocument`, `StockDocumentLine` | C: `Crop`, `CropVariety`, `ArticleStock`, `Warehouse`; U: `Crop`, `CropVariety`, `FieldSeason`, `HarvestLot`, `HarvestLotWeighing`, `HarvestLotCost`, `HarvestLotField`, `WorkEntry`, `WorkEntryLine`, `Article`, `Warehouse`, `StockDocumentLine`; D: `CropVariety`, `HarvestLot`, `HarvestLotField`, `ArticleStock`; nullimine U: `FieldSeason`, `Article` | partiid ja laoseis muutuvad ainult saagipartii vilja muutmisel (finantsõigus; liitmine vajab kinnitust, muidu 409) |
| `DELETE /api/crops/:id` | `Crop`, `HarvestLot`, `CropVariety`, `FieldSeason` | D: `Crop`; kaskaad D: `CropVariety`, `WorkTemplate`, `WorkTemplateItem`; nullimine U: `FieldSeason`, `Article`; U: `FieldSeason` | looja või admin; saagipartiiga kultuur → 409 |
| `GET /api/soil-samples` | `SoilSample`, `Attachment` | — | |
| `POST /api/soil-samples/import` | — | C: `SoilSample`, `Season`; U: `SoilSample` | ainult admin; upsert proovinumbri järgi; olemasolevat asukohta ei muudeta |
| `PATCH /api/soil-samples/:id` | `SoilSample`, `Attachment` | U: `SoilSample` | asukoht ja proovivõtu kuupäev |
| `POST /api/field-book/import` | `Season`, `Field`, `FieldSeason`, `RelatedParty`, `WorkType`, `ArticleCategory`, `Article`, `PriaClassifier`, `FieldWork`, `FieldWorkLine`, `WorkEntry`, `WorkEntryLine`, `Warehouse`, `StockDocument`, `StockDocumentLine`, `HarvestLot`, `HarvestLotWeighing`, `HarvestLotCost` | C: `Season`, `RelatedParty`, `WorkType`, `ArticleCategory`, `Article`, `PriaClassifier`, `FieldWork`, `FieldWorkLine`, `WorkEntry`, `WorkEntryLine`, `Warehouse`, `ArticleStock`; U: `FieldSeason`, `FieldWork`, `Article`, `Warehouse`, `WorkEntryLine`, `StockDocumentLine`, `HarvestLotCost`; D: `ArticleStock` | ainult admin; üks tehing; lukus hooaeg jäetakse vahele; kanded seotakse põhilaoga; kui midagi lisati, arvutatakse kõigi artiklite laoseis uuesti |
| `GET /api/field-seasons/:id/restrictions` | `FieldSeason`, `FieldSeasonRestriction` | — | |
| `POST /api/field-seasons/:id/restrictions/recompute` | `FieldSeason`, `FieldSeasonRestriction` | C: `FieldSeasonRestriction`; U: `FieldSeason`, `Field`; D: `FieldSeasonRestriction` | riigi WFS; sama arvutus jookseb ka taustal (lisaks loeb litsentse); vea korral jääb eelmine tulemus |
| `GET /api/attachments` | `Attachment`, `User` | — | laokande ja müügiarve manused ainult finantsjuht ja admin |
| `POST /api/attachments` | `SoilSample`, `WorkEntry`, `Vehicle`, `Implement`, `Article`, `StockDocument`, `SalesInvoice`, `User` | C: `Attachment`; U: `SoilSample` | multipart; loeb omaniku tabelit; Yara PDF mullaproovil täidab labori hinnangud |
| `GET /api/attachments/article-documents` | `Attachment`, `StockDocument`, `StockDocumentLine`, `RelatedParty`, `User` | — | finantsjuht ja admin |
| `GET /api/attachments/map` | `Attachment`, `SoilSample`, `WorkEntry`, `FieldWork`, `WorkType`, `FieldSeason`, `Field`, `Vehicle`, `Implement` | — | asukohaga pildid; artikli, laokande ja müügiarve omad välja jäetud |
| `GET /api/attachments/:id/file` | `Attachment` | — | finantsomaniku fail ilma õiguseta → 404 |
| `GET /api/attachments/:id/thumb` | `Attachment` | — | |
| `PATCH /api/attachments/:id` | `Attachment`, `User` | U: `Attachment` | ainult kirjeldus |
| `DELETE /api/attachments/:id` | `Attachment` | D: `Attachment` | looja või admin; fail eemaldatakse kettalt öise korrastusega |
| `GET /api/work-types` | `WorkType`, `FieldWork` | — |  |
| `POST /api/work-types` | — | C: `WorkType`; U: `WorkType` | sama nimi → 409 |
| `DELETE /api/work-types/:id` | `WorkType`, `FieldWork` | D: `WorkTemplateItem`, `WorkType` | looja või admin; põldudel kasutusel töö → 409 |
| `GET /api/field-season-works` | `FieldSeason`, `FieldWork`, `FieldWorkLine`, `WorkType`, `WorkEntry`, `WorkEntryLine`, `RelatedParty`, `Vehicle`, `Implement`, `HarvestLot`, `Attachment`, `Season` | — | finantsväljad ainult admin/finantsjuht; ükski komponent ei kutsu |
| `GET /api/field-works` | `Crop`, `FieldSeason`, `FieldWork`, `FieldWorkLine`, `WorkType`, `WorkEntry`, `WorkEntryLine`, `RelatedParty`, `Vehicle`, `Implement`, `HarvestLot`, `Attachment` | — | ainult lugemine; finantsväljad ainult admin/finantsjuht |
| `POST /api/field-works` | `WorkType`, `FieldWork`, `Article`, `ArticleCategory`, `PriaClassifier`, `RelatedParty` | C: `FieldWork`, `FieldWorkLine`, `PriaClassifier` | `PriaClassifier` täidetakse algväärtustega, kui plaanis on viis |
| `POST /api/field-works/quick-monitoring` | `WorkType`, `FieldSeason`, `FieldWork`, `WorkEntry`, `Warehouse` | C: `FieldWork`, `WorkEntry`, `Warehouse`; U: `FieldWork`, `Warehouse` | tööliik „Seire“ peab olemas olema; lõpetatud tööd ei avata; `Warehouse` muutub ainult põhilao puudumisel |
| `POST /api/field-works/clear` | `FieldSeason`, `Season`, `WorkEntry`, `FieldWork` | D: `FieldWork`; kaskaad D: `FieldWorkLine` | lukus hooaeg keelatud; kannetega töid ei eemaldata; mitte-admin ainult enda loodud |
| `PATCH /api/field-works/:id` | `FieldWork`, `FieldWorkLine`, `WorkEntry`, `FieldSeason`, `Article`, `ArticleCategory`, `PriaClassifier` | C: `FieldWorkLine`, `PriaClassifier`; U: `FieldWork`, `FieldSeason`; D: `FieldWorkLine` | `status` DONE või REOPEN; lõpetatud tööd saab ainult uuesti avada (409); `FieldSeason` muutub vaid külvikuupäeva täitmisel pindala muutmise järel |
| `DELETE /api/field-works/:id` | `FieldWork`, `WorkEntry` | D: `FieldWork`; kaskaad D: `FieldWorkLine` | looja või admin; lõpetatud või kannetega töö → 409 |
| `GET /api/field-works/telemetry-suggestions` | `FieldWork`, `FieldSeason`, `VehicleTripField`, `VehicleTrip`, `WorkEntry`, `DeviceAssignment`, `ImplementAssignment`, `Vehicle`, `Implement` | — | moodul TELEMETRY |
| `GET /api/field-seasons/:id/harvest-defaults` | `FieldSeason`, `WorkEntryLine`, `WorkEntry`, `FieldWork` | — | sama kultuuri viimase saagi tüüp |
| `GET /api/field-seasons/:id/soil-phosphorus` | `FieldSeason`, `Field`, `SoilSample` | — | viimase proovivõtu aasta keskmine |
| `POST /api/work-entries` | `FieldWork`, `FieldSeason`, `Field`, `Season`, `Crop`, `WorkEntry`, `WorkEntryLine`, `RelatedParty`, `Vehicle`, `Implement`, `Article`, `ArticleCategory`, `Warehouse`, `PriaClassifier`, `VehicleTrip`, `VehicleTripField`, `HarvestLot`, `HarvestLotWeighing`, `HarvestLotWeighingField`, `HarvestLotField`, `HarvestLotCost`, `StockDocument`, `StockDocumentLine`, `Attachment` | C: `WorkEntry`, `WorkEntryLine`, `ArticleStock`, `Article`, `ArticleCategory`, `PriaClassifier`, `Warehouse`, `HarvestLot`, `Season`; U: `FieldWork`, `FieldSeason`, `WorkEntry`, `WorkEntryLine`, `Article`, `Warehouse`, `StockDocumentLine`, `HarvestLot`, `HarvestLotCost`; D: `ArticleStock`, `HarvestLotField` | laoseisu ümberarvutus ja koristusel saagipartii; puuduvad vaikimisi teenused, põhiladu, põllu punkriladu ja partii luuakse; lõpetatud töö → 409 |
| `PUT /api/work-entries/:id` | `FieldWork`, `FieldSeason`, `Field`, `Season`, `Crop`, `WorkEntry`, `WorkEntryLine`, `RelatedParty`, `Vehicle`, `Implement`, `Article`, `ArticleCategory`, `Warehouse`, `PriaClassifier`, `VehicleTrip`, `VehicleTripField`, `HarvestLot`, `HarvestLotWeighing`, `HarvestLotWeighingField`, `HarvestLotField`, `HarvestLotCost`, `StockDocument`, `StockDocumentLine`, `Attachment` | C: `WorkEntryLine`, `ArticleStock`, `Article`, `ArticleCategory`, `PriaClassifier`, `Warehouse`, `HarvestLot`, `Season`; U: `WorkEntry`, `FieldWork`, `FieldSeason`, `WorkEntryLine`, `Article`, `Warehouse`, `StockDocumentLine`, `HarvestLot`, `HarvestLotCost`; D: `WorkEntryLine`, `ArticleStock`, `HarvestLotField` | kanderead kirjutatakse uuesti; kinnitatud hinnad säilivad, finantsolek võib muutuda; suletud partii kande saaki muuta ei saa |
| `DELETE /api/work-entries/:id` | `WorkEntry`, `WorkEntryLine`, `FieldWork`, `FieldSeason`, `Field`, `Season`, `Crop`, `Article`, `ArticleCategory`, `Warehouse`, `HarvestLot`, `HarvestLotWeighing`, `HarvestLotWeighingField`, `HarvestLotField`, `HarvestLotCost`, `StockDocument`, `StockDocumentLine` | C: `ArticleStock`, `Article`, `ArticleCategory`, `Warehouse`; U: `FieldWork`, `FieldSeason`, `WorkEntry`, `WorkEntryLine`, `Article`, `Warehouse`, `StockDocumentLine`, `HarvestLot`, `HarvestLotCost`, `PriaActivitySync`; D: `WorkEntry`, `ArticleStock`, `HarvestLotField`, `PriaActivitySync`; kaskaad D: `WorkEntryLine`, `Attachment`; nullimine U: `PriaActivitySync` | looja või admin; kinnitatud kanne ainult finantsjuht/admin; suletud partii või lõpetatud töö → 409; `PriaActivitySync` muudab andmebaasi triger |
| `GET /api/finance/entries` | `FieldSeason`, `WorkEntry`, `WorkEntryLine`, `FieldWork`, `WorkType`, `Field`, `RelatedParty`, `Vehicle`, `Implement`, `HarvestLot`, `Attachment` | — | admin/finantsjuht |
| `PATCH /api/finance/entries/:id` | `WorkEntry`, `WorkEntryLine` | U: `WorkEntry`, `WorkEntryLine` | admin/finantsjuht; materjali ja kütuse hinda käsitsi ei muudeta |
| `GET /api/finance/field-results` | `Crop`, `FieldSeason`, `Field`, `FieldWork`, `WorkEntry`, `WorkEntryLine`, `HarvestLot`, `HarvestLotCost`, `Season` | — | admin/finantsjuht |
| `GET /api/pria/access` | `PlatformSetting`, `Tenant` | U: `Tenant` | PRIA esindatavad (1 h vahemälu); ainsa sobiva kliendi salvestab ettevõttele |
| `PUT /api/pria/personal-code` | — | U: `User` |  |
| `POST /api/pria/client` | `PlatformSetting`, `Tenant` | U: `Tenant` | admin |
| `GET /api/pria/overview` | `WorkEntry`, `WorkEntryLine`, `FieldWork`, `WorkType`, `FieldSeason`, `Field`, `PriaField`, `RelatedParty`, `Article`, `PriaPlantProtectionProduct`, `PriaFertilizer`, `CropVariety`, `PriaVariety`, `Tenant`, `PriaActivitySync`, `PriaYearState`, `PriaClassifier` | C: `PriaClassifier` | `PriaClassifier` algväärtused lisatakse puudumisel |
| `POST /api/pria/fetch` | `PlatformSetting`, `Tenant`, `WorkEntry`, `WorkEntryLine`, `FieldWork`, `WorkType`, `FieldSeason`, `Field`, `PriaField`, `RelatedParty`, `Article`, `PriaPlantProtectionProduct`, `PriaFertilizer`, `CropVariety`, `PriaVariety`, `PriaActivitySync`, `PriaYearState`, `PriaClassifier`, `PriaRegistrySync` | C: `PriaField`, `PriaActivitySync`, `PriaYearState`, `PriaClassifier`, `PriaRegistrySync`; U: `Tenant`, `PriaField`, `FieldSeason`, `WorkEntry`, `PriaYearState`, `PriaClassifier`, `PriaRegistrySync`; D: `PriaField`, `PriaClassifier` | vaatamisõigus piisab; klassifikaatorid kuni kord ööpäevas |
| `POST /api/pria/send` | `PlatformSetting`, `Tenant`, `WorkEntry`, `WorkEntryLine`, `FieldWork`, `WorkType`, `FieldSeason`, `Field`, `PriaField`, `RelatedParty`, `Article`, `PriaPlantProtectionProduct`, `PriaFertilizer`, `CropVariety`, `PriaVariety`, `PriaActivitySync`, `PriaYearState`, `PriaClassifier` | C: `PriaActivitySync`, `PriaClassifier`; U: `Tenant`, `PriaActivitySync`, `PriaYearState` | vaatamisõigusega 403; enne peab olema andmed toodud; aasta lukk |
| `GET /api/pria/field-links` | `FieldSeason`, `Field`, `PriaField`, `Season` | — |  |
| `PUT /api/pria/field-links/:seasonId` | `FieldSeason`, `PriaField`, `Season` | U: `FieldSeason` | seob või eemaldab seose; ainult admin, lukus hooaeg keelatud |
| `GET /api/pria/entry-states` | `WorkEntry`, `WorkEntryLine`, `FieldWork`, `WorkType`, `FieldSeason`, `Field`, `PriaField`, `RelatedParty`, `Article`, `PriaPlantProtectionProduct`, `PriaFertilizer`, `CropVariety`, `PriaVariety`, `Tenant`, `PriaActivitySync`, `PriaClassifier` | C: `PriaClassifier` |  |
| `GET /api/pria/entry/:id` | `WorkEntry`, `WorkEntryLine`, `FieldWork`, `WorkType`, `FieldSeason`, `Field`, `PriaField`, `RelatedParty`, `Article`, `PriaPlantProtectionProduct`, `PriaFertilizer`, `CropVariety`, `PriaVariety`, `Tenant`, `PriaActivitySync`, `PriaClassifier` | C: `PriaClassifier` |  |
| `GET /api/pria/classifier` | `PriaClassifier` | C: `PriaClassifier` |  |
| `GET /api/pria/registry` | `PriaPlantProtectionProduct`, `PriaFertilizer`, `PriaVariety` | — |  |
| `GET /api/pria/registry-matches` | `Article`, `CropVariety`, `PriaPlantProtectionProduct`, `PriaFertilizer`, `PriaVariety`, `PriaClassifier` | C: `PriaClassifier` | admin |
| `POST /api/pria/registry-matches` | `PriaPlantProtectionProduct`, `PriaFertilizer`, `PriaVariety` | U: `Article`, `CropVariety` | admin |
| `POST /api/ppp/check` | `FieldSeason`, `Crop`, `FieldSeasonRestriction`, `FieldWork`, `FieldWorkLine`, `WorkEntry`, `WorkEntryLine`, `WorkType`, `Article`, `PriaPlantProtectionProduct`, `PriaPlantProtectionUse`, `PriaRegistrySync` | — | ainult lugev POST, lubatud ka aegunud litsentsiga ja tugivaates |
| `GET /api/ppp/checks` | `FieldSeason`, `Crop`, `FieldSeasonRestriction`, `FieldWork`, `FieldWorkLine`, `WorkEntry`, `WorkEntryLine`, `WorkType`, `Article`, `PriaPlantProtectionProduct`, `PriaPlantProtectionUse`, `PriaRegistrySync` | — |  |
| `GET /api/ppp/uses` | `PriaPlantProtectionProduct`, `PriaPlantProtectionUse`, `PriaRegistrySync` | — |  |
| `GET /api/ppp/crop-labels` | `PriaPlantProtectionUse`, `PriaRegistrySync` | — |  |
| `GET /api/morning-summary` | `WorkEntry`, `WorkEntryLine`, `FieldWork`, `FieldWorkLine`, `FieldSeason`, `Field`, `WorkType`, `Article`, `ArticleStock`, `Warehouse`, `Crop`, `FieldSeasonRestriction`, `PriaPlantProtectionProduct`, `PriaPlantProtectionUse`, `PriaRegistrySync`, `PriaActivitySync`, `PriaYearState`, `PriaField`, `PriaClassifier`, `PriaFertilizer`, `CropVariety`, `PriaVariety`, `RelatedParty`, `PlatformSetting`, `SprayWeatherRule`, `WeatherForecastCell`, `VehicleTrip`, `VehicleTripField`, `VehicleTripGap`, `DeviceAssignment`, `ImplementAssignment`, `Vehicle`, `Implement`, `Tenant` | C: `WeatherForecastCell`, `PriaClassifier`; U: `WeatherForecastCell` | sõidud ainult mooduliga TELEMETRY; PRIA osa ainult siis, kui režiim pole väljas; väline Met Norway |
| `POST /api/morning-summary/test-mail` | `WorkEntry`, `WorkEntryLine`, `FieldWork`, `FieldWorkLine`, `FieldSeason`, `Field`, `WorkType`, `Article`, `ArticleStock`, `Warehouse`, `Crop`, `FieldSeasonRestriction`, `PriaPlantProtectionProduct`, `PriaPlantProtectionUse`, `PriaRegistrySync`, `PriaActivitySync`, `PriaYearState`, `PriaField`, `PriaClassifier`, `PriaFertilizer`, `CropVariety`, `PriaVariety`, `RelatedParty`, `PlatformSetting`, `SprayWeatherRule`, `WeatherForecastCell`, `VehicleTrip`, `VehicleTripField`, `VehicleTripGap`, `DeviceAssignment`, `ImplementAssignment`, `Vehicle`, `Implement`, `Tenant`, `User` | C: `WeatherForecastCell`, `PriaClassifier`; U: `WeatherForecastCell` | saadab ainult enda aadressile, kord minutis; tugivaates keelatud |
| `GET /api/morning-summary/settings` | `User` | — | tugivaates keelatud |
| `PUT /api/morning-summary/settings` | `User` | U: `User` | tugivaates keelatud |
| `GET /api/morning-summary/spray-rules` | `SprayWeatherRule` | — |  |
| `PUT /api/morning-summary/spray-rules` | `SprayWeatherRule` | C: `SprayWeatherRule`; U: `SprayWeatherRule` | admin |
| `DELETE /api/morning-summary/spray-rules` | — | D: `SprayWeatherRule` | admin; taastab vaikeväärtused |
| `GET /api/morning-summary/unsubscribe` | — | — | avalik kinnitusleht allkirjastatud lingiga |
| `POST /api/morning-summary/unsubscribe` | — | U: `User` | avalik; lülitab e-kirja välja |
| `GET /api/articles` | `Article`, `ArticleCategory`, `PriaPlantProtectionProduct`, `PriaFertilizer`, `CropVariety`, `PriaVariety`, `WorkEntryLine`, `ArticleStock`, `FieldWorkLine`, `FieldWork`, `FieldSeason`, `WorkEntry` | C: `Article`, `ArticleCategory`; U: `Article` | `?year=` annab hooaja plaanitud ja kasutatud kogused, `?warehouseId=` ühe lao seisu; puuduvad tööaja vaikimisi teenused luuakse; laoväärtus ja teenuse hind ainult admin/finantsjuht |
| `POST /api/articles` | `ArticleCategory`, `PriaClassifier`, `PriaPlantProtectionProduct`, `PriaFertilizer`, `PriaVariety`, `Crop`, `CropVariety`, `Article`, `HarvestLot`, `FieldWorkLine`, `SalesInvoiceLine`, `Warehouse`, `StockDocument`, `StockDocumentLine`, `WorkEntry`, `WorkEntryLine`, `HarvestLotWeighing`, `HarvestLotCost`, `FieldWork`, `FieldSeason`, `Field` | C: `PriaClassifier`, `CropVariety`, `Article`, `Warehouse`, `ArticleStock`; U: `CropVariety`, `Article`, `FieldWorkLine`, `SalesInvoiceLine`, `Warehouse`, `StockDocumentLine`, `WorkEntryLine`, `HarvestLotCost`; D: `ArticleStock` | iga sisseloginu (hinda muudab ainult admin/finantsjuht); ümberarvutus ühiku või vaikimisi lao muutmisel; ümbernimetamine uuendab plaani- ja kanderidade nimed |
| `POST /api/articles/:id/merge` | `ArticleCategory`, `FieldWorkLine`, `StockDocumentLine`, `HarvestLotCost`, `SalesInvoiceLine`, `HarvestLot`, `Article`, `Warehouse`, `StockDocument`, `WorkEntry`, `WorkEntryLine`, `HarvestLotWeighing`, `FieldWork`, `FieldSeason`, `Field` | C: `Warehouse`, `ArticleStock`; U: `FieldWorkLine`, `StockDocumentLine`, `HarvestLotCost`, `SalesInvoiceLine`, `HarvestLot`, `Vehicle`, `Implement`, `RelatedParty`, `Attachment`, `Article`, `Warehouse`, `WorkEntryLine`; D: `StockDocumentLine`, `Article`, `ArticleStock`; kaskaad D: `ArticleStock` | asendatava looja või admin; ainult sama kategooria |
| `DELETE /api/articles/:id` | `Article`, `WorkEntryLine`, `FieldWorkLine`, `StockDocumentLine`, `HarvestLot`, `HarvestLotCost`, `SalesInvoiceLine` | D: `Article`; kaskaad D: `ArticleStock`, `Attachment`; nullimine U: `Vehicle`, `Implement`, `RelatedParty` | looja või admin; kasutuses artiklit ega vaikimisi teenust ei kustutata |
| `GET /api/article-categories` | `ArticleCategory`, `Article` | C: `ArticleCategory` | puuduvad süsteemsed kategooriad luuakse |
| `POST /api/article-categories` | `ArticleCategory` | C: `ArticleCategory`; U: `ArticleCategory` | admin/finantsjuht |
| `DELETE /api/article-categories/:id` | `ArticleCategory`, `Article` | D: `ArticleCategory` | admin/finantsjuht; süsteemset ega artiklitega kategooriat ei kustutata |
| `GET /api/warehouses` | `Warehouse`, `PointOfInterest` | C: `Warehouse`; U: `Warehouse` | kõigile; puuduv põhiladu luuakse |
| `POST /api/warehouses` | `Warehouse` | C: `Warehouse`; U: `Warehouse` | admin/finantsjuht; põhilao vahetus tehingulukuga |
| `DELETE /api/warehouses/:id` | `Warehouse`, `StockDocument`, `WorkEntry`, `WorkEntryLine`, `HarvestLot`, `HarvestLotWeighing`, `SalesInvoice`, `SalesInvoiceLine`, `Article`, `ArticleCategory`, `StockDocumentLine`, `HarvestLotCost`, `FieldWork`, `FieldSeason`, `Field` | C: `Warehouse`, `ArticleStock`; U: `Warehouse`, `WorkEntryLine`, `Article`, `StockDocumentLine`, `HarvestLotCost`; D: `Warehouse`, `ArticleStock`; kaskaad D: `ArticleStock`; nullimine U: `Article` | admin/finantsjuht; põhiladu, põllu ladu ja kasutusel ladu keelatud; ümberarvutus artiklitele, mille vaikimisi ladu see oli |
| `GET /api/stock/levels` | `ArticleStock` | — | kogus kõigile |
| `GET /api/stock/inventory-preview` | `Article`, `ArticleCategory`, `Warehouse`, `StockDocument`, `StockDocumentLine`, `WorkEntry`, `WorkEntryLine`, `HarvestLot`, `HarvestLotWeighing`, `HarvestLotCost`, `FieldWork`, `FieldSeason`, `Field` | C: `Warehouse`; U: `Warehouse` | admin/finantsjuht; puuduv põhiladu või põllu ladu luuakse |
| `GET /api/stock/articles/:id/movements` | `Article`, `ArticleCategory`, `Warehouse`, `StockDocument`, `StockDocumentLine`, `WorkEntry`, `WorkEntryLine`, `HarvestLot`, `HarvestLotWeighing`, `HarvestLotCost`, `FieldWork`, `FieldSeason`, `Field`, `WorkType`, `RelatedParty`, `FieldWorkLine` | C: `Warehouse`; U: `Warehouse` | laokaart kõigile; maksumus, tarnija ja dokumendi nr ainult admin/finantsjuht; puuduv põhiladu või põllu ladu luuakse |
| `GET /api/stock/documents` | `StockDocument`, `StockDocumentLine`, `Warehouse`, `RelatedParty`, `Article`, `SalesInvoice` | — | admin/finantsjuht |
| `GET /api/stock/documents/:id` | `StockDocument`, `StockDocumentLine`, `Warehouse`, `RelatedParty`, `Article`, `SalesInvoice` | — | admin/finantsjuht |
| `POST /api/stock/documents` | `RelatedParty`, `SalesInvoice`, `Warehouse`, `Article`, `ArticleCategory`, `StockDocument`, `StockDocumentLine`, `WorkEntry`, `WorkEntryLine`, `HarvestLot`, `HarvestLotWeighing`, `HarvestLotCost`, `FieldWork`, `FieldSeason`, `Field` | C: `Warehouse`, `StockDocument`, `StockDocumentLine`, `ArticleStock`; U: `Warehouse`, `Article`, `StockDocumentLine`, `WorkEntryLine`, `HarvestLotCost`; D: `ArticleStock` | admin/finantsjuht; uus ülekande puudujääk lükkab salvestuse tagasi; vastuses inventuuri hoiatus |
| `PUT /api/stock/documents/:id` | `RelatedParty`, `SalesInvoice`, `Warehouse`, `Article`, `ArticleCategory`, `StockDocument`, `StockDocumentLine`, `WorkEntry`, `WorkEntryLine`, `HarvestLot`, `HarvestLotWeighing`, `HarvestLotCost`, `FieldWork`, `FieldSeason`, `Field` | C: `Warehouse`, `StockDocument`, `StockDocumentLine`, `ArticleStock`; U: `Warehouse`, `Article`, `StockDocument`, `StockDocumentLine`, `WorkEntryLine`, `HarvestLotCost`; D: `StockDocumentLine`, `ArticleStock` | admin/finantsjuht; müügiarvest loodud kannet ei muudeta (409); read kirjutatakse uuesti |
| `DELETE /api/stock/documents/:id` | `SalesInvoice`, `StockDocument`, `StockDocumentLine`, `Article`, `ArticleCategory`, `Warehouse`, `WorkEntry`, `WorkEntryLine`, `HarvestLot`, `HarvestLotWeighing`, `HarvestLotCost`, `FieldWork`, `FieldSeason`, `Field` | C: `Warehouse`, `ArticleStock`; U: `StockDocumentLine`, `Article`, `Warehouse`, `WorkEntryLine`, `HarvestLotCost`; D: `StockDocument`, `StockDocumentLine`, `ArticleStock`; kaskaad D: `StockDocumentLine`, `Attachment`, `GrainLoad`; nullimine U: `SalesInvoiceLine` | admin/finantsjuht; müügiarve kanne keelatud; hilisemat ülekannet katmata jättev kustutus keelatud |
| `GET /api/harvest-lots` | `HarvestLot`, `Season`, `Crop`, `Article`, `Warehouse`, `HarvestLotWeighing`, `WorkEntry` | — | kõik saagipartiide teed ainult admin/finantsjuht |
| `GET /api/harvest-lots/:id` | `HarvestLot`, `WorkEntry`, `WorkEntryLine`, `FieldSeason`, `FieldWork`, `Field`, `Crop`, `Season`, `HarvestLotWeighing`, `HarvestLotWeighingField`, `HarvestLotField`, `Article`, `ArticleCategory`, `Warehouse`, `GrainLoad`, `HarvestLotCost` | — | põldude tabel ja sulgemise eelvaade |
| `POST /api/harvest-lots` | `Warehouse`, `HarvestLot`, `Crop`, `Season`, `Article`, `ArticleCategory`, `HarvestLotWeighing`, `WorkEntry`, `StockDocument`, `StockDocumentLine`, `WorkEntryLine`, `HarvestLotCost`, `FieldWork`, `FieldSeason`, `Field` | C: `Warehouse`, `HarvestLot`, `Season`, `Article`, `ArticleCategory`, `ArticleStock`; U: `Warehouse`, `HarvestLot`, `Article`, `StockDocumentLine`, `WorkEntryLine`, `HarvestLotCost`; D: `ArticleStock` | uuel partiil luuakse puuduvad tera- ja punkriartiklid; ümberarvutus lao muutmisel |
| `DELETE /api/harvest-lots/:id` | `HarvestLot`, `WorkEntry`, `HarvestLotCost`, `Article`, `ArticleCategory`, `Warehouse`, `StockDocument`, `StockDocumentLine`, `WorkEntryLine`, `HarvestLotWeighing`, `FieldWork`, `FieldSeason`, `Field` | C: `Warehouse`, `ArticleStock`; U: `HarvestLotCost`, `Article`, `Warehouse`, `StockDocumentLine`, `WorkEntryLine`; D: `HarvestLot`, `ArticleStock`; kaskaad D: `HarvestLotWeighing`, `HarvestLotWeighingField`, `HarvestLotField`, `HarvestLotCost`, `GrainLoad`; nullimine U: `SalesInvoiceLine` | ainult kandeta partii |
| `POST /api/harvest-lots/:id/close` | `HarvestLot`, `WorkEntry`, `WorkEntryLine`, `FieldSeason`, `FieldWork`, `Field`, `Crop`, `Season`, `HarvestLotWeighing`, `HarvestLotWeighingField`, `HarvestLotField`, `Article`, `ArticleCategory`, `Warehouse`, `StockDocument`, `StockDocumentLine`, `HarvestLotCost` | C: `Article`, `ArticleCategory`, `Warehouse`, `ArticleStock`; U: `HarvestLot`, `WorkEntry`, `WorkEntryLine`, `FieldSeason`, `Article`, `Warehouse`, `StockDocumentLine`, `HarvestLotCost`; D: `ArticleStock` | punkri kaal, kannete tonnid ja põllu saagikus; muutunud kinnitatud kanne saab oleku „muudetud“ |
| `POST /api/harvest-lots/:id/reopen` | `HarvestLot`, `WorkEntry`, `WorkEntryLine`, `FieldSeason`, `FieldWork`, `Field`, `Crop`, `Season`, `HarvestLotWeighing`, `HarvestLotWeighingField`, `HarvestLotField`, `Article`, `ArticleCategory`, `Warehouse`, `StockDocument`, `StockDocumentLine`, `HarvestLotCost` | C: `Article`, `ArticleCategory`, `Warehouse`, `ArticleStock`; U: `HarvestLot`, `WorkEntryLine`, `FieldSeason`, `Article`, `Warehouse`, `StockDocumentLine`, `HarvestLotCost`; D: `ArticleStock` | punkri kaal tühjendatakse |
| `POST /api/harvest-lots/:id/weighings` | `HarvestLot`, `WorkEntry`, `WorkEntryLine`, `FieldSeason`, `FieldWork`, `Field`, `Crop`, `Season`, `HarvestLotWeighing`, `HarvestLotWeighingField`, `HarvestLotField`, `Warehouse`, `Article`, `ArticleCategory`, `StockDocument`, `StockDocumentLine`, `HarvestLotCost` | C: `HarvestLotWeighing`, `HarvestLotWeighingField`, `Warehouse`, `ArticleStock`; U: `WorkEntry`, `WorkEntryLine`, `FieldSeason`, `Warehouse`, `Article`, `StockDocumentLine`, `HarvestLotCost`; D: `HarvestLotField`, `ArticleStock` | ainult lahtises partiis |
| `PUT /api/harvest-lots/:id/weighings/:wid` | `HarvestLot`, `WorkEntry`, `WorkEntryLine`, `FieldSeason`, `FieldWork`, `Field`, `Crop`, `Season`, `HarvestLotWeighing`, `HarvestLotWeighingField`, `HarvestLotField`, `Warehouse`, `GrainLoad`, `Article`, `ArticleCategory`, `StockDocument`, `StockDocumentLine`, `HarvestLotCost` | C: `HarvestLotWeighingField`, `Warehouse`, `ArticleStock`; U: `WorkEntry`, `WorkEntryLine`, `FieldSeason`, `HarvestLotWeighing`, `Warehouse`, `Article`, `StockDocumentLine`, `HarvestLotCost`; D: `HarvestLotWeighingField`, `HarvestLotField`, `ArticleStock` | Kevili koormal keelatud |
| `PUT /api/harvest-lots/:id/weighings/:wid/fields` | `HarvestLot`, `WorkEntry`, `WorkEntryLine`, `FieldSeason`, `FieldWork`, `Field`, `Crop`, `Season`, `HarvestLotWeighing`, `HarvestLotWeighingField`, `HarvestLotField` | C: `HarvestLotWeighingField`; U: `WorkEntry`, `WorkEntryLine`, `FieldSeason`; D: `HarvestLotWeighingField`, `HarvestLotField` | lao käivet ei muuda |
| `POST /api/harvest-lots/:id/weighings/:wid/to-store` | `HarvestLot`, `WorkEntry`, `WorkEntryLine`, `FieldSeason`, `FieldWork`, `Field`, `Crop`, `Season`, `HarvestLotWeighing`, `HarvestLotWeighingField`, `HarvestLotField`, `GrainLoad`, `Warehouse`, `Article`, `ArticleCategory`, `StockDocument`, `StockDocumentLine`, `HarvestLotCost` | C: `Warehouse`, `StockDocument`, `StockDocumentLine`, `ArticleStock`; U: `WorkEntry`, `WorkEntryLine`, `FieldSeason`, `GrainLoad`, `Warehouse`, `Article`, `StockDocumentLine`, `HarvestLotCost`; D: `HarvestLotWeighing`, `HarvestLotField`, `ArticleStock`; kaskaad D: `HarvestLotWeighingField` | Kevili koorem muudetakse ülekandeks salvest |
| `DELETE /api/harvest-lots/:id/weighings/:wid` | `HarvestLot`, `WorkEntry`, `WorkEntryLine`, `FieldSeason`, `FieldWork`, `Field`, `Crop`, `Season`, `HarvestLotWeighing`, `HarvestLotWeighingField`, `HarvestLotField`, `Article`, `ArticleCategory`, `Warehouse`, `StockDocument`, `StockDocumentLine`, `HarvestLotCost` | C: `Warehouse`, `ArticleStock`; U: `WorkEntry`, `WorkEntryLine`, `FieldSeason`, `Article`, `Warehouse`, `StockDocumentLine`, `HarvestLotCost`; D: `HarvestLotWeighing`, `HarvestLotField`, `ArticleStock`; kaskaad D: `HarvestLotWeighingField`, `GrainLoad`; nullimine U: `SalesInvoiceLine` | ainult lahtises partiis |
| `PUT /api/harvest-lots/:id/external` | `HarvestLot` | U: `HarvestLot` | importimata põldude punkrid ja pindala |
| `POST /api/harvest-lots/:id/fields/:fieldSeasonId/weighed` | `HarvestLot`, `WorkEntry`, `WorkEntryLine`, `FieldSeason`, `FieldWork`, `Field`, `Crop`, `Season`, `HarvestLotWeighing`, `HarvestLotWeighingField`, `HarvestLotField` | C: `HarvestLotField`; U: `WorkEntry`, `WorkEntryLine`, `FieldSeason`; D: `HarvestLotField` | märge „Põld kaalutud“ |
| `DELETE /api/harvest-lots/:id/fields/:fieldSeasonId/weighed` | `HarvestLot`, `WorkEntry`, `WorkEntryLine`, `FieldSeason`, `FieldWork`, `Field`, `Crop`, `Season`, `HarvestLotWeighing`, `HarvestLotWeighingField`, `HarvestLotField` | U: `WorkEntry`, `WorkEntryLine`, `FieldSeason`; D: `HarvestLotField` |  |
| `POST /api/harvest-lots/:id/costs` | `HarvestLot`, `Article`, `ArticleCategory`, `HarvestLotCost`, `Warehouse`, `StockDocument`, `StockDocumentLine`, `WorkEntry`, `WorkEntryLine`, `HarvestLotWeighing`, `FieldWork`, `FieldSeason`, `Field` | C: `Article`, `ArticleCategory`, `HarvestLotCost`, `Warehouse`, `ArticleStock`; U: `Article`, `HarvestLotCost`, `Warehouse`, `StockDocumentLine`, `WorkEntryLine`; D: `ArticleStock` | teenusel hind artiklist (ümberarvutust pole), kaubal FIFO |
| `DELETE /api/harvest-lots/:id/costs/:cid` | `HarvestLotCost`, `Article`, `ArticleCategory`, `Warehouse`, `StockDocument`, `StockDocumentLine`, `WorkEntry`, `WorkEntryLine`, `HarvestLot`, `HarvestLotWeighing`, `FieldWork`, `FieldSeason`, `Field` | C: `Warehouse`, `ArticleStock`; U: `HarvestLotCost`, `Article`, `Warehouse`, `StockDocumentLine`, `WorkEntryLine`; D: `HarvestLotCost`, `ArticleStock` |  |
| `POST /api/harvest-lots/loads/preview` | `GrainLoad`, `Crop`, `HarvestLot`, `Season`, `Article`, `ArticleStock`, `WorkEntry`, `FieldWork`, `FieldSeason`, `Field`, `HarvestLotWeighing`, `StockDocument` | — | andmeid ei kirjuta |
| `POST /api/harvest-lots/loads` | `HarvestLot`, `WorkEntry`, `WorkEntryLine`, `FieldSeason`, `FieldWork`, `Field`, `Crop`, `Season`, `HarvestLotWeighing`, `HarvestLotWeighingField`, `HarvestLotField`, `GrainLoad`, `Article`, `Warehouse`, `ArticleCategory`, `StockDocument`, `StockDocumentLine`, `HarvestLotCost` | C: `HarvestLotWeighing`, `HarvestLotWeighingField`, `GrainLoad`, `Warehouse`, `StockDocument`, `StockDocumentLine`, `ArticleStock`; U: `WorkEntry`, `WorkEntryLine`, `FieldSeason`, `Article`, `Warehouse`, `StockDocumentLine`, `HarvestLotCost`; D: `HarvestLotField`, `ArticleStock` | põllult koorem = kaalumine, salvest = ülekanne; üks tehing |
| `GET /api/sales-invoices` | `SalesInvoice`, `SalesInvoiceLine`, `RelatedParty`, `Warehouse`, `Article`, `GrainLoad`, `StockDocument`, `StockDocumentLine` | — | kõik müügiarvete teed ainult admin/finantsjuht |
| `GET /api/sales-invoices/:id` | `SalesInvoice`, `SalesInvoiceLine`, `RelatedParty`, `Warehouse`, `Article`, `GrainLoad`, `StockDocument`, `StockDocumentLine` | — |  |
| `POST /api/sales-invoices/parse-pdf` | `RelatedParty`, `GrainLoad`, `HarvestLotWeighing`, `HarvestLot`, `StockDocument`, `StockDocumentLine`, `SalesInvoiceLine`, `SalesInvoice` | — | PDF-ist ettepanek, andmeid ei kirjuta |
| `POST /api/sales-invoices` | `SalesInvoice`, `SalesInvoiceLine`, `RelatedParty`, `Warehouse`, `Article`, `GrainLoad`, `StockDocument`, `StockDocumentLine`, `ArticleCategory`, `WorkEntry`, `WorkEntryLine`, `HarvestLot`, `HarvestLotWeighing`, `HarvestLotCost`, `FieldWork`, `FieldSeason`, `Field` | C: `SalesInvoice`, `SalesInvoiceLine`, `Warehouse`, `StockDocument`, `StockDocumentLine`, `ArticleStock`; U: `Warehouse`, `Article`, `StockDocument`, `StockDocumentLine`, `WorkEntryLine`, `HarvestLotCost`; D: `ArticleStock` | kaubaread loovad mahakandmise (kreeditarvel sissetuleku) laokanded |
| `PUT /api/sales-invoices/:id` | `SalesInvoice`, `SalesInvoiceLine`, `RelatedParty`, `Warehouse`, `Article`, `GrainLoad`, `StockDocument`, `StockDocumentLine`, `ArticleCategory`, `WorkEntry`, `WorkEntryLine`, `HarvestLot`, `HarvestLotWeighing`, `HarvestLotCost`, `FieldWork`, `FieldSeason`, `Field` | C: `SalesInvoice`, `SalesInvoiceLine`, `Warehouse`, `StockDocument`, `StockDocumentLine`, `ArticleStock`; U: `SalesInvoice`, `Warehouse`, `Article`, `StockDocument`, `StockDocumentLine`, `WorkEntryLine`, `HarvestLotCost`; D: `SalesInvoiceLine`, `StockDocument`, `StockDocumentLine`, `ArticleStock`; kaskaad D: `Attachment` | arve laokanded kustutatakse ja luuakse uuesti |
| `DELETE /api/sales-invoices/:id` | `StockDocument`, `StockDocumentLine`, `Article`, `ArticleCategory`, `Warehouse`, `WorkEntry`, `WorkEntryLine`, `HarvestLot`, `HarvestLotWeighing`, `HarvestLotCost`, `FieldWork`, `FieldSeason`, `Field` | C: `Warehouse`, `ArticleStock`; U: `StockDocumentLine`, `Article`, `Warehouse`, `WorkEntryLine`, `HarvestLotCost`; D: `SalesInvoice`, `StockDocument`, `StockDocumentLine`, `ArticleStock`; kaskaad D: `SalesInvoiceLine`, `Attachment`; nullimine U: `SalesInvoice` | arve kanded kustutatakse, kaup läheb lattu tagasi |
| `POST /api/poi` | `PointOfInterest` | C: `PointOfInterest`; U: `PointOfInterest` | upsert id järgi |
| `DELETE /api/poi/:id` | `PointOfInterest` | D: `PointOfInterest`; nullimine U: `Warehouse` | looja või admin |
| `GET /api/fleet` | `Vehicle`, `Implement`, `Attachment`, `TelemetryDevice`, `DeviceAssignment`, `ImplementAssignment`, `DeviceOwnership` | — | loeb ka tsdb measurements; `?telemetry=0` või moodulita tsdb päringuid pole |
| `POST /api/fleet/vehicles` | `Vehicle`, `Article`, `ArticleCategory` | C: `Vehicle`; U: `Vehicle` | tunnihinda muudab ainult admin/finantsjuht |
| `DELETE /api/fleet/vehicles/:id` | `Vehicle` | D: `Vehicle`; kaskaad D: `ImplementAssignment`, `Attachment`; nullimine U: `DeviceAssignment`, `WorkEntry`, `WorkEntryLine` | looja või admin |
| `POST /api/fleet/implements` | `Implement`, `Article`, `ArticleCategory` | C: `Implement`; U: `Implement` | tunnihinda muudab ainult admin/finantsjuht |
| `DELETE /api/fleet/implements/:id` | `Implement` | D: `Implement`; kaskaad D: `ImplementAssignment`, `Attachment`; nullimine U: `DeviceAssignment`, `WorkEntry`, `WorkEntryLine` | looja või admin |
| `POST /api/fleet/devices` | `TelemetryDevice` | C: `TelemetryDevice`, `DeviceOwnership`; U: `TelemetryDevice`, `DeviceOwnership`, `TripImportState` | moodul TELEMETRY; IMEI/MAC kontroll; 409 kui seade on registreeritud |
| `DELETE /api/fleet/devices/:id` | `TelemetryDevice` | U: `DeviceOwnership`; D: `TelemetryDevice`; kaskaad D: `DeviceAssignment`, `VehicleTrip`, `VehicleTripField`, `VehicleTripGap`, `TripImportState`; nullimine U: `WorkEntry` | moodul TELEMETRY; looja või admin; koos seadmega kaovad selle sõidud |
| `POST /api/fleet/implements/assign` | `ImplementAssignment` | C: `ImplementAssignment`; U: `ImplementAssignment` | haagib, vahetab või haagib lahti |
| `GET /api/fleet/implement-assignments` | `ImplementAssignment`, `Vehicle`, `Implement` | — |  |
| `POST /api/fleet/implement-assignments` | `Vehicle`, `Implement` | C: `ImplementAssignment` |  |
| `PUT /api/fleet/implement-assignments/:id` | `Vehicle`, `Implement` | U: `ImplementAssignment` | ka `PATCH` |
| `DELETE /api/fleet/implement-assignments/:id` | `ImplementAssignment` | D: `ImplementAssignment` | looja või admin |
| `GET /api/fleet/device-assignments` | `DeviceAssignment`, `TelemetryDevice`, `Vehicle`, `Implement` | — | moodul TELEMETRY |
| `POST /api/fleet/device-assignments` | `TelemetryDevice`, `Vehicle`, `Implement` | C: `DeviceAssignment` | moodul TELEMETRY |
| `PUT /api/fleet/device-assignments/:id` | `TelemetryDevice`, `Vehicle`, `Implement` | U: `DeviceAssignment` | moodul TELEMETRY; ka `PATCH` |
| `DELETE /api/fleet/device-assignments/:id` | `DeviceAssignment` | D: `DeviceAssignment` | moodul TELEMETRY; looja või admin |
| `POST /api/fleet/devices/assign` | `TelemetryDevice`, `DeviceAssignment`, `DeviceOwnership` | C: `DeviceAssignment`; U: `DeviceAssignment`, `Vehicle` | moodul TELEMETRY; loeb tsdb measurements |
| `GET /api/fleet/trips` | `VehicleTrip`, `VehicleTripField`, `VehicleTripGap`, `TelemetryDevice`, `DeviceAssignment`, `ImplementAssignment`, `Vehicle`, `Implement`, `FieldSeason`, `Field`, `WorkEntry`, `FieldWork`, `WorkType` | — | moodul TELEMETRY |
| `GET /api/fleet/trips/import-status` | `TripImportState`, `TelemetryDevice` | — | moodul TELEMETRY |
| `GET /api/fleet/trips/:id/track` | `VehicleTrip`, `TelemetryDevice`, `DeviceOwnership`, `VehicleTripField`, `FieldSeason` | — | moodul TELEMETRY; loeb tsdb measurements |
| `PATCH /api/fleet/trips/:id` | `VehicleTrip`, `VehicleTripField`, `VehicleTripGap`, `TelemetryDevice`, `DeviceAssignment`, `ImplementAssignment`, `Vehicle`, `Implement`, `FieldSeason`, `Field`, `WorkEntry`, `FieldWork`, `WorkType`, `PointOfInterest`, `DeviceOwnership` | C: `VehicleTripField`; U: `VehicleTrip`, `VehicleTripField`; D: `VehicleTripField` | moodul TELEMETRY; märkus, käsitsi haakeriist ja töölaius; haakeriista muutmisel arvutatakse põlluread uuesti; ka `PUT` |
| `PATCH /api/fleet/trips/gaps/:id` | `VehicleTripGap` | U: `VehicleTripGap` | moodul TELEMETRY; kontrollituks märkimine nõuab selgitust |
| `DELETE /api/fleet/trips/:id` | `VehicleTrip`, `VehicleTripField`, `VehicleTripGap`, `TelemetryDevice`, `DeviceAssignment`, `ImplementAssignment`, `Vehicle`, `Implement`, `FieldSeason`, `Field`, `WorkEntry`, `FieldWork`, `WorkType`, `DeviceOwnership` | C: `VehicleTripGap`; U: `VehicleTrip`, `VehicleTripGap`; D: `VehicleTripGap` | moodul TELEMETRY; ainult admin; pehme kustutus; kandega seotud sõit 409 |
| `POST /api/fleet/trips/:id/restore` | `VehicleTrip`, `VehicleTripField`, `VehicleTripGap`, `TelemetryDevice`, `DeviceAssignment`, `ImplementAssignment`, `Vehicle`, `Implement`, `FieldSeason`, `Field`, `WorkEntry`, `FieldWork`, `WorkType`, `DeviceOwnership` | C: `VehicleTripGap`; U: `VehicleTrip`, `VehicleTripGap`; D: `VehicleTripGap` | moodul TELEMETRY; ainult admin |
| `GET /api/weather/points` | `FieldSeason`, `Field`, `WeatherPoint` | C: `WeatherPoint`; U: `FieldSeason` | WEATHER; seob sidumata põllud |
| `GET /api/weather/map` | `FieldSeason`, `Field` | — | WEATHER |
| `GET /api/weather/years` | `FieldSeason`, `WeatherPoint`, `WeatherDaily` | C: `WeatherPoint`; U: `FieldSeason` | WEATHER |
| `GET /api/weather/months` | `FieldSeason`, `WeatherPoint`, `WeatherDaily` | C: `WeatherPoint`; U: `FieldSeason` | WEATHER |
| `GET /api/weather/cumulative` | `FieldSeason`, `WeatherPoint`, `WeatherDaily` | C: `WeatherPoint`; U: `FieldSeason` | WEATHER |
| `GET /api/weather/season/:id` | `FieldSeason`, `Crop`, `WeatherPoint`, `WorkEntry`, `FieldWork`, `WeatherDaily` | — | WEATHER |
| `GET /api/weather/season/:id/history` | `FieldSeason`, `Crop`, `WorkEntry`, `FieldWork`, `WeatherDaily` | — | WEATHER |
| `GET /api/weather/seasons` | `FieldSeason`, `FieldWork`, `WorkEntry`, `Crop`, `WeatherPoint`, `WeatherDaily` | — | WEATHER |
| `GET /api/weather/credential` | `TenantWeatherCredential` | — | WEATHER |
| `PUT /api/weather/credential` | `TenantWeatherCredential` | C: `TenantWeatherCredential`; U: `TenantWeatherCredential` | admin, mitte tugivaates; SECRETS_KEY nõutav |
| `DELETE /api/weather/credential` | — | D: `TenantWeatherCredential` | admin |
| `GET /api/parties` | `RelatedParty`, `FieldCadastralParcel`, `Field`, `FieldSeason`, `WorkEntry`, `FieldWork`, `StockDocument`, `SalesInvoice` | — | tunnihind ainult finantsõigusega |
| `POST /api/parties` | `RelatedParty`, `Article`, `ArticleCategory`, `FieldCadastralParcel`, `FieldSeason`, `Season`, `Field` | C: `RelatedParty`; U: `RelatedParty`, `FieldCadastralParcel` | nime muutusel uueneb ownerName ja ownershipType lukustamata hooaegadel |
| `DELETE /api/parties/:id` | `RelatedParty`, `Field`, `FieldSeason`, `FieldCadastralParcel`, `FieldWork`, `WorkEntry`, `StockDocument`, `SalesInvoice` | D: `RelatedParty` | looja või admin; 409, kui isik on kuskil kasutusel |
| `GET /api/auth/me` | `Session`, `User`, `Tenant`, `TenantLicense`, `PlatformSetting`, `SupportSession`, `SupportGrant`, `PlatformUser` | U: `Session`, `User` | — |
| `POST /api/auth/login` | `User`, `Tenant` | C: `Session`; U: `User`; D: `Session` | — |
| `POST /api/auth/support-login` | `SupportSession`, `SupportGrant`, `Tenant`, `PlatformUser`, `Session` | C: `SupportAccessLog`; U: `SupportSession`; D: `SupportSession` | 409, kui on tavasessioon |
| `POST /api/auth/logout` | — | D: `Session`, `SupportSession` | — |
| `POST /api/auth/forgot` | `User`, `Tenant` | C: `PasswordToken`; D: `PasswordToken` | — |
| `POST /api/auth/token` | `PasswordToken`, `User`, `Tenant` | — | — |
| `POST /api/auth/set-password` | `PasswordToken`, `User`, `Tenant` | U: `PasswordToken`, `User`; D: `PasswordToken`, `Session` | — |
| `POST /api/auth/password` | `User` | U: `User`; D: `Session`, `PasswordToken` | — |
| `GET /api/admin/users` | `User`, `Session` | — | admin |
| `POST /api/admin/users` | `User` | C: `User`, `PasswordToken`; D: `PasswordToken` | admin |
| `PATCH /api/admin/users/:id` | `User`, `Session` | U: `User`; D: `Session`, `PasswordToken` | admin |
| `DELETE /api/admin/users/:id` | `User` | D: `User`; kaskaad D: `Session`, `ApiKey`, `SupportGrant`, `PasswordToken`, `SupportAccessLog`; nullimine U: `FieldWork`, `WorkEntry`, `Attachment` | admin |
| `POST /api/admin/users/:id/password` | `User` | U: `User`; D: `Session`, `PasswordToken` | admin |
| `POST /api/admin/users/:id/send-link` | `User` | C: `PasswordToken`; D: `PasswordToken` | admin |
| `GET /api/support-grants` | `SupportGrant`, `User` | — | admin |
| `POST /api/support-grants` | `SupportGrant`, `User` | C: `SupportGrant` | admin |
| `POST /api/support-grants/:id/revoke` | `SupportGrant` | U: `SupportGrant`; D: `SupportSession` | admin, mitte tugivaates |
| `GET /api/support-access-log` | `SupportAccessLog` | — | admin |
| `GET /api/api-keys` | `ApiKey` | — | mitte tugivaates |
| `POST /api/api-keys` | `ApiKey` | C: `ApiKey` | kuni 5 võtit |
| `DELETE /api/api-keys/:id` | — | U: `ApiKey` | revokedAt |
| `GET /api/help` | `HelpArticle` | — | — |
| `GET /api/release-notes` | `ReleaseNote`, `User` | — | — |
| `POST /api/release-notes/seen` | — | U: `User` | — |
| `PATCH /api/release-notes/preferences` | — | U: `User` | mitte tugivaates |
| `GET /api/release-notes/unsubscribe` | `ReleaseNoteDelivery` | U: `User` | avalik, token |
| `POST /api/release-notes/unsubscribe` | `ReleaseNoteDelivery` | U: `User` | avalik, token |
| `POST /api/landing/event` | — | C: `LandingEvent` | avalik |
| `POST /api/landing/interest` | — | C: `InterestRequest` | avalik |
| `POST /mcp/<võti>` | `ApiKey`, `User`, `Tenant`, `TenantLicense`, `PlatformSetting`, `Season`, `FieldSeason`, `Crop`, `FieldSeasonRestriction`, `FieldWork`, `WorkType`, `FieldWorkLine`, `WorkEntry`, `WorkEntryLine`, `Article`, `PriaPlantProtectionProduct`, `PriaPlantProtectionUse`, `PriaRegistrySync`, `ArticleStock`, `Warehouse`, `PriaActivitySync`, `PriaYearState`, `PriaField`, `PriaClassifier`, `PriaFertilizer`, `PriaVariety`, `CropVariety`, `RelatedParty`, `SprayWeatherRule`, `WeatherForecastCell`, `VehicleTrip`, `VehicleTripField`, `VehicleTripGap`, `DeviceAssignment`, `ImplementAssignment`, `Vehicle`, `Implement`, `Field`, `FieldCadastralParcel`, `CadastralParcel`, `HarvestLot`, `Attachment`, `SoilSample`, `HarvestLotCost`, `HelpArticle`, `ArticleCategory`, `StockDocumentLine`, `StockDocument`, `HarvestLotWeighing`, `HarvestLotWeighingField`, `HarvestLotField`, `GrainLoad`, `PointOfInterest`, `SalesInvoice`, `SalesInvoiceLine`, `WorkTemplate`, `WorkTemplateItem`, `TelemetryDevice`, `WeatherPoint`, `WeatherDaily` | C: `Season`, `FieldWork`, `FieldWorkLine`, `WorkEntry`, `WorkEntryLine`, `Article`, `ArticleStock`, `Warehouse`, `RelatedParty`, `WeatherForecastCell`, `HarvestLot`, `HarvestLotCost`, `ArticleCategory`, `StockDocumentLine`, `StockDocument`, `HarvestLotWeighing`, `HarvestLotWeighingField`, `HarvestLotField`, `SalesInvoice`, `SalesInvoiceLine`, `WeatherPoint`; U: `ApiKey`, `FieldSeason`, `Crop`, `FieldWork`, `WorkEntry`, `WorkEntryLine`, `Article`, `Warehouse`, `RelatedParty`, `WeatherForecastCell`, `HarvestLot`, `HarvestLotCost`, `StockDocumentLine`, `StockDocument`, `HarvestLotWeighing`, `HarvestLotField`, `GrainLoad`, `SalesInvoice`; D: `FieldWork`, `FieldWorkLine`, `ArticleStock`, `HarvestLot`, `HarvestLotCost`, `StockDocumentLine`, `StockDocument`, `HarvestLotWeighing`, `HarvestLotWeighingField`, `HarvestLotField`, `SalesInvoiceLine`; kaskaad D: `FieldWorkLine`, `StockDocumentLine`, `Attachment`, `GrainLoad`, `HarvestLotWeighing`, `HarvestLotWeighingField`, `HarvestLotField`, `HarvestLotCost` | kõigi AI tööriistade koond; detail jaotises „AI ühendus“ |
| `GET /upload/<token>` | `ApiKey`, `User`, `TenantLicense` | — | lehe kuvamine |
| `POST /upload/<token>` | `ApiKey`, `User`, `TenantLicense`, `WorkEntry`, `StockDocument`, `SalesInvoice`, `SoilSample`, `Vehicle`, `Implement`, `Article` | C: `Attachment`; U: `SoilSample` | fail tokenis olevale kirjele |

Platvormi API (`src/server/platformApi.ts`, `platformAuth.ts`; ainult platvormi hostil):

| Meetod + tee | Tabelid R | Tabelid C/U/D | Märkus |
|---|---|---|---|
| `POST /api/platform/auth/login` | `PlatformUser` | C: `PlatformSession`, `PlatformAuditLog`; U: `PlatformUser`; D: `PlatformSession` | — |
| `POST /api/platform/auth/logout` | — | D: `PlatformSession` | — |
| `GET /api/platform/auth/me` | `PlatformSession`, `PlatformUser` | — | — |
| `GET /api/platform/tenants` | `Tenant`, `TenantLicense`, `User`, `Field`, `FieldSeason` | — | — |
| `POST /api/platform/tenants` | `CatalogCrop`, `CatalogCropVariety`, `CatalogWorkType` | C: `Tenant`, `RelatedParty`, `TenantLicense`, `Crop`, `CropVariety`, `WorkType`, `ArticleCategory`, `User`, `PasswordToken`, `PlatformAuditLog`; U: `Tenant`; D: `PasswordToken` | — |
| `GET /api/platform/tenants/:id` | `Tenant`, `TenantLicense`, `User`, `Field`, `FieldSeason`, `SupportGrant` | — | — |
| `PATCH /api/platform/tenants/:id/license` | `Tenant`, `TenantLicense` | C: `TenantLicense`, `PlatformAuditLog`; U: `TenantLicense` | — |
| `POST /api/platform/tenants/:id/suspend ja /activate` | `Tenant` | C: `PlatformAuditLog`; U: `Tenant`; D: `Session` | sessioonid kustutatakse peatamisel |
| `DELETE /api/platform/tenants/:id` | `Tenant` | C: `PlatformAuditLog`; D: `Season`, `CadastralParcel`, `Field`, `FieldSeason`, `RelatedParty`, `FieldCadastralParcel`, `FieldSeasonRestriction`, `PointOfInterest`, `Vehicle`, `Implement`, `TelemetryDevice`, `DeviceOwnership`, `DeviceAssignment`, `VehicleTrip`, `VehicleTripField`, `VehicleTripGap`, `TripImportState`, `ImplementAssignment`, `Crop`, `CropVariety`, `SoilSample`, `Attachment`, `ArticleCategory`, `WorkType`, `Article`, `WorkTemplate`, `WorkTemplateItem`, `FieldWork`, `FieldWorkLine`, `WorkEntry`, `WorkEntryLine`, `Warehouse`, `StockDocument`, `StockDocumentLine`, `ArticleStock`, `HarvestLot`, `HarvestLotWeighing`, `HarvestLotWeighingField`, `HarvestLotField`, `GrainLoad`, `HarvestLotCost`, `User`, `SupportGrant`, `SupportAccessLog`, `TenantLicense`, `SprayWeatherRule`, `TenantWeatherCredential`, `PriaField`, `PriaActivitySync`, `PriaYearState`, `SalesInvoice`, `SalesInvoiceLine`, `Tenant`, `SupportSession`; kaskaad D: `Session`, `ApiKey`, `PasswordToken` | kõik tabelid, millel on ettevõtte veerg |
| `POST /api/platform/tenants/:id/support-session` | `Tenant`, `SupportGrant` | C: `SupportSession`, `PlatformAuditLog` | — |
| `POST /api/platform/tenants/:id/resend-invite` | `Tenant`, `User` | C: `PasswordToken`, `PlatformAuditLog`; D: `PasswordToken` | — |
| `GET /api/platform/audit` | `PlatformAuditLog`, `PlatformUser` | — | — |
| `GET /api/platform/devices ja /devices/registrations` | `TelemetryDevice`, `Tenant`, `DeviceOwnership` | — | — |
| `POST /api/platform/devices/:id/release` | `TelemetryDevice` | C: `PlatformAuditLog`; U: `TelemetryDevice`, `DeviceOwnership` | — |
| `GET /api/platform/weather` | `WeatherPoint`, `FieldSeason`, `TenantWeatherCredential`, `TenantLicense`, `Tenant` | — | — |
| `POST /api/platform/weather/:id/reload` | `WeatherPoint`, `TenantWeatherCredential`, `TenantLicense`, `Tenant`, `FieldSeason` | C: `WeatherDaily`; U: `WeatherPoint`, `TenantWeatherCredential`; D: `WeatherDaily` | auditilogisse ei kirjutata |
| `GET /api/platform/pria` | `PlatformSetting`, `PriaRegistrySync` | — | — |
| `PUT /api/platform/pria/settings ja POST /pria/test` | `PlatformSetting` | C: `PlatformSetting`; U: `PlatformSetting` | — |
| `POST /api/platform/pria/registries/reload` | `PriaRegistrySync`, `PriaPlantProtectionProduct`, `PlatformSetting` | C: `PriaRegistrySync`, `PriaVariety`, `PriaFertilizer`, `PriaPlantProtectionProduct`, `PriaPlantProtectionUse`, `PriaClassifier`; U: `PriaRegistrySync`, `PriaVariety`, `PriaFertilizer`, `PriaPlantProtectionProduct`, `PriaClassifier`; D: `PriaPlantProtectionUse`, `PriaClassifier` | klassifikaatorid ainult X-tee ühendusega |
| `GET /api/platform/catalog` | `CatalogCrop`, `CatalogCropVariety`, `CatalogWorkType` | — | — |
| `POST /api/platform/catalog/crops ja PATCH /crops/:id` | `CatalogCrop` | C: `CatalogCrop`, `PlatformAuditLog`; U: `CatalogCrop` | — |
| `DELETE /api/platform/catalog/crops/:id` | `CatalogCrop` | C: `PlatformAuditLog`; D: `CatalogCrop`; kaskaad D: `CatalogCropVariety`, `CatalogWorkTemplate`, `CatalogWorkTemplateItem` | — |
| `POST, PATCH, DELETE /api/platform/catalog sordid` | `CatalogCrop`, `CatalogCropVariety` | C: `CatalogCropVariety`, `PlatformAuditLog`; U: `CatalogCropVariety`; D: `CatalogCropVariety` | — |
| `POST, PATCH, DELETE /api/platform/catalog/work-types` | `CatalogWorkType` | C: `CatalogWorkType`, `PlatformAuditLog`; U: `CatalogWorkType`; D: `CatalogWorkType`; kaskaad D: `CatalogWorkTemplateItem` | — |
| `GET /api/platform/help` | `HelpArticle` | — | — |
| `PUT /api/platform/help/:key` | — | C: `HelpArticle`, `HelpArticleVersion`, `PlatformAuditLog`; U: `HelpArticle`; D: `HelpArticle`, `HelpArticleVersion` | — |
| `GET /api/platform/help/:key/versions ja /versions/:id` | `HelpArticleVersion` | — | — |
| `POST /api/platform/help/:key/versions/:id/restore` | `HelpArticleVersion` | C: `HelpArticleVersion`, `HelpArticle`, `PlatformAuditLog`; U: `HelpArticle`; D: `HelpArticleVersion`, `HelpArticle` | — |
| `GET, PUT, DELETE /api/platform/mcp-instructions` | `PlatformSetting` | C: `PlatformSetting`, `PlatformAuditLog`; U: `PlatformSetting`; D: `PlatformSetting` | — |
| `GET /api/platform/release-notes, /:id ja /:id/deliveries` | `ReleaseNote`, `ReleaseNoteDelivery`, `User`, `Tenant` | — | — |
| `POST /api/platform/release-notes ja PUT /:id` | `ReleaseNote`, `ReleaseNoteDelivery` | C: `ReleaseNote`, `PlatformAuditLog`; U: `ReleaseNote` | — |
| `DELETE /api/platform/release-notes/:id` | `ReleaseNote` | C: `PlatformAuditLog`; D: `ReleaseNote`; kaskaad D: `ReleaseNoteDelivery` | — |
| `POST /api/platform/release-notes/:id/publish ja /send-email` | `ReleaseNote`, `Tenant`, `User`, `ReleaseNoteDelivery` | C: `ReleaseNoteDelivery`, `PlatformAuditLog`; U: `ReleaseNote` | saadab taustaprotsess |
| `POST /api/platform/release-notes/:id/retry-failed` | `ReleaseNote` | C: `PlatformAuditLog`; U: `ReleaseNoteDelivery` | — |
| `POST /api/platform/release-notes/:id/test-email` | `ReleaseNote` | — | saadab kirja |
| `GET /api/platform/landing/stats` | `LandingEvent` | — | — |
| `GET /api/platform/interest` | `InterestRequest` | — | — |
| `PATCH /api/platform/interest/:id` | `InterestRequest` | C: `PlatformAuditLog`; U: `InterestRequest` | — |
| `DELETE /api/platform/interest/:id` | — | C: `PlatformAuditLog`; D: `InterestRequest` | — |

## CRUD-maatriks

Koondatud eelmiste jaotiste tabelitest. Kaskaad ja nullimine on sees (D ja U). Kui jaotis viitab teisele jaotisele („vt …“), on tabelid kirjas ainult viidatud jaotise veerus.

Veerud: **Põld** (Põllu infokast kaardil ja selle dialoogid), **Tööd** (Põllutööd ja finantsid), **TKV** (Taimekaitse kontroll), **Ladu** (Laoarvestus); ülejäänud veerud on jaotise nimega.

| Tabel | Täna | Kaart | Põld | Hooaj | Põllud | Kult | Külv | Tööd | PRIA | TKV | Ladu | Tehn | Tar | Ilm | Isik | Man | Konto | Juh | AI | Platv | Aval |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| `Season` |  | R | RC | RCU | RC | R | RC | RC | R |  | RC |  |  |  | R |  |  |  | RC | D |  |
| `CadastralParcel` |  |  | CU |  |  |  | CU |  |  |  |  |  |  |  |  |  |  |  | R | D |  |
| `Field` | R | R | RU | R | RCUD | R | RU | R | R |  | R | R |  | R | R |  |  |  | R | RD |  |
| `FieldSeason` | R | R | RCU | RC | RCUD | RU | RCU | RU | RU | R | RU | R |  | RU | R | R |  |  | RU | RD |  |
| `RelatedParty` | R |  | R |  | RC |  | R | R | R |  | RU |  |  |  | RCUD | R |  |  | RCU | CD |  |
| `FieldCadastralParcel` |  |  | RCUD | RC | RUD |  | RCUD |  |  |  |  |  |  |  | RU |  |  |  | R | D |  |
| `FieldSeasonRestriction` | R | R | RCD |  | RD |  |  | R |  | R |  |  |  |  |  |  |  |  | R | D |  |
| `PointOfInterest` |  | R |  |  |  |  |  | R |  |  | R | R | RCUD |  |  |  |  |  | R | D |  |
| `Vehicle` | R | R | R |  |  |  |  | R |  |  | U | RCUD |  |  |  | R |  |  | R | D |  |
| `Implement` | R | R | R |  |  |  |  | R |  |  | U | RCUD |  |  |  | R |  |  | R | D |  |
| `TelemetryDevice` |  | R |  |  |  |  |  | R |  |  |  | RCUD |  |  |  | R |  |  | R | RUD |  |
| `DeviceOwnership` |  | R |  |  |  |  |  | R |  |  |  | RCU |  |  |  |  |  |  |  | RUD |  |
| `DeviceAssignment` | R | R |  |  |  |  |  | R |  |  |  | RCUD |  |  |  | R |  |  | R | D |  |
| `VehicleTrip` | R |  |  |  |  |  |  | R |  |  |  | RUD |  |  |  |  |  |  | R | D |  |
| `VehicleTripField` | R |  |  |  | D |  |  | R |  |  |  | RCUD |  |  |  |  |  |  | R | D |  |
| `VehicleTripGap` | R |  |  |  |  |  |  |  |  |  |  | RCUD |  |  |  |  |  |  | R | D |  |
| `TripImportState` |  |  |  |  |  |  |  |  |  |  |  | RUD |  |  |  |  |  |  |  | D |  |
| `ImplementAssignment` | R | R |  |  |  |  |  | R |  |  |  | RCUD |  |  |  | R |  |  | R | D |  |
| `Crop` | R |  | R |  | R | RCUD | R | R |  | R | R |  |  | R |  |  |  |  | RU | CD |  |
| `CropVariety` | R |  | R |  | R | RCUD | R | R | RU |  | RCU | R |  |  | R |  |  |  | R | CD |  |
| `SoilSample` |  | RU | RU |  | RCU |  |  | R |  |  |  |  |  |  |  | R |  |  | RU | D |  |
| `Attachment` |  | R | RCUD |  | R |  |  | RCUD |  |  | RCUD | RCUD |  |  |  | RCUD | U |  | RCD | D |  |
| `ArticleCategory` |  |  |  |  | RC |  |  | RC |  |  | RCUD | RC |  |  | RC |  |  |  | RC | CD |  |
| `WorkType` | R | R | R |  | RC |  |  | RCUD | R | R | R | R |  |  |  | R |  |  | R | CD |  |
| `Article` | R |  |  |  | RCU | RU |  | RCU | RU | R | RCUD | RCU |  |  | RCU | R |  |  | RCU | D |  |
| `WorkTemplate` |  |  |  |  |  | D |  |  |  |  |  |  |  |  |  |  |  |  | R | D |  |
| `WorkTemplateItem` |  |  |  |  |  | D |  | D |  |  |  |  |  |  |  |  |  |  | R | D |  |
| `FieldWork` | R | R | R |  | RCUD | R |  | RCUD | R | R | R | R |  | R | R | RCU | U |  | RCUD | D |  |
| `FieldWorkLine` | R |  | R |  | RCD |  |  | RCD |  | R | RU | R |  |  |  |  |  |  | RCD | D |  |
| `WorkEntry` | R | R | R |  | RC | RU | R | RCUD | RU | R | RU | RU |  | R | R | RC | U |  | RCU | D |  |
| `WorkEntryLine` | R |  | R |  | RCU | RU | R | RCUD | R | R | RU | RU |  |  | R |  |  |  | RCU | D |  |
| `Warehouse` | R | R |  |  | RCU | RCU |  | RC |  |  | RCUD |  | RU |  |  | RCU |  |  | RCU | D |  |
| `StockDocument` |  |  |  |  | R | R |  | R |  |  | RCUD |  |  |  | R | R |  |  | RCUD | D |  |
| `StockDocumentLine` |  |  |  |  | RU | RU |  | RU |  |  | RCUD |  |  |  |  | R |  |  | RCUD | D |  |
| `ArticleStock` | R |  |  |  | CD | RCD |  | RCD |  |  | RCD | R |  |  | R |  |  |  | RCD | D |  |
| `HarvestLot` |  |  | R |  | R | RUD |  | RCU |  |  | RCUD |  |  |  |  |  |  |  | RCUD | D |  |
| `HarvestLotWeighing` |  |  |  |  | R | RU |  | R |  |  | RCUD |  |  |  |  |  |  |  | RCUD | D |  |
| `HarvestLotWeighingField` |  |  |  |  | D |  |  | R |  |  | RCD |  |  |  |  |  |  |  | RCD | D |  |
| `HarvestLotField` |  |  |  |  | D | RUD |  | D |  |  | RCD |  |  |  |  |  |  |  | RCUD | D |  |
| `GrainLoad` |  |  |  |  |  |  |  |  |  |  | RCUD |  |  |  |  |  |  |  | RUD | D |  |
| `HarvestLotCost` |  |  |  |  | RU | RU |  | RU |  |  | RCUD |  |  |  |  |  |  |  | RCUD | D |  |
| `User` | RU |  |  |  |  |  |  |  | U |  |  |  |  |  |  | R | RCUD | RU | R | RCD |  |
| `Session` |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  | RCUD |  |  | D | R |
| `ApiKey` |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  | D |  | RCU | D |  |
| `SupportGrant` |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  | RCUD |  |  | RD |  |
| `SupportAccessLog` |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  | RCD |  |  | D |  |
| `PasswordToken` |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  | RCUD |  |  | CD |  |
| `Tenant` | R |  |  |  |  |  |  |  | RU |  |  |  |  | R |  |  | R |  | R | RCUD |  |
| `TenantLicense` |  |  |  |  |  |  |  |  |  |  |  |  |  | R |  |  | R |  | R | RCUD |  |
| `PlatformUser` |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  | R |  |  | RU |  |
| `PlatformSession` |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  | RCD |  |
| `PlatformAuditLog` |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  | RC |  |
| `SupportSession` |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  | RUD |  |  | CD |  |
| `HelpArticle` |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  | R | R | RCUD |  |
| `HelpArticleVersion` |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  | RCD |  |
| `PlatformSetting` | R |  |  |  |  |  |  |  | R |  |  |  |  |  |  |  | R |  | R | RCUD |  |
| `ReleaseNote` |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  | R |  | RCUD |  |
| `ReleaseNoteDelivery` |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  | RU |  | RCUD |  |
| `CatalogCrop` |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  | RCUD |  |
| `CatalogCropVariety` |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  | RCUD |  |
| `CatalogWorkType` |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  | RCUD |  |
| `CatalogWorkTemplate` |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  | D |  |
| `CatalogWorkTemplateItem` |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  | D |  |
| `LandingEvent` |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  | R | CD |
| `InterestRequest` |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  | RUD | CD |
| `WeatherPoint` |  |  | R |  | R |  |  |  |  |  |  |  |  | RCU |  |  |  |  | RC | RU |  |
| `WeatherForecastCell` | RCU |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  | RCU |  |  |
| `SprayWeatherRule` | RCUD |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  | R | D |  |
| `WeatherDaily` |  |  | R |  | R |  |  |  |  |  |  |  |  | RCD |  |  |  |  | R | CD |  |
| `TenantWeatherCredential` |  |  |  |  |  |  |  |  |  |  |  |  |  | RCUD |  |  |  |  |  | RUD |  |
| `PriaField` | R |  |  |  |  |  |  |  | RCUD |  |  |  |  |  |  |  |  |  | R | D |  |
| `PriaActivitySync` | R |  |  |  |  |  |  | RUD | RCU |  |  |  |  |  |  |  |  |  | R | D |  |
| `PriaYearState` | R |  |  |  |  |  |  |  | RCU |  |  |  |  |  |  |  |  |  | R | D |  |
| `PriaPlantProtectionProduct` | R |  |  |  |  |  |  | R | R | R | R | R |  |  | R |  |  |  | R | RCU |  |
| `PriaPlantProtectionUse` | R |  |  |  |  | R |  | R |  | R | R |  |  |  |  |  |  |  | R | CD |  |
| `PriaFertilizer` | R |  |  |  |  |  |  | R | R |  | R | R |  |  | R |  |  |  | R | CU |  |
| `PriaVariety` | R |  |  |  |  | R |  | R | R |  | R | R |  |  | R |  |  |  | R | CU |  |
| `PriaClassifier` | RC |  |  |  | RC |  |  | RC | RCUD |  | RC |  |  |  |  |  |  |  | RC | CUD |  |
| `PriaRegistrySync` | R |  |  |  |  | R |  | R | RCU | R | R |  |  |  |  |  |  |  | R | RCU |  |
| `SalesInvoice` |  |  |  |  |  |  |  |  |  |  | RCUD |  |  |  | R | R |  |  | RCU | D |  |
| `SalesInvoiceLine` |  |  |  |  |  |  |  |  |  |  | RCUD |  |  |  |  |  |  |  | RCD | D |  |
| tsdb `measurements` |  | R |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |

## Rakenduse käivitusel laetavad andmed

`AuthGate` küsib kõigepealt `GET /api/auth/me`. Seejärel laeb `App.tsx` pärast `GET /api/status` vastust („connected“) paralleelselt järgmised andmed ja hoiab neid App-taseme olekus. Vaated saavad need omaduste (props) kaudu; isikute, masinate, haakeriistade, seadmete, nende seoste ja hooaegade salvestamisel ning kõigil kustutamistel uuendatakse olekut alles pärast serveri kinnitust (vea korral näidatakse teadet ja vorm jääb avatuks); põldude, kultuuride ja muude asukohtade salvestamisel uuendatakse olekut kohe ja päring saadetakse taustal. Väljalasketeated (`GET /api/release-notes`) laetakse käivitusel eraldi.

| Andmed (olek) | API | Tabelid | Kasutavad vaated |
|---|---|---|---|
| ühenduse seis | `GET /api/status` | `Season` R, `Field` R, `FieldSeason` R, `PointOfInterest` R, `Vehicle` R, `Crop` R | käivituse kontroll (ainult loendused) |
| masterFields | `GET /api/master-fields` | `Field` R, `FieldSeason` R, `FieldWork` R, `RelatedParty` R, `FieldSeasonRestriction` R, `FieldCadastralParcel` R, `CadastralParcel` R, `WorkEntry` R, `WorkEntryLine` R, `Season` R | kaart, põllud, kultuurid, külvikord, isikud, tööd |
| seasons | `GET /api/seasons` | `Season` R | hooaja valik ja hooaegade register |
| rawVehicles, implementsList, devices | `GET /api/fleet?telemetry=0` | `Vehicle` R, `Implement` R, `TelemetryDevice` R, `DeviceAssignment` R, `ImplementAssignment` R, `Attachment` R | kaart, tehnika, sõidud, kanded |
| pois | `GET /api/poi` | `PointOfInterest` R, `Warehouse` R | kaart, taristu |
| parties | `GET /api/parties` | `RelatedParty` R, `FieldCadastralParcel` R, `Field` R, `FieldSeason` R, `WorkEntry` R, `FieldWork` R, `StockDocument` R, `SalesInvoice` R | isikud, operaatori filter, tööd |
| crops | `GET /api/crops` | `Crop` R, `CropVariety` R, `PriaVariety` R | kultuurid, põllu aken |
| soilSamples | `GET /api/soil-samples` | `SoilSample` R, `Attachment` R | kaart, põllu aken |
| releaseNotesData | `GET /api/release-notes` | `ReleaseNote` R, `User` R | kasutajamenüü, teadete aken |

Hiljem (vajadusel) laetavad:

- `GET /api/fleet` (seadmete asukohad ja staatus): kui avatakse kaart masinate kihiga või tehnika vaade (moodul TELEMETRY), ning kihi sisselülitamisel.
- `GET /api/telemetry/history`: sõiduki jälje või esituse avamisel.
- `GET /api/work-types` ja `GET /api/articles` (`ensureWorkRefs`): kande akna esmakordsel avamisel kaardilt.
- Kaardipildid (`GET /api/attachments/map`): kui pildikiht on sees.
- `GET /api/help`: esimese ?-ikooni kuvamisel (kaardil juba kihtide paneelis) ja juhendi avamisel.
- Ülejäänud vaated laevad oma andmed avamisel ise.

## Taustatööd ja laoseisu ümberarvutus

Taustatööd (sõitude import, ilma ja prognoosi laadijad, PRIA registrid, hommikune e-kiri, piirangute arvutus, manuste koristus) on kirjeldatud oma vaate jaotises.

**Laoseisu ümberarvutus** (`src/server/stock.ts`, `recomputeArticleStock`) käib puudutatud artiklite kaupa samas tehingus. Loeb: `Article` R, `ArticleCategory` R, `Warehouse` R, `StockDocument` R, `StockDocumentLine` R, `WorkEntry` R, `WorkEntryLine` R, `FieldWork` R, `FieldSeason` R, `Field` R, `HarvestLot` R, `HarvestLotWeighing` R, `HarvestLotCost` R. Kirjutab: `ArticleStock` CD (artikli read kustutatakse ja luuakse uuesti), `StockDocumentLine` U (FIFO maksumus, ülekande puudujääk, inventuuri vahe, kogus ja summa), `WorkEntryLine` U (ühikuhind), `HarvestLotCost` U (ühikuhind), `Article` U (teisendamatute kanderidade arv), `Warehouse` CU (puuduv põhiladu või põllu ladu). Käivitajad: laokande lisamine, muutmine ja kustutamine (sh inventuur); müügiarve salvestamine ja kustutamine; põllutöö kande lisamine, muutmine ja kustutamine (ka AI ühenduse kaudu); PRIA põlluraamatu import (kõik artiklid); artikli ühiku või vaikimisi lao muutmine ja artiklite asendamine; lao kustutamine; saagipartii lao muutmine, sulgemine, avamine ja kustutamine; kaalumise lisamine, muutmine ja kustutamine; Kevili koormate import ja salvest viiduks märkimine; kauba kuivatuskulu lisamine ja kustutamine; kultuuri vilja muutmisel partiide liitmine.

## Tähelepanekud ja ebakindlused

- **Lugemispäringud, mis kirjutavad:** `GET /api/warehouses` loob puuduva põhilao; `GET /api/articles` loob puuduvad süsteemsed kategooriad ja vaikimisi teenused; PRIA klassifikaatorite lugemine (`loadClassifierIndex`) lisab puuduvad algväärtused; `GET /api/pria/access` salvestab ettevõttele ainsa sobiva PRIA kliendi; `GET /api/weather/points` seob sidumata hooajad ilmaruuduga.
- `CatalogWorkTemplate`, `WorkTemplate` ja `WorkTemplateItem` kuuluvad eemaldatud mallide funktsiooni; rakenduse vaated neid ei loe, `WorkTemplate` ridu loeb veel AI tööriist `list_work_types`.
- `GET /api/field-season-works` on serveris olemas, aga ükski komponent seda ei kutsu.
- Tabelite loetelu põhineb koodi lugemisel, mitte päringute logil. Abifunktsioonide kaudu loetavates tabelites (eriti AI ühenduse lugemistööriistad) võib mõni R puududa.
- PRIA testrežiimis (mock) loevad toomine ja saatmine lisaks `FieldSeason`, `PriaActivitySync` ja `Tenant` tabelit.
- Tsdb päringud (`telemetryAccess.ts`) loevad tabelit `measurements`; tsdb skeemi ennast pole selle dokumendi jaoks üle vaadatud.
