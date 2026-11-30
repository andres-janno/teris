---
version: alpha
name: TERIS
description: Teraviljakasvatajate infosüsteemi (kaart, põllud, põllutööd, laoarvestus, tehnika) rakenduse ja teenusepakkuja admini kasutajaliides.
colors:
  background: "#f8fafc"
  foreground: "#0f172a"
  card: "#ffffff"
  card-hover: "#f1f5f9"
  popover: "#ffffff"
  muted: "rgba(15, 23, 42, 0.04)"
  muted-hover: "rgba(15, 23, 42, 0.08)"
  muted-foreground: "#475569"
  subtle: "#64748b"
  border: "rgba(15, 23, 42, 0.12)"
  input: "rgba(15, 23, 42, 0.18)"
  field: "#f8fafc"
  secondary: "rgba(15, 23, 42, 0.05)"
  secondary-hover: "rgba(15, 23, 42, 0.10)"
  secondary-border: "rgba(15, 23, 42, 0.14)"
  overlay: "rgba(5, 8, 15, 0.6)"
  primary: "#16a34a"
  primary-strong: "#16a34a"
  primary-hover: "#15803d"
  primary-from: "#16a34a"
  primary-to: "#22c55e"
  selection: "#16a34a"
  selection-hover: "#15803d"
  info: "#2563eb"
  warning: "#b45309"
  warning-solid: "#f59e0b"
  sky: "#0284c7"
  destructive: "#e11d48"
  danger-solid: "#e11d48"
  accent: "#9333ea"
  success-text: "#166534"
  info-text: "#1d4ed8"
  sky-text: "#0369a1"
  warning-text: "#92400e"
  danger-text: "#be123c"
  accent-text: "#7e22ce"
  info-solid: "#2563eb"
  accent-solid: "#9333ea"
  on-warning: "#ffffff"
typography:
  sans:
    fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif"
  brand-word:
    fontFamily: Outfit
    fontWeight: 800
  2xs:
    fontSize: 12px
    lineHeight: 16px
  xs:
    fontSize: 12px
    lineHeight: 16px
  sm:
    fontSize: 13px
    lineHeight: 18px
  base:
    fontSize: 13px
    lineHeight: 18px
  lg:
    fontSize: 16px
    lineHeight: 22px
  xl:
    fontSize: 20px
    lineHeight: 28px
rounded:
  sm: 6px
  md: 10px
  lg: 16px
  full: 9999px
spacing:
  base: 0.25rem
components:
  button-primary:
    backgroundColor: "{colors.primary-from}"
    textColor: "#ffffff"
    rounded: "{rounded.md}"
    height: 32px
  button-primary-hover:
    backgroundColor: "{colors.primary-strong}"
  button-secondary:
    backgroundColor: "{colors.secondary}"
    textColor: "{colors.foreground}"
    rounded: "{rounded.md}"
    height: 32px
  button-secondary-hover:
    backgroundColor: "{colors.secondary-hover}"
  button-ghost:
    textColor: "{colors.muted-foreground}"
    rounded: "{rounded.md}"
    height: 32px
  button-ghost-hover:
    backgroundColor: "{colors.muted}"
    textColor: "{colors.foreground}"
  button-danger:
    backgroundColor: "{colors.danger-solid}"
    textColor: "#ffffff"
    rounded: "{rounded.md}"
    height: 32px
  button-sm:
    height: 28px
    typography: "{typography.xs}"
  button-xs:
    height: 20px
    rounded: "{rounded.sm}"
    typography: "{typography.2xs}"
  button-icon-xs:
    size: 20px
    rounded: "{rounded.sm}"
  button-icon-sm:
    size: 28px
    rounded: "{rounded.sm}"
  button-icon-lg:
    size: 40px
    rounded: "{rounded.full}"
  input:
    backgroundColor: "{colors.field}"
    textColor: "{colors.foreground}"
    rounded: "{rounded.sm}"
    height: 32px
    typography: "{typography.sm}"
  input-sm:
    height: 28px
    typography: "{typography.xs}"
  card:
    backgroundColor: "{colors.card}"
    rounded: "{rounded.lg}"
    padding: 16px
  card-tile:
    backgroundColor: "{colors.muted}"
    rounded: "{rounded.md}"
  dialog:
    backgroundColor: "{colors.popover}"
    rounded: "{rounded.lg}"
    width: 640px
  dialog-sm:
    width: 440px
  dialog-lg:
    width: 840px
  dialog-xl:
    width: 1240px
  badge:
    rounded: "{rounded.full}"
    typography: "{typography.2xs}"
  toggle-group-item-selected:
    backgroundColor: "{colors.primary-strong}"
    textColor: "#ffffff"
