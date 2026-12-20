# Müügiarved — kujundus

Kuupäev: 20.12.2026
Valdkond: Laoarvestus
Staatus: kinnitatud vestluses, ootab tööplaani

## Eesmärk

Laoarvestuse alla tuleb uus sakk „Müügiarved“. Seal on ettevõtte müügiarved: ostja, kaup, kogus, hind ja tähtajad. Arve salvestamine kannab müüdud kauba laost maha, nii et laoseis ja omahind on õiged ning arvel on näha kate. Arve saab sisestada käsitsi või luua PDF-ist. PDF lisatakse manusena nagu mujal Terises ja Teris täidab vormi PDF-i põhjal.

Esimesest etapist jääb välja:
- tasumise jälgimine,
- müügitulu jaotus põldudele ja majandustulemusse (järgmine etapp),
- teiste ostjate PDF-vormid (lisanduvad, kui kasutaja saadab näidised).

## Põhiotsused

| Otsus | Valik |
|---|---|
| Mõju laole | Arve loob ja hoiab enda müügi mahakandmist (WRITE_OFF, põhjus SOLD) |
| Andmemudel | Eraldi müügiarve koos ridadega; laokanne on arve küljes (sama muster nagu GrainLoad → StockDocument) |
| PDF | Igal ostjal oma lugeja, vorm tuntakse tekstist ära; esimesena Kevili ostuarve (OA-…) |
| Põllu tulu | Hiljem, eraldi etapp |
| Nähtavus | Finantsjuht ja admin (nagu laokanded ja saagipartiid) |

## Andmemudel

**SalesInvoice** (müügiarve)
- `invoiceNo`: arve nr. Ostja kohta unikaalne.
- `date`: arve kuupäev.
- `dueDate`: maksetähtaeg (võib puududa).
- `buyerId`: osapool rolliga CUSTOMER.
- `contractNo`: lepingu nr (valikuline).
- `factoringContractNo`: faktooringulepingu nr (valikuline).
- `vatRate`: käibemaksumäär, vaikimisi 24.
- `warehouseId`: vaikimisi ladu, millest maha kantakse.
- `creditOfId`: viide algsele arvele, kui see on kreeditarve.
- `notes`: märkus.
- `stockDocumentId`: arve loodud mahakandmine (unikaalne). Arve kustutamine kustutab ka kande.
- Tavalised tenantId, createdAt/updatedAt ja createdBy/updatedBy väljad, RLS nagu teistel tabelitel.

**SalesInvoiceLine** (arve rida)
- `articleId`: artikkel. Ainult raha real (nt hinnalisa) võib see olla ka teenus.
- `description`: kirjeldus arvelt, nt „01TOIDUNISU I Toidunisu“.
- `buyerCode`: ostja kaubakood, nt „01TOIDUNISU I“. Selle järgi pakutakse järgmisel korral sama artiklit.
- `quantity`: kogus laoühikus, 3 komakohta. Tühi tähendab ainult raha rida. Negatiivne kogus tähendab tagastust.
- `unitPrice`: ühiku hind.
- `amount`: summa ilma käibemaksuta, 2 komakohta.
- `grainLoadId`: seotud Kevili koorem (valikuline).
- `warehouseId`: rea ladu. Vaikimisi koorma ladu, muidu arve ladu.
- `sortOrder`: rea järjekord.

**PartyRole** saab juurde väärtuse `CUSTOMER`, mis kuvatakse kasutajale kui „Ostja“.

**Attachment** saab omaniku välja `salesInvoiceId`. Manuseid näevad ainult finantsjuht ja admin, nagu laokande manuseid.

**Ostja kaubakoodi meelespidamine.** Eraldi tabelit ei tehta. Artikkel leitakse sama ostja varasematelt arveridadelt sama `buyerCode`-iga, viimane kasutus võidab.

## Seos laoga

