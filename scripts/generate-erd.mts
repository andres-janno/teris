// scripts/generate-erd.mts — andmemudeli dokumentatsioon (Mermaid ER-skeemid) Prisma skeemist.
// Käivitus: npm run erd        → kirjutab docs/andmemudel.md
//           npm run erd:check  → ei kirjuta; annab vea, kui dokument ei vasta skeemile (osa npm run release'ist)
// Skeemid jagatakse valdkondade kaupa; teise valdkonna tabel kuvatakse viitena (ainult võti).
import { readFileSync, writeFileSync } from 'node:fs';
import { Prisma } from '@prisma/client';

type Model = (typeof Prisma.dmmf.datamodel.models)[number];
type Field = Model['fields'][number];

// Mudelid loetakse Prisma kliendist — vana klient annaks vaikselt vana dokumendi
const squash = (path: string) => readFileSync(path, 'utf8').replace(/\s+/g, '');
if (squash('prisma/schema.prisma') !== squash('node_modules/.prisma/client/schema.prisma')) {
  console.error('Prisma klient ei vasta failile prisma/schema.prisma. Käivita: npx prisma generate');
  process.exit(1);
}

const models = Prisma.dmmf.datamodel.models;
const byName = new Map(models.map((m) => [m.name, m]));
const tableName = (m: Model) => m.dbName ?? m.name;

interface Domain {
  title: string;
  intro: string;
  models: string[];
  notes?: string[];
  details?: string[]; // vaba markdown (alapeatükid) märkuste järel
}

