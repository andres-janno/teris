# Taimekaitsevahendi kontroll kande ja plaani juures — disain

Kuupäev: 2026-12-15. Staatus: kinnitatud kasutaja poolt (osad 1–4).

## Eesmärk

Taimekaitsekande ja -plaani juures kontrollitakse riigi taimekaitsevahendite registri nõudeid: luba, kultuur, kulunorm, töötluskordade arv ja vahe, ooteaeg, puhvervöönd pinnaveekogust ja tolmeldajate pritsimisaeg. Kontroll **hoiatab, ei keela**: salvestamine ja PRIA-sse saatmine jäävad lubatuks.

## Otsused

- Kõik neli kontrollirühma: kultuur + kulunorm; töötluskorrad + vahe; ooteaeg + luba; puhvervöönd + kellaaeg.
- Rikkumine = hoiatus (punane/kollane), salvestamine lubatud.
- Kultuurivaste: automaatne (nimi + rühm), kultuuril käsitsi muudetav.
- Teated: kandevormil jooksvalt, plaanil, kannete/tööde nimekirjas, AI ühenduses.
- Lähenemine: kontroll arvutatakse serveris iga kord (ei salvestata), üks puhas funktsioon kõigile kasutajatele.

## 1. Andmed

### Allikas

`https://avaandmed.agri.ee/avaandmed/taimekaitse/Taimekaitsevahendid.xml` (sama, mida `src/server/pria/registries.ts` juba laadib tooteteks; ~5,9 MB, 550 toodet, 6252 kasutusala rida, kontrollitud 15.12.2026).

Toote all `Kasutusalad/Kasutusala` read, väljad:

| Väli | Tähendus | Väärtused (vaadeldud) |
|---|---|---|
| `Kasutusala` | kultuur + EPPO kood sulgudes | 327 eri väärtust, nt `Talinisu(TRZAW)`, `Teravili(YCERE)`, `Brokoli (spargelkapsas)(BRSOK)` |
| `Kahjustaja` | kahjustajad `;`-ga | tekst |
| `Kulunorm1` / `Kulunorm2` | min / max | 3045 rida mõlemaga (alati K1 ≤ K2); 198 ainult `Kulunorm1`; `Kulunorm2` üksi = max |
| `Uhik` | normi ühik | `l/ha`, `kg/ha`, `g/ha`, `ml/ha`, `l/t`, `g/m2`, `%-line lahus`, … |
| `KasutamiseKoht` | `Avamaa` / `Kasvuhoone` / `Siseruumid` | |
| `Piirangud` | vaba tekst, laused `;`-ga | puhvrid, tolmeldajate aeg, otsikud |
| `Ooteaeg` | päevi | 2980 real puudub |
| `TootlemiskordiKasvuperioodil` | kordi | arv või vahemik (`1-2`, `5-15`), 27 tühja |
| `TootlemisteIntervall` | päevi | arv või vahemik (`7-14`), 4158 tühja |

Toote tasemel lisaks `TurulelaskmiseLoaLopptahtaeg` (kuupäev).

### Tabelid

- **Uus platvormi tabel** (ilma tenant_id-ta, nagu `pria_plant_protection_products`) `pria_plant_protection_uses`:
  - `productId` → `PriaPlantProtectionProduct` (cascade delete)
  - `cropLabel` (nt „Suvinisu“), `eppoCode` (nt „TRZAS“, võib puududa)
  - `pests` (tekst), `doseMin` (Float?), `doseMax` (Float?), `unit` (String)
  - `place` (String: Avamaa/Kasvuhoone/Siseruumid)
  - `maxApplications` (Int?) — vahemikust **suurem**; tühi → null
  - `minIntervalDays` (Int?) — vahemikust **väiksem**; tühi → null
  - `phiDays` (Int?) — ooteaeg; puudub → null
  - `restrictions` (tekst, toores)
  - `waterBufferM` (Int?) — suurim meetrite arv lausetest, mis räägivad pinnaveekogust / veekogust / veepiirist; teised puhvrid (põllumajanduses mittekasutatav maa, elurajoonid) ei lähe arvesse
  - `pollinatorNightOnly` (Boolean) — tekst nõuab pritsimist 22:00–05:00
- **Toode** (`PriaPlantProtectionProduct`): uus veerg `authorizationEndsAt` (DateTime?).
- **Kultuur** (`Crop`): uus veerg `pppCropLabels String[] @default([])` — käsitsi valitud registri kultuurid. Tühi = automaatne vaste.

Laadimine: sama öine registrilaadija. Toote laadimisel kirjutatakse tema kasutusalad uuesti (delete + insert ühes transaktsioonis). Ebaõnnestunud laadimine jätab vanad read alles. Laadija loeb lugemata jäänud välju ja logib arvu; admin-vaate registrite real on näha registri seisu kuupäev ja lugemata väljade arv.