---

# TERIS

## Overview

TERIS on teraviljakasvatajate infosüsteem: kaart, põldude ja põllutööde registrid, laoarvestus ja tehnika. Liides on tihe töövahend, kus palju andmeid mahub ühele ekraanile ilma kerimiseta. Disainisuund on „sama, aga korras“: roheline põhivärv, ümarad nurgad, tahked pinnad ning hele ja tume teema, kõik ühiste komponentide ja kokkulepitud skaalade kaudu. Sama komponendikiht teenindab ka teenusepakkuja admini.

## Colors

- Värvi kasutatakse ainult tähendusliku nime kaudu. Nimed vahetuvad heleda ja tumeda teemaga ise, seega vaates tumeda teema eraldi klassi tavaliselt vaja pole.
- Teema väärtuste ainus allikas on teemafail; tähenduslikud nimed viitavad sinna. Uut värvi ei kirjutata komponenti ega vaatesse koodina.
- Andmevärvid (kultuur, kaardikiht, sõiduk, mulla tase, graafiku seeriad) on andmed, mitte kasutajaliidese toonid. Need tulevad ühisest andmevärvide moodulist ja rakenduvad dünaamilise stiilina.
- Roheline on põhitegevuse ja valitud oleku värv. Valitud olek (peamenüü sakk, valitud aasta, märkeruut) kasutab heledamat tahket rohelist mõlemas teemas.
- Põhinupu gradient on mõlemas teemas sama.
- Olekutoonid: success = tehtud, aktiivne, oma; info = plaanis, renditud; warning = ootel, kontrolli; danger = viga, puudus; accent = PRIA-ga seotud rõhk; neutral = muu.
- Olekuteksti jaoks kasuta `*-text` tooni, mitte baastooni. Baastooni tekstina (`primary`, `warning` jne) kasuta ainult siis, kui kontrastitest seda paari katab.
- Tekst peab mõlemas teemas olema vähemalt WCAG AA kontrastiga; uue värvipaari lisamisel lisa see kontrastitesti.
- `muted` on vaikne taust (tabeli hover, sisemine plaat), mitte hall tekst. Hall abitekst on `muted-foreground`, kõige hallim tekst ja kohatäide on `subtle`.

## Themes

Hele teema on vaikimisi ja selle väärtused on frontmatteris. Tume teema lülitub juurelemendi teemaatribuudiga; tabel on dokumentatsioon, frontmatter ei ole teemateadlik.

| Token | Tume teema |
| --- | --- |
| background | `#090d16` |
| foreground | `#f8fafc` |
| card | `#0f172a` |
| card-hover | `#1e293b` |
| popover | `#0f172a` |
| muted | `rgba(255, 255, 255, 0.04)` |
| muted-hover | `rgba(255, 255, 255, 0.08)` |
| muted-foreground | `#94a3b8` |
| subtle | `#8796ab` |
| border | `rgba(255, 255, 255, 0.08)` |
| input | `rgba(255, 255, 255, 0.12)` |
| field | `rgba(255, 255, 255, 0.06)` |
| secondary | `rgba(255, 255, 255, 0.07)` |
| secondary-hover | `rgba(255, 255, 255, 0.14)` |
| secondary-border | `rgba(255, 255, 255, 0.12)` |
| primary | `#22c55e` |
| info | `#3b82f6` |
| warning | `#f59e0b` |
| destructive | `#f43f5e` |
| accent | `#a855f7` |
| success-text | `#22c55e` |
| info-text | `#60a5fa` |
| sky-text | `#38bdf8` |
| warning-text | `#f59e0b` |
| danger-text | `#fb7185` |
| accent-text | `#c084fc` |
| on-warning | `#0f172a` |

