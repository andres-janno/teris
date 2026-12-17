# Saagi kaalumine, Kevili koormate import ja põllu saagikus: disain

Kuupäev: 2026-12-17. Staatus: ootab kasutaja ülevaatust. Muudab otsuseid dokumentides 2026-11-02-saagipartiid ja 2026-11-03-pollu-laod („punkri kaal marsruudi järgi = eraldi partii“ kaotab kehtivuse).

## Eesmärk

Põllu tegelik saagikus (t/ha) arvutatakse koristatud punkritest ja kaalutud tonnidest. Kaal tuleb Kevili koormate failist või oma salve kaalumisest. Saagikus selgub alles siis, kui kogu kultuur on koristatud ja kaalutud.

## Otsused (kasutaja, 2026-12-17)

- Koristusel pannakse kirja ainult punkrid, ka poolikud (0,5).
- Kaal tuleb Kevilist või oma salvest. Koormat põldudega ei seota.
- Kultuuri kogu kaal jagatakse kõigile selle kultuuri punkritele võrdselt.
- Enne kultuuri sulgemist saagikust ei näidata.
- Koorem põllult või ahjust = kaalumine. Koorem oma salvest = laoülekanne salv → Kevili, saaki ei suurenda.
- Arvesse läheb puhas kaal, mitte märg kaal.

## Arvutus

- Punkri kaal = (kaalumiste puhas kaal kokku − käsitsi tonnidega kannete tonnid) / ülejäänud kannete punkrid. Olemasolev `computeBunkerTonnes`, ei muutu.
- Kande tonnid = punkrid × punkri kaal (`entryHarvestTonnes`, ei muutu).
- Põllu saagikus = põllu koristuskannete tonnid / koristatud pindala.
- Koristatud pindala = kannete pindalade summa, kuid mitte üle põllu hooaja pindala. Kui mõnel kandel pindala puudub, kasutatakse põllu hooaja pindala.

Näide: 536,6 t ja 80,5 punkrit → 6,67 t punkri kohta. Põld 12,5 punkri ja 20 ha-ga → 83,3 t → 4,17 t/ha.

Teadlik lihtsustus: kõik punkrid loetakse võrdse kaaluga. Märjemalt koristatud või vajaka jäänud punkriga põllu saagikus on seetõttu nihkes.

## Partii: üks kultuuri ja hooaja kohta

- Uut partiid sama hooaja ja kultuuriga teha ei saa. Kontroll on koodis partiide luku all (`lockLots`), andmebaasi piirangut ei lisata.
- Koristuskande vormilt kaob partii valik, `CHOOSE_LOT_ERROR` jääb kasutuseta ja eemaldatakse.
- Praegu tekib suletud partii järel uuele koristuskandele vaikselt teine partii. Edaspidi tuleb viga „Partii „…“ on suletud — ava partii uuesti“.
- Live'is on üks partii (Kaer 2026), seega liitmist pole vaja.

## Kaalumine

`HarvestLotWeighing` saab välja `warehouseId` (kus vili kaaluti). Tühi väärtus vanadel ridadel = partii ladu. Tonnid tulevad arvele kaalumise lattu. Partii `warehouseId` jääb uue kaalumise vaikimisi laoks. Põllu ladu valida ei saa.

Oma salve kaalumine sisestatakse käsitsi nagu praegu, lisaks ladu. Vormi juures on tekst: „Kaal pärast kuivatamist“.

## Kevili fail

Näidis: `Sissetulekud_17.12.2026T15_08_13.xlsx`, 20 koormat, 05.–21.08.2025.

- Loetakse ainult lehte „Lõpetatud koormad“. „Märjad koormad“ kordab samu ridu (kontrollitud: 15 rida 15-st), „Aktiivsed koormad“ on pooleli.
- Veerud leitakse päise nime järgi, mitte asukoha järgi. Kohustuslikud: Kpv, Ladu, Saatelehe nr, Kaup, Märja kaal, Puhas kaal. Puuduva veeru korral import ei alga ja teade nimetab veeru.
- Kuupäev on Exceli arv kahetunnise nihkega (45874,083). Ümardatakse lähima päevani.
- Kaal on tonnides.
- Kontrollitud seos: puhas kaal = märg kaal × (1 − 1,4% × (niiskus − 13,5)), kui niiskus on üle 13,5. Klapib 20 koormaga 20-st. Teris seda ise ei arvuta, kasutab faili väärtust.

### Andmed

Uus tabel `GrainLoad` (`grain_loads`), üks rida koorma kohta:

- `waybillNo` (unikaalne ettevõtte piires, väldib topeltimporti), `date`, `terminal`, `vehicleNo`, `goods`, `goodsDetail` (nisu klass)
- `grossTonnes`, `tareTonnes`, `wetTonnes`, `netTonnes`, `moisturePct`
- `quality` (JSON: proteiin, kleepvalk, langemisarv, mahukaal, prügi, peentera, fusarioos jt, ainult failis olevad väärtused)
- täpselt üks viide: `weighingId` või `stockDocumentId`, mõlemad kustutamisel kaskaadiga. Kaalumise või ülekande kustutamisel kaob ka koorem ja selle saab uuesti importida.

### Import

Koht: Laoarvestus → Saagipartiid, nupp „Impordi Kevili koormad“. Õigus nagu saagipartiidel (finantsjuht ja admin, litsents pole ainult lugemiseks). Fail loetakse brauseris (SheetJS nagu põlluraamatul), server kontrollib kõik uuesti.

1. Vali fail.
2. Vali Kevili ladu. Terises on selleks praegu ladu „Rõngu“, failis „Rõngu saakide terminal“. Vaikimisi pakutakse ladu, kuhu sama terminali koormad viimati imporditi.
3. Eelvaade: kuupäev, saateleht, kaup, märg kaal, niiskus, puhas kaal, kust tuli, partii. All koormate arv ja kogukaalud.
4. Salvesta. Kogu import on üks tehing: kas kõik valitud read või mitte ükski.