const DOMAINS: Domain[] = [
  {
    title: 'Põllud, hooajad ja kultuurid',
    intro: 'Põld on püsiv kirje; iga hooaja andmed (pindala, kultuur, piir, saak) on eraldi hooaja põllu kirjes. Katastriüksused seotakse hooaja põlluga koos omandi ja kuludega.',
    models: ['Season', 'Field', 'FieldSeason', 'CadastralParcel', 'FieldCadastralParcel', 'Crop', 'CropVariety', 'SoilSample', 'FieldSeasonRestriction'],
    notes: [
      'Mullaproovid seotakse põlluga massiivi numbri järgi (`fieldCode`) ja kaardil asukoha järgi, mitte võõrvõtmega.',
      'Põllupiirangute read (`field_season_restrictions`) kirjutab ainult taustaarvutus `src/server/restrictions/runner.ts`.'
    ]
  },
  {
    title: 'Põllutööd ja kanded',
    intro: 'Töö on hooaja põllu planeeritud tegevus (PRIA tegevus), plaaniread on planeeritud materjalid normiga. Kanne on tegelikult tehtud töö osa; kande read on tööaeg, masin, kütus, materjalid, saak ja seire leiud.',
    models: ['WorkType', 'FieldWork', 'FieldWorkLine', 'WorkEntry', 'WorkEntryLine', 'WorkTemplate', 'WorkTemplateItem'],
    notes: [
      'Töötüübid = PRIA e-põlluraamatu 29 tegevust (`priaCode`); `shortName` on ettevõtte lühinimi.',
      '`WorkTemplate` ja `WorkTemplateItem` (tööde mallid) on andmebaasis alles, aga rakendus neid enam ei kasuta.'
    ]
  },
  {
    title: 'Artiklid',
    intro: 'Artikkel on kõik, mida põllutöödel kulutatakse või toodetakse: teenused (tööaeg), kulumaterjalid, toodang ja muu kaup. Plaani- ja kanderead, laokanded, saagipartiid ning masinate, haakeriistade ja töötajate teenused viitavad artiklile. Artikkel kuulub kategooriasse, kategooria kuulub gruppi.',
    models: ['ArticleCategory', 'Article'],
    notes: [
      'Kasutajaliidese nimed: ekraanil on ingliskeelse nime tõlge — `ArticleGroup` = **grupp** (filtrinupud Teenus, Kulumaterjal, Toodang, Muu kaup), `article_categories` = **kategooria** (nupp „Kategooriad“), `systemKind` = süsteemne kategooria, `priaRegister` = **PRIA register**, `priaKind` = **PRIA täpsustus** (artiklite tabelis veerg „Täpsustus“ koos terade kultuuriga), `priaSpec` = **PRIA spetsifikatsioon** (seemne kategooria C1, C2 jne), `name` = **nimetus**.',
      'Reeglid (mis väli millisel kategoorial on, mis reale artikli saab panna, teenuse hind, kütuseartikkel): `src/services/articleRules.ts`. Kande artiklite leidmine: `src/server/entryArticles.ts`.'
    ],
    details: [
      '### Grupid (`ArticleGroup`)',
      '',
      '| Grupp | Tähendus | Laoarvestus |',
      '|---|---|---|',
      '| `SERVICE` | Teenus: töötaja, masina, haakeriista või kuivatamise tööaeg. Ühik tavaliselt h, hind artiklil (`price`). | Ei |',
      '| `CONSUMABLE` | Kulumaterjal: seeme, väetis, taimekaitsevahend, kütus, kuivatusõli, kasutaja kategooriad. | Jah (FIFO) |',
      '| `PRODUCE` | Toodang: terad (saagipartii kaalumine võtab lattu hindamata). | Jah |',
      '| `OTHER_GOODS` | Muu kaup (nt edasimüük, varuosad); ainult kasutaja loodud kategooriates. | Jah |',
      '',
      'Kaup = iga grupp peale `SERVICE` (`isGoods`). Kategooriat ei saa teenuse ja kauba vahel ümber tõsta.',
      '',
      '### Kategooriad (`article_categories`)',
      '',
      'Süsteemsed kategooriad luuakse igale ettevõttele automaatselt ja neid ei saa kustutada ega teise gruppi viia; loogika käitub `systemKind` järgi. Kasutaja loodud kategoorial on `systemKind` tühi ja see käitub nagu oma grupi tavaline kategooria. Kategooria nimi on ettevõttes unikaalne; kategooria saab kustutada ainult siis, kui selles pole artikleid.',
      '',
      '| `systemKind` | Kategooria | Grupp | Lisaväljad artiklil | Kasutus |',
      '|---|---|---|---|---|',
      '| `LABOR_TIME` | Töötaja tööaeg | `SERVICE` | `price` | kande tööaja rida |',
      '| `MACHINE_TIME` | Masina tööaeg | `SERVICE` | `price` | kande masina rida |',
      '| `IMPLEMENT_TIME` | Haakeriista tööaeg | `SERVICE` | `price` | kande haakeriista rida |',
      '| `DRYING_TIME` | Kuivatamise tööaeg | `SERVICE` | `price` | saagipartii kuivatuskulu |',
      '| `SEED` | Seeme | `CONSUMABLE` | PRIA (`priaRegister`, `priaKind`, `priaSpec`), sort (`cropVarietyId`) | plaani-/kande materjalirida |',
      '| `FERTILIZER` | Väetis | `CONSUMABLE` | PRIA, N/P/K % | plaani-/kande materjalirida |',
      '| `PLANT_PROTECTION` | Taimekaitsevahend | `CONSUMABLE` | PRIA, toimeaine (`activeIngredient`) | plaani-/kande materjalirida |',
      '| `FUEL` | Kütus | `CONSUMABLE` | vaikimisi ladu (mahuti) | kande kütuserida (oma rida, mitte materjal) |',
      '| `DRYING_OIL` | Kuivatusõli | `CONSUMABLE` | vaikimisi ladu | saagipartii kuivatuskulu |',
      '| `GRAIN` | Terad | `PRODUCE` | kultuur (`cropId`) | saagipartii toodanguartikkel |',
      '',
      'Kaubale saab määrata vaikimisi lao (`defaultWarehouseId`, valikuline; teenusel puudub). PRIA import paneb tundmatud kulumaterjalid kategooriasse „Muu kulumaterjal“ (luuakse vajadusel).',
      '',
      '### Teenused ja hind kandel',
      '',
      '- Igal tööaja kategoorial on üks vaikimisi teenus (`isDefaultService`); puudumisel luuakse see kategooria nimega (ühik h, hind tühi).',
      '- Masinal, haakeriistal ja töötajal (`vehicles`, `implements`, `related_parties`) võib olla oma teenus (`serviceArticleId`) ja oma tunnihind (`hourlyRate`, näeb ainult admin/finants).',
      '- Kande tööaja rea hind: ressursi tunnihind → ressursi teenuse hind → vaikimisi teenuse hind (`pickServicePrice`).',
      '- Kütuserea artikkel: masina vaikimisi kütus (`fuelArticleId`), muidu ettevõtte ainus aktiivne kütus; artiklita kütuserida ei lase kannet kinnitada. Kütus kantakse maha kütuseartikli vaikimisi laost, kulumaterjal kande laost.',
      '- Kande muutmisel jääb teenuse- ja kütusereale vana artikkel ja hind (ajalugu ei muutu tagantjärele).',
      '',
      '### Kaubad ja ladu',
      '',
      '- Laoseis ja väärtus arvutatakse FIFO järgi artikli ja lao kaupa (`article_stock`, vt [Laoarvestus](#laoarvestus)); kande materjali- ja kütuserea `unitPrice` = FIFO hind.',
      '- `unit` on laoühik; laokande read on alati selles ühikus. Ühiku muutmisel teisendatakse read teguriga ja ühikuhind jagatakse sellega (`src/server/articleUnitChange.ts`); saagipartiidega artikli ühikut saab muuta ainult kaaluühikuks.',
      '- `stockIssueCount` — kanderead, mille ühikut ei saa laoühikusse teisendada (laoarvestusest väljas).',
      '',
      '### Asendamine ja kustutamine',
      '',
      '- Asendamine (ühendamine) on lubatud ainult sama kategooria artikliga: kõik viited (plaani-, kande- ja laokande read, kuivatuskulud, ressursside teenused) viiakse sihtartiklile, vana nimi lisatakse sihtartikli `aliases` hulka (PRIA import tunneb selle ära) ja vana artikkel kustutatakse.',
      '- Kasutuses olevat artiklit (plaani-, kande- või laokande read, saagipartii, kuivatuskulu) ei kustutata — see märgitakse mitteaktiivseks. Vaikimisi teenust ei saa kustutada, teise kategooriasse viia ega mitteaktiivseks muuta. Kuivatuskuludega artikli kategooriat ei saa muuta.',
      '- Unikaalsus: nimetus on unikaalne kategooria piires (`tenantId + categoryId + name`).',
      ''
    ]
  },
  {
    title: 'Masinapark, telemeetria ja objektid',
    intro: 'Masinad, haakeriistad ja telemeetriaseadmed. Seadme omand (ettevõttele kuulumise periood) ja paigaldus masinale/haakeriistale on ajaliste kirjetena; telemeetria mõõtmised ise on eraldi telemeetria andmebaasis.',
    models: ['Vehicle', 'Implement', 'TelemetryDevice', 'DeviceOwnership', 'DeviceAssignment', 'ImplementAssignment', 'VehicleTrip', 'VehicleTripField', 'VehicleTripGap', 'TripImportState', 'PointOfInterest'],
    notes: ['Telemeetria (GPS, süüde, kiirus jm) on eraldi TimescaleDB andmebaasis (`measurements`), seotud seadme IMEI kaudu.']
  },
  {
    title: 'Laoarvestus',
    intro: 'Kulumaterjalide laod, laokanded ja laoseisu koond. Põllutöö kande materjalid kantakse maha kande lao (`WorkEntry.warehouseId`) järgi.',
    models: ['Warehouse', 'StockDocument', 'StockDocumentLine', 'ArticleStock', 'HarvestLot', 'HarvestLotWeighing', 'HarvestLotWeighingField', 'HarvestLotField', 'GrainLoad', 'HarvestLotCost', 'SalesInvoice', 'SalesInvoiceLine'],
    notes: [
      '`warehouses` — laod; täpselt üks põhiladu (`isDefault`); valikuline seos huvipunktiga (`poiId`).',
      '`stock_documents` / `stock_document_lines` — laokanded: arvele võtmine (summa km-ta), mahakandmine (põhjus), ülekanne (lähte- ja sihtladu). `fifoCost` ja `shortageQty` arvutab süsteem.',
      '`article_stock` — laoseisu koond materjali ja lao kaupa (kogus, väärtus, hindamata kogus); kirjutab ainult ümberarvutus.',
      '`work_entries.warehouseId` — ladu, kust kande materjalid võetakse (tühi = põhiladu).',
      '`harvest_lots` — saagipartii (hooaeg + kultuur + ladu): koristuskanded viitavad partiile (`work_entries.harvestLotId`); `harvest_lot_weighings` — kaalumised (terade lao sissetulek, hindamata); `harvest_lot_costs` — kuivatuskulud (teenus või kaup); suletud partii jaotab punkri kaalu kanderidadele (`harvestTonnesManual` = käsitsi tonnid).',
      '`sales_invoices` / `sales_invoice_lines` — müügiarved: salvestamine loob laokanded (mahakandmine, `stock_documents.salesInvoiceId`); read võivad viidata Kevili koormale.',
      'FIFO: liikumised arvutatakse iga muudatuse järel materjali kaupa uuesti (`src/server/stock.ts`); põllutöö kande materjalirea `unitPrice` = FIFO hind.'
    ]
  },
  {
    title: 'Ilm',
    intro: 'ERA5-Landi ilmaandmed ruutude (0,1° ruudustik, ~9 km) kaupa. Tabelid `WeatherPoint` ja `WeatherDaily` on **ettevõtteülesed**: neil pole `tenant_id`-d ega RLS-i, sama ruudu põllud kasutavad ühte punkti. Hooaeg seotakse ruuduga (`FieldSeason.weatherPointId`, nullimine kustutamisel), kokkuvõtted arvutatakse päevaandmetest päringu ajal ega salvestu. Tunniprognoos (`WeatherForecastCell`) on samuti ettevõtteülene; pritsimisreeglid ja CDS võti on ettevõttepõhised.',
    models: ['WeatherPoint', 'WeatherDaily', 'TenantWeatherCredential', 'WeatherForecastCell', 'SprayWeatherRule'],
    notes: [
      '**CDS võtme voog:** ilmaandmed on ühised, aga laadimiseks on vaja võtit. Ettevõtte admin salvestab võtme menüüs „Ilmaandmete ühendus“ (`PUT /api/weather/credential`; server kontrollib võtit CDS-is ja salvestab krüpteeritult). Laadija valib punkti jaoks võtme ettevõtete seast, kellel on (a) kehtiv `WEATHER` litsents, (b) selle punktiga seotud hooaegu ja (c) salvestatud võti; järjekord: viimati kasutatud esimesena. 401/403 märgitakse võtme `lastError`-iks ja proovitakse järgmist; edu seab `lastUsedAt`. Kui ühelgi kandidaadil võtit pole, jääb punkti `lastError` = „Ühelgi selle ruudu ettevõttel pole CDS võtit“ ja `failCount` ei kasva. Võtmeid loetakse üle ettevõtete `authDb()` kaudu (BYPASSRLS). Keskkonnamuutuja `CDS_API_KEY` ei kasutata.',
      '`Crop.gddBaseC` ja `CatalogCrop.gddBaseC` (Float, vaikimisi 5): temperatuurisumma (GDD) baas °C; platvormi kataloogist loodud kultuur pärib selle (nt mais 10).'
    ]
  },
  {
    title: 'PRIA',
    intro: 'Põlluraamatu andmevahetus PRIA-ga ja PRIA registrid. Põllud, saatmise seis ja aasta seis on ettevõttepõhised; registrid (taimekaitsevahendid, väetised, sordid, klassifikaatorid) on ettevõtteülesed.',
    models: ['PriaField', 'PriaActivitySync', 'PriaYearState', 'PriaPlantProtectionProduct', 'PriaPlantProtectionUse', 'PriaFertilizer', 'PriaVariety', 'PriaClassifier', 'PriaRegistrySync'],
    notes: [
      'Üks kanne võib PRIA-sse minna mitme osana (`partNo`): väetamisel ja lupjamisel osa materjali kohta, muidu 0. Kande kustutamisel jääb saatmise rida alles (`workEntryId` tühi).',
      'Registrist kadunud toodet ei kustutata, vaid märgitakse `activeInRegister` = false. Taimekaitsevahendi kasutusalad kirjutab laadija iga kord uuesti (`src/server/pria/registries.ts`).'
    ]
  },
  {
    title: 'Manused',
    intro: 'Kõigi manuste ühine tabel. Igal omanikutüübil on oma viiteveerg ja täidetud on täpselt üks (andmebaasi CHECK `attachments_one_owner`). Failid on serveri kettal, tabelis on ainult kirje.',
    models: ['Attachment'],
    notes: ['Laokande ja müügiarve manuseid näeb ainult finantsjuht ja admin.']
  },
  {
    title: 'Isikud, kasutajad ja tugi',
    intro: 'Seotud isikud (töötajad, omanikud, operaatorid, partnerid) ja rakenduse kasutajad. Tugiligipääs lubab teenusepakkujal ettevõtte andmeid ajutiselt vaadata.',
    models: ['RelatedParty', 'User', 'Session', 'PasswordToken', 'SupportGrant', 'SupportAccessLog', 'ApiKey']
  },
  {
    title: 'Platvorm (teenusepakkuja)',
    intro: 'Ettevõtted, litsentsid, platvormi kasutajad, algkataloog uue ettevõtte jaoks, abiartiklid, väljalasketeated ja landing-lehe andmed. Need tabelid ei ole ettevõttepõhised.',
    models: ['Tenant', 'TenantLicense', 'PlatformUser', 'PlatformSession', 'PlatformAuditLog', 'SupportSession', 'HelpArticle', 'HelpArticleVersion', 'ReleaseNote', 'ReleaseNoteDelivery', 'CatalogCrop', 'CatalogCropVariety', 'CatalogWorkType', 'CatalogWorkTemplate', 'CatalogWorkTemplateItem', 'LandingEvent', 'InterestRequest', 'PlatformSetting']
  }
];