Tabelist puuduvad tokenid on mõlemas teemas samad.

## Typography

- Põhitekst kasutab operatsioonisüsteemi kirjatüüpi, et pool- ja täispaks kaal oleksid päriskaalud, mitte sünteesitud.
- Logosõna kirjatüüp on ainult brändisõnas (sisselogimine, admin), mitte rakenduse tekstis.
- Kirjasuurusi on ainult kuus nimega astet; vaikeskaala on tühistatud, et suvalist suurust ei saaks kasutada.
- Astmete rollid: `2xs` väikesed märgised, tabeli päised ja ühikud; `xs` tabeli sisu, abitekst ja filtrid; `sm` põhitekst, väljad ja nupud; `base` rõhutatud tekst ja dialoogi alapealkirjad; `lg` dialoogi ja paneeli pealkiri; `xl` vaate pealkiri.
- Jaotise pealkiri on väike suurtäheline poolpaks tekst (`SectionTitle`).
- Numbrid on alati paremale joondatud; numbriväljas ühelaiuste numbritega. Kogused vormindatakse ühise koguse vormindajaga.

## Layout

- Vahed ainult Tailwindi sammudest 0.5, 1, 1.5, 2, 2.5, 3, 4, 6 ja 8 baasühikust (sh negatiivsed); vahe-skaalat ei laiendata.
- Paigutuse mõõt, mis on skaalast suurem, kirjutatakse reegli-sisese CSS-muutujana, mitte uue skaalaastmena.
- Täislehe vaated täidavad akna kõrguse päise all ja keritakse sisemiselt; registri vaade on filtririba pluss tabel, mis täidab ülejäänud kõrguse.
- Registrite filtrid on ühises filtriribas kolme laiusastmega; iga filtrit ümbritseb ühine X-nupp tingimuse eemaldamiseks.
- Kaartide loendid kasutavad ühist kaardiruudustikku.
- Kitsa ekraani murdepunkt tuletatakse vanast `max-width` päringust kujul `max-[N+1px]`. Uusi nimega murdepunkte on kolm: `xl` logo vahetuseks, `sm` vormiruudustikuks, `md` ainult näidistelehel.

## Elevation & Depth

- Pinnad on tahked: klaasiefekti ja tausta hägustust ei kasutata kusagil.
- Sügavusastmeid on kolm: lehe- ja registrikaart kerge kaardivarjuga; kaardi peal ujuv paneel ja dialoog tugevama dialoogivarjuga; sisemine plaat ilma varjuta, vaikse taustaga.
- Dialoog ja hüpikud asuvad kaardikihtide kohal; kinnitus- ja teatedialoog on omakorda kõigi menüüde kohal.
- Põhinupul on roheline kuma, mis hõljumisel tugevneb ja nupp tõuseb veidi.
- Tabeli kleepuv päis ja kinnitatud veerud on läbipaistmatud, et read ei paistaks läbi.

## Shapes

- `sm`: väljad, sakid, menüükirjed, ikoonnupud ja mini-nupud.
- `md`: nupud, menüüd, hüpikud ja sisemine plaat.
- `lg`: kaardid, ujuvpaneelid ja dialoogid.
- `full`: märgid ja ümmargune esitusnupp.

## Components

Kõik nupud, dialoogid, tabelid, märgid, sakid, väljad, menüüd ja hüpikud tulevad ühisest komponendikihist. Kui vajalik puudub, lisatakse ühisesse kihti variant või uus komponent, mitte vaatepõhine klass.

**Nupud**
- Variandid: `primary` (üks põhitegevus), `secondary` (vaikimisi), `ghost`, `danger`, `danger-ghost` (punane ikoon), `link` (tekstilink), `plain` (kogu rea klõpsatav ala).
- Ikoonnupu suurusi on kolm: tabelis ja kaardi nurgas `icon-xs`, tööriistaribal ja päises `icon-sm`, esitusnupp `icon-lg`. Muud suurust ei lisata.
- Valitud olek antakse `aria-pressed`-iga; ghost ja secondary näitavad siis rohelist tooni.
- Rakenduse vihje on ainult tekstita ikoonnuppudel.

