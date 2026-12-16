# Hommikune kokkuvõte — disain

Kuupäev: 2026-12-15. Staatus: kinnitatud kasutaja poolt (osad 1–4).

## Eesmärk

Igal hommikul ettevõtte ülevaade: hoiatused, ilm ja pritsimisaknad, tänased ja hilinenud tööd, eilsed tööd ja sõidud. Kättesaadav Terise vaates („Täna“) ja kasutaja soovil e-kirjana.

## Otsused

- Sisu: hoiatused; ilm + pritsimisaknad; tänased/hilinenud tööd; eilsed tööd ja sõidud.
- Kanal: e-kiri + vaade Terises (AI ühenduse tööriist hiljem, mitte selles töös).
- Saajad: iga kasutaja lülitab ise sisse (vaikimisi väljas), valib kellaaja (vaikimisi 06:00) ja „ainult tööpäevadel“.
- Prognoos: Met Norway locationforecast 2.0 (CC BY 4.0, ka äriliseks kasutuseks).
- Pritsimisreeglid: vaikimisi tuul ≤ 4 m/s, puhangud ≤ 7 m/s, sajuta sel ja 2 järgmisel tunnil, 5–25 °C, niiskus ≥ 50 %, aken ≥ 2 järjestikust tundi; ettevõtte admin saab muuta.
- Lähenemine: kokkuvõte koostatakse iga kord värskelt (vaade avamisel, e-kiri saatmise hetkel); ainult prognoos on vahemälus. Kokkuvõtteid ei salvestata.

## 1. Andmed

### Prognoos

- Allikas `https://api.met.no/weatherapi/locationforecast/2.0/complete?lat=&lon=` (koordinaadid ≤ 4 komakohta).
- Tunnised väljad: `air_temperature`, `relative_humidity`, `wind_speed`, `wind_speed_of_gust`, `next_1_hours.details.precipitation_amount`, `next_1_hours.details.probability_of_precipitation` (kui olemas). Kasutatakse ainult tunnise sammuga ridu (täna ja homme); 6-tunnised read jäetakse välja.
- Ruudud: 0,05° ruudustik; põld kuulub ruutu oma keskpunkti järgi; päring ruudu keskpunkti kohta.
- Platvormi tabel (ilma tenant_id-ta) `weather_forecast_cells`: `lat`, `lon` (ruudu keskpunkt, unikaalne paar), `fetchedAt`, `expiresAt`, `lastModified` (tekst, If-Modified-Since jaoks), `hours` (JSON tunniread), `error` ja `errorAt`.
- Vahemälu: uus päring ainult kui `expiresAt` möödas; päringus `If-Modified-Since`; 304 → ainult `expiresAt` uueneb.
- Päringu `User-Agent`: üldine rakenduse tunnus „Teris (teris.ee)“, isikuandmeteta.
- Öine töö ~04:30 Tallinna aja järgi värskendab kõigi aktiivse litsentsiga ettevõtete põldude ruudud; vaade värskendab avamisel aegunud ruudud.
- Allikaviide (Met Norway, CC BY 4.0) vaates ja e-kirjas.

### Kasutaja seaded (`User`)

- `morningSummaryEmail Boolean @default(false)`
- `morningSummaryTime String @default("06:00")` (05:00–09:00 poole tunni kaupa)
- `morningSummaryWeekdaysOnly Boolean @default(true)`
- `morningSummarySentOn DateTime? @db.Date` (Tallinna kuupäev, mil viimati edukalt saadetud)
- Lüliti on lubatud ainult e-posti aadressiga kasutajale.

### Ettevõtte pritsimisreeglid

- Uus ettevõtte tabel `spray_weather_rules` (tenant_id, RLS): `maxWindMs` 4, `maxGustMs` 7, `dryHoursAfter` 2, `minTempC` 5, `maxTempC` 25, `minHumidityPct` 50, `minWindowHours` 2. Rida puudub → vaikimisi väärtused. Muudab ainult admin.

## 2. Kokkuvõtte sisu

Ettevõtte kohta (kõigil kasutajatel sama), Tallinna aeg, plokid järjestuses:

1. **Hoiatused** (ainult kui on; kuni 10 rida + „… ja veel N“, igal real link):
   - punane: taimekaitse punased teated eilsetel/tänastel kannetel ja lähima 7 päeva plaanidel; toode miinuses laos; PRIA saatmine veaga;
   - kollane: üle 7 päeva vanad PRIA-sse saatmata kanded; lähima 7 päeva plaanis taimekaitsetoode, mille luba lõpeb 60 päeva jooksul; registri andmed vanemad kui 14 päeva.
2. **Ilm ja pritsimisaknad**:
   - täna ja homme: temperatuuri vahemik, sademete summa, tuule max ja puhangud (mitme ruudu korral vahemik);
   - pritsimisaknad, kus kõik ruudud sobivad; erinevad ruudud eraldi koos põldude nimedega;
   - kui lähima 7 päeva taimekaitseplaanis on tolmeldajatele ohtlik toode (`pollinatorNightOnly`), selle aknad 22:00–05:00 vahemikus eraldi;
   - akna puudumisel põhjus (nt „tuul üle 4 m/s kogu päeva“).
3. **Tänased ja hilinenud tööd**:
   - tänased plaanitud tööd (põld, tegevus, pindala, toode);
   - hilinenud: plaani lõpp möödas, kanne puudub või tehtud pindala < plaani pindala; käesolev hooaeg ja kuni 30 päeva hilinenud, päevade arvuga (aastavahetusel ka eelmise hooaja kuni 30 päeva hilinenud tööd, kasutaja otsus 16.12.2026); vanemad üks rida „N vanemat tööd ootab“;
   - pooleli: kandeid on, tehtud pindala < plaani pindala.
