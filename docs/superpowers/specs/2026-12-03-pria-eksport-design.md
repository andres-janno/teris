# PRIA e-põlluraamatusse eksport — 1. etapp: tegevused (disain)

Kuupäev: 2026-12-03
Staatus: teostatud (aseaine vastu); ee-testi kontroll ootab X-tee ligipääsu
Allikas: „E-põlluraamatu X-tee teenused“ v0.12 (PRIA / CGI, 23.09.2026), RIHA `pria-PHT`

## Eesmärk

Teris on põllutööde tõeallikas (vt 2026-10-22 põllu täisvaate disain). Selle etapi
järel saab Terisest saata põllutööde **kanded** PRIA e-põlluraamatusse tegevustena
X-tee REST teenuste kaudu: lisada, üle kirjutada ja kustutada.

### Etapid

1. **See dokument:** X-tee ühendus, PRIA põldude toomine ja sidumine, PRIA
   registrid, kannete saatmine tegevustena, koondvaade.
2. Saagikuste (planeeritud/tegelik saak) saatmine — eraldi disain.
3. (Võimalik) põldude saatmine PRIA-sse — eraldi disain.

### Väljas sellest etapist

Saagikused, põldude lisamine/ülekirjutamine PRIA-s, automaatne saatmine
salvestamisel, AI ühenduse tööriistad PRIA saatmiseks, „Ainult PRIA-s“ tegevuste
import ühe nupuga, niidud.

## Põhiotsused

| Teema | Otsus |
|---|---|
| X-tee | Liikmesust veel pole. Ehitatakse valmis vahetatava ühenduskihiga; kuni ee-test ühenduseni testitakse kohaliku PRIA aseaine vastu. Ligipääsu taotlemine (RIA/PRIA) on kasutaja ülesanne. |
| Ühik | **Üks kanne = üks PRIA tegevus.** Erand: väetamine ja lupjamine lubavad PRIA-s ühte materjali → mitme materjaliga kanne = mitu tegevust (kanne + osa nr). |
| Välja jätmine | Kandel märge „Ära saada PRIA-sse“. Kui saadetud kanne jäetakse välja, kustutatakse tegevus PRIA-st. |
| Saatmise viis | Käsitsi, koondvaatest. Automaatset saatmist pole. |
| Saatja | Iga saatja oma isikukoodiga (`X-Road-UserId`). Õigus kontrollitakse PRIA esindatavate päringust. |
| Põllud | PRIA on põldude allikas; Teris toob ja seob, ei muuda. |
| Registrinumbrid | PRIA avaandmetest (taimekaitsevahendid, väetised, sordid), platvormi tasemel ühised, öine uuendus admin keskkonnas; artiklile/sordile pakutakse vasteid, inimene kinnitab. |
| Puuduvad kohustuslikud väljad | Kande vormis asjakohase töötüübi juures; salvestamist ei takista, koondvaade näitab takistusena. |
| Arhitektuur | Eraldi saatmise seisu tabel + saadetud sisu räsi; muutus = uue sisu räsi ≠ viimati saadetu. |

## Andmemudel

### Seaded

- `User`: `personalCode String?`, `personalCodeCountry String @default("EST")`.
  Kasutaja sisestab profiilis. Ei kuvata teistele kasutajatele.
- `Tenant`: `priaClientId BigInt?` (KHM ID). Täitub esimesel ühendamisel
  esindatavate päringust: valitakse klient, kelle `registrikood` = `Tenant.registryCode`.
  Kui vastet pole või neid on mitu, valib kasutaja loendist.
- Platvormi seaded (admin keskkond): X-tee kliendi alamsüsteem
  (`INSTANCE/CLASS/MEMBER/SUBSYSTEM`), turvaserveri URL, PRIA teenuse ID,
  režiim `mock | xroad`.

### PRIA põllud (ettevõtte põhine)

`PriaField` (`pria_fields`): `tenantId`, `year`, `exchangeId` (UUID, PRIA
`andmevahetuseId`), `fieldNo`, `blockId` (massiiv), `areaHa`, `cropCode`,
`geometry` (Terise koordinaatides, teisendatud EPSG:3301-st), `raw Json`,
`fetchedAt`. Unikaalne: `tenantId + year + exchangeId`.

`FieldSeason` saab: `priaFieldId String?` ja `priaLinkMode` (`AUTO | CONFIRMED | MANUAL`).

### Saatmise seis

`PriaActivitySync` (`pria_activity_syncs`) — üks rida kande osa kohta:

- `tenantId`, `workEntryId String?` (kustutatud kandel `null`; FK `SetNull`),
  `partNo Int` (0 tavaliselt; väetamise/lupjamise materjali järjekord)
