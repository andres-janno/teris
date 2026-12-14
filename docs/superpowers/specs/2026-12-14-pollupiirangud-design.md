# Põllupiirangud ja drenaaž — disain

Kuupäev: 2026-12-14
Olek: kinnitatud vestluses (osad 1–4)

## Eesmärk

Teris näitab põllu kohal seadusest tulenevaid piiranguid (veekaitsevööndid, väetise ja taimekaitsevahendi keelualad, kaitsmata põhjavesi, karst) ning maaparandust (drenaažiga alad, kraavid/eesvoolud) ja arvutab iga hooaja põllu kohta, mitu hektarit igasse piirangusse jääb ning kui palju jääb **kasutatavat pindala**. Põllu drenaažimärge täitub automaatselt.

Ajend: METK AI-agri veebiseminar 08.12.2026 (R. Villemson, „Põllupiirangud“: 13,46 ha massiivist jääb kasutada 11,66 ha).

Väljas (järgmine etapp): etiketipõhised puhvrid (SPe3 jms) ja taimekaitsevahendi kontroll kande juures; üksikud dreenid ja kollektorid (avalikus teenuses puuduvad, allikas uurimata).

## Lähteolukord

- Põllu kuju on hooaja küljes (`FieldSeason.geometry`, GeoJSON WGS84). Katastriüksuste pindalad hooaja kaupa (`FieldCadastralParcel`) on sama mustri eeskuju.
- `Field.drainageSystem` (Boolean) on käsitsi väli; UI vihje lubab automaatset täitmist Maa- ja Ruumiameti andmetest.
- Kataster tuleb kaardile WMS-ina `https://gsavalik.envir.ee/geoserver/kataster/wms` (`src/services/maaAmetLayers.ts`).
- Olemas: `@turf/turf`, `proj4`. PostGIS-i pole.
- Öised tööd: `setInterval` + Tallinna kella aken (eeskuju `src/server/weather/loader.ts`), ettevõtete läbimine `runAsTenant`-iga litsentsi järgi.

## 1. Andmeallikad

Kõik: `https://gsavalik.envir.ee/geoserver/ows`, WFS 1.1.0, `outputFormat=application/json`, koordinaadid EPSG:3301.

| Liik (`kind`) | Kiht | Kasutatavast pindalast |
|---|---|---|
| `WATER_PROTECTION` | `kitsendused:metsakas_kpois_RANNA_VOI_KALDA_VEEKAITSEVOOND` | lahutatakse |
| `FERTILIZER_PPP_BAN` | `kitsendused:metsakas_kpois_VAETISTE_JA_TAIMEKAITSEV_KEELD` | lahutatakse |
| `UNPROTECTED_GROUNDWATER` | `maaamet:pv_kaitsmata` | eraldi, ei lahutata |
| `KARST` | `maaamet:geol_hydrogeoloogia_allikadkarstivormid_karstivali` | eraldi, ei lahutata |
| `DRAINAGE_AREA` | `pta:msr_vork` (reguleeriv võrk) | teadmiseks |
| `DITCH` | `pta:msr_eesvool` (jooned) | teadmiseks, pikkus m |

Kontrollitud 14.12.2026 näidisalal (EPSG:3301 x 640000–650000, y 6460000–6470000):
- **Lõks:** WFS 1.1.0 `bbox` järjekord on `ymin,xmin,ymax,xmax` (EPSG:3301 telgede järjekord). WFS 2.0.0 + `urn:ogc:def:crs:EPSG::3301` andis tühja vastuse.
- `msr_vork`: Polygon/MultiPolygon, `nahtuse_seletus_lyhi = 'reguleeriv võrk'`, väljad `ms_kood`, `ehitise_nimi`, `pind_ha`.
- `msr_eesvool`: LineString/MultiLineString, `nahtuse_seletus_lyhi` (nt „avatud eesvool valgalaga kuni 10 km2“, „kollektoreesvool …“), `vnimi`, `ms_kood`.
- Veekaitsevöönd: `voondi_nimetus`, `objekti_nimetus`, `ulatus_m` (näidisalal 1 ja 10).
- Viga tuleb XML `ows:ExceptionReport`-ina (mitte JSON).

Avalikes teenustes (gsavalik WFS/WMS, kaart.maaamet.ee) üksikuid dreene/kollektoreid ei leitud.

Allikate kirjeldus elab koodis ühes kohas (`src/server/restrictions/sources.ts`): kiht, liik, kuju tüüp, millised atribuudid allikaks salvestada.

## 2. Andmemudel

**Uus tabel `field_season_restrictions`** (`FieldSeasonRestriction`), RLS nagu teistel ettevõtte tabelitel:

