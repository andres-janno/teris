# TERIS

Teraviljakasvataja abirakendus: PRIA põllud ja külvikord, masinapark ja
masinate telemeetria, mullaproovid, põlluraamat, seotud isikud.

## Arhitektuur

    Brauser ──HTTPS──> Apache (teris.ee)
                         └─> 127.0.0.1:8820  teris.service (node dist-server/prod.js)
                               ├─ /api/*  API + sisselogimine (src/server/apiHandler.ts, authGate.ts)
                               ├─ /, /privacy, /llms.txt, robots.txt, sitemap.xml  avalik landing (src/server/landing/, src/landing/)
                               └─ muu     dist/ (React + Vite)
                             PostgreSQL: teris_db (Prisma), telemetry_tsdb (telemeetria)

- Kasutajaliides: React 19 + TypeScript + Vite, kaart Leaflet.
- Server: `node:http` ilma raamistikuta, Prisma 6. Sama API käsitleja töötab ka
  `npm run dev` puhul (Vite'i plugin `src/server/dbApiPlugin.ts`).
- Avaleht: `/` ilma sessioonita näitab avalikku landing'ut, sisselogimine on aadressil
  `/login`; sessiooniga `/` avab rakenduse. Kasutajatoe link on `/support#<token>`
  ja parooli määramise link `/set-password#<token>` (vanad `/tugi`, `/parool` töötavad aliastena).
- Sisselogimine: kasutajad ja sessioonid andmebaasis (`users`, `sessions`),
  `HttpOnly` küpsis, paroolid `scrypt`.

## Arendusprotsess

Kood elab serveris `/home/debian/teris` (git remote `git.5dvision.ee:andresj/teris.git`,
haru `master`). Live (`teris.service`) jookseb **ehitatud** koodist (`dist/`, `dist-server/`),
seega faili muutmine live'i ei muuda — muudatus jõuab kasutajani alles `npm run release`
järel.

### Landing

`.env` muutuja `LANDING_NOTIFY_EMAIL` on huvivormi teavituse saaja. Landing'u tekstid on
failis `src/landing/content.et.ts`.

### Muudatuse tsükkel

1. **Muuda koodi** serveri kaustas (otse SSH-s või kohalikust masinast sshfs-mountiga;
   `npm`/`npx` käsud käivita alati serveris).
2. **Proovi arendusserveris** (valikuline, kasutajaliidese muudatuste puhul soovitatav):
   ```bash
   ssh -L 5173:127.0.0.1:5173 uvn-243-120.tll07.zonevs.eu
   cd /home/debian/teris && npm run dev
   ```
   Ava kohalikus brauseris `http://localhost:5173` ja logi sisse sama kontoga mis live'is
   (Chrome/Firefox; Safari ei pruugi `Secure` küpsist `http://localhost` peal salvestada).
   Vite laeb muudatused kohe (HMR). **NB:** arendusserver kasutab **sama andmebaasi** mis
   live — importimine, kustutamine jm muudavad päris andmeid.
3. **Kontrolli:** `npx tsc --noEmit -p tsconfig.app.json` ja `npm test`. Serveri- või
   sisselogimise muudatuse puhul ka `BASE=http://127.0.0.1:8820 npx tsx scripts/auth-smoke.mts`
   (pärast releasi).
4. **Commit** (`git add <failid>`, mitte `git add -A` — vt „Failid, mis ei käi git'i“).
5. **Release:** `npm run release` (tüübikontroll + testid + ehitus + teenuse taaskäivitus;
   kui mõni samm kukub, teenust ei taaskäivitata ja live jääb vanale versioonile).
6. **Kontrolli live'i:** `systemctl is-active teris`, `journalctl -u teris -n 30 --no-pager`,
   brauseris https://teris.ee (kõva värskendus Cmd+Shift+R).
7. **Push:** `git push origin master`.

### Andmebaasi skeemi muudatus

1. Varukoopia: `pg_dump "…" -Fc -f ~/db_backups/teris_db_$(date +%Y%m%d_%H%M%S).dump`.
2. Muuda `prisma/schema.prisma`, siis `npx prisma db push` ja `npx prisma generate`.
3. `npm run release`.

`db push` muudab live'i andmebaasi kohe, kuid live'i kood uueneb alles releasiga. Seetõttu
tee muudatused **lisavalt** (uus veerg/tabel, vaikeväärtusega või `NULL`-lubav);
veeru eemaldamine või ümbernimetamine tee eraldi sammuna pärast seda, kui kood seda enam
ei kasuta.

### Tagasipööramine

Kui release rikkus live'i: `git log --oneline` → `git revert <commit>` (või
`git checkout <eelmine> -- <failid>`) → `npm run release`. Skeemimuudatuse korral taasta
vajadusel varukoopia `pg_restore`-ga.

### Uus sõltuvus

`npm install <pakett>` serveris, commit'i ka `package.json` ja `package-lock.json`.
Kui arendusserver jookseb, taaskäivita see (Vite'i sõltuvuste vahemälu).

### Reeglid

- Isikuandmetega impordifailid ainult `._scratch/` kausta — mitte kunagi git'i.
- Paroole ei kirjutata faili, logisse ega vestlusesse; kasutaja määrab oma parooli ise
  käsuga `npm run user -- …`.
- Enne andmeid kustutavat või massilist muudatust tee andmebaasist varukoopia.

## Käsud (serveris `/home/debian/teris`)

| Käsk | Tegevus |
|---|---|
| `npm run release` | tüübikontroll, testid, ehitus, `teris` teenuse taaskäivitus |
| `npm run build` | kasutajaliides `dist/` + server `dist-server/` |
| `npm test` | ühiktestid (Vitest) |
| `npm run user -- add <nimi> [--display "Nimi"] [--email aadress]` | uus kasutaja (parool küsitakse) |
| `npm run user -- passwd <nimi>` | parooli muutmine |
| `npm run user -- disable <nimi>` / `enable <nimi>` | keelamine / lubamine |
| `npm run user -- list` | kasutajad |
| `npm run user -- logout <nimi>` | lõpetab kasutaja sessioonid |
| `npm run user -- admin <nimi>` / `unadmin <nimi>` | annab / võtab admini õiguse |
| `npm run dev` | Vite arendusserver `127.0.0.1:5173` (nt SSH tunneliga) |

Kasutajaid saab hallata ka rakenduses: kasutajamenüü → **Kasutajad** (ainult admin). Admini
lisatud või lähtestatud parool on ajutine — kasutaja peab selle esimesel sisselogimisel vahetama.

Uuele kasutajale saadetakse vaikimisi e-postiga kutse (link kehtib 7 päeva); sisselogimise
lehel on „Unustasid parooli?“ (link kehtib 1 tund). Kirjad saadab serveri Postfix (DKIM
selektor `teris`, domeen `teris.ee`); `.env`: `MAIL_FROM`, `APP_BASE_URL`,
`MAIL_DISABLED=1` (arenduses kirju ei saadeta).

Tüübikontroll: `npx tsc --noEmit -p tsconfig.app.json`.
Integratsioonitest töötava serveri vastu: `BASE=http://127.0.0.1:8820 npx tsx scripts/auth-smoke.mts`.

## Teenus ja logid

- `sudo systemctl status|restart teris`, logid `journalctl -u teris -f`.
- Apache: `/etc/apache2/sites-available/teris.ventcap.ee.conf` (`*.ventcap.ee` sertifikaat).

## Andmebaas

- Ühendused `.env` failis (`DATABASE_URL`, `TSDB_DATABASE_URL`) — ei ole repos.
- Skeem: `prisma/schema.prisma`; muudatus: `npx prisma db push` + `npx prisma generate` + `npm run release`.
- **Enne ohtlikku muudatust varukoopia:** `pg_dump … -Fc -f ~/db_backups/teris_db_<aeg>.dump`.
- **Prisma-välised piirangud:** `db push` ei loo CHECK-piiranguid. Uues keskkonnas või taastamisel käivita pärast `db push`-i
  `psql "${MIGRATE_DATABASE_URL%%\?*}" -v ON_ERROR_STOP=1 -f scripts/attachments/01-owner-check.sql`
  (manusel täpselt üks omanik; korduvkäivitatav).

## Manuste failid

- Failid on koodikaustast väljas: `.env`-is `ATTACHMENTS_DIR=/home/debian/teris-files` (sees `<tenantId>/<aasta>/<id>.<laiend>`).
  Ilma selleta üleslaadimine ebaõnnestub ja öine orbfailide korrastus ei käivitu.
- Orbfailid (kettal, kirjeta, üle 7 päeva) kustutab rakenduse sisene korrastus kord ööpäevas.
  Varukoopiast taastamisel taasta failid ja andmebaas koos, muidu loeb korrastus kirjeta failid orbudeks.

## Failid, mis ei käi git'i

- `._scratch/` — impordifailid (PRIA, põlluraamat, mullaproovid); sisaldavad isikuandmeid.
- `.env`, `dist/`, `dist-server/`, `node_modules/`.
