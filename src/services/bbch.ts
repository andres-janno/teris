// src/services/bbch.ts — kasvufaasi (BBCH) abivalik kultuuri järgi: number + lühikirjeldus. Valik täidab kande kasvufaasi lahtri.
// Allikas: BBCH monograafia (Meier 2018), lihtsustatud põllul äratuntavateks etappideks.

export type BbchStage = { code: string; label: string };
export type BbchGroup = 'cereal' | 'rapeseed' | 'legume' | 'potato' | 'general';

const CEREAL: BbchStage[] = [
  { code: '00', label: 'kuiv seeme' }, { code: '09', label: 'tärkamine' },
  { code: '10', label: '1. leht kolejõest väljas' }, { code: '11', label: '1 leht' }, { code: '12', label: '2 lehte' }, { code: '13', label: '3 lehte' },
  { code: '21', label: 'võrsumise algus (1 võrse)' }, { code: '25', label: 'võrsumine, 5 võrset' }, { code: '29', label: 'võrsumise lõpp' },
  { code: '30', label: 'kõrsumise algus' }, { code: '31', label: '1. sõlm kõrrel' }, { code: '32', label: '2. sõlm kõrrel' }, { code: '33', label: '3. sõlm kõrrel' },
  { code: '37', label: 'lipuleht nähtav' }, { code: '39', label: 'lipulehe keel nähtav' },
  { code: '45', label: 'lehetupp paisunud (pea tupes)' }, { code: '49', label: 'ohted nähtavad' },
  { code: '51', label: 'loomise algus' }, { code: '55', label: 'pool peast väljas' }, { code: '59', label: 'loomise lõpp' },
  { code: '61', label: 'õitsemise algus' }, { code: '65', label: 'täisõitsemine' }, { code: '69', label: 'õitsemise lõpp' },
  { code: '71', label: 'vesivalmus' }, { code: '75', label: 'piimjasvalmus' }, { code: '85', label: 'vahavalmus' },
  { code: '87', label: 'kollasvalmus' }, { code: '89', label: 'täisvalmus' }, { code: '92', label: 'üleküpsus' }
];

const RAPESEED: BbchStage[] = [
  { code: '00', label: 'kuiv seeme' }, { code: '09', label: 'tärkamine' },
  { code: '10', label: 'idulehed lahti' }, { code: '12', label: '2 lehte' }, { code: '14', label: '4 lehte' }, { code: '16', label: '6 lehte' }, { code: '19', label: '9 või enam lehte' },
  { code: '30', label: 'varre kasvu algus' }, { code: '31', label: '1 nähtav sõlmevahe' }, { code: '35', label: '5 nähtavat sõlmevahet' },
  { code: '50', label: 'õiepungad lehtede all' }, { code: '51', label: 'õiepungad ülalt nähtavad' }, { code: '53', label: 'õiepungad tõusevad lehtedest kõrgemale' },
  { code: '55', label: 'üksikud õiepungad eraldunud' }, { code: '59', label: 'esimesed kroonlehed nähtavad' },
  { code: '61', label: 'õitsemise algus (10% õisi lahti)' }, { code: '65', label: 'täisõitsemine (50%)' }, { code: '69', label: 'õitsemise lõpp' },
  { code: '71', label: '10% kõtru täismõõdus' }, { code: '75', label: '50% kõtru täismõõdus' }, { code: '79', label: 'kõik kõtrad täismõõdus' },
  { code: '81', label: 'valmimise algus (10% seemneid tumedad)' }, { code: '85', label: '50% seemneid tumedad' }, { code: '89', label: 'täisvalmus' }
];

const LEGUME: BbchStage[] = [
  { code: '00', label: 'kuiv seeme' }, { code: '09', label: 'tärkamine' },
  { code: '10', label: 'esimene lehepaar' }, { code: '12', label: '2 lehte' }, { code: '14', label: '4 lehte' }, { code: '19', label: '9 või enam lehte' },
  { code: '30', label: 'varre kasvu algus' }, { code: '39', label: 'vars täispikk' },
  { code: '51', label: 'õiepungad nähtavad' }, { code: '59', label: 'esimesed kroonlehed nähtavad' },
  { code: '61', label: 'õitsemise algus' }, { code: '65', label: 'täisõitsemine' }, { code: '69', label: 'õitsemise lõpp' },
  { code: '71', label: '10% kaunu täismõõdus' }, { code: '79', label: 'kaunad täismõõdus' },
  { code: '81', label: 'valmimise algus' }, { code: '89', label: 'täisvalmus' }
];

const POTATO: BbchStage[] = [
  { code: '00', label: 'puhkeolek' }, { code: '09', label: 'tärkamine' },
  { code: '10', label: 'esimesed lehed' }, { code: '15', label: '5 lehte' }, { code: '19', label: '9 või enam lehte' },
  { code: '31', label: 'taimik 10% ridade vahel kinni' }, { code: '39', label: 'taimik ridade vahel kinni' },
  { code: '40', label: 'mugulate moodustumise algus' }, { code: '51', label: 'õiepungad nähtavad' },
  { code: '61', label: 'õitsemise algus' }, { code: '65', label: 'täisõitsemine' }, { code: '69', label: 'õitsemise lõpp' },
  { code: '91', label: 'lehed hakkavad kolletama' }, { code: '95', label: '50% lehti pruunid' }, { code: '97', label: 'pealsed surnud' }
];

const GENERAL: BbchStage[] = [
  { code: '00', label: 'idanemine' }, { code: '09', label: 'tärkamine' },
  { code: '10', label: 'lehtede areng' }, { code: '20', label: 'külgvõrsete areng / võrsumine' }, { code: '30', label: 'varre kasv / kõrsumine' },
  { code: '50', label: 'õisiku ilmumine' }, { code: '60', label: 'õitsemine' }, { code: '70', label: 'vilja areng' },
  { code: '80', label: 'valmimine' }, { code: '90', label: 'vananemine' }
];

const LISTS: Record<BbchGroup, BbchStage[]> = { cereal: CEREAL, rapeseed: RAPESEED, legume: LEGUME, potato: POTATO, general: GENERAL };

/** Kultuuri nimest BBCH rühm (talinisu, suvioder, taliraps, põldhernes, …). */
export function bbchGroup(cropName: string | null | undefined): BbchGroup {
  const n = (cropName ?? '').toLowerCase();
  if (/nisu|oder|rukis|kaer|tritikale|spelta|teravili|vili\b/.test(n)) return 'cereal';
  if (/raps|rüps/.test(n)) return 'rapeseed';
  if (/hernes|uba|oad|lupiin|vikk|sója/.test(n)) return 'legume';
  if (/kartul/.test(n)) return 'potato';
  return 'general';
}

export const bbchStages = (cropName: string | null | undefined): BbchStage[] => LISTS[bbchGroup(cropName)];
