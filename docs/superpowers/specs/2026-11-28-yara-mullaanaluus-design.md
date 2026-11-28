# Yara/Kevili mullaanalüüsi import — kavand

Kuupäev: 28.11.2026
Seis: kinnitatud kasutajaga vestluses, ootab kirjaliku kavandi ülevaatust.

## Eesmärk

Teris loeb praegu mullaproove ainult PMK proovipunktide SHP ZIP-ist (punkt + 10 näitajat). Teised laborid (esimesena Yara Megalab Kevili PÜ kaudu) annavad CSV, kus:

- asukohta pole — on ainult põllu number (`FIELDREF`) ja proovi nimi (`PLOT_NO` = „Proov 1“); väljal võetakse proov joonena üle põllu;
- näitajaid on rohkem: S, Fe, Mo, Na, Zn, CEC, orgaaniline aine, liiv/tolm/savi %, lõimiseklass;
- PDF-is on labori kultuurikohane hinnang ja võrdlusväärtus iga näitaja kohta.

Teha: Yara CSV import, uued näitajad, valikuline asukoht (punkt või kaardil joonistatav joon), Terise ühtsed värvipiirid kõigile näitajatele, AI ühenduse laiendus.

Väljas: PDF-i ja piltide manused (eraldi rakenduseülene projekt), üldine veergude sidumisega CSV import, käsitsi sisestusvorm.

## Otsused

1. **Asukoht valikuline; joonistatakse kaardil** (punkt või murdjoon). Proov seotakse põlluga põllu numbri järgi.
2. **Värvid Terise ühtsete piiride järgi** kõigile laboritele. Labori hinnang on lisainfo tekstina, värvi ei mõjuta.
3. **Import tunneb ainult teadaolevaid vorminguid**: PMK SHP ZIP (nagu praegu) ja Yara/Megalab CSV (fikseeritud veerunimed). Uus labor = uus parser.
4. **Näitajad eraldi veergudena**, labori hinnangud ühes JSON-väljas.
5. **Asukoht ühes GeoJSON-väljas** (`Point` | `LineString` | null); `lat`/`lng` kaotatakse, olemasolevad 333 PMK punkti tõstetakse ümber.

## Andmemudel (`SoilSample`)

Lisanduvad väljad:

| Väli | Tüüp | Sisu |
|---|---|---|
| `lab` | String | `PMK` / `YARA` (vaikimisi `PMK` olemasolevatele) |
| `orderNo` | String? | labori tellimuse number (Yara `ORDER_NO`) |
| `sampleName` | String? | „Proov 1“ (Yara `PLOT_NO`) |
| `cropName` | String? | kultuur, mille kohta labor hinnangu andis (`CROPNAME_1`) |
| `sampledAt` | DateTime? | proovivõtu kuupäev (Yara CSV-s puudub, parandatav käsitsi) |
| `geometry` | Json? | GeoJSON `Point` või `LineString`, WGS84 |
| `sulphur`, `iron`, `molybdenum`, `sodium`, `zinc` | Float? | mg/kg |
| `cec` | Float? | meq/100 g |
| `organicMatter` | Float? | % (LOI) |
| `sand`, `silt`, `clay` | Float? | % |
| `textureClass` | String? | labori lõimiseklass (CSV-s nt `SALO`, `SASILO`) |
| `labRatings` | Json? | `{ [metricKey]: { reference: number, rating: string } }` |

- `sampleNumber` jääb unikaalseks võtmeks (`tenantId + sampleNumber`); Yara puhul = `ORDER_NO` (nt `KEV1-371/01`), PMK puhul nagu praegu.
- `year`: Yara puhul `DATE_REC` aasta.
- `fieldCode`: Yara `FIELDREF`.
- `lat`, `lng` eemaldatakse pärast andmete ümbertõstmist `geometry`-sse (`{ type: 'Point', coordinates: [lng, lat] }`).
- Migratsioon tehakse prisma migratsiooni + andmete tõstmise SQL-iga; enne pg_dump varukoopia (`PLATFORM_DATABASE_URL`).

**Labori hinnangud CSV-s puuduvad** (on ainult PDF-is). Esimeses versioonis jääb `labRatings` Yara CSV impordil tühjaks; väli on olemas, et hinnangud saaks hiljem lisada (PDF-i lugemine või manuste projekt). UI ja AI näitavad hinnangut ainult siis, kui see on olemas. Vt „Avatud küsimused“.

## Import

- „Laadi mullaproovid“ aken võtab vastu `.zip` (PMK) ja `.csv` (Yara). Vorming tuvastatakse laiendi + päiserea järgi (`ORDER_NO`, `FIELDREF`, `PLOT_NO` olemas).
- Uus parser `src/services/soilSampleCsvParser.ts`: CSV jutumärkidega väljad, punkt kümnenderaldajana, tühi = null. Veerud:
  `pH-KCl`→ph, `Phosphorus (ppm)`→phosphorus, `Potassium (ppm)`→potassium, `Calcium (ppm)`→calcium, `Magnesium (ppm)`→magnesium, `Copper (ppm)`→copper, `Manganese (ppm)`→manganese, `Boron (ppm)`→boron, `Iron (ppm)`→iron, `Molybdenum (ppm)`→molybdenum, `Sodium (ppm)`→sodium, `Sulphur (ppm)`→sulphur, `Zinc (ppm)`→zinc, `C.E.C. (meq/100g)`→cec, `Organic Matter (LOI) (%)`→organicMatter, `Organic Carbon (LOI) (%)`→organicCarbon, `Sand (%)`, `Silt (%)`, `Clay (%)`, `Texture Class`→textureClass.
