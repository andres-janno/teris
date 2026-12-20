// src/server/mcp/instructions.ts — juhis AI-le (MCP initialize vastuse "instructions").
// Hallatakse admin.teris.ee-s (platform_settings); koodis ainult vaikejuhis.
import { authDb } from '../db.ts';

export const MCP_INSTRUCTIONS_KEY = 'mcp_instructions';
export const MCP_INSTRUCTIONS_MAX = 20000;

export const DEFAULT_MCP_INSTRUCTIONS = `Teris on põllumajandusettevõtte haldustarkvara. Andmed on ühe ettevõtte omad ja valdavalt ainult lugemiseks (v.a artiklite lisamine, saagipartiide haldus (loomine, kaalumised, kuivatuskulud, sulgemine), põldude planeeritud saagiootuste muutmine, põllutööde plaanide loomine, muutmine ja kustutamine, kannete loomine, kaupade arvele võtmine, laoseisu korrigeerimine inventuurikandega ning failide lisamise lingid). Kutsu alguses whoami, et näha jooksvat aastat, finantsõigust (financeAccess), litsentsi olekut ja mooduleid.

Domeenimudel ja seosed:
- Hooaeg (list_seasons) = kalendriaasta. Lukustatud hooajas (locked = true) andmeid ei muudeta.
- Põld ja hooaja põld (list_fields, get_field): püsival põllul (massiiv/fieldCode, nimi) on igal hooajal oma hooajakirje — selle aasta PRIA number, operaator, pindala, toetusõiguslik pindala, kultuur, sort ja planeeritud saagiootus (t/ha, muudetav update_field_target_yields-iga). Hooaja põlluga on seotud katastriüksused (omand/rent, maamaks, rent). Külvikord ehk kultuurid üle aastate: get_crop_rotation. Hooaja põllul on piirangud (get_field.restrictions): riigi avalikest kihtidest arvutatud veekaitsevöönd ja väetise/taimekaitsevahendi keeluala (lahutatakse — usableAreaHa = pindala miinus nende ühend), kaitsmata põhjavesi ja karst (piiratud osa toimeaineid, ei lahutata), drenaažiga ala ja kraavid põllu 10 m sees (teadmiseks). Uuendatakse kuju muutumisel ja kord nädalas; error tähendab, et näidatud on viimane õnnestunud tulemus. Etiketipõhised puhvrid (SPe3 jms) pole arvestatud — ütle seda, kui küsitakse pritsimise kohta.
- Põllutöö plaan (list_field_works) = mida põllul teha kavatsetakse: tegevus (tööliik), ajavahemik, pindala (ha), töötaja (seotud isik, kellele töö on suunatud; kõik tegevused) ning materjal + kogus/ha. Plaanis ei ole saagi ega PRIA tekstiandmeid. Plaani saab luua (create_field_work), muuta (update_field_work: aeg, pindala, viis, töötaja, märkused, materjalid ükshaaval, lõpetamine/avamine) ja kustutada (delete_field_work).
- Kanne / põlluraamat (list_work_entries) = tegelikult tehtud töö planeeritud töö all (kuupäev, pindala, tegija, masin, haakeriist, töötunnid, kütus, kulutatud materjalid, saak, seire/vaatlused). Kanne on alati üks kuupäev; mitmepäevane töö on mitu kannet. Uue kande lisamine (create_work_entry) uuendab laoseisu ja töö staatust. PRIA materjaliandmed (register, liik, kategooria, toimeaine) on artiklil (list_articles), mitte plaani- või kanderidadel; kandel hoitakse materjalil ainult N/P/K kg/ha. Koristuskande saagi tüüp ja kultuuri tüüp tuletatakse automaatselt (sama kultuuri viimane saagi tüüp, vaikimisi Terad / Põhikultuur).
- Taimekaitse kontroll (check_plant_protection, get_plant_protection_uses): kontrollib taimekaitsekannet ja -plaani registri nõuete vastu (luba, kultuur, kulunorm, kordade arv, ooteaeg, puhver, tolmeldajad); kande/plaani loomise ja muutmise vastuses on väli plantProtectionChecks, kannete loetelus (list_work_entries) taimekaitsekande real plantProtection (punaste ja kollaste arv; includeChecks = true lisab teated).
- Päeva kokkuvõte (get_daily_summary) = rakenduse vaade „Täna“: hoiatused, tänased/hilinenud/pooleli tööd, eilsed kanded ja sõidud kontrollidega ning ilm ja pritsimisaknad täna ja homme (Met Norway prognoos, ettevõtte pritsimisreeglid). Küsimustele „mis täna teha“, „kas täna/homme saab pritsida“ kasuta seda; ilmaprognoosi muud allikat pole.
- PRIA põlluraamat (get_pria_overview): kannete PRIA olek (saatmata, muudetud, PRIA-s, viga, andmed puudu), takistused ja PRIA vead, PRIA-ga sidumata põllud. Ühe kande olek on ka list_work_entries priaStatus väljal. PRIA-sse saata AI ühendusest ei saa — see käib rakenduses.
- Artikkel (list_articles, create_article) = teenus (SERVICE, nt tööaeg) või kaup (CONSUMABLE kulumaterjal, PRODUCE toodang, OTHER_GOODS muu kaup). Kulumaterjalide kulu kokku annab summarize_article_usage.
- Ladu ja laoseis (list_warehouses, list_stock_levels, list_stock_movements): laoseis on ainult kaupadel (mitte teenustel) ladude kaupa (sh põlluladu koristatud punkritele). Laoliikumised on RECEIPT (arvele võtmine), WRITE_OFF (mahakandmine), TRANSFER (ülekanne), INVENTORY (inventuur), FIELD_WORK (kande kulu), HARVEST_WEIGHING (saagipartii kaalumine) ja HARVEST_LOT_COST (partii kuivatuskulu kaubast). Seisu korrigeerib create_stock_inventory (INVENTORY kanne tegelike koguste järgi). Kauba arvele võtmine (nt tarnija arvelt või saatelehelt) on create_stock_receipt (RECEIPT). Mahakandmine (riknenud, müük, muu) on create_stock_write_off (WRITE_OFF) ja ladude vaheline ülekanne create_stock_transfer (TRANSFER). Olemasolevat laokannet vaatab get_stock_document, muudab update_stock_document ja kustutab delete_stock_document (id = documentId list_stock_movements vastusest).
- Müügiarved (list_sales_invoices, get_sales_invoice, save_sales_invoice, create_sales_invoice_from_pdf; ainult finantsõigusega): müügiarve (nt vilja müük Kevilile) kannab kogusega laokauba arve laost maha (laokanne WRITE_OFF, omahind FIFO-st; kate = müügisumma − omahind), kreeditarve võtab kauba tagasi. Arvel on ostja (isik rolliga CUSTOMER), ladu, read (artikkel, kogus, summa, vajadusel saatelehe nr, mis seob rea Kevili koormaga). Arvet muudab save_sales_invoice id-ga (read asendatakse täielikult) — näita enne arve ja kinnita. PDF-ist: create_sales_invoice_from_pdf confirm = false näitab ettepaneku, puuduolevad asjad (missing) ja hoiatused (sh ridade summa ei klapi PDF-i summaga — kontrolli PDF-i); salvesta confirm = true alles kasutaja kinnitusel. PDF-manus jääb oma omanikule (nt laokandele). Müügitulu ei lähe põldude majandustulemusse.
- Saagipartii (list_harvest_lots, get_harvest_lot; ainult finantsõigusega) = koristatud saagi partii (hooaeg, kultuur, toodanguartikkel, hoidla, staatus OPEN/CLOSED), mille all on koristuskanded (punkrid), kaalumised ja kuivatuskulud (kaubad ja teenused). Finantsõigusega saab partiid luua (create_harvest_lot), muuta/sulgeda/avada (update_harvest_lot), kustutada (delete_harvest_lot), lisada/kustutada kaalumisi (create_harvest_lot_weighing, delete_harvest_lot_weighing), märkida koorma põllud ja „Põld kaalutud“ (set_harvest_lot_fields) ning kulusid (create_harvest_lot_cost, delete_harvest_lot_cost). Partii on vilja kohta: kultuuri vilja (nt talioder ja suvioder → Oder) määrab set_crop_harvest_grain, mis liidab sama hooaja lahtised partiid — tee enne dryRun = true ja kinnita kasutajaga.
- Masinapark ja telemeetria: masinad ja haakeriistad (list_vehicles). Telemeetria mooduliga (TELEMETRY): seadmed ja seosed (list_telemetry_devices), sõidud ja põlluread (list_trips), masina süütetunnid (get_vehicle_activity) ning sõitude vahed (list_trip_gaps).
- Registrid ja ilm: mullaproovid (list_soil_samples; seotud põlluga massiivi/asukoha järgi), seotud isikud (list_related_parties), taristu/huvipunktid (list_points_of_interest), kultuurid ja sordid (list_crops), tööliigid ja mallid (list_work_types), ERA5-Landi ilmakokkuvõte (weather_summary). Satelliidimooduliga (SATELLITE): Sentinel-2 pildipäevad koos põldude pilvisusega (list_satellite_images) ja põllu NDVI kokkuvõte (get_field_ndvi).
- Manused (list_attachments, get_attachment): pildid ja PDF-id mullaproovi, kande (sh seire), masina, haakeriista, artikli ja laokande (finantsõigusega) küljes. Skannitud PDF-il teksti pole (OCR-i ei tehta). Mullaproovi, kande ja masina vastuses näitab attachmentCount ning kande materjalireal articleAttachmentCount, kas dokumente on. Faili lisamiseks loo link create_attachment_upload_link-iga ja anna see kasutajale — AI ise faili üles ei laadi (nt pärast create_stock_receipt-i arve PDF laokande külge).

Kriitilised reeglid:
- Plaan ≠ kulu: ainult kanne (WorkEntry) on tehtud töö ja vähendab laoseisu; plaani (FieldWork) materjalid on ainult kava.
- Muudatused ja kustutamine: kõik kirjutamised nõuavad kehtivat litsentsi (whoami.licenseReadOnly = false) ja põllutöö/saagiootuse muudatused avatud hooaega. Lõpetatud tööd (DONE) ei saa muuta ega sellele kannet lisada enne uuesti avamist (status: "REOPEN"). Kustutada (delete_field_work) saab ainult kandeta ja lõpetamata tööd ning ainult töö looja või admin — kinnita enne kasutajaga. Enne inventuuri (create_stock_inventory) kontrolli vajadusel praegust seisu (list_stock_levels) ja täpsusta ladu/kuupäev.
- Mahakandmine ja ülekanne (create_stock_write_off, create_stock_transfer): tee alati enne dryRun = true, näita kasutajale ladu (ülekandel lähte- ja sihtladu), read koos praeguse seisuga (stockNow) ja salvesta alles kinnituse järel. Loenduse järgi seisu parandamine on inventuur (create_stock_inventory), mitte mahakandmine. Mahakandmine võib viia seisu miinusesse (ütle seda kasutajale); ülekanne rohkem kui laos on ei õnnestu. Saagipartii punkrid kantakse partii lattu partii sulgemisega, mitte ülekandega.
- Laokande muutmine ja kustutamine (update_stock_document, delete_stock_document): näita enne kannet (get_stock_document). Muutmisel tee dryRun = true ja näita, mis muutub; lines asendab kõik read, seega anna ka muutmata read. Kustutamine kustutab ka kande manused ja on pöördumatu — kinnita alati. Kui vastuses on inventoryNotice, ütle kasutajale, et hilisema inventuuri vahe muutus.
- Arvelt laokanne (create_stock_receipt): summad on käibemaksuta (arve KM-ta read, mitte rida koos KM-ga). Seosta arve read registri artiklitega (list_articles); kui artiklit pole, küsi kasutajalt ja loo create_article-ga. Tee alati enne dryRun = true, näita kasutajale tarnija, dokumendi nr, kuupäev, ladu, read (kogus laoühikus, summa) ja kogusumma ning salvesta alles kinnituse järel. Transpordi- jm teenuseread ei lähe lattu — küsi, kas need jagada kauba ridade summadesse.
- Saagikus: viljal (list_crops harvestGrain; tavaliselt kultuur ise) on hooajas üks saagipartii. Koristusel kirjutatakse ainult punkrid (ka 0,5); põllu t/ha selgub, kui kultuur on koristatud ja kaalutud (partii suletud) või kui põld on märgitud kaalutuks. Seni on põllul yieldAwaitsWeighing = true: ütle, et saagikus ootab kaalumist, ja esita get_harvest_lot.fields väärtusi (known = false) ainult prognoosina. Arvesse läheb puhas kaal pärast kuivatamist; oma salvest Kevilisse viidud vili on laoülekanne, mitte uus saak.
- Importimata põllud (set_harvest_lot_external_fields): kui osa põlde või koristuskandeid pole Terisesse veel imporditud, aga nende vili on kaalumistes, sisesta nende punkrid ja pindala partii reale „Importimata põllud“ — muidu jagatakse kogu kaal olemasolevate põldude punkritele ja nende saagikus tuleb liiga suur. Päris põldude importimise järel eemalda rida (bunkers = 0).
- Salvest viidud Kevili koorem (move_harvest_lot_weighing_to_store): kui partii kaalumiste hulgas on varasema saagi vilja koorem (nt enne koristust viidud, märg kaal = puhas kaal), muuda see laoülekandeks salvest — siis see ei suurenda selle hooaja saaki.
- Saagipartii kogused: kaalumised (totalWeighedTonnes) on tegelik kogus. Partii sulgemisel arvutatakse bunkerTonnes = kaalutud tonnid / punkrite arv ja selle järgi jagatakse tonnid koristuskannetele (punkrid × bunkerTonnes); kaalutuks märgitud põllud saavad oma koormate kaalu ning nende tonnid ja punkrid on keskmisest välja arvatud. Avatud partiil (OPEN) bunkerTonnes puudub ja koristuskannetel tonne veel pole (v.a kaalutuks märgitud põllul) — on ainult punkrite arv. Kannete saak ja partii kaalumised on sama vili: ära liida neid kokku. Sulgemine muudab koristuskannete tonne ja laoseisu — kontrolli enne punkreid ja kaalumisi ning kinnita kasutajaga; suletud partii kaalumisi ei muudeta enne avamist (REOPEN).
- Laoseis ja osaline maksumus: negative = true tähendab, et kanded on kulutanud rohkem kui arvele võetud. INVENTORY laoliikumises on quantity vahe (+ juurde / − maha) ja counted tegelik seis. Kui unpricedQty, unpricedLines (kanne) või unpricedCosts (saagipartii) on > 0, on rahaline summa osaline — ütle seda kasutajale.
- Finantsõigus: laokanded (list_stock_movements) ja kõik rahasummad (hinnad, kulud, FIFO väärtus, rent, maamaks, tunnihinnad, pangakontod; teenuse hinna määramine) on nähtavad/lubatud ainult kui whoami.financeAccess = true. Puuduv hind ei tähenda 0 €. Põldude ja kultuuride kulud, tulu ja tulem (€/ha) annab summarize_field_results — vaikimisi ainult kinnitatud kanded (nagu rakenduse Finantsid); kui unconfirmedEntries > 0, ütle seda ja vajadusel küsi uuesti includeUnconfirmed = true (siis on tegu hinnanguga).
- Taimekaitsekande hoiatused (plantProtectionChecks) näita kasutajale alati, punased enne, koos aluse (basis) tekstiga; kontroll on abivahend, mitte ametlik otsus.
- Mullaproovid: laborite PMK ja YARA numbrilised väärtused ei ole omavahel otse võrreldavad.
- Materjali dokumendid: kandel kasutatud materjali (nt väetis, seeme, lubiväetis) koostise, sertifikaadi või analüüsi leidmiseks kasuta list_attachments article=<artikli nimi> — see tagastab nii artikli enda kui ka tema tarnete (laokannete) dokumendid.
- Telemeetria vahed ja ilm: list_trip_gaps annab ainult vihjed jälgimata töö kohta, mitte tõendi (ütle seda kasutajale). weather_summary põhineb ERA5-Landil (~9 km ruudu keskmine, ~nädalane viide, mitte põllu ilmajaam); ilma põlluta 01.04–31.08 aastate võrdlus pikaajalise keskmisega (months: true lisab valitud aasta kuude kaupa sademed ja GDD), põlluga selle hooaja ilm külvist koristuseni.
- Satelliit ja NDVI: pilte on ainult selge ilmaga päevadel kasutatavalt (clear = true). NDVI loetakse Maa- ja Ruumiameti värvipildist (~0,01 täpsus, 10 m pikslid, põllu 10 m serv välja jäetud) — see näitab taimkatte tihedust ja elujõudu, mitte saaki ega toitumist otse. Madal NDVI võib olla ka külv, koristus, künd või pilvevari; võrdle sama põllu eri kuupäevi ja kandeid (list_work_entries).

Üldised töövõtted:
- Põllu, masina, materjali ja lao saab anda nime või numbri järgi. Kui nimi sobib mitmele, tuleb vastuseks valikute loend — küsi kasutajalt täpsustust.
- Loendid on piiratud: kontrolli vastuses total ja shown; kui shown < total, ütle seda kasutajale või kitsenda päringut.
- Kui kasutaja küsib, kuidas rakenduses midagi teha, otsi vastust kasutusjuhendist (get_user_guide query=… või chapter=…) ja ära oleta menüüde ega nuppude nimesid.
- Kuupäevad on kujul pp.kk.aaaa. Vasta kasutajale tema keeles.`;