// Tabelite lühikirjeldused (Prismas pole /// kommentaare)
const DESCRIPTIONS: Record<string, string> = {
  VehicleTrip: 'Seadme sõit (süüde sisse → välja), tuletatud telemeetriast; põldude ha summa (`areaHa`); muudetav märkus; admin saab sõidu kustutada müraks (`deletedAt`, `deletedBy`) ja taastada, import kustutatud sõitu ei muuda ega loo selle ajale uut',
  VehicleTripField: 'Sõidu osa ühel põllul (hooajal): põllul oldud aeg, ha haakeriista laiusega põllu piires, kütus põllul ja koos teekütuse osaga; haakeriist teabena (mitte FK)',
  VehicleTripGap: 'Kahe järjestikuse kustutamata sõidu vahe, kus on jälgimata töö märke (toide < 6 V, seade vaikis, paagitase langes, asukoht hüppas, CAN mootoritunnid kasvasid); võti järgmine sõit (`nextTripId`); tuletatud impordis; kontrolli märge (`reviewedAt`, `reviewedBy`, `reviewNote`) jääb ümberarvutusel alles, kontrollitud vahet ei kustutata',
  TripImportState: 'Seadme sõitude impordi olek (lõplik kuni, viimane viga, kohtade ja seoste sõrmejälg)',
  WeatherPoint: 'Ilmaruut: keskpunkt (`lat`, `lon`, unikaalne paar), `hasData` (false = üle vee), laetud vahemik (`loadedFrom`, `loadedUntil`), `finalUntil` (kuni selle päevani andmed lõplikud), laadimise olek (`lastAttemptAt`, `lastSuccessAt`, `lastError`, `failCount`)',
  TenantWeatherCredential: 'Ettevõtte oma Copernicuse (CDS) API võti: `tenantId` (unikaalne, üks võti ettevõtte kohta), `cdsKeyEnc` (AES-256-GCM, võti `SECRETS_KEY`; kliendile ei tagastata kunagi), `updatedAt`/`updatedBy` (kes ja millal salvestas), `lastUsedAt` (viimane edukas laadimine), `lastError` (viimane 401/403 selle võtmega)',
  WeatherDaily: 'Punkti päev (võti `pointId` + `date`, Tallinna kalendripäev): `tMin`, `tMax`, `tMean` °C, `precipMm`, `potEvapMm` (Makkinki valem päikesekiirgusest ja keskmisest temperatuurist), `soilMoisture1` (0–7 cm), `soilMoisture2` (7–28 cm), `isFinal` (false = ERA5T esialgne)',
  FieldSeasonRestriction: 'Hooaja põllu piirang: üks rida liigi kohta; pindala põllu sees (kraavil pikkus), põllu sisse jääv kuju, allikad, arvutamise aeg',
  WeatherForecastCell: 'Met Norway tunniprognoos 0,05° ruudu kohta (vahemälu): tunnid, aegumine, viimane laadimisviga',
  SprayWeatherRule: 'Ettevõtte pritsimisreeglid (tuul, puhangud, sademed, temperatuur, niiskus, akna pikkus); rida puudub = vaikeväärtused; muudab ainult admin',
  PriaField: 'PRIA põld aasta kaupa, toodud PRIA päringust: põllu nr, massiiv, pindala, kultuuri kood, piir',
  PriaActivitySync: 'Kande osa PRIA-sse saatmise seis: andmevahetuse ID, viimati saadetud sisu, vastus ja vead',
  PriaYearState: 'Ettevõtte PRIA aasta seis: viimane toomine, ainult PRIA-s olevad tegevused, saatmise lukk',
  PriaPlantProtectionProduct: 'Taimekaitsevahendite registri toode: reg nr, toimeained, loa lõpp, kas registris kehtiv',
  PriaPlantProtectionUse: 'Taimekaitsevahendi kasutusala: kultuur, kahjustajad, kulunorm, kordade arv, intervall, ooteaeg, veekaitse puhver',
  PriaFertilizer: 'Väetiste registri toode: reg nr, liik, N/P/K %',
  PriaVariety: 'Sordiregistri sort: liik, sordilehe staatus',
  PriaClassifier: 'PRIA klassifikaatori väärtus (grupp + kood, nt tegevus, väetamise materjal)',
  PriaRegistrySync: 'Registri laadimise olek allika kaupa: viimane katse ja õnnestumine, ridade arv, viga',
  Attachment: 'Manus (pilt või PDF) ühel omanikul: mullaproov, kanne, masin, haakeriist, artikkel, laokanne või müügiarve',
  HelpArticleVersion: 'Juhendi versioon; alles 50 viimast võtme kohta',
  ReleaseNote: 'Väljalasketeade klientidele: versioon, pealkiri, punktid, olek, e-kirja sihtrühm',
  ReleaseNoteDelivery: 'Väljalasketeate e-kirja saatmisjärjekord ja logi kasutaja kaupa',
  Season: 'Hooaeg (aasta); lukustatud hooaja andmeid ei muudeta',
  Field: 'Põld (püsiv): massiiv, nimi; PRIA põllu nr ja operaator = viimase hooaja omad. Identiteet üle aastate = massiiv + kuju kattuvus (`src/services/fieldIdentity.ts`), mitte number/operaator',
  FieldSeason: 'Põllu hooaja andmed: selle aasta PRIA põllu nr (`num`) ja operaator (`operatorId`), pindala, kultuur, sort, piir (GeoJSON), saak, staatus; `weatherPointId` = lähim ilmaruut (vt [Ilm](#ilm))',
  CadastralParcel: 'Katastriüksus (tunnus, nimi)',
  FieldCadastralParcel: 'Hooaja põllu ja katastriüksuse seos: põllu osa pindala, omand/rent, maamaks, rent',
  Crop: 'Kultuur (ettevõtte register; PRIA kood, talivili, värv, temperatuurisumma baas `gddBaseC`, vaikimisi 5 °C)',
  CropVariety: 'Sort kultuuri all',
  SoilSample: 'Mullaproov (labor, näitajad, lõimis; asukoht punkt/joon)',
  WorkType: 'Töötüüp = PRIA tegevus (29), faas, lühinimi',
  FieldWork: 'Töö (plaan) hooaja põllul: kuupäevad, pindala, viis, teostaja, staatus, allikas',
  FieldWorkLine: 'Töö plaanirida: planeeritud materjal (norm/ha, PRIA atribuudid) või saak',
  WorkEntry: 'Kanne = tehtud töö osa: kuupäev, töötaja, masin, haakeriist, tunnid, kütus, pindala, finantsi olek',
  WorkEntryLine: 'Kande rida: tööaeg, masin, haakeriist, kütus, materjal, saak, seire leid (kogus, ühik, hind)',
  ArticleCategory: 'Artikli kategooria (grupp, süsteemne kategooria)',
  Article: 'Artikkel: teenus (tööaeg) või kaup (kulumaterjal, toodang, muu kaup)',
  WorkTemplate: 'Tööde mall (kasutuseta)',
  WorkTemplateItem: 'Tööde malli rida (kasutuseta)',
  Vehicle: 'Masin (traktor, kombain jm): andmed, amortisatsioon, viimane asukoht, juht',
  Implement: 'Haakeriist (laius, tüüp)',
  TelemetryDevice: 'Telemeetriaseade (IMEI vms); `reportsWhenParked` — saadab ka seisu ajal (sõitude vahedes toite ja vaikimise kontroll)',
  DeviceOwnership: 'Seadme kuulumine ettevõttele ajavahemikus',
  DeviceAssignment: 'Seadme paigaldus masinale/haakeriistale ajavahemikus',
  ImplementAssignment: 'Haakeriista ühendus masinaga ajavahemikus',
  PointOfInterest: 'Objekt (kuivati, ladu, töökoda jm): asukoht, raadius, kontakt',
  Warehouse: 'Ladu (üks põhiladu); valikuline seos huvipunktiga',
  StockDocument: 'Laokanne: arvele võtmine, mahakandmine või ülekanne',
  StockDocumentLine: 'Laokande rida: materjal, kogus, hind, FIFO kulu, hindamata kogus',
  ArticleStock: 'Laoseisu koond materjali ja lao kaupa (kogus, väärtus)',
  HarvestLot: 'Saagipartii: hooaja ja kultuuri koristuse kaalumine ja kuivatus',
  HarvestLotWeighing: 'Partii kaalumine (tonnid, terade lao sissetulek)',
  HarvestLotCost: 'Partii kuivatuskulu (teenus või kaup)',
  HarvestLotWeighingField: 'Kaalumisel olnud vilja põld (vabatahtlik; mitme põllu koorem punkrite järgi)',
  HarvestLotField: 'Märge „Põld kaalutud“ partiis',
  SalesInvoice: 'Müügiarve: ostja, ladu, KM määr; salvestamine loob laokanded',
  SalesInvoiceLine: 'Müügiarve rida: materjal, kogus, hind, summa km-ta; valikuline Kevili koorem',
  GrainLoad: 'Kevili koorem (import): kaalud, niiskus, kvaliteet; seotud kaalumise või ülekandega',
  RelatedParty: 'Seotud isik/ettevõte: töötaja, omanik, operaator, partner',
  User: 'Rakenduse kasutaja (ettevõtte), rollid',
  Session: 'Kasutaja sessioon',
  PasswordToken: 'Parooli seadmise / kutse token',
  SupportGrant: 'Ettevõtte antud tugiligipääs teenusepakkujale',
  SupportAccessLog: 'Tugiligipääsu logi',
  ApiKey: 'AI-ühenduse (MCP) võti: räsi, algus, viimane kasutus, tühistamine',
  Tenant: 'Ettevõte (klient)',
  TenantLicense: 'Ettevõtte litsents ja moodulid',
  PlatformUser: 'Teenusepakkuja (admin.teris.ee) kasutaja',
  PlatformSession: 'Platvormi kasutaja sessioon',
  PlatformAuditLog: 'Platvormi tegevuste logi',
  SupportSession: 'Tugiligipääsu sessioon',
  HelpArticle: 'Abiartikkel (kasutusjuhend)',
  CatalogCrop: 'Algkataloogi kultuur (kopeeritakse uuele ettevõttele)',
  CatalogCropVariety: 'Algkataloogi sort',
  CatalogWorkType: 'Algkataloogi töötüüp (PRIA tegevus)',
  CatalogWorkTemplate: 'Algkataloogi mall (kasutuseta)',
  CatalogWorkTemplateItem: 'Algkataloogi malli rida (kasutuseta)',
  LandingEvent: 'Landing-lehe külastuse sündmus',
  InterestRequest: 'Landing-lehe huvipäring',
  PlatformSetting: 'Platvormi seadistus (võti/väärtus, nt AI-ühenduse juhis)'
};

