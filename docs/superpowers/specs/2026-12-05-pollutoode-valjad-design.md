# Põllutööde plaani ja kande väljad — disain

Kuupäev: 2026-12-05
Olek: kinnitatud vestluses (osad 1–3)

## Eesmärk

Plaan on lihtne töökorraldus (mida, umbes millal, kus, kellele). Kanne on tehtud töö ja peab olema PRIA-sse saatmiseks täielik. Materjali PRIA andmed (register, registrinumber, sordiregister, registriväline) elavad ainult artiklil; plaani ja kande ridadel neid ei dubleerita.

## Lähteolukord (live, 05.12.2026)

- 1028 kannet, neist 416 mitmepäevased (kõik `source = PRIA_IMPORT`, vahemik 1–44 päeva).
- 1039 materjaliga kanderida; 54 rida, kus rea `priaRegister` erineb artiklist; 5 artiklit, millel register puudub, aga ridadel on; 7 artiklit, mille ridadel on mitu eri registrit.
- 1025 plaani kuupäevaga, 255 plaani teostajaga.
- PRIA eksport: üks kanne = üks PRIA tegevus (väetamine/lupjamine: materjal = osa). Iga päeva eraldi kanne → eraldi PRIA rida oma pindalaga; see toimib juba.

## 1. Plaan (`FieldWork`, `FieldWorkLine`)

| Väli | Reegel |
|---|---|
| Tegevus | kohustuslik |
| Planeeritud algus / lõpp | valikuline vahemik (`plannedDateFrom`, `plannedDateTo`) |
| Pindala, ha | valikuline; tühi = põld |
| Töötaja (`plannedWorkerId`) | valikuline **kõigil tegevustel** (praegu ainult taimekaitse); UI nimi „Töötaja“ (oli „Teostaja“) |
| Väetamisviis (`method`) | valikuline, ainult väetamisel |
| Materjalid | ainult toode + kogus/ha (kokku arvutatakse); laokaardi plaanitud kulu jääb |
| Märkus | valikuline |

Plaanist kaovad UI-st ja API sisendist: rea register, liik, kategooria, toimeaine, N/P/K; saagikoristuse rida (kultuuri tüüp, saagi tüüp, saak t/ha). Andmebaasi veerud jäävad esialgu alles (ei loeta ega kirjutata); eemaldamine hiljem eraldi sammuna kasutaja kinnitusel.

## 2. Kanne (`WorkEntry`, `WorkEntryLine`)

Üldväljad:

- **Kuupäev** alati üks päev. Uus või käsitsi muudetud kanne salvestab `dateTo = null`. Imporditud mitmepäevasel kandel (`dateTo` ≠ `date`) näidatakse vahemikku ainult lugemiseks („27.04.2026 – 30.04.2026, PRIA-st“); kande muutmine `dateTo`-d ei puuduta (server ei kirjuta seda üle, kui klient seda ei saada).
- **Töötaja**: vaikimisi plaani töötaja (nagu praegu); taimekaitsel kohustuslik.
- Väetamisviis, kasvufaas, fosfori küsimused, labor, seire, saagipartii, punkrid — muutumatud.
- **Koristus**: kultuuri tüüp vaikimisi „Põhikultuur“; saagi tüüp vaikimisi sama kultuuri viimase koristuskande saagi tüüp, selle puudumisel „Terad“. Mõlemad muudetavad.

Materjali rida:

- Jääb: toode/sort, ladu (kui ladusid on mitu), kogus/ha, kokku, sertifikaat (külv; vaikimisi artikli seemnekategooria, kui see on PRIA SERTIFIKAAT koodina olemas), puhitud/ümberkülv/vahekultuur/allakülv.
- N/P/K kg/ha: ainult loetav, arvutatud artikli `nPct/pPct/kPct` ja koguse põhjal (salvestatakse reale nagu praegu, PRIA väetamise `ained` jaoks).
- Kaovad: register/materjal, liik, kategooria, toimeaine. Uued read ei salvesta `priaRegister`, `priaKind`, `priaSpec`, `activeIngredient`.
- **Artikli hoiatus reas**: kui kande tegevus vajab artiklilt PRIA infot ja see puudub (register; taimekaitse/väetise registrinumber või registriväline märge; seemnel sordiregister), näitab rida hoiatust ja nuppu „Ava artikkel“ (avab artikli vormi; pärast salvestamist hoiatus uueneb). Kontroll kasutab sama loogikat mis PRIA ehitaja (ühine abifunktsioon, mitte koopia).

## 3. Mõju mujal

- **PRIA ehitaja** (`src/server/pria/buildActivity.ts`, `context.ts`): materjali register = artikli `priaRegister`; rea vana väärtus ainult varuna, kui artiklil puudub (vanad imporditud read). Registrinumbrid ja sort nagu praegu artiklilt. Seemne sertifikaat: rea `priaSeedCertificate`, selle puudumisel rea vana kategooria, siis artikli kategooria.
- **Põlluraamatu import**: ei kirjuta reale registrit/liiki; kui artiklil on tühi, täidab artikli; kui artiklil on teine väärtus, artikkel jääb. Mitmepäevased tegevused tulevad vahemikuga nagu praegu.
- **Saagikoristuse plaanirida**: kande vaikeväärtused tulevad punktis 2 kirjeldatud reeglist, mitte plaanist.
- **AI ühendus** (`create_field_work`, `update_field_work`, `create_work_entry` jt): töötaja igale plaanile; plaani materjalirida = toode + kogus; kandel üks kuupäev; eemaldatud väljad sisendist välja; juhis kooskõlla.
- **Andmete korrastus** (üks kord, live): 5 artiklit ilma registrita täidetakse ridade järgi. Vastuolud (Stabilan 750 SL, AN 34,4, Boor, Apollon, WPB Troy, jt mitme registriga) esitatakse kasutajale nimekirjana; artiklit muudetakse alles kasutaja valiku järel.

## Järjekord

1. Vastuolude nimekiri kasutajale → valik → artiklite täitmine.
2. Plaani vorm ja API.
3. Kande aken, artikli hoiatus, koristuse vaikeväärtused.
4. PRIA ehitaja, põlluraamatu import, AI tööriistad.
5. Testid, ekraanipildid (hele + tume), release, changelog.
6. Juhendi peatükk „Põllutööd“ uue vormi järgi.

## Testimine

- Ühiktestid: PRIA ehitaja võtab registri artiklilt (ka kui real on vana väärtus); artikli hoiatuse abifunktsioon iga tegevuse kohta; koristuse vaikeväärtuse reegel; kande salvestus ei kirjuta üle imporditud `dateTo`-d.
- Import: tühi artikkel täidetakse, olemasolev ei muutu.
- MCP testid uute sisendkujudega.
- Ekraanipildid plaani ja kande aknast kõigi PRIA tegevustega.

## Väljas

- Andmebaasi veergude kustutamine (hilisem samm).
- Imporditud mitmepäevaste kannete jagamine päevadeks.
