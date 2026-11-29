# Manused (pildid ja PDF-id) — kavand

Kuupäev: 29.11.2026
Seis: kinnitatud kasutajaga vestluses (osad 1–3), ootab kirjaliku kavandi ülevaatust.

## Eesmärk

Terises saab praegu ainult andmeid importida; faile ei hoita. Vaja on rakenduseülest manuste tuge:

- mullaproovi juurde labori PDF (nt Yara/Kevili analüüs koos hinnangute ja võrdlusväärtustega, mida CSV-s pole);
- seire (põllutöö kande) juurde pildid põllult, otse telefoni kaamerast, koos võtmise koha ja ajaga;
- masina ja haakeriista juurde remondi- ja hoolduspildid;
- AI ühendus saab manuseid lugeda (pilti näha, PDF-i teksti lugeda).

Väljas: remondi-/hoolduspäevik (eraldi hilisem projekt; siis kolivad remondipildid selle kirjete külge), põllu manused, võrguühenduseta üleslaadimise järjekord, piltidele joonistamine, manuste üldine otsinguleht, skannitud PDF-ide tekstituvastus (OCR), originaalpildi hoidmine.

## Otsused

1. **Omanikud esimeses versioonis:** mullaproov, põllutöö kanne (sh seire), masin, haakeriist.
2. **Pildi võtmise aeg ja koht** loetakse pildi metaandmetest brauseris ja salvestatakse; asukohaga pildid kuvatakse kaardil. Manuseid lisatakse ka telefonist põllul.
3. **AI ühendus** näeb nimekirja ja saab faili avada: pilt pildina, PDF serveri väljaloetud tekstina. OCR-i ei tehta.
4. **Failid serveri kettal**, öine varundus S3-ühilduvasse objektisalvestusse.
5. **Andmemudel:** üks manuste tabel, iga omanikutüübi jaoks oma viiteveerg; täidetud täpselt üks (andmebaasi kontroll). Uus omanik = uus veerg.

## Andmemudel (`Attachment`, tabel `attachments`)

| Väli | Tüüp | Sisu |
|---|---|---|
| `id` | String (cuid) | |
| `tenantId` | String | ettevõte, `current_setting('app.tenant_id')`, RLS nagu teistel tabelitel |
| `soilSampleId` | Int? | → `SoilSample`, `onDelete: Cascade` |
| `workEntryId` | String? | → `WorkEntry`, `onDelete: Cascade` |
| `vehicleId` | String? | → `Vehicle`, `onDelete: Cascade` |
| `implementId` | String? | → `Implement`, `onDelete: Cascade` |
| `kind` | String | `IMAGE` / `PDF` |
| `fileName` | String | algne failinimi (kuvamiseks ja allalaadimiseks) |
| `mimeType` | String | `image/jpeg`, `image/png`, `image/webp`, `application/pdf` |
| `sizeBytes` | Int | salvestatud faili suurus |
| `storageKey` | String | suhteline tee failide kaustas: `<tenantId>/<aasta>/<id>.<laiend>` |
| `hasThumbnail` | Boolean | pildi eelvaade `<id>.thumb.jpg` olemas |
| `width`, `height` | Int? | pildi mõõdud pärast vähendamist |
| `description` | String? | kasutaja kirjeldus, muudetav |
| `takenAt` | DateTime? | võtmise aeg pildi metaandmetest |
| `location` | Json? | GeoJSON `Point` (`[lng, lat]`), sama vorming nagu mullaproovi `geometry` |
| `pdfText` | String? | PDF-ist välja loetud tekst; skannitud PDF-il null |
| `createdById` | String? | lisanud kasutaja |
| `createdAt` | DateTime | |

- Andmebaasi kontroll: `num_nonnulls(soil_sample_id, work_entry_id, vehicle_id, implement_id) = 1`.
- Indeksid iga viiteveeru ja `tenantId + takenAt` peal.
- Õigused nagu teistel ettevõtte tabelitel (`scripts/tenancy/04-privileges.sql` muster); RLS poliitika `tenant_id = current_setting('app.tenant_id')`.

## Failide hoidmine

- Kaust `/home/debian/teris-files/` (koodikaustast väljas; tee `.env`-is `ATTACHMENTS_DIR`), sees `<tenantId>/<aasta>/`.
- Failinimi kettal = manuse id + laiend; kasutaja failinime ketta teel ei kasutata.
- Pilt: brauser vähendab pikema külje 2560 px peale, JPEG kvaliteet ~85% (~0,5 MB), pöörab õigetpidi (EXIF orientatsioon) ja teeb eelvaate (~400 px). PNG ja WebP teisendatakse samuti JPEG-iks. iPhone annab kaamerast/galeriist JPEG-i.
- PDF kuni 20 MB, salvestatakse muutmata.
- Veebiserveri päringupiir (praegu vaikimisi 1 MB) tõstetakse ainult üleslaadimise teel 25 MB peale.
- Originaalpilti ei hoita.

## Server

- `POST /api/attachments` — multipart: fail, eelvaade (pildil), omanik (`ownerType` + `ownerId`), `description`, `takenAt`, `location`, `width`, `height`. Server:
  - kontrollib omaniku olemasolu oma ettevõttes (RLS);
  - kontrollib faili tegelikku sisu (JPEG/PNG/WebP/PDF signatuur) ja suurust; vale tüüp → 400 eestikeelse teatega;
  - PDF-ist loeb teksti kerge teegiga (pdfjs-dist või unpdf, valitakse plaanis; mälukasutus peab sobima 2 GB serverile);
  - kirjutab faili, siis kirje; kirje ebaõnnestumisel kustutab faili.