const covered = new Set(DOMAINS.flatMap((d) => d.models));
const missing = models.filter((m) => !covered.has(m.name)).map((m) => m.name);
if (missing.length) throw new Error(`Valdkonnata mudelid: ${missing.join(', ')}`);

const isTenantModel = (m: Model) => m.fields.some((f) => f.name === 'tenantId' && f.kind === 'scalar');
const fkFields = (m: Model) => new Set(m.fields.flatMap((f) => (f.kind === 'object' ? f.relationFromFields ?? [] : [])));
const mermaidType = (f: Field) => (f.kind === 'enum' ? f.type : f.type).replace(/[^A-Za-z0-9_]/g, '');

function attributes(m: Model, keysOnly: boolean): string[] {
  const fks = fkFields(m);
  const isPk = (f: Field) => f.isId || (m.primaryKey?.fields.includes(f.name) ?? false);
  return m.fields
    .filter((f) => f.kind !== 'object')
    .filter((f) => f.name !== 'tenantId' && f.name !== 'createdBy' && f.name !== 'updatedBy')
    .filter((f) => !keysOnly || isPk(f) || fks.has(f.name))
    .map((f) => {
      const keys = [isPk(f) ? 'PK' : null, fks.has(f.name) ? 'FK' : null, f.isUnique ? 'UK' : null].filter(Boolean).join(',');
      // Mermaid ei luba nimes "?"; valikuline väli märgitakse kommentaariga
      const comment = f.isRequired ? '' : ' "valikuline"';
      return `    ${mermaidType(f)}${f.isList ? '[]' : ''} ${f.name}${keys ? ` ${keys}` : ''}${comment}`;
    });
}