### Kultuurivaste

- Käsitsi valik (`pppCropLabels` mittetühi) → ainult need.
- Muidu automaatne: registri `cropLabel`, mis võrdub (tõstutundetult, tühikud normaliseeritud) kultuuri nime, kultuuri `priaName` või nende esimese sõnaga; pluss rühmavaste kultuuri rühma järgi (väike tabel koodis, nt teravili → „Teravili“, „Teraviljad“; rohumaa → „Rohumaad“, „Kõrrelised heintaimed“; tritikale nimelistele → „Tritikale“).
- Vaste puudub → kultuurist sõltuvad kontrollid (kultuur, norm, kordi, vahe, ooteaeg) ei anna punast; kollane „Kultuur pole taimekaitseregistriga seotud“ + vihje kultuuri vormile.
- Arvesse lähevad ainult `place = Avamaa` read.

### Ühikud

Kande/plaani kogus ha kohta teisendatakse registri ühikusse olemasoleva `convertQty`-ga (l↔ml, kg↔g). Registri ühik, mis pole „/ha“ (l/t, g/m2, % lahus jne) → normi ei kontrollita. Teisendamatu (l vs kg) → kollane „Ühikut ei saa registriga võrrelda“.

## 2. Kontrollid

Kontroll käib taimekaitsekande (PRIA tegevus „Taimekaitsevahendi kasutamine“) igal materjalireal, mille artikkel on seotud taimekaitsevahendite registri kirjega. Registrivälised tooted (märgajad jms) ei lähe kontrolli.

Tulemus: teadete loend `{ severity: 'error' | 'warning', code, productName, message, basis }`, kus `basis` on registri põhjendus (nt „Registri järgi Kaer: 0,2–0,4 l/ha“).

| Kontroll | Punane (error) | Kollane (warning) |
|---|---|---|
| Luba | toode ei olnud kande kuupäeval aktiivne (registrist kadunud, `inactiveSince` ≤ kuupäev); või `authorizationEndsAt` (turulelaskmise loa lõpp) + 18 kuud < kande kuupäev | loa lõpp ≤ 60 päeva pärast kande/plaani kuupäeva; või turulelaskmise luba on lõppenud, aga kuupäev on ≤ 18 kuud pärast lõppu (kasutamise ajapikendus võib kehtida, kontrolli PMA registrist) |
| Kultuur | tootel pole selle kultuuri avamaa kasutusala | kultuur pole registriga seotud |
| Kulunorm | kogus/ha > max (võrdne ei ole rikkumine) | kogus/ha < min; ühik teisendamatu |
| Töötluskorrad | sama toote (sama registrinumber) kandeid samal hooajal samal põllul > lubatud; punane on kandel, mille järjekorranumber ületab piiri | — |
| Töötluste vahe | eelmisest sama toote kandest samal põllul < `minIntervalDays` päeva | — |
| Ooteaeg | hooaja koristuskanne on varem kui kande kuupäev + ooteaeg | koristust pole, aga plaanitud koristus on varem kui ooteaja lõpp; koristust pole ka plaanis → teadet pole |
| Puhvervöönd | — | `waterBufferM` olemas ja hooajal on veekaitsevööndi rida või kraav põllu ääres → „Jäta X m pritsimata puhver (Vooru oja / kraav)“ |
| Kellaaeg | `pollinatorNightOnly` ja kande algus- või lõpuaeg on rangelt 05:00 ja 22:00 vahel (22:00 ja 05:00 lubatud) | `pollinatorNightOnly` ja kellaaeg puudub |

Reeglid:
- Samale kultuurile mitu rida → leebeim: suurim max-norm, suurim kordade arv, lühim vahe, lühim ooteaeg (null ooteaeg = puudub piirang).
- Mitmepäevane kanne → vahe ja ooteaeg kande viimasest päevast (`dateTo ?? date`).
- Kordade loendus ja vahe: sama hooaja, sama põllu taimekaitsekanded sama registrinumbriga toodetega, kuupäeva järjekorras.
- Koristuse kuupäev: hooaja koristuskanne (PRIA tegevus „Saagikoristus“) varaseim kuupäev; muidu koristustöö planeeritud algus.
- Puhvri info tuleb põllupiirangute arvutusest (hooaja `field_season_restrictions` read WATER_PROTECTION / DITCH); kui hooaeg on arvutamata, puhvriteadet ei tule.
- Plaani rida: sama funktsioon; kuupäevaks plaani algus, kellaaja- ja puhvrikontrolli ei tehta; kordade loenduses lähevad arvesse tehtud kanded ja teised plaanitud sama toote tööd.

## 3. Kasutajaliides ja AI ühendus