- `exchangeId` — Terise genereeritud UUID v4, saadetakse juba lisamisel
- `year`, `priaFieldExchangeId` — kuhu viimati saadeti (kustutamiseks vajalik)
- `sentPayload Json?`, `sentHash String?`, `sentAt`, `sentById`
- `status`: `SENT | ERROR | PENDING_DELETE | DELETED`
- `lastResponse Json?` (PRIA salvestatud/vigane objekt), `lastErrors Json?`
- Unikaalne: `workEntryId + partNo`.

Kanne kustutatakse Terisest → saatmise rida jääb alles staatusega
`PENDING_DELETE`. Kuvatavad staatused (`Valmis saatma`, `Muutunud`, `Puudub andmeid`,
`Välja jäetud`) arvutatakse jooksvalt sisu ehitajast + räsist, neid ei salvestata.

`WorkEntry` saab: `priaExcluded Boolean @default(false)`.

### Kande PRIA väljad

- `WorkEntry`: `priaGrowthStage String?` (taimekaitse kasvufaas, PRIA kood),
  `priaHighPhosphorus Boolean?`, `priaPhosphorusContent Float?`,
  `priaSoilSampleYear Int?` (väetamine). Väetamisviis = olemasolev `method`,
  vormis valik PRIA koodidest (`VAETAMISVIIS`).
- `WorkEntryLine` (külvi sordirida): `priaSeedCertificate String?`,
  `priaTreated Boolean?`, `priaResown Boolean?`, `priaCatchCrop Boolean?`.
  Allakülv tuleb hooaja/rea olemasolevatest andmetest.

### Registrid (platvormi tasemel, ilma `tenantId`-ta, nagu `weather_points`)

- `PriaPlantProtectionProduct` — registreerimisnumber, nimi, liik, toimeaine, `activeInRegister`.
- `PriaFertilizer` — `register_nr`, nimi, liik (`liik_nimi`), N/P/K, `activeInRegister`.
- `PriaVariety` — `srid`, sordinimi, liiginimi, `activeInRegister`.
- `PriaClassifier` — `group` (`TEGEVUS`, `TKV_MATERJAL`, `VAETAMISE_MATERJAL`,
  `SERTIFIKAAT`, `KASVUFAAS`, `VAETAMISVIIS`, `SEIRE_*`, `KULTUURI_TYYP`,
  `SAAGI_TYYP`, `LABOR`, `SORDIREGISTER`, …), `code`, `name`, `extra Json`
  (ühikutel tegevus/kategooria/kokku); `source` (`SEED | PRIA`).
- `PriaRegistrySync` — allika viimane uuendus, ridade arv, viga.

Registrist kadunud kirjet ei kustutata: `activeInRegister = false` (PRIA lubab
varem salvestatud väärtust edasi saata).

`Article` saab: `priaPlantProtectionId?`, `priaFertilizerId?`,
`priaOffRegister Boolean @default(false)`. `CropVariety` saab: `priaVarietyId?`.

## Ühendus

`src/server/pria/transport.ts` — liides `PriaTransport` (GET/POST/PUT/DELETE,
päised `X-Road-Client`, `X-Road-UserId` = riigi 2-täheline kood + isikukood).

- `XRoadTransport` — REST turvaserverile (`{url}/r1/{serviceId}/{path}`).
- `MockPriaTransport` — mälus põllud/tegevused/esindajad; rakendab juhendi kontrolle:
  kuupäevaaken (eelmise aasta 1.07 … järgmise aasta 9.02), algus ≤ lõpp, pindala
  ≤ 2× põllu pindala, kohustuslikud väljad, UUID v4, tundmatu põld (VIGA_014),
  ülekirjutatav puudub (VIGA_018), suletud teenus (VIGA_037, lülitatav).
  Tagastab juhendi kujuga vastused (`success`, `salvestatudTegevused`,
  `vigasedTegevused`, `veateated`).

Režiim valitakse platvormi seadetest; testides alati mock.

Õiguse kontroll: esindatavate päring (`registrikoodRiik`, `registrikood`), tulemus
sessioonis 1 h. Saata võib, kui kliendil on `onSisestamiseOigus`,
`onEsitamineOigus` või `onTaielikVolitus`.

## Sisu ehitaja

`src/server/pria/buildActivity.ts` — puhas funktsioon:
`(kanne, töö, hooajapõld+PRIA seos, read+artiklid+registrid, klassifikaatorid)`
→ `{ parts: PriaActivity[] } | { blockers: string[] }` (blockers eesti keeles,
igaühel viide parandamise kohale: kanne / artikkel / põllu sidumine).