| Väli | Tähendus |
|---|---|
| `id`, `tenantId` | tavapärased |
| `fieldSeasonId` | → `FieldSeason`, `onDelete: Cascade` |
| `kind` | enum `RestrictionKind` (6 väärtust ülal) |
| `areaHa` | Float, alaliste liikide pindala põllu sees (liidetud, kattuvused üks kord); `DITCH` korral 0 |
| `lengthM` | Float?, ainult `DITCH` |
| `geometry` | Json, põllu sisse jääv osa (WGS84); `DITCH` korral jooned |
| `sources` | Json, allikaobjektide kokkuvõte: `[{ name, code, widthM, note }]` |
| `computedAt` | DateTime |

`@@unique([fieldSeasonId, kind])` — iga liik hooajal ühe reana; puuduvat liiki ei salvestata.

**`FieldSeason` uued veerud**
- `usableAreaHa Float?` — `areaHa − (WATER_PROTECTION ∪ FERTILIZER_PPP_BAN)` (kahe liigi ühend, mitte summa).
- `restrictionsComputedAt DateTime?` — viimane õnnestunud arvutus; `NULL` = aegunud/arvutamata.
- `restrictionsError String?`, `restrictionsErrorAt DateTime?` — viimane ebaõnnestumine (tühjendatakse õnnestumisel).
- `restrictionsGeomHash String?` — viimati arvutatud kuju + pindala sõrmejälg (sha1). Hooaja kirjet salvestatakse iga põllu salvestusega uuesti (`updatedAt` muutub ka siis, kui kuju ei muutunud); sõrmejälg eristab päris muutust.

Tulemuse veerud kirjutatakse toore `UPDATE`-iga (nagu ilmapunkti seos), et `updatedAt`/`updatedBy` ei muutuks.

**`Field.drainageSystem`** muutub tuletatuks: `true`, kui põllu viimase (suurima aastaga) hooaja `DRAINAGE_AREA.areaHa ≥ 0,1`. Käsitsi muutmine UI-s ja API-s kaob.

## 3. Arvutus

**Kaust `src/server/restrictions/`**
- `sources.ts` — kihtide seadistus.
- `wfs.ts` — `fetchLayer(typeName, bbox3301)`: WFS 1.1.0 GetFeature, `maxFeatures=1000` + `startIndex` lehekülgede kaupa, XML vea tuvastus, ajapiir 60 s.
- `compute.ts` — puhas funktsioon `computeRestrictions(fieldGeometry, featuresByKind) → { rows, usableAreaHa }`.
- `runner.ts` — ühe hooaja arvutus, aegunute järjekord, nädalane ajasti, CLI.

**Ühe hooaja arvutus**
1. Põllu kuju (WGS84) → EPSG:3301, ümbritsev ristkülik + 20 m.
2. Iga kihi objektid päritakse (2 paralleelset päringut, väike paus), teisendatakse WGS84-ks.
3. Alad: lõikus põlluga (`turf.intersect`), sama liigi tükid liidetakse (`turf.union`), pindala `turf.area`.
4. Kraavid: loetakse objektid, mis on põllu sees või ≤ 10 m põllu servast (põllu 10 m puhver); `lengthM` = põllu 10 m puhvri sisse jääva joone pikkus.
5. `usableAreaHa` = hooaja pindala − kahe lahutatava liigi ühendi pindala.
6. Ühes transaktsioonis: hooaja read kustutatakse ja kirjutatakse uuesti, `restrictionsComputedAt = now`, `restrictionsGeomHash` uueks, viga tühjaks.
7. Kui hooaeg on põllu viimane, uuendatakse `Field.drainageSystem`.

**Vead**
- Ükskõik millise kihi viga → kogu hooaja arvutus ebaõnnestub; eelmised read ja `usableAreaHa` jäävad, salvestatakse `restrictionsError` + aeg. Uus katse ≥ 1 h pärast. Poolikut tulemust ei salvestata.
- Vigane põllu kuju: proovitakse parandada (`turf.cleanCoords`, null-puhver); ebaõnnestumisel viga hooajale.

**Käivitajad**
- Aegunud hooaeg = `restrictionsComputedAt IS NULL` või `updatedAt > restrictionsComputedAt` (iga kirjutaja: käsitsi muutmine, üleslaadimine, PRIA import, kopeerimine, AI ühendus — ükski ei pea eraldi märkima). Kui sõrmejälg on sama, uuendatakse ainult `restrictionsComputedAt` (päringuid ei tehta).
- Järjekord: iga 2 min käiakse läbi kehtiva (mitte ainult-lugemise) litsentsiga ettevõtted, töödeldakse aegunud hooajad (vea korral arvestades 1 h pausi).
- Nädalane uuendus: esmaspäeval Tallinna aja järgi 3–6 märgitakse aegunuks jooksva ja eelmise aasta hooajad, mille `restrictionsComputedAt` on vanem kui 7 päeva.
- Käsitsi: põllu muutmise aknas „Arvuta uuesti“ (tühjendab arvutuse aja ja vea, arvutab kohe).
- CLI esimeseks täitmiseks: `npm run tenant -- restrictions:run [<ettevõtte-id>] [--all]` (`--all` = kõik hooajad, mitte ainult aegunud).