- **Kandevorm**: materjaliridade all plokk „Taimekaitse kontroll“; uueneb ~0,5 s pärast toote, koguse, kuupäeva, kellaaja, põllu või pindala muutust (server kontrollib vormi seisu salvestamata). Teated toote kaupa, punased enne; rida „Registri nõuded täidetud (N toodet)“, kui teateid pole. Link toote registrikaardile ja ?-ikoon juhendisse. Salvestamine alati lubatud.
- **Plaani vorm**: sama plokk lühemalt (kultuur, norm, luba, kordi, ooteaeg).
- **Nimekirjad**: kannete nimekirjas taimekaitsekande real punane/kollane märk (tooltip teadetega); filter „Taimekaitse: hoiatusega“ (FilterClear-is); tööde tahvlil töökaardil märk, kui mõnel kandel/plaanireal on punane. Nimekirja kontroll ühe päringuga kõigi nähtavate kannete kohta.
- **Kultuuri vorm**: väli „Taimekaitseregistri kultuurid“ (mitme valikuga otsing, automaatsed pakkumised üleval); tühjana hall tekst „Automaatne: …“.
- **Artikkel**: taimekaitsevahendi registrikirje juures nupp „Kasutusalad“ → tabel (kultuur, norm, kordi, vahe, ooteaeg, piirangud).
- **AI ühendus**: uus tööriist taimekaitse kontrolliks (põld, hooaeg, kuupäev, kellaaeg, toode + kogus/ha → teated); uus tööriist toote kasutusalade nägemiseks (toode, valikuliselt kultuur); kande/plaani lisamise ja muutmise vastustes kontrolli teated; kannete loetelus teadete arv (soovi korral teated). Juhises lõik: taimekaitsekande hoiatused näita kasutajale alati.
- **Juhend**: kohtjuhendi lõik (mis kontrollitakse; abivahend, mitte ametlik otsus).
- **Release note**: `--type feature --area "Põllutööd"` „Taimekaitsekande juures kontrollitakse registri nõudeid“.
- UI reeglid: eesti tekst, inglise identifikaatorid, kuupäevad pp.kk.aaaa Tallinna ajas, numbrid paremale ja `formatQty`, ui/ komponendid.

## 4. Vead ja testimine

### Vead

- Registri laadimine ebaõnnestub → vanad kasutusalad jäävad; plokis „Registri seis: pp.kk.aaaa“; vanem kui 14 päeva → kollane teade.
- Toode kadus registrist → kasutusalad kustuvad, toode jääb „pole aktiivne“; luba võrreldakse kande kuupäevaga (vanad kanded ei muutu punaseks hilisema väljamineku pärast). Selleks hoitakse tootel ka kuupäeva, millal see registrist kadus (`inactiveSince` DateTime?), ja „pole aktiivne“ on punane ainult siis, kui kande kuupäev ≥ `inactiveSince`.
- Välja ei saa lugeda → see piirang jääb kontrollimata, laadija logib arvu.
- Vormi kontrollipäring ebaõnnestub → „Kontroll ei õnnestunud“ + „Proovi uuesti“, vorm töötab.
- Nimekirja kontroll ebaõnnestub → märke pole, nimekiri laadib, viga logitakse.
- Õigused: kontroll ainult loeb, ettevõtte andmed RLS-iga; registri tabelid platvormi ühised; kultuurivaste muutmine kultuuri muutmise õigusega.

### Testid

- Registri parser päris väljavõttega: normi vahemik/üksik; kordi „1-2“→2; vahe „7-14“→7; puuduv ooteaeg; puhver 10/20/30 m pinnaveekogust, „5 m põllumajanduses mittekasutatavast maast“ ei lähe; tolmeldajate märge; kasvuhoone read välja; loa lõpptähtaeg.
- Kultuurivaste: nime järgi, rühma järgi, käsitsi, puudub.
- Kontrollifunktsioon iga reegli kohta (piirid: norm = max OK; 22:00 ja 05:00 lubatud), ühikud ml↔l, g↔kg, teisendamatu; mitu rida → leebeim; mitmepäevane kanne; järjekorranumber; koristus tehtud vs plaanitud; plaani rida.
- Server: kontroll ainult oma ettevõtte andmetest (tenantScope); nimekirja kontroll ühe päringuga.
- AI ühendus: tööriistade vastused; juhise test (iga tööriista nimi juhises).
- Ekraanipildid light+dark: kandevorm punase ja kollase teatega, nimekirja märk, kultuuri vorm.
- Päris andmed pärast väljalaset: Loisu 2026 taimekaitsekanded läbi kontrolli; kokkuvõte kasutajale (punaste arv põhjuste kaupa + 5 näidet). Kui sama põhjusega punaseid on palju (nt kultuurivaste), parandatakse vaste enne valmis ütlemist.

## Väljas

Kahjustaja järgi valik, triivi vähendavate otsikute tabelid, muude puhvrite (elurajoonid, mittekasutatav maa) kontroll, toimeaine summeeritud piirangud, kasvuhoone kasutus.