Rea reeglid:

- **Partii:** Kevili „NISU“ ei erista tali- ja suvinisu. Teris pakub sama aasta kauba nimele vastavaid partiisid. Ühe sobiva korral valitakse see ise, mitme korral peab valima kasutaja (ka mitmele reale korraga).
- Sobiva partii puudumisel on real viga „Kultuuril pole koristuskandeid“ ja rida jääb importimata.
- **Kust tuli:** vaikimisi „Põllult või ahjust“. Kui „Kodulaost“ = „Jah“, pakutakse „Oma salvest“ ja küsitakse lähteladu. Veeru tähendus on Kevilis kinnitamata, näidises on kõik „Ei“, seepärast saab valikut alati muuta.
- **Oma salvest:** tekib ülekanne kuupäeva, puhta kaalu ja saatelehe numbriga. Kehtib olemasolev reegel, et ülekanne ei vii lähteladu miinusesse. Kaaluvahe salvega parandatakse inventuuriga.
- Juba imporditud saatelehed on hallid ja jäävad vahele.
- Suletud partii kaalumist ei lisata: viga koos juhisega partii avada. Ülekannet suletud partii ei takista.

## Sulgemine: „Kultuur koristatud ja kaalutud“

Enne kinnitust näidatakse punkreid, kaalutud tonne kohtade kaupa, punkri kaalu ja iga põllu tulevast t/ha. Hoiatused, mis sulgemist ei keela:

- põllud, millel on see kultuur samal hooajal, aga koristuskannet pole (nimekiri);
- viimasest koristusest hilisem kaalumine puudub.

Sulgemise keelavad olemasolevad vead (punkreid pole, kaal väiksem kui käsitsi tonnid) ja kaalumiste puudumine.

Sulgemisel, ühes tehingus:

1. Arvutatakse punkri kaal ja kannete tonnid (olemasolev).
2. Põllu hooaja `actualYieldTonsHa` täidetakse põldudel, millel on partiis punkritega kanne. Varasem käsitsi väärtus kirjutatakse üle.
3. Punkrid kantakse maha sealt, kus nad laoseisu järgi on: esmalt kande põllu laost, siis ladudest, kuhu sealt üle kanti, lõpuks partii laost. Jaotuse teeb puhas funktsioon `allocateBunkerWriteOff`. Kuupäev on viimane partii kaalumisest, koristusest ja punkrite ülekandest. Praegu kantakse kõik maha partii laost, mis jätab vedudeta põllu lao lõputult plussi.

Uuesti avamine tühjendab punkri kaalu ja samade põldude saagikuse ning võtab mahakandmise tagasi.

## Kuvamine

- Lahtise partiiga põllul on põldude tabelis ja põllu vormil tegeliku saagi asemel „Selgub pärast kaalumist“, mitte 0.
- Punkritega partii põllul ei saa tegelikku saaki käsitsi muuta. Teistel põldudel jääb väli nagu on. Reegel kehtib ka serveris.
- PRIA põlluraamatu import ei kirjuta üle saagikust, mis tuleb partiist.
- Partii vaates on kaalumistel koht, saateleht, märg kaal, niiskus ja puhas kaal. Kvaliteedinäitajad avanevad realt.
- Laoseisus on lahtise partii punkritel märge „ootab kaalumist“, et neid tonnidele otsa ei liidetaks.
- AI ühendus: kaalumise lisamisel saab anda lao, partii detailides on koormate andmed, põldude vastuses on märge, et saak ootab kaalumist. Faili import AI kaudu ei kuulu siia etappi.

## PRIA

Saatmise loogikat see töö ei muuda. Tagajärg: PRIA nõuab koristuskandel saagi kogust, seega punkritega koristuskannet ei saa PRIA-sse saata enne kultuuri sulgemist (`buildActivity.ts`: „Saagi kogus puudub“). Kui kultuur avatakse uuesti ja tonnid muutuvad, tuleb juba saadetud kanne uuesti saata.

## Testid

- Fail: päise järgi lugemine, kuupäeva ümardus, puuduv veerg, 20 koormat summadega 564,44 t märga ja 536,613 t puhast kaalu. Testifail on anonüümitud.
- Import: topelt saateleht, mitu sobivat partiid, suletud partii, ülekanne salvest, miinusesse viiv ülekanne, kogu tehingu tagasivõtmine, õigused, teise ettevõtte andmed.
- Arvutus: 0,5 punkrit, käsitsi tonnidega kanne, mitu kannet samal põllul, puuduv pindala, pindalade summa üle põllu pindala.
- Sulgemine ja avamine: saagikus täitub ja tühjeneb, punkrite laoseis on pärast sulgemist null nii vedudega kui ilma, teise aasta sama kultuuri punkrid ei muutu.
- Koristuskanne suletud partiiga kultuurile annab vea ega loo teist partiid.

## Kasutuselevõtt

- Andmebaasi muudatused on ainult lisanduvad (uus tabel, üks tühi veerg).
- Vana aasta 2025 saagikust selle failiga arvutada ei saa, kui koristuskannetel punkreid pole.
- Kasutusjuhendi peatükk ja väljalasketeated (Laoarvestus, Põllud) uuendatakse samas töös.

## Selles etapis tegemata

- Müük ostja ja €/t hinnaga, tulu jagamine põldudele.
- Veoki ja juhi märkimine vedudele, seos sõitude registriga.
- Kuivatamine eraldi etapina (märg sisse, kuiv välja).
- Kvaliteet põllu kaupa.