// Seos mudeli A väljast (võõrvõti A-s) mudelisse B
interface Rel { from: string; to: string; label: string; optional: boolean; list: boolean }
function relationsOf(m: Model): Rel[] {
  const out: Rel[] = [];
  for (const f of m.fields) {
    if (f.kind !== 'object' || !f.relationFromFields?.length) continue;
    const target = byName.get(f.type)!;
    const back = target.fields.find((x) => x.kind === 'object' && x.relationName === f.relationName && x.type === m.name);
    out.push({ from: m.name, to: target.name, label: f.name, optional: !f.isRequired, list: back?.isList ?? true });
  }
  return out;
}

// Mermaid: B (üks) ||--o{ A (mitu); valikuline võõrvõti → |o
const relLine = (r: Rel) => `  ${r.to} ${r.optional ? '|o' : '||'}--${r.list ? 'o{' : 'o|'} ${r.from} : "${r.label}"`;

function domainDiagram(d: Domain): string {
  const inDomain = new Set(d.models);
  const rels = d.models.flatMap((n) => relationsOf(byName.get(n)!));
  // Teise valdkonna tabelid, millele selle valdkonna tabelid viitavad (või mis viitavad siia)
  const incoming = models.filter((m) => !inDomain.has(m.name)).flatMap(relationsOf).filter((r) => inDomain.has(r.to));
  const refs = new Set([...rels.map((r) => r.to), ...incoming.map((r) => r.from)].filter((n) => !inDomain.has(n)));
  const lines = ['```mermaid', 'erDiagram'];
  for (const n of d.models) {
    const m = byName.get(n)!;
    lines.push(`  ${n} {`, ...attributes(m, false), '  }');
  }
  for (const n of refs) {
    const m = byName.get(n)!;
    lines.push(`  ${n} {`, ...attributes(m, true), '  }');
  }
  for (const r of [...rels, ...incoming]) lines.push(relLine(r));
  lines.push('```');
  return lines.join('\n');
}