Teisendused:

- **Tegevuse kood:** `WorkType.priaCode` (nimetus) → `TEGEVUS` klassifikaatori kood
  nimetuse järgi. Vaste puudub → takistus.
- **Põld:** `poldAndmevahetuseId` = seotud `PriaField.exchangeId`; seos puudub → takistus.
- **Aeg:** `date` 00:00 ja `dateTo ?? date` 23:59 Tallinna ajas; aknast väljas → takistus.
- **Pindala:** `areaHa ?? hooajapõllu areaHa`.
- **Kogused:** `kogus` = rea `ratePerHa`, `kogusKokku` = `quantity`;
  ühikud kg→`KG_HA`/`KG`, l→`LIITER_HA`/`LIITER`, t→`TONN_HA`/`TONN`, g→`G_HA`/`G`,
  tk→`TK_HA`/`TK` (lubatud ühikud kontrollitakse `yhik` klassifikaatorist).
- **Registritoode:** artiklil registri viide → `materjal` = `TKV_REGISTRIST` /
  `VAETIS_REGISTRIST` / `LUBIVAETIS` + `klfId`. `priaOffRegister` → muu materjal
  vaba nimega. Kumbki puudub → takistus „<artikkel>: puudub PRIA registrinumber“.
- **Töötüübi lisaomadused:**
  - Väetamine: üks materjal tegevuse kohta (mitu rida → mitu osa), N/P/K ained
    (kg/ha), `vaetamisviis` (kohustuslik), `suurFosforiKogus` (kohustuslik;
    tõene → fosfori sisaldus + mullaproovi aasta kohustuslikud).
  - Lupjamine: üks materjal tegevuse kohta.
  - Taimekaitse: materjalid, `kasvufaas` (kohustuslik alates hooajast 2027),
    `teostaja` = kande töötaja nimi (puudub → ettevõtte nimi).
  - Külv: sordid (`sordiRegister`, `klfSortId` sordiregistri sordil, `sordiNimi`,
    `seemneSertifikaat`, `puhis`, `umberkulv`, `allakulv`, `vahekultuur`, kogus);
    puhise materjalid; ümberkülvi korral seiretulemus kohustuslik.
  - Seire: tulemid klassifikaatori koodidena (rea `priaRegister` = seire liik,
    nimi → kood); vaste puudub → takistus.
  - Saagikoristus: `kogusKokku` t, `kultuuriTyyp`, `saagityyp`.
  - Mullaproovi võtmine: `labor`, `tooTeostaja`.
- **Märkused:** kande `notes` (kuni 1500 märki).

Räsi = stabiilselt sorteeritud payload'i SHA-256. Ainult PRIA-sse minevad väljad
mõjutavad räsi (finantskinnitus ei mõjuta; artikli registrinumbri lisamine mõjutab).

## Saatmine

`src/server/pria/sync.ts`:

1. Valitud read rühmitatakse hooaja aasta järgi.
2. Iga osa: seis puudub → **POST** (lisamine, Terise `exchangeId`);
   räsi erineb → **PUT**; `PENDING_DELETE` või kanne välja jäetud → **DELETE**.
   Kui ehitaja annab nüüd vähem osi kui varem saadeti, kustutatakse üleliigsed osad.
3. Vastus: salvestatud → `SENT`, räsi + vastus salvestatakse. Kui PRIA salvestatu
   erineb saadetust (nt PRIA täitis ühiku/toimeaine), kuvatakse info, mitte viga.
   Vigane → `ERROR` + tõlgitud veateade.
4. VIGA_037 või ühenduse/HTTP viga → kogu saatmine katkestatakse, midagi ei
   märgita saadetuks, kasutajale „PRIA ei võta praegu vastu, proovi hiljem“.
5. Kaotsi läinud vastus (seis jäi salvestamata, kuid PRIA võis tegevuse luua):
   enne POST-i korduskatset pärib Teris selle põllu tegevused; kui sama
   `exchangeId` on olemas, tehakse PUT. Duplikaati ei teki. (Juhend ei kirjelda,
   mida PRIA teeb tegevuse POST-iga olemasoleva `andmevahetuseId`-ga — kontrollida ee-testis.)

## Põldude ja olemasolevate tegevuste sidumine

Nupp **„Too PRIA andmed“** (valitud hooaeg):

1. Pärib põllud, salvestab `PriaField` (EPSG:3301 → Terise koordinaadid).
2. Automaatne seos: `blockId == Field.fieldCode` **ja** normaliseeritud
   `fieldNo == FieldSeason.num` **ja** kuju kattuvus (IoU) ≥ 90%.