- Salvestamisel luuakse või uuendatakse arve kuupäevaga mahakandmine põhjusega „müük“. Kande dokumendinumber on arve number.
- Iga kogusega rida, mille artikkel on laokaup, annab mahakandmise rea oma lao kohta. Kui arve ridadel on mitu ladu, tekib iga lao kohta eraldi mahakandmine. Seetõttu on arvel kannete seos 1:N: `stockDocumentId` asemel on laokandel `salesInvoiceId`.
- Negatiivse kogusega read lähevad eraldi arvele võtmise kandele (tagastus).
- FIFO omahind tuleb mahakandmise realt. Arve vaade näitab iga rea juures summat, omahinda ja katet ning arve kohta kokku.
- Laoseis võib minna miinusesse nagu praegu. Artiklil kuvatakse tavaline laoseisu hoiatus.
- Arvest tehtud laokanne on laokannete sakis näha, aga seal seda muuta ega kustutada ei saa. Muutmise nupp avab müügiarve.
- Arve muutmine ehitab tema laokanded uuesti üles ja FIFO arvutatakse ümber. Arve kustutamine kustutab ka tema laokanded.

> Täpsustus andmemudeli juurde: kuna ühel arvel võib olla mitu ladu, on seos laokande poolel (`StockDocument.salesInvoiceId`, onDelete Cascade), mitte arve väljana `stockDocumentId`. Arve päises `stockDocumentId` välja ei ole.

## Koormaga sidumine

- Rea seos koormaga käib saatelehe numbri järgi (`GrainLoad.waybillNo`).
- Koorma rea artikkel on koorma partii artikkel. Kui koorem on salvest viidud ülekanne, on artikkel ülekande artikkel. Ladu on koorma sihtladu ehk Kevili terminali ladu.
- Üks koorem võib olla mitmel real, nt LOI2528974 = 9,08 t + 8,02 t eri hinnaga.
- Ühe koorma ridade kogus kõigil arvetel kokku ei tohi ületada koorma netokaalu. Lubatud on 0,005 t ümardust. Kui ületab, salvestamine keeldub ja ütleb, milline koorem ja millised arved.

## Vorm

- Päise väljad üleval: arve nr, kuupäev, maksetähtaeg, ostja, ladu, lepingu nr, faktooringulepingu nr, käibemaksumäär, kreeditarve korral algne arve, märkus.
- Ridade tabel: artikkel, kirjeldus, koorem, ladu, kogus, ühiku hind, summa, omahind, kate. Omahind ja kate on nähtavad pärast salvestamist. Nupp „Lisa rida“.
- Kokku: summa ilma käibemaksuta, käibemaks, summa käibemaksuga; kogused ühikute kaupa.
- Manuste plokk lõpus, sama komponent mis mujal.
- Kuupäevaväljad on Terise DateInput (pp.kk.aaaa). Numbrid on paremale joondatud.

## PDF-ist täitmine

1. Kasutaja lisab manuste plokki PDF-i. Uuel, veel salvestamata arvel saadetakse fail kõigepealt lugemisotspunkti (`POST /api/sales-invoices/parse-pdf`). See tagastab ettepaneku ega salvesta midagi. Fail jääb vormis ootele ja laaditakse manuseks üles kohe pärast arve esimest salvestamist. Salvestatud arvel käib üleslaadimine tavaliselt ja vastus sisaldab ka ettepanekut.
2. Server loeb teksti olemasoleva `extractPdfText` abil ja proovib järjest iga vormilugejat. Esimene, kes vormi ära tunneb, tagastab ettepaneku.
3. Ettepanekus on päise väljad ja read: kogus, hind, summa, kirjeldus, ostja kaubakood ja saatelehe nr. Lisaks tulevad PDF-i summad ilma käibemaksuta, käibemaks ja kokku.
4. Server täiendab ettepanekut:
   - ostja leitakse registrikoodi järgi osapoolte seast,
   - koorem leitakse saatelehe numbri järgi ja sealt artikkel ning ladu,
   - koormata ridadel leitakse artikkel ostja kaubakoodi järgi varasematelt arvetelt.
5. Vorm täidab tühjad väljad ilma küsimata. Kui vormil on juba read, küsib Teris enne asendamist.
6. Kui ridade summa erineb PDF-i summast ilma käibemaksuta üle 0,01 €, on vormis punane hoiatus. Salvestada saab ikkagi.
7. Kui vormi ei tunta ära või PDF on skaneeritud (teksti pole), jääb PDF manuseks. Vormis on teade „Arve vormi ei tundnud, täida väljad käsitsi“.

