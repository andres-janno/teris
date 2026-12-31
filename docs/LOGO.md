# TERIS – Visuaalne Identiteet ja Logofailide Juhend

See dokument kirjeldab **TERIS** (teraviljakasvatajate infosüsteemi) ametlikke visuaalse identiteedi elemente, värvipaletti, logovariante ja koodinäiteid veebirakenduses kasutamiseks.

---

## 1. Brändi Sümboolika ja Taust

Logomärk ühendab teraviljakasvatuse põhiväärtused kaasaegse tarkvaradisainiga:
- **Sisemine südamik (Viljatera):** Sümboliseerib väärtuslikku saaki, kvaliteetset seemet ja küpset vilja (oder, nisu, kaer, rukis).
- **Väliskestad ja ohed (Viljapea / Tärkav oras):** Sümboliseerib kasvu, põlluelu ja ülespoole pürgivat taime elujõudu.
- **Tüpograafia:** Jõuline, kergelt paremale kaldu sans-serif font väljendab stabiilsust, tööstuslikku kindlust ja dünaamilist progressi.

---

## 2. Ametlik Värvipalett

Värviskeem on loodud spetsiaalselt teraviljakasvatajate äratundmisvajadust ja elukeskkonda arvestades:

| Värv | HEX | RGB | Kasutusala ja Semantika |
| :--- | :--- | :--- | :--- |
| **Küps Viljakuld** | `#D9822B` | `rgb(217, 130, 43)` | Embleemi sisetera. Valminud saagi ja väärtuse sümbol. |
| **Orase roheline** | `#4C9A2A` | `rgb(76, 154, 42)` | Embleemi väliskestad ja kõrred. Tärkav ja võrsuv oras (vt p 2.1). Varem `#1B5E20`. |
| **Turbapruun / Muld** | `#5C4033` | `rgb(92, 64, 51)` | Tekst "TERIS". Turba ja mulla toon, loetav kontrast (valgel 9,39 : 1). Varem metsaroheline `#143820`, mis mõjus peaaegu mustana (vt p 2.2). |
| **Särav Viljakuld (Hele)** | `#E5A93C` | `rgb(229, 169, 60)` | Alternatiivne heledam kuldne toon või gradientaktsent. |
| **Tekst tumedas teemas** | `#F8FAFC` | `rgb(248, 250, 252)` | Tekst "TERIS" tumedal taustal (teema tekstivärv); turbapruun seal ei paista. Märgi värvid jäävad samaks. |
| **Antratsiitmuld (Tume)** | `#1F2937` | `rgb(31, 41, 55)` | Neutraalne tume taust või trükitekst. |

### 2.1 Miks orase roheline on heledam kui tekst

Varasem embleemi roheline (`#1B5E20`) ja teksti metsaroheline (`#143820`) olid peaaegu sama tumedad
(kontrast omavahel **1,65 : 1**). Väikeses mõõdus (päis, favicon) sulasid märk ja tekst üheks tumedaks
laiguks ning embleemi kujund ei eristunud. Seetõttu on embleemi roheline viidud heledamaks ja kergelt
kollakamaks toonideks, tekst jääb tumedaks.

**Põhjendus põllumajanduse maailmast:**

- **Noor oras on hele.** Teravilja tärkamise ja võrsumise ajal (BBCH 10–29) on taimik hõre ja lehed
  noored, mistõttu põld paistab heledama, kollakasrohelise toonina. Tumeroheline on hilisem, tihe ja
  lopsakas taimik. Embleemi väliskestad tähistavad LOGO.md järgi just *tärkavat orast ja kasvu* —
  hele, värske roheline vastab sellele täpsemalt kui peaaegu must roheline.
- **Muld ja taim on põllul eri kihid.** Põldu ülalt vaadates moodustavad tume muld ja hele roheline
  taimik selge kontrasti. Logos kannab sama rolli tume "mulla" tekst ja hele "orase" märk: kaks eraldi
  kihti, mitte üks tume pind.
- **Elujõulise taimiku keel täppisviljeluses.** Taimkatte indeksite (nt NDVI) kaartidel ja
  satelliidipiltidel kujutatakse kasvavat, elujõulist taimikut erksates rohelistes toonides. Põllumehele
  tähendab erk roheline "taim kasvab", tume pigem varju või mulda.
- **Äratuntavus väljal.** Põllumajandustehnika ja -brändid kasutavad tunnusvärvina keskmise heledusega
  küllastunud rohelisi, mitte peaaegu musti — need on kaugelt ja väikeses mõõdus paremini eristatavad.

**Kontrastid (WCAG suhtelise heleduse järgi):**

| Paar | Enne (`#1B5E20`) | Nüüd (`#4C9A2A`) | Märkus |
| :--- | :---: | :---: | :--- |
| Embleemi roheline ↔ tekst `#143820` | 1,65 : 1 | **3,69 : 1** | Märk ja tekst eristuvad selgelt (teksti värv hiljem muudetud, vt p 2.2) |
| Embleemi roheline ↔ valge taust | 7,87 : 1 | **3,52 : 1** | Üle graafikaelementide nõude 3 : 1 |
| Embleemi roheline ↔ viljakuld `#D9822B` | — | 1,20 : 1 | Eristus põhineb toonil (roheline vs oranž), mitte heledusel |

Veel heledamaid rohelisi (nt `#4CAF50`) ei kasutata, sest need langevad valgel taustal alla 3 : 1.

### 2.2 Miks tekst on turbapruun