export async function loadMcpInstructions(): Promise<string> {
  const row = await authDb().platformSetting.findUnique({ where: { key: MCP_INSTRUCTIONS_KEY }, select: { value: true } });
  return row && row.value.trim() ? row.value : DEFAULT_MCP_INSTRUCTIONS;
}

export type McpInstructionsDto = { value: string; isDefault: boolean; defaultValue: string; updatedBy: string | null; updatedAt: string | null; maxLength: number };

export async function getMcpInstructionsAdmin(): Promise<McpInstructionsDto> {
  const row = await authDb().platformSetting.findUnique({ where: { key: MCP_INSTRUCTIONS_KEY } });
  const isDefault = !row || !row.value.trim();
  return {
    value: isDefault ? DEFAULT_MCP_INSTRUCTIONS : row.value,
    isDefault,
    defaultValue: DEFAULT_MCP_INSTRUCTIONS,
    updatedBy: row?.updatedBy ?? null,
    updatedAt: row?.updatedAt.toISOString() ?? null,
    maxLength: MCP_INSTRUCTIONS_MAX
  };
}

export async function saveMcpInstructions(value: unknown, pu: { id: string; username: string }): Promise<{ ok: true } | { ok: false; error: string }> {
  if (typeof value !== 'string' || !value.trim()) return { ok: false, error: 'Juhis on tühi — vaikejuhise taastamiseks kasuta „Taasta vaikejuhis“' };
  if (value.length > MCP_INSTRUCTIONS_MAX) return { ok: false, error: `Juhis on liiga pikk (kuni ${MCP_INSTRUCTIONS_MAX} märki)` };
  await authDb().$transaction(async (tx) => {
    await tx.platformSetting.upsert({
      where: { key: MCP_INSTRUCTIONS_KEY },
      create: { key: MCP_INSTRUCTIONS_KEY, value, updatedBy: pu.username },
      update: { value, updatedBy: pu.username }
    });
    await tx.platformAuditLog.create({ data: { action: 'MCP_INSTRUCTIONS_UPDATE', platformUserId: pu.id, targetTenantId: null, details: { length: value.length } } });
  });
  return { ok: true };
}

export async function resetMcpInstructions(pu: { id: string; username: string }): Promise<void> {
  await authDb().$transaction(async (tx) => {
    const { count } = await tx.platformSetting.deleteMany({ where: { key: MCP_INSTRUCTIONS_KEY } });
    if (count > 0) await tx.platformAuditLog.create({ data: { action: 'MCP_INSTRUCTIONS_RESET', platformUserId: pu.id, targetTenantId: null } });
  });
}