4. **Eilsed tööd ja sõidud**:
   - eilsed kanded põllu ja tegevuse kaupa (ha, materjalid);
   - sõidud seadme kaupa (km, töötunnid, põllul ha, kütus);
   - kontrollida: sõit põllul ilma kandeta; kanne ilma sõiduta; jälgimata töö märgid;
   - esmaspäeval koos laupäeva ja pühapäevaga, kui kasutajal on „ainult tööpäevadel“ (vaates alati eilne; e-kirjas kasutaja seade järgi).

Tühi plokk → üks rida (nt „Eile kandeid ega sõite polnud“). Prognoos puudub → ilmaploki asemel teade, muu kokkuvõte tuleb.

## 3. Vaade, e-kiri, seaded

- **Vaade**: päises logo kõrval, peamenüü ees nupp „Täna“ (päikeseikoon; kasutaja otsus 16.12.2026) → täisleht „Hommikune kokkuvõte“ (nagu kasutusjuhend). Neli plokki, read lingitud (põld, kanne, töö, sõit, laokaart). Ilmas tunnitabel täna/homme (temp, sademed, tuul, puhangud) ja roheline riba sobivatel tundidel; valik „Kõik põllud“ / ruut (põldude rühm). „Seisuga pp.kk.aaaa HH:MM“ ja „Värskenda“. Olemasolevad ui/ komponendid, hele ja tume teema.
- **E-kiri**: pealkiri „Teris — hommikune kokkuvõte pp.kk.aaaa (Ettevõte)“, punaste hoiatuste korral lõppu „· N hoiatust“. Samad plokid lühemalt (ilm tekstina, ilma tunnitabelita), kuni 10 rida plokis, iga ploki lõpus „Ava Terises“. HTML + tekst, olemasoleva meilimalli stiilis. Lõpus Met Norway viide ja „Loobu kokkuvõttest“ (allkirjastatud link, kehtib 60 päeva, lülitab ilma sisselogimiseta välja).
- **Saatmine**: ajasti iga 5 min; saadab kasutajatele, kellel lüliti sees, e-post olemas, kasutaja aktiivne, ettevõtte litsents aktiivne, kellaaeg käes ja `morningSummarySentOn` ≠ täna; „ainult tööpäevadel“ → laupäeval ja pühapäeval ei saadeta (riigipühi ei arvestata). Tugiligipääsu kasutajatele ei saadeta. Vea korral kuni 3 katset 15 min vahega, edasi logi; `morningSummarySentOn` ainult edukal saatmisel.
- **Seaded**: kasutajamenüüs „Hommikune kokkuvõte“ (lüliti, kellaaeg, ainult tööpäevadel, „Saada proovikiri“ saadab kohe ega muuda `morningSummarySentOn`-i). Ettevõtte seadetes admini jaoks „Pritsimise ilmatingimused“ (7 välja, „Taasta vaikimisi“).
- **Juhend** kohtjuhendi lõik vaatele; **release note** `--area "Kasutajaliides"`.

## 4. Vead ja testimine

### Vead

- Met Norway viga → viimane prognoos, kui ≤ 12 h vana („Prognoos seisuga HH:MM“), muidu „Ilmaprognoosi ei õnnestunud laadida“. 429/403 → 1 h paus kõigile päringutele, logi üks kord. 203 (deprecated) → üks hoiatus päevas logis, andmed kasutusel.
- Põld ilma kujuta → ilmast väljas, muudes plokkides alles.
- Ploki viga → „Seda osa ei õnnestunud koostada“, ülejäänud plokid tulevad; e-kiri läheb, kui vähemalt üks plokk õnnestus.
- Taaskäivitus → `morningSummarySentOn` väldib topelt; järgmine kontroll saadab hilinenud kirjad samal päeval.
- Õigused: kokkuvõte ettevõtte andmetest RLS-iga; prognoosi vahemälu platvormi tasemel; loobumislink ühe kasutaja kohta, allkirjastatud, 60 päeva.

### Testid

- Prognoosi parser päris vastuse väljavõttest (tunniread, puhangud, sademed, 6 h ridade väljajätt).
- Vahemälu: Expires, If-Modified-Since/304, vea korral vana prognoos, 429 paus.
- Pritsimisaken: iga piir (piiril lubatud, nt tuul = 4), vihm 2 h jooksul, minimaalne pikkus, mitme ruudu ühine aken, tolmeldajate öine aken.
- Plokid: hilinenud tööde reeglid (30 päeva, osaline pindala), eilsed sõidud ja kanded, esmaspäev + nädalavahetus, tühjad read, hoiatuste kogumine ja 10 rea piir.
- Saatmine: Tallinna aeg ka suveaja vahetusel, ainult tööpäevadel, topelt mitte, korduskatsed, mitteaktiivne kasutaja/litsents, loobumislink.
- Ettevõtete eraldatus (tenantScope).
- Ekraanipildid light+dark: vaade ja e-kirja HTML.
- Päris kontroll pärast väljalaset: Loisu kokkuvõte; proovikiri kasutaja aadressile ainult tema loal; pritsimisaknad võrreldakse yr.no lehega ühe põllu kohta.

## Väljas

AI ühenduse tööriist, riigipühad, isikupõhine kokkuvõte (ainult minu tööd), push-teated/SMS, kokkuvõtete ajalugu, kahjurite/haiguste riskimudelid.