function overview(): string {
  const lines = ['```mermaid', 'erDiagram'];
  for (const m of models) for (const r of relationsOf(m)) lines.push(relLine(r));
  lines.push('```');
  return lines.join('\n');
}

function tableIndex(d: Domain): string {
  const rows = d.models.map((n) => {
    const m = byName.get(n)!;
    return `| \`${n}\` | \`${tableName(m)}\` | ${isTenantModel(m) ? 'jah' : '–'} | ${DESCRIPTIONS[n] ?? m.documentation?.replace(/\n/g, ' ') ?? ''} |`;
  });
  return ['| Mudel | Tabel | Ettevõttepõhine | Sisu |', '|---|---|---|---|', ...rows].join('\n');
}

const enumsUsed = Prisma.dmmf.datamodel.enums
  .map((e) => `| \`${e.name}\` | ${e.values.map((v) => `\`${v.name}\``).join(', ')} |`)
  .join('\n');

const doc = [
  '# Andmemudel (ERD)',
  '',
  `Genereeritud skriptiga \`scripts/generate-erd.mts\` failist \`prisma/schema.prisma\` (${new Date().toISOString().slice(0, 10)}). Ära muuda käsitsi — käivita \`npm run erd\` pärast skeemimuudatust.`,
  '',
  'Millised vaated ja komponendid neid tabeleid loevad ja muudavad, vaata [vaated-ja-andmed.md](vaated-ja-andmed.md).',
  '',
  '**Lugemisjuhend**',
  '- `PK` primaarvõti, `FK` võõrvõti, `UK` unikaalne; kommentaar \"valikuline\" tähendab, et väli võib olla tühi.',
  '- Seose sümbolid: `||` täpselt üks, `|o` null või üks, `o{` null või mitu. Seose nimi on võõrvõtme välja nimi.',
  '- Iga ettevõttepõhise tabeli veerg `tenant_id` (ettevõte, Postgres RLS) ning auditiveerud `createdBy`/`updatedBy` on skeemidelt välja jäetud.',
  '- Valdkonna skeemis on teise valdkonna tabelid kuvatud ainult võtmetega.',
  '',
  '## Sisukord',
  ...DOMAINS.map((d, i) => `${i + 1}. [${d.title}](#${d.title.toLowerCase().replace(/[^a-zõäöüšž0-9 ]/g, '').trim().replace(/ +/g, '-')})`),
  `${DOMAINS.length + 1}. [Kõik seosed (ülevaade)](#kõik-seosed-ülevaade)`,
  `${DOMAINS.length + 2}. [Loendid (enum)](#loendid-enum)`,
  '',
  ...DOMAINS.flatMap((d) => [
    `## ${d.title}`,
    '',
    d.intro,
    '',
    tableIndex(d),
    '',
    ...(d.notes?.length ? [...d.notes.map((n) => `- ${n}`), ''] : []),
    ...(d.details ?? []),
    domainDiagram(d),
    ''
  ]),
  '## Kõik seosed (ülevaade)',
  '',
  'Kõik tabelid ja nende seosed ühel skeemil (ilma veergudeta).',
  '',
  overview(),
  '',
  '## Loendid (enum)',
  '',
  '| Loend | Väärtused |',
  '|---|---|',
  enumsUsed,
  ''
].join('\n');

const OUT = 'docs/andmemudel.md';
if (process.argv.includes('--check')) {
  // Genereerimise kuupäev ei loe
  const undated = (t: string) => t.replace(/\(\d{4}-\d{2}-\d{2}\)/, '');
  if (undated(readFileSync(OUT, 'utf8')) !== undated(doc)) {
    console.error(`${OUT} ei vasta andmebaasi skeemile. Käivita: npm run erd ja lisa fail commiti.`);
    process.exit(1);
  }
  console.log(`${OUT} vastab skeemile (${models.length} mudelit)`);
} else {
  writeFileSync(OUT, doc);
  console.log(`${OUT}: ${models.length} mudelit, ${DOMAINS.length} valdkonda`);
}