Teksti metsaroheline `#143820` mõjus peaaegu mustana, mistõttu ei kandunud edasi p 2.1 mõte, et tekst on
"muld". Seepärast on sõna "TERIS" värviks valitud turbapruun `#5C4033`, mis on selgelt pruun, aga
loetavuse jaoks piisavalt tume. Siis jaguneb logo värvides selgelt: roheline on oras, oranž on vili ja
pruun on muld.

| Paar | Kontrast | Märkus |
| :--- | :---: | :--- |
| Tekst `#5C4033` ↔ valge taust | **9,39 : 1** | Üle WCAG AAA nõude (7 : 1) |
| Tekst `#5C4033` ↔ orase roheline `#4C9A2A` | 2,67 : 1 | Eristus toonil (pruun vs roheline); märk ja tekst ei kattu |
| Tekst `#5C4033` ↔ viljakuld `#D9822B` | 3,21 : 1 | Sama toonipere, eristus heledusel |

Heledamaid pruune (nt `#6F4E37`) ei kasutata: need mõjuvad väikeses mõõdus (päis) kahvatult.

---

## 3. Failide Inventar

Kõik SVG-failid asuvad repositooriumi juurkaustas või varade kataloogis:

### Värvilised variandid (Esmane bränding)
1. **`teris-logo-color.svg`** (512×512)  
   Täisvärvides vertikaalne logo (embleem + "TERIS" all). Kasuta esilehel, sisselogimisvaatel, splash-ekraanidel ja dokumentidel.
2. **`teris-horizontal-color.svg`** (443×120)  
   Horisontaalne päiselogo (märk vasakul, tekst paremal). Optimeeritud veebirakenduse ülemisele navigatsiooniribale (navbar).
3. **`teris-icon-color.svg`** (512×512)  
   Värviline ikoonimärk ilma tekstita. Kasutamiseks favikonina (`favicon.svg`), PWA mobiiliikoonina ja väiksemates kasutajaliidese elementides.

### Monokroomsed variandid (Teematugi ja trükk)
4. **`teris-logo.svg`** (512×512)  
   Ühevärviline vertikaalne logo `fill="currentColor"` toega. Pärib automaatselt teksti värvi (tume/hele teema).
5. **`teris-horizontal.svg`** (443×120)  
   Ühevärviline horisontaalne logo navbari.
6. **`teris-icon.svg`** (512×512)  
   Ühevärviline puhas ikoonimärk.

> **Märkus tehnoloogia kohta:**  
> Kõik tähed ja kujundid on 100% vektorrajad (`<path>`). Ükski SVG ei vaja kuvamiseks väliseid kirjatüüpe ega fontide allalaadimist.

---

## 4. Kasutusnäited Koodis

### A. HTML Standard

```html
<!-- Navigatsiooniriba logo -->
<a href="/" class="navbar-brand">
  <img src="/teris-horizontal-color.svg" alt="TERIS" height="40" />
</a>

<!-- Favicon brauseri sakil -->
<link rel="icon" type="image/svg+xml" href="/teris-icon-color.svg" />
```

### B. React / Next.js Komponent (Tailwind CSS toega)

Monokroomse ikooni kasutamine dünaamilise teemaga (`currentColor`):

```tsx
import React from 'react';

interface TerisIconProps {
  className?: string;
}

export const TerisIcon: React.FC<TerisIconProps> = ({ 
  className = 'w-8 h-8 text-emerald-700 dark:text-emerald-400' 
}) => {
  return (
    <svg 
      className={className} 
      viewBox="0 0 512 512" 
      fill="currentColor" 
      aria-label="TERIS logo"
    >
      <g id="teris-emblem">
        <path d="M 64.1 52.9 L 64.1 326.6 L 196.6 459.1 L 247.9 459.1 L 247.9 391.6 L 132.9 276.6 L 90.4 276.6 L 90.4 52.9 Z" />
        <path d="M 106.6 52.9 L 106.6 219.1 L 197.9 310.4 L 247.9 310.4 L 247.9 242.9 L 166.6 161.6 L 129.1 161.6 L 129.1 52.9 Z" />
        <path d="M 405.4 52.9 L 405.4 219.1 L 314.1 310.4 L 264.1 310.4 L 264.1 242.9 L 345.4 161.6 L 382.9 161.6 L 382.9 52.9 Z" />
        <path d="M 447.9 52.9 L 447.9 326.6 L 315.4 459.1 L 264.1 459.1 L 264.1 391.6 L 379.1 276.6 L 421.6 276.6 L 421.6 52.9 Z" />
      </g>
    </svg>
  );
};
```

### C. Vue 3 Komponent

```vue
<template>
  <img 
    :src="isDark ? '/teris-horizontal.svg' : '/teris-horizontal-color.svg'" 
    alt="TERIS" 
    class="h-10 w-auto" 
  />
</template>

<script setup>
defineProps({
  isDark: {
    type: Boolean,
    default: false
  }
});
</script>
```

---

## 5. Kujundusreeglid ja Hea Tava

1. **Minimaalne vabaruum (Clearspace):**  
   Logo ümber peab alati jääma piisavalt vaba ruumi (vähemalt embleemi sisetera laiuse jagu), et vältida teiste elementide visuaalset survet.
2. **Minimaalne suurus:**
   - Täislogo koos tekstiga (`teris-logo-color.svg`): minimaalne soovitatav laius ekraanil on `120px`.
   - Ainult embleem (`teris-icon-color.svg`): loetav ja terav alates mõõdust `16×16px`.
3. **Mitte moonutada:**  
   Säilita alati logo proportsioonid (`width` ja `height` suhe). Ära venita ega tihenda logo ebaloomulikult.