- Eelvaade: proovide arv, iga proovi põllu seos (põllu nr ja nimi), Terises puuduvad põllu numbrid hoiatusena, „asukoht joonistamata“ märk.
- Kordusimport uuendab (upsert `sampleNumber` järgi) ega kirjuta üle juba joonistatud `geometry`-t ega käsitsi parandatud `sampledAt`-i.
- PMK import kirjutab `lab = 'PMK'` ja `geometry = Point`.

## Põllu aken (`SoilSamplesSection`)

- Proov kuulub põllule: **asukohaga** proov, kui punkt / joone mõni punkt jääb põllu piiridesse (nagu praegu — massiiv võib hõlmata mitut põldu, seega põllu numbrist üksi ei piisa); **asukohata** proov, kui `fieldCode` klapib.
- Kokkuvõtte tabel: rühm = aasta + labor; veerud: proovide arv, pH, P, K, Ca, Mg, Corg, lubjatarve (nagu praegu).
- Proovi real klikk avab proovi kaardi: kõik näitajad Terise värviga; labori hinnang tekstina („Yara: väga madal (võrdlus 15)“), kui olemas; lõimis; proovivõtu kuupäeva muutmine (pp.kk.aaaa, mitte natiivne date); nupud „Joonista asukoht“ / „Muuda asukohta“ / „Eemalda asukoht“.

## Kaart

- Mullaproovide kiht: `Point` ringina (nagu praegu), `LineString` paksu joonena; värv valitud näitaja järgi; tooltip proovi nime ja väärtusega.
- Põllu värv põllu keskmise järgi jääb; keskmisesse lähevad ka asukohata proovid (seos `fieldCode` kaudu — juba praegu nii).
- Näitaja valik rühmades: **Põhitoitained** (pH, P, K, Ca, Mg, S), **Mikroelemendid** (Cu, Zn, B, Mn, Fe, Mo), **Mulla omadused** (Corg, orgaaniline aine, CEC, lubjatarve, vanus).

## Joone joonistamine

- Laiendab olemasolevat „vali asukoht kaardilt“ režiimi (`handleStartPickLocation` App.tsx-is).
- „Joonista asukoht“ → proovi aken peidetakse, kaart suumib põllule, ülal riba: „<proovi nimi>: klõpsa joone punktid · Võta tagasi · Valmis · Tühista“. Esc = tühista.
- 1 punkt + Valmis → `Point`; ≥ 2 punkti → `LineString`.
- Kui geomeetria väljub põllu piiridest: hoiatus, salvestamine lubatud.
- Salvestus: `PATCH /api/soil-samples/:id` `{ geometry }` (null = eemalda); seejärel proovi aken avaneb uuesti.

## Terise värvipiirid

Uued (mg/kg, kui pole märgitud): punane < esimene piir, kollane kuni teine piir, roheline üle selle.

| Näitaja | Punane | Kollane | Roheline |
|---|---|---|---|
| Väävel | < 7 | 7–15 | > 15 |
| Vask | < 2 | 2–4 | > 4 |
| Tsink | < 2 | 2–4 | > 4 |
| Boor | < 0,8 | 0,8–1,6 | > 1,6 |
| Mangaan | < 10 | 10–25 | > 25 |
| Raud | < 25 | 25–50 | > 50 |
| Molübdeen | < 0,3 | 0,3–0,6 | > 0,6 |
| CEC (meq/100 g) | < 8 | 8–15 | > 15 |
| Orgaaniline aine (%) | < 2 | 2–3 | > 3 |

Alus: Yara võrdlusväärtus = rohelise alampiir. Piiriväärtus kuulub madalamasse klassi (olemasolev reegel `väärtus ≤ max`). Tauli vastas (KEV1-371) näide: punased S, Cu, Zn, Mo; kollased B, CEC, orgaaniline aine (proov 4 roheline). Ilma värvita: naatrium, lõimis, liiv/tolm/savi. Olemasolevad piirid (pH, P, K, Ca, Mg, Corg, lubjatarve) ei muutu. Vask, mangaan ja boor saavad värvi ka PMK proovidel (varem salvestatud, aga värvimata).

## AI ühendus

- `list_soil_samples` ja põllu detail: kõik uued väljad, `lab`, `orderNo`, `sampleName`, `cropName`, `sampledAt`, `hasLocation` (`point` / `line` / `none`); iga näitaja juures Terise tase (`low` / `borderline` / `good`) ja labori hinnang, kui olemas.
- Kirjeldusse hoiatus: eri laborite väärtused ei pruugi olla otse võrreldavad (erinev ekstraktsioonimeetod).
- Jääb ainult lugemiseks.

## Testid

- CSV parser: kasutaja näidisfail (4 proovi, KEV1-371/01–04), tühjad väljad, vale päis → selge veateade.
- Värvipiirid uutele näitajatele.
- Põllu seos: `fieldCode` järgi ilma asukohata; joone punkt põllu sees.
- Migratsioon: punkt tõstetakse `geometry`-sse, väärtused säilivad.
- Ekraanipildid (light + dark) põllu aknast, proovi kaardist ja joonistamise režiimist enne „valmis“.

## Väljalase

Read `changelog/unreleased.jsonl`-i:
- `feature`, `Põllud`: „Mullaproove saab laadida ka Yara/Kevili analüüsi CSV-failist, koos väävli, tsingi, CEC, orgaanilise aine ja lõimisega“
- `feature`, `Kaart`: „Mullaproovi asukoha saab kaardile joonistada punkti või joonena“

## Lahendatud küsimused

1. **Labori hinnangud ja proovivõtu kuupäev on ainult PDF-is.** Otsus (28.11.2026): `labRatings` jääb Yara CSV impordil tühjaks, proovivõtu kuupäev sisestatakse proovi kaardil käsitsi. PDF-ist lugemine tuleb koos manuste projektiga.