Eraldi moodulit litsentsis ei ole (põldude osa).

## 4. Kasutajaliides

**Kihtide paneel** (`LayerControl`, `LayerVisibility`)
- Rida **Piirangud**, alamvalikud: *Veekaitsevööndid ja keelualad*, *Kaitsmata põhjavesi*, *Karstiväljad*.
- Rida **Maaparandus**, alamvalikud: *Drenaažiga alad*, *Kraavid ja eesvoolud*.
- WMS otse gsavalik geoserverist (nagu kataster, `minZoom` 12), riigi serveri vaikestiil (`pta:msr_vork_vaikimisi` jms); `LAYER_SWATCH` värvid valitakse serveri stiiliga sarnaseks. Konfiguratsioon `src/services/maaAmetLayers.ts` kõrvale.
- Valitud põllu sees joonistatakse lahutatud tükid (`WATER_PROTECTION`, `FERTILIZER_PPP_BAN`) viirutatult salvestatud geomeetriast.

**Põllu kaart** (`FieldMapCard`), „Pindala“ rea all
- „Kasutatav X ha“ — ainult kui erineb pindalast.
- Üks rida olemasolevate liikidega, nt „Veekaitse 0,10 ha · Põhjavesi 1,20 ha · Drenaaž 8,40 ha · Kraavid 320 m“.

**Põllu muutmise aken** (`FieldEditDialog`), plokk **Piirangud**
- Tabel liigi kaupa: ha või m (numbrid paremale, `formatQty`), allikas (süsteemi nimi + kood, vööndi laius, veekogu/eesvoolu nimi).
- „Arvutatud pp.kk.aaaa HH:MM“; vea korral veateade ja viimase õnnestunud arvutuse aeg; arvutamata olekus „Arvutamata — tulemus tekib mõne minuti jooksul“.
- Nupp „Arvuta uuesti“.
- Drenaaži väli ainult loetav, vihje: „Tuleb maaparandussüsteemide andmetest automaatselt (viimase hooaja põld, vähemalt 0,1 ha drenaažiga alal).“

**Põldude tabel** (`FieldsTableView`)
- Veerg **Kasutatav (ha)**, kokkuvõte jaluses.
- CSV: kõik liigid eraldi veergudena + kasutatav pindala.

Kuupäevad pp.kk.aaaa HH:MM Tallinna ajas; identifikaatorid inglise keeles, UI-tekst eesti keeles.

## 5. AI ühendus

- Põldude tööriista vastuses hooaja juures `restrictions`: `usableAreaHa`, liikide `areaHa`, `ditchLengthM`, allikate nimed, `computedAt`, `error`.
- Uut tööriista ei lisata. AI juhendisse lühike kirjeldus väljadest ja märkus, et etiketipõhised puhvrid (SPe3) pole kaasas.

## 6. Juhend ja muudatuste nimekiri

- Kasutusjuhendi põldude peatükki lõik „Piirangud ja kasutatav pindala“ (andmeallikad, kasutatava pindala määratlus, uuendamise sagedus, mida ei arvestata).
- `npm run note` kirjed: Põllud (kasutatav pindala ja piirangud), Kaart (piirangute ja maaparanduse kihid), AI ühendus (piirangud põldude tööriistas).

## 7. Testimine

**Automaattestid**
- `compute.ts`: osaline kattuvus; kattuvad vööndid ei liitu topelt; objekt väljas → rida puudub; kraav sees / servast ≤ 10 m / kaugemal; MultiPolygon põld; vigane kuju; `usableAreaHa` kahe lahutatava liigi ühendist.
- `wfs.ts` salvestatud näidisvastustega (`__fixtures__`): bbox telgede järjekord, lehekülgede kaupa pärimine, XML veateade.
- `runner.ts`: vea korral eelmine tulemus säilib; aegunud hooaeg arvutatakse; 1 h paus pärast viga; drenaažimärk ainult viimase hooaja järgi; ettevõtete eraldatus (RLS).
- MCP: põldude tööriista vastuses on `restrictions`.

**Kontroll päris andmetega**
- Esimene täitmine testkliendil (Loisu koopia); 2–3 põllu võrdlus riigi kaardirakendusega.
- Ekraanipildid (`scripts/shot.mts`, hele + tume): kihid, põllu kaart, muutmise aken, tabel.
- Kogu testkliendi ümberarvutus < 15 min.

## Riskid

- Riik muudab kihtide nimesid/välju → hooaegadele tekivad veateated, vanad numbrid jäävad; vaikselt valeks ei muutu.
- Maaparandussüsteemi eesvoolu veekaitsevöönd on kihis 1 m. Kui PRIA/nõuetele vastavus nõuab laiemat puhvrit, see siin ei kajastu (järgmine etapp koos etiketipuhvritega).