**Kevili ostuarve lugeja** (näidis OA-057291)
- Tunneb vormi ära, kui tekstis on „Arve nr. OA-“ ja ostja „Põllumeeste ühistu KEVILI“ või KMKR EE100961926.
- Päis: arve nr, kuupäev (pp.kk.aa), maksetähtaeg, lepingu nr, faktooringulepingu nr, ostja registrikood.
- Iga rida koosneb kaubakoodist, kirjeldusest, ühikust (tonn), kogusest, baashinnast, hinnast ja summast. Järgnevalt realt tuleb saatelehe nr (LOI…).
- Mitmel lehel jätkuv rida seotakse kokku. Näiteks viimane 8,020 t rida jätkub teisel lehel saatelehega LOI2528974.
- Tarne nr (OSL-…) läheb rea kirjeldusse.
- Lugejal on ühiktestid näidisarve tekstiga.

## Tabel ja filtrid

- Veerud: Arve nr, Kuupäev, Maksetähtaeg, Ostja, Müüdud kaubad, Kogus, Summa KM-ta, Lepingu nr, Fakt. leping, Märkused.
- „Müüdud kaubad“ on ridade artiklite nimed, korduseta.
- „Kogus“ on ühikuga. Mitme ühikuga arvel on igal ühikul oma rida.
- Kokku rida: kogused ühikute kaupa ja summa ilma käibemaksuta.
- Filtrid: ostja, artikkel, periood (alates–kuni) ja otsing arve numbri või märkuse järgi. Kõik filtrid on FilterClear-iga.
- Järjestus: kuupäev, uuemad ees.
- Nupud: „Uus müügiarve“ ja CSV eksport.

## Äärejuhud

- **Topeltarve:** sama ostja ja arve nr salvestamisel tuleb veateade „Arve OA-… on juba sisestatud“ koos lingiga olemasolevale arvele.
- **Koorem üle müüdud:** salvestamine keeldub (vt koormaga sidumine).
- **Ainult raha rida:** kogus on tühi, laokannet ei teki. Teenuse artiklil on rida alati selline.
- **Kreeditarve:** arve viitega algsele arvele. Negatiivne kogus annab tagastuse ehk arvele võtmise. Negatiivne summa ilma koguseta on ainult hinnaparandus.
- **Kustutamine:** kinnitusküsimus, mis ütleb, et ka arve laokanded kustutatakse.
- **Valuuta:** ainult euro.

## AI ühendus

Uued tööriistad:
- `list_sales_invoices` (filtrid nagu tabelis),
- `get_sales_invoice` (koos ridade, omahinna ja kattega),
- `save_sales_invoice` (loomine ja muutmine),
- `create_sales_invoice_from_pdf` (manuse või üleslaadimislingi PDF-ist; tagastab ettepaneku ja salvestab ainult kinnitusega).

Kõik tööriistade nimed lisatakse vaikejuhisesse (`DEFAULT_MCP_INSTRUCTIONS`), sest juhise test seda nõuab.

## Testid

- Kevili lugeja: näidisarve tekst annab 4 rida, saatelehed, summa 16 146,12 ja käibemaksu 3 875,07. Rida 8,020 t on seotud saatelehega LOI2528974 üle lehepiiri.
- Arve salvestamine teeb mahakandmise õige lao ja kogusega. Muutmine ehitab kande uuesti, kustutamine kustutab selle.
- Mitme laoga arve annab mitu laokannet. Negatiivne kogus annab arvele võtmise.
- Koorma ületamine keeldub. Ühe koorma jagamine kahele reale on lubatud.
- Topeltarve keeldub.
- Arvest tehtud laokannet ei saa laokannete kaudu muuta.
- MCP tööriistad ja juhise test.

## Väljalase

- Skeemimuudatused tehakse `prisma db push` abil ilma andmekaota: uued tabelid, uus enum väärtus, uued nullitavad väljad.
- Kevili lisatakse olemasolevale osapoolele rolliga „Ostja“.
- Release notes: valdkond „Laoarvestus“, AI tööriistade puhul „AI ühendus“.
- Kasutusjuhendi laoarvestuse peatükki tuleb lõik müügiarvetest.
