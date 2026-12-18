# Saagipartii vili: mitu kultuuri ühes partiis

Kuupäev: 2026-12-18. Kinnitatud kasutajaga vestluses.

## Probleem

Saagipartii on praegu kultuuri ja hooaja kohta. Talioder ja suvioder lähevad aga salve ja Kevilisse ühe odrana, talinisu ja suvinisu ühe nisuna. Kevili koorem („06SÖÖDAODER“, „00NISU“) käib mõlema kultuuri kohta, aga Terises on kaks partiid ja kaal läheb ainult ühte. Seisuga 18.12.2026 on Loisu Agro OÜ-s partiid „Talioder 2026“ (6 kannet, 4 Kevili kaalumist, 103,90 t) ja „Suvioder 2026“ (3 kannet, kaalumisi pole).

## Lahendus

### Kultuuri tunnus „Saagipartii vili“

- Kultuuril on uus vabatekstiväli „Saagipartii vili“ (nt „Oder“). Tühi = kultuuri enda nimi; siis töötab kõik nagu praegu.
- Kultuuri vili: `grainOf(crop) = crop.harvestGrain?.trim() || crop.name`. Võrdlus on tõstutundetu.
- Vormis pakutakse juba kasutatud vilja nimesid.

### Partii = hooaeg + vili

- Hooajal on ühe vilja kohta üks partii. Partii salvestab oma vilja nime (`grainName`); vanadel partiidel täidetakse see kultuuri nimega.
- Partii `cropId` jääb alles „juhtkultuurina“ (esimene kultuur, millega partii loodi). Partii kultuurid = registri kultuurid, mille vili on partii vili.
- Uue partii vaikenimi on „‹vili› ‹aasta›“ (nt „Oder 2026“).
- Teraartikkel on vilja kohta: kui vili = kultuuri nimi, siis senine kultuuri artikkel; muidu „‹vili› terad“ (leitakse nime järgi, puudumisel luuakse).
- Punkriartikkel salvestatakse partiile (`bunkerArticleId`); kultuuri vilja korral „‹vili› punkrid“. Punkrite laoseis leitakse partiide järgi, mille punkriartikkel see on (mitte enam kultuuri järgi). Vanadel partiidel täidetakse senise kultuuri punkriartikliga.
- Partii käsitsi loomisel kontrollitakse, et sama hooaja ja viljaga partiid pole.
- Põllu saagikus arvutatakse endiselt iga põllu enda punkritest; punkri kaal on vilja kõigile põldudele ühine.
- Sulgemise hoiatus „põllud, kus koristuskannet pole“ vaatab kõiki vilja kultuure.
- AI ühenduses valitud partii peab olema põllu hooaja ja vilja partii.

### Vilja muutmine ja partiide liitmine

- Kultuuri vilja muutmisel arvutatakse eelvaade: igal hooajal lahtised partiid, mis muutuvad sama vilja partiideks (kultuuri oma partii ja uue vilja partii). Kui hooajal on neid üle ühe, need liidetakse.
- Enne salvestamist näidatakse liidetavad partiid; salvestus ja liitmine on üks tehing ning toimub kinnituse järel.
- Liitmisel jääb alles partii, millel on kõige rohkem kaalumisi (võrdsel juhul vanim). Sinna tõstetakse koristuskanded, kaalumised (koos Kevili koormatega), kulud ja „Põld kaalutud“ märked. Teised partiid kustutatakse.
- Alles jäänud partii vili = uus vili, nimi = vaikenimi (kui see oli kultuuri vaikenimi). Tera- ja punkriartikkel nimetatakse ümber „‹vili› terad/punkrid“, kui nende nimi oli kultuuri vaikenimi. Liidetud partiide artiklid, mida enam ükski partii ei kasuta ja mille laoseis on 0, muudetakse mitteaktiivseks. Kõigi puudutatud artiklite laoseis arvutatakse uuesti ja kaalutud põldude saagikus arvutatakse uuesti.
- Suletud partiisid ei liideta; eelvaade ütleb, millised suletud partiid jäävad eraldi.
- Kui kultuur viljast eemaldatakse, jäävad tema senised kanded liidetud partiisse (aken hoiatab); tema uued kanded lähevad tema enda vilja partiisse.

### Kevili import

- Koorma kaupa võrreldakse partii vilja nime ja partii kultuuride nimedega. „06SÖÖDAODER“ leiab „Oder 2026“.

### AI ühendus

- `list_crops` näitab kultuuri vilja; partii tööriistad näitavad partii vilja ja kultuure.
- Uus tööriist `set_crop_harvest_grain`: määrab kultuuri vilja; `dryRun` näitab liidetavad partiid, salvestus nõuab finantsõigust.

## Mis ei muutu

PRIA saatmine (kanne jääb põllu kultuuriga), põllu kultuur, külvikord, punkrite veod.

## Andmebaas

- `crops.harvest_grain` (tekst, tühi lubatud), `harvest_lots.grain_name` (tekst, tühi lubatud, täidetakse), `harvest_lots.bunker_article_id` (viide artiklile, tühi lubatud, täidetakse). Muudatus ainult lisab veerge (`db push` ilma andmekaota).
- Täitmisskript kõigile ettevõtetele PLATFORM-ühendusega: `grain_name = kultuuri nimi`, `bunker_article_id = kultuuri punkriartikkel`.

## Testid

- Kahe kultuuriga vili: üks partii, mõlema kultuuri punkrid, ühine punkri kaal, põllupõhine saagikus.
- Liitmine: kanded, kaalumised, kulud, märked liiguvad; artiklid ümber nimetatud ja laoseis õige; suletud partii jääb.
- Punkrite laoseis liidetud partiis (sulgemisel maha kandmine).
- Kevili eelvaade pakub vilja partiid.
- Vilja eemaldamine: uus kanne läheb kultuuri enda partiisse.
- Teine ettevõte ei näe ega muuda.

## Väljas

Partiide lahutamine pärast liitmist; suletud partiide liitmine; liitmine eri hooaegade vahel.