- `GET /api/attachments?ownerType=&ownerId=` — omaniku manused.
- `GET /api/attachments/:id/file` ja `/thumb` — fail sisselogitud kasutajale oma ettevõtte piires, `Content-Disposition` algse nimega; avalikku linki pole.
- `PATCH /api/attachments/:id` — ainult `description`.
- `DELETE /api/attachments/:id` — lisaja või administraator; kirje kustub kohe, fail öise korrastusega.
- `GET /api/attachments/map?from=&to=` — asukohaga piltide kerged read kaardi jaoks.
- Tugiligipääs: lugemine nagu muudel andmetel, muutmine keelatud.
- Ühised tüübid ja omanikutüüpide loend sõltuvusteta moodulis (serveri `.ts` import).

## Kasutajaliides

**Manuste plokk** (üks komponent `AttachmentsPanel`): mullaproovi aken, põllutöö kande aken, masina ja haakeriista muutmise aken.

- Pildid eelvaadete ruudustikuna, PDF-id ridadena (ikoon, nimi, suurus).
- Arvutis lohistamine (`ui/Dropzone`); telefonis nupud **„Pildista“** (`capture="environment"`) ja **„Vali fail“**.
- Iga faili üleslaadimisel edenemisriba; katkemisel punane märk ja „Proovi uuesti“, teised jätkavad.
- **Salvestamata kanne:** valitud pildid ootavad brauseris ja laaditakse üles kohe pärast kande salvestamist. Salvestamata sulgemisel küsitakse kinnitust (pildid läheksid kaotsi).

**Vaataja:** suur pilt, nooled/pühkimine sama omaniku piltide vahel; kirjeldus (muudetav), võtmise aeg `pp.kk.aaaa HH:MM` (Tallinna aeg), lisaja; „Näita kaardil“ (kui asukoht), „Laadi alla“, „Kustuta“. PDF avaneb brauseri PDF-vaatajas uues aknas.

**Kaart:** kiht **„Pildid“** — asukohaga pildid kaamera-ikoonidena, lähestikused rühmitatud; klikk → eelvaade, kuupäev, omanik („Seire · Tauli vastas · 12.06.2026“); klikk eelvaatel avab omaniku akna. Ajafilter hooaja kaupa nagu mujal kaardil.

**Märgid:** mullaproovi, kande ja masina/haakeriista real kirjaklambri ikoon ja manuste arv.

Kuupäevad ja kellaajad alati `pp.kk.aaaa HH:MM`; komponendid `src/components/ui/`.

## AI ühendus

- `list_attachments` — filtrid: omanik (tüüp + id), põld, kuupäevavahemik, tüüp (`image`/`pdf`). Read: id, omanik, failinimi, tüüp, kirjeldus, `takenAt`, asukoht, `hasText`.
- `get_attachment` — pilt MCP pildisisuna; PDF tekstina osade kaupa (`offset`, ~20 000 märki korraga); skannitud PDF → selge teade „PDF-is pole loetavat teksti“.
- Mullaproovi, põllutöö kande ja masina/haakeriista vastustesse `attachmentCount`.
- Jääb ainult lugemiseks.

## Öised tööd

- **Varundus** (rclone, systemd taimer, öösel): `teris-files/` sünk + värske `pg_dump` (`PLATFORM_DATABASE_URL`) objektisalvestusse; hoitakse viimased 30 tõmmist. Konto ja ämbri loob kasutaja; võtmed `.env`-i / rclone seadistusse, mitte koodi.
- **Korrastus** (rakenduse sisene ajastaja nagu sõitude import): kettal olevad failid, millel pole kirjet, kustutatakse 7 päeva pärast.

## Testid

- Pildi vähendamine, orientatsioon, aja ja koha lugemine (näidispildid).
- Faili sisu kontroll (vale signatuur, liiga suur fail).
- Teise ettevõtte manusele ligipääs → keeld (fail ja kirje).
- PDF-i teksti väljalugemine (tekstiga ja skannitud näidis).
- Omaniku kustutamisel kirje kustub; korrastus kustutab orvud 7 päeva järel.
- Salvestamata kande ooteloogika.
- AI tööriistad.
- Ekraanipildid (light + dark) enne „valmis“: plokk, vaataja, telefonivaade, kaardikiht.

## Etapid (igaüks eraldi live'i)

1. Andmemudel, failide hoidmine, üleslaadimise/allalaadimise tee, päringupiir; manuste plokk mullaproovi aknas.
2. Plokk põllutöö kande aknas (telefonikaamera, salvestamata kande ooteloogika) ning masina ja haakeriista aknas; märgid nimekirjades.
3. Kaardikiht „Pildid“.
4. AI ühendus.
5. Öine varundus ja korrastus (võib teha varem, kui objektisalvestuse konto on olemas).

## Väljalase

Read `changelog/unreleased.jsonl`-i etappide kaupa:
- `feature`, `Põllud`: „Mullaproovi juurde saab lisada labori PDF-i ja pilte“
- `feature`, `Põllutööd`: „Põllutöö kande ja seire juurde saab lisada pilte, ka otse telefoni kaamerast koos pildistamise koha ja ajaga“
- `feature`, `Tehnika`: „Masina ja haakeriista juurde saab lisada pilte ja dokumente“
- `feature`, `Kaart`: „Kaardil on kiht „Pildid“ asukohaga piltidega“
- `feature`, `AI ühendus`: „AI saab manuseid lugeda: näeb pilte ja loeb PDF-ide teksti“