3. Ainult osaline vaste (number või kuju) → „kinnitada“: kaart kõrvuti, üks klikk.
4. Vasteta mõlemalt poolt → käsitsi valik.
5. Seotud PRIA põld puudub uuel toomisel → seos eemaldatakse, põld vajab sidumist.
6. Pärib PRIA tegevused ja seob kannetega (sama põld, sama tegevuse kood,
   kuupäev ±2 päeva, sama toode — nagu import). Seotud kanne saab PRIA
   `exchangeId` ja `SENT` seisu (räsi PRIA sisust) → kuvatakse „Saadetud“ või
   „Muutunud“. Vasteta PRIA tegevused → loend „Ainult PRIA-s“ (Teris neid ei kustuta).

Hooaja esimene saatmine on lubatud alles pärast vähemalt üht toomist.

## Koondvaade

**Põllutööd → PRIA** (uus vaheleht).

- Päis: hooaja valik; ühenduse seis („Saadad nimega …, õigus …, klient …“ või
  puuduse põhjus + link profiilile); „Too PRIA andmed“ + viimati toodud;
  sidumist vajavate põldude arv + link sidumise paneelile.
- Tabel (rida = kanne/osa): põld, töö, kuupäev, pindala, staatus, põhjus.
  Staatused: Valmis saatma, Muutunud, Saadetud, Viga, Puudub andmeid,
  Kustutamisel, Välja jäetud.
- Filtrid (FilterClear): staatus, põld, töötüüp.
- Märkeruudud, „Saada valitud“, „Saada kõik valmis“; kinnitus
  „Lisatakse N, kirjutatakse üle N, kustutatakse N“.
- Rea klikk avab kande; takistuse link viib puuduva välja juurde.
- Loend „Ainult PRIA-s“.

Kande juures: PRIA staatuse märk ja lüliti „Ära saada PRIA-sse“.

Õigused: vaadet näeb, kes näeb põllutöid; saatmise ja toomise nupud ainult
isikukoodi ja PRIA sisestamise (või kõrgema) õigusega kasutajal.

UI reeglid: kuupäevad pp.kk.aaaa Tallinna ajas, numbrid paremale (`num`,
`formatQty`), identifikaatorid inglise keeles, UI tekst eesti keeles.

## Registrid ja sidumise abivahend

- Öine töö (platvormi tasemel): laeb avaandmete XML-id
  (`avaandmed.agri.ee/avaandmed/taimekaitse/Taimekaitsevahendid.xml`,
  `…/vaetised/vaetised.xml`, `…/sordid/sordid.xml`), uuendab tabeleid.
  Klassifikaatorid X-tee kaudu, kui ühendus on olemas; muidu juhendis loetletud
  koodide algväärtused (`source = SEED`), mis asendatakse esimesel õnnestunud päringul.
- Admin keskkond: allika viimane uuendus, ridade arv, viga, „Uuenda kohe“.
- Artikli vorm: „PRIA register“ otsinguga valik (filtreeritud artikli liigi järgi),
  „Registriväline toode“. Sordi vorm: sordiregistri valik.
- Artiklite vaade: „Seo PRIA registritega“ — nimevasted kindluse järjekorras,
  kinnitus ükshaaval või „kinnita kõik kindlad“.

## Testimine

- Sisu ehitaja: iga töötüüp; kahe väetisega kanne → kaks osa; ühikud;
  registritoode vs registriväline; iga takistus.
- Räsi: finantskinnitus ei muuda; artikli registrinumber muudab.
- Põldude sidumine: täpne vaste, kuju erinev, number erinev, kadunud PRIA põld.
- Saatmine mock-PRIA vastu: lisamine, ülekirjutamine, kustutamine, välja jätmine
  pärast saatmist, osaliselt vigane vastus, VIGA_037, ühenduse viga, kaotsi
  läinud vastus + kordus (duplikaati pole), osade arvu vähenemine.
- Olemasolevate PRIA tegevuste sidumine: impordist tulnud kanded ei lähe POST-ina.
- Avaandmete parserid näidisfailidega.
- ee-test käsitsi kontrollskript (kui ühendus olemas): esindatavad → põllud →
  tegevuse lisamine → ülekirjutamine → kustutamine ühel testkliendil.

## Avatud küsimused väljaspool koodi

- X-tee (ee-test, hiljem ee) liikmesus/alamsüsteem ja turvaserver või teenusepakkuja.
- PRIA teenusele ligipääsu taotlus (`maa@pria.ee`) ja testkliendi andmed.
