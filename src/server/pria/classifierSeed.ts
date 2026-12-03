// src/server/pria/classifierSeed.ts — PRIA klassifikaatorite algväärtused juhendist (v0.12), kuni X-tee päring need asendab.
// Nimed = Terise PRIA nimetused (src/services/pria.ts), et ehitaja leiaks koodi nime järgi.
// TEGEVUS: juhendis on ainult lisaomadustega tegevuste koodid; ülejäänud (künd jms) tulevad /klassifikaator?kood=TEGEVUS.
type Item = { code: string; name: string };
const I = (code: string, name: string): Item => ({ code, name });

export const CLASSIFIER_SEED: Record<string, Item[]> = {
  TEGEVUS: [I('KULVAMINE', 'Külvamine/istutamine'), I('VAETAMINE', 'Väetamine'), I('LUPJAMINE', 'Lupjamine'),
    I('TAIMEKAITSEVAHENDI_KASUTAMINE', 'Taimekaitsevahendi kasutamine'), I('SEIRE', 'Seire'), I('SAAGIKORISTUS', 'Saagikoristus'), I('KARJATAMINE', 'Karjatamine')],
  VAETAMISE_MATERJAL: [I('VAETIS_REGISTRIST', 'Väetis registrist'), I('VAETIS_EL', 'EL väetisetooted ja muud'), I('VEDELSONNIK', 'Vedelsõnnik sh töödeldult'),
    I('POOLVEDELSONNIK', 'Poolvedelsõnnik sh töödeldult'), I('TAHESONNIK', 'Tahesõnnik sh töödeldult'), I('SUGAVALLAPANUSONNIK', 'Sügavallapanusõnnik sh töödeldult'),
    I('SILOMAHL', 'Silomahl'), I('KOMPOST', 'Kompost, mis ei sisalda sõnnikut'), I('DIGESTAAT', 'Digestaat mis ei sisalda sõnnikut'), I('VADAK', 'Vadak'), I('REOVEESETE', 'Reoveesete')],
  LUPJAMISE_MATERJAL: [I('LUBIVAETIS', 'Lubiväetis registrist'), I('LUBIAINE', 'EL väetisetooted ja muud'), I('TUHK', 'Tuhk'), I('KLINKRITOLM', 'Klinkritolm'),
    I('DOLOMIIDIJAHU', 'Dolomiidijahu'), I('LUBJAKIVIJAHU', 'Lubjakivijahu'), I('TOLMPOLEVKIVITUHK', 'Tolmpõlevkivituhk')],
  TKV_MATERJAL: [I('TKV_REGISTRIST', 'Taimekaitsevahendid registrist'), I('MARGAJA', 'Märgaja/kleepaine'), I('BIOSTIM', 'Biostimulaator'),
    I('KASVUINH', 'Kasvuinhibiitor'), I('DESIKANT', 'Desikant'), I('TKV_MUU', 'Muu taimekaitsevahend'), I('MUU_PUHIS', 'Muu puhis')],
  SORDIREGISTER: [I('SORT_EST', 'Eesti sordiregister'), I('SORT_EL', 'EL ühtne sordileht'), I('SORT_OTS', 'Muu')],
  VAETAMISVIIS: [I('PINDLAOTAMINE', 'Pindlaotamine'), I('PAISKLAOTAMINE', 'Paisklaotamine'), I('SISESTUSLAOTAMINE', 'Sisestuslaotamine'), I('PRITSIMINE', 'Pritsimine')],
  KULTUURI_TYYP: [I('POHIKULTUUR', 'Põhikultuur'), I('ALLAKULV', 'Allakülv'), I('VAHEKULTUUR', 'Vahekultuur'), I('KSM_VAHEKULTUUR', 'KSM vahekultuur')],
  SEIRE_LIIK: [I('TAIMEHAIGUSED', 'Taimehaigused'), I('KAHJURID', 'Kahjurid'), I('UMBROHUD', 'Umbrohud'), I('SUNDMUSED', 'Sündmused')],
  SEIRE_SYNDMUSED: [I('OSALINE_HAVING', 'Taimiku osaline häving'), I('TAIELIK_HAVING', 'Taimiku täielik häving')],
  LABOR: [I('METK', 'METK'), I('EMU', 'EMÜ'), I('EKUK', 'EKUK'), I('MUU', 'Muu labor')]
};