**Vormiväljad**
- Väljal on kaks suurust: tavaline (sama kõrgus kui nupul) ja väike tabeli ridades.
- Kuupäev on alati `DateInput` kujul pp.kk.aaaa Tallinna ajas; arv `NumberInput` ühikuga lõpus; otsinguga valik `FilterSelect`; otsing `SearchInput`.
- Ühik, ikoon või nupp välja sees teeb väljast grupi, mille ääris ja fookus on ümbrisel.
- Vea olek antakse `aria-invalid`-iga.

**Tabel**
- Numbriveerg on paremale joondatud.
- Valitud rida: hele roheline toon ja roheline riba vasakus servas. Reatoonid: success, warning, muted (mitteaktiivne), group (vahepealkiri), total.
- Päis kleepub ainult kõrgusega piiratud kerimisalas.

**Märk (Badge)**
- Soft on vaikimisi; solid ainult rõhutatud olekule (lõpetatud, kinnitatud, aktiivne, ootel arv); outline äärisega.
- Andmevärv (nt kultuur) on märgil ainult olekupunktina.

**Sakid ja valikud**
- `Tabs` vahetab paneeli; `ToggleGroup` valib väärtuse ilma paneeli vahetamata (aasta, filter, vormi valik); `NavSwitch` vahetab vaadet.

**Kaart**
- Variandid: `surface` (lehe- ja registrikaart), `floating` (kaardi peal ujuv paneel), `tile` (sisemine plaat).
- Valitud kaart: roheline ääris ja rõngas. Klõpsatav kaart on `CardButton`.
- Kaart annab välimuse (taust, ääris, nurk, vari, polster); vaade annab ainult asetuse, kirjasuuruse ja tekstivärvi.

**Dialoog**
- Viis laiust pluss sisu järgi laienev; dialoog ei ületa akna kõrgust.
- Päise ikoon on alati põhivärvi; vaade annab ainult ikooni.
- Esc sulgeb alati; taustaklõps sulgeb ainult kinnitus- ja teatedialoogi.

**Muud**
- Tühi register ja laadimine: `EmptyState`. Teatekast: `Alert` toonidega error, success, info, warning, neutral.
- Lehe päis `PageHeader`, näitaja `StatTile`, legendikirje `LegendItem`, rida „silt … väärtus“ `KeyValueRow`, ikoon ruudus `IconBox`.

## Do's and Don'ts

- Don't kasuta klaasikaarti ega tausta hägustust.
- Don't kasuta suvalisi Tailwindi väärtusi kirjasuuruse, vahe, nurga, tausta või äärise jaoks (`text-[…]`, `p-[…]`, `m-[…]`, `gap-[…]`, `rounded-[…]`, `bg-[…]`, `border-[…]`); suurused (`w-[…]`, `max-h-[…]`) on lubatud.
- Don't kasuta vaates tooreid `<button>`, `<input>`, `<select>`, `<textarea>` ega `<table>` elemente; erand on faili- ja liugurisisend.
- Don't tee klõpsatavat `div`/`span` elementi `role="button"`-iga väljaspool ühist komponendikihti.
- Don't loo vaates uusi CSS-klasse nuppudele, dialoogidele, tabelitele, märkidele, sakkidele, väljadele, menüüdele ega hüpikutele.
- Don't kirjuta vaates ega serveris värvikoodi; andmevärvid tulevad andmevärvide moodulist.
- Don't kasuta staatilist `style`-atribuuti; see on ainult andmest tulevale väärtusele.
- Don't kasuta defineerimata värviklasse nagu `text-emerald`, `text-muted` või `text-blue`.
- Don't kasuta andmevärvi märgi taustana.
- Don't lisa uut ikoonnupu suurust.
- Do liida klassid `cn()`-ga, mitte malli-stringiga.
- Do hoia `npm run ui-audit` vastavad read nullis.
