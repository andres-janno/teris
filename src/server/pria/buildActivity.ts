// src/server/pria/buildActivity.ts — kanne → PRIA tegevus(ed) või takistused. Puhas funktsioon (andmed laeb context.ts).
// Väetamine ja lupjamine lubavad PRIA-s ühte materjali → iga materjal on eraldi osa (partNo = järjekord).
import type { ClassifierIndex } from './classifiers.ts';
import type { PriaActivityDto, PriaExtras } from './types.ts';
import { activityWindow, dayOf, dayOfMs, tallinnMs } from './time.ts';
import { toPriaTime } from './paths.ts';
import { PRIA_ACTIVITY } from '../../services/pria.ts';
import { PRIA_ENTRY_MSG } from '../../services/priaEntryChecks.ts';

export type BuildLine = {
  kind: 'MATERIAL' | 'HARVEST' | 'OBSERVATION';
  articleId: string | null;
  label: string; quantity: number; unit: string; ratePerHa: number | null;
  priaRegister: string | null; priaKind: string | null; priaSpec: string | null;
  nKgHa: number | null; pKgHa: number | null; kKgHa: number | null;
  priaSeedCertificate: string | null; priaTreated: boolean | null; priaResown: boolean | null; priaCatchCrop: boolean | null; priaUndersown: boolean | null;
  article: { name: string; offRegister: boolean; plantProtectionRegNo: string | null; fertilizerRegNo: string | null; priaRegister: string | null; priaSpec: string | null; variety: { name: string; srid: number | null } | null;
    nPct?: number | null; pPct?: number | null; kPct?: number | null } | null;
};
export type BuildInput = {
  entry: { id: string; date: Date; dateTo: Date | null; areaHa: number | null; notes: string | null; method: string | null;
    priaGrowthStage: string | null; priaHighPhosphorus: boolean | null; priaPhosphorusContent: number | null; priaSoilSampleYear: number | null; workerName: string | null;
    duplicateOf?: { entryId: string; createdAt: Date } | null }; // sama põllu, päeva, pindala ja kogustega kanne, mis jääb (duplicates.ts)
  activityName: string; // WorkType.priaCode
  season: { year: number; areaHa: number };
  priaField: { exchangeId: string; areaHa: number } | null;
  tenantName: string;
  lines: BuildLine[];
};
export type Blocker = { message: string; target: 'ENTRY' | 'ARTICLE' | 'FIELD_LINK' | 'WORK_TYPE'; articleId?: string };
export type PriaPayload = Omit<PriaActivityDto, 'andmevahetuseId' | 'olek' | 'aasta'>;
export type BuildResult = { parts: PriaPayload[] } | { blockers: Blocker[] };

export const SOWING_VARIETIES_KEY = 'sordid';
/** Lisaomaduste ümbris — PRIA kuju kinnitatakse ee-testis; muuda ainult siin. */
export const wrapExtras = (type: keyof PriaExtras, item: Record<string, unknown>): PriaExtras => ({ [type]: item });

const MAX_NOTES = 1500;
const MAX_NAME = 256;
const r2 = (n: number) => Math.round(n * 100) / 100;
const fmtDay = (d: string) => `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}`;
const fmtNum = (n: number) => String(r2(n)).replace('.', ',');

// Terise ühik → [PRIA ühik ha kohta, PRIA ühik kokku]
const UNIT: Record<string, [string, string]> = { kg: ['KG_HA', 'KG'], l: ['LIITER_HA', 'LIITER'], ml: ['MILLILIITER_HA', 'MILLILIITER'], t: ['TONN_HA', 'TONN'], g: ['G_HA', 'G'], tk: ['TK_HA', 'TK'] };
const ALLOWED: Record<string, string[]> = { tkv: ['g', 'kg', 'l', 'ml'], fert: ['kg', 'l', 't'], seed: ['kg', 't', 'tk'] };
const OBS_UNIT: Record<string, string> = { TAIMEHAIGUSED: 'PROTSENT_LEHEPINNAST', KAHJURID: 'TK_TAIME_KOHTA', UMBROHUD: 'TAIME_RUUT_MEETER' };
const OBS_FIELD: Record<string, [string, string]> = { TAIMEHAIGUSED: ['taimehaigus', 'SEIRE_TAIMEHAIGUSED'], KAHJURID: ['kahjur', 'SEIRE_KAHJURID'], UMBROHUD: ['umbroht', 'SEIRE_UMBROHUD'], SUNDMUSED: ['syndmus', 'SEIRE_SYNDMUSED'] };

export function buildActivity(input: BuildInput, cls: ClassifierIndex): BuildResult {
  const { entry, season } = input;
  const blockers: Blocker[] = [];
  const block = (message: string, target: Blocker['target'] = 'ENTRY', articleId?: string) => blockers.push({ message, target, ...(articleId ? { articleId } : {}) });

  const tegevus = cls.code('TEGEVUS', input.activityName);
  if (!input.priaField) block('Põld pole PRIA põlluga seotud', 'FIELD_LINK');
  if (entry.duplicateOf) block(`Topeltkanne: samal põllul ja päeval on juba sama töö sama pindala ja kogustega (lisatud ${fmtDay(dayOfMs(entry.duplicateOf.createdAt.getTime()))}). Kustuta üleliigne kanne; kui need on kaks eri tööd, märgi kannetele kellaajad`);
  if (!tegevus) block(`PRIA tegevuse kood puudub: „${input.activityName}“ (PRIA klassifikaator laadimata)`, 'WORK_TYPE');

  const fromDay = dayOf(entry.date), toDay = dayOf(entry.dateTo ?? entry.date);
  if (toDay < fromDay) block(`Lõppkuupäev ${fmtDay(toDay)} on varasem kui algkuupäev ${fmtDay(fromDay)}`);
  const w = activityWindow(season.year);
  if (fromDay < w.fromDay || toDay > w.toDay) block(`Kuupäev ${fmtDay(fromDay < w.fromDay ? fromDay : toDay)} jääb väljapoole PRIA hooaja ${season.year} vahemikku ${fmtDay(w.fromDay)}–${fmtDay(w.toDay)}`);

  const area = entry.areaHa ?? season.areaHa;
  if (!(area > 0)) block(PRIA_ENTRY_MSG.area);
  if (input.priaField && area > 2 * input.priaField.areaHa) block(`Pindala ${fmtNum(area)} ha on üle kahe korra suurem kui PRIA põld (${fmtNum(input.priaField.areaHa)} ha)`);

  const amounts = (l: BuildLine, factor = 1) => {
    const total = l.quantity * factor;
    const rate = l.ratePerHa != null ? l.ratePerHa * factor : area > 0 ? total / area : 0;
    return { kogus: r2(rate), kogusKokku: r2(total) };
  };
  // PRIA: aine osakaal (%) on kohustuslik ja aine kogus = toote kogus × osakaal (ee-dev 2026-12-14, VIGA_011 „Aine osakaal täitmata“).
  // Osakaal artiklilt; puudumisel tuletatakse rea kg/ha-st. Vedela (l) toote aine kogust kaalust ei arvuta: kasutatakse rea kg/ha-d.
  const nutrients = (l: BuildLine) => {
    const kgFactor = l.unit === 't' ? 1000 : l.unit === 'kg' ? 1 : null;
    const rateKg = kgFactor ? amounts(l, kgFactor).kogus : null;
    const totalKg = kgFactor ? l.quantity * kgFactor : null;
    return ([['N', l.article?.nPct, l.nKgHa], ['P', l.article?.pPct, l.pKgHa], ['K', l.article?.kPct, l.kKgHa]] as const).flatMap(([aine, pctRaw, kgHa]) => {
      const pct = pctRaw != null && pctRaw > 0 ? pctRaw : kgHa != null && kgHa > 0 && rateKg ? r2((kgHa / rateKg) * 100) : null;
      if (pct == null) return [];
      const kogus = rateKg != null ? r2((rateKg * pct) / 100) : kgHa != null ? r2(kgHa) : null;
      if (!kogus) return [];
      const kogusKokku = totalKg != null ? r2((totalKg * pct) / 100) : r2(kogus * area);
      return [{ aine, osakaal: pct, yhikOsakaal: 'PROTSENT', kogus, kogusKokku, yhik: 'KG', yhikKokku: 'KG' }];
    });
  };
  const units = (l: BuildLine, allowed: string[]) => {
    const name = l.article?.name ?? l.label;
    if (!allowed.includes(l.unit)) { block(`${name}: ühik „${l.unit}“ ei sobi PRIA-sse (lubatud ${allowed.join(', ')})`, 'ARTICLE', l.articleId ?? undefined); return null; }
    const [yhik, yhikKokku] = UNIT[l.unit];
    return { yhik, yhikKokku };
  };
  const productName = (l: BuildLine) => (l.article?.name ?? l.label).slice(0, MAX_NAME);
  const materials = input.lines.filter((l) => l.kind === 'MATERIAL');

  /** Materjali kood + klfId. registryCode = registritoote kood grupis, regNo = artikli registrinumber, offCode = registrivälise kood (null → takistus). */
  const material = (l: BuildLine, group: string, registryCode: string, regNo: string | null, offCode: string | null) => {
    const name = l.article?.name ?? l.label;
    // Liigita rida loetakse registritooteks (siis küsitakse registrinumbrit)
    // Register tuleb artiklilt; rea väärtus ainult vanadel ridadel, kui artiklil puudub
    const register = l.article?.priaRegister ?? l.priaRegister;
    const code = register ? cls.code(group, register) : registryCode;
    if (!code) {
      // Teise tegevuse liik (nt lubiväetis väetamisel) või PRIA nimekirjast puuduv väärtus
      const label = register ? cls.label(register) : '';
      block(label !== register ? `${name}: materjali PRIA liik „${label}“ ei sobi sellele tegevusele` : `${name}: materjali PRIA liik „${register}“ puudub PRIA nimekirjast`, 'ARTICLE', l.articleId ?? undefined);
      return null;
    }
    if (code === registryCode) {
      if (regNo) return { materjal: code, klfId: regNo };
      if (l.article?.offRegister && offCode) return { materjal: offCode };
      block(l.article?.offRegister ? `${name}: registriväline toode — vali real materjali liik` : `${name}: puudub PRIA registrinumber (või märgi registriväliseks)`, 'ARTICLE', l.articleId ?? undefined);
      return null;
    }
    return { materjal: code };
  };

  let extrasList: PriaExtras[] = [];
  switch (input.activityName) {
    case PRIA_ACTIVITY.PLANT_PROTECTION: {
      if (!materials.length) block(PRIA_ENTRY_MSG.noMaterials);
      if (season.year >= 2027 && !entry.priaGrowthStage) block(PRIA_ENTRY_MSG.growthStage);
      const mats = materials.map((l) => {
        const m = material(l, 'TKV_MATERJAL', 'TKV_REGISTRIST', l.article?.plantProtectionRegNo ?? null, 'TKV_MUU');
        const u = units(l, ALLOWED.tkv);
        return m && u ? { ...m, tooteNimi: productName(l), ...amounts(l), ...u } : null;
      });
      extrasList = [wrapExtras('taimekaitsevahendiKasutamine', {
        ...(entry.priaGrowthStage ? { kasvufaas: cls.code('KASVUFAAS', entry.priaGrowthStage) ?? entry.priaGrowthStage } : {}),
        teostaja: (entry.workerName ?? input.tenantName).slice(0, MAX_NAME),
        materjalid: mats.filter(Boolean) as Record<string, unknown>[]
      })];
      break;
    }
    case PRIA_ACTIVITY.FERTILIZING: {
      if (!materials.length) block(PRIA_ENTRY_MSG.noMaterials);
      const viis = cls.code('VAETAMISVIIS', entry.method);
      if (!viis) block(PRIA_ENTRY_MSG.method);
      if (entry.priaHighPhosphorus == null) block(PRIA_ENTRY_MSG.highPhosphorus);
      if (entry.priaHighPhosphorus && (entry.priaPhosphorusContent == null || entry.priaSoilSampleYear == null)) block(PRIA_ENTRY_MSG.soilPhosphorus);
      extrasList = materials.map((l) => {
        const m = material(l, 'VAETAMISE_MATERJAL', 'VAETIS_REGISTRIST', l.article?.fertilizerRegNo ?? null, null);
        const u = units(l, ALLOWED.fert);
        const ained = nutrients(l);
        return wrapExtras('vaetamine', {
          vaetamisviis: viis, suurFosforiKogus: entry.priaHighPhosphorus ?? false,
          ...(entry.priaHighPhosphorus ? { fosforiSisaldus: entry.priaPhosphorusContent, mullaprooviAasta: entry.priaSoilSampleYear } : {}),
          ...(ained.length ? { ained } : {}),
          materjalid: m && u ? [{ ...m, tooteNimi: productName(l), ...amounts(l), ...u }] : []
        });
      });
      break;
    }
    case PRIA_ACTIVITY.LIMING: {
      if (!materials.length) block(PRIA_ENTRY_MSG.noMaterials);
      extrasList = materials.map((l) => {
        const m = material(l, 'LUPJAMISE_MATERJAL', 'LUBIVAETIS', l.article?.fertilizerRegNo ?? null, null);
        if (!['kg', 't'].includes(l.unit)) block(`${l.article?.name ?? l.label}: ühik „${l.unit}“ ei sobi PRIA-sse (lubatud kg, t)`, 'ARTICLE', l.articleId ?? undefined);
        const factor = l.unit === 'kg' ? 0.001 : 1;
        return wrapExtras('lupjamine', { materjalid: m ? [{ ...m, tooteNimi: productName(l), ...amounts(l, factor), yhik: 'TONN_HA', yhikKokku: 'TONN' }] : [] });
      });
      break;
    }
    case PRIA_ACTIVITY.SOWING: {
      if (!materials.length) block(PRIA_ENTRY_MSG.noMaterials);
      const sordid = materials.map((l) => {
        const name = l.article?.name ?? l.label;
        const register = l.article?.priaRegister ?? l.priaRegister;
        const reg = cls.code('SORDIREGISTER', register) ?? (l.article?.variety?.srid ? 'SORT_EST' : null);
        if (!reg) block(`${name}: sordiregister puudub`, 'ARTICLE', l.articleId ?? undefined);
        // PRIA: Eesti sordiregistri sordil on sordi ID kohustuslik (ee-dev 2026-12-14: „Külvamise sordi ID-ks valitud sobimatu väärtus“)
        if (reg === 'SORT_EST' && !l.article?.variety?.srid) block(`${name}: sort pole seotud Eesti sordiregistri kirjega (seo sort sordiregistriga või vali teine register)`, 'ARTICLE', l.articleId ?? undefined);
        const cert = cls.code('SERTIFIKAAT', l.priaSeedCertificate ?? l.priaSpec ?? l.article?.priaSpec ?? null);
        if (!cert) block(`${name}: seemne sertifikaat puudub`, 'ENTRY');
        if (l.priaResown) block(`${name}: ümberkülvi põhjus (seire) tuleb PRIA-s märkida käsitsi`, 'ENTRY');
        const u = units(l, ALLOWED.seed);
        if (!reg || !cert || !u || (reg === 'SORT_EST' && !l.article?.variety?.srid)) return null;
        const a = amounts(l);
        if (a.kogus > 0 && Math.round(a.kogus) === 0) { block(`${name}: külvinorm ${fmtNum(a.kogus)} ${u.yhik === 'KG_HA' ? 'kg' : l.unit}/ha ümardub PRIA täisarvuna nulliks`, 'ENTRY'); return null; }
        return {
          sordiRegister: reg, ...(reg === 'SORT_EST' && l.article?.variety?.srid ? { klfSortId: l.article.variety.srid } : {}),
          sordiNimi: (l.article?.variety?.name ?? name).slice(0, MAX_NAME), seemneSertifikaat: cert,
          puhis: !!l.priaTreated, umberkulv: !!l.priaResown, allakulv: !!l.priaUndersown, vahekultuur: !!l.priaCatchCrop,
          kogus: Math.round(a.kogus), kogusKokku: Math.round(a.kogusKokku), yhik: u.yhik, yhikKokku: u.yhikKokku
        };
      });
      extrasList = [wrapExtras('kulvamine', { [SOWING_VARIETIES_KEY]: sordid.filter(Boolean) })];
      break;
    }
    case PRIA_ACTIVITY.HARVEST: {
      const h = input.lines.find((l) => l.kind === 'HARVEST');
      if (!h) { block('Saagi kogus puudub'); break; }
      const cropRaw = h.priaSpec?.trim() || h.priaRegister?.trim() || null;
      const kultuuriTyyp = cls.code('KULTUURI_TYYP', cropRaw);
      const saagiTyyp = cls.code('SAAGI_TYYP', h.priaKind);
      if (!kultuuriTyyp) block(cropRaw ? `Kultuuri tüüp „${cls.label(cropRaw)}“ puudub PRIA nimekirjast` : 'Kultuuri tüüp puudub');
      if (!(h.quantity > 0)) block('Saagi kogus puudub (kanne peab sisaldama koguse > 0)');
      if (!['kg', 't'].includes(h.unit)) block('Saagi ühik peab olema kg või t');
      if (!saagiTyyp) block(h.priaKind ? `Saagi tüüp „${cls.label(h.priaKind)}“ puudub PRIA nimekirjast` : 'Saagi tüüp puudub');
      const factor = h.unit === 'kg' ? 0.001 : 1;
      extrasList = [wrapExtras('saagikoristus', { kultuuriTyyp, saagiTyyp, ...amounts({ ...h, ratePerHa: null }, factor), yhik: 'TONN_HA', yhikKokku: 'TONN' })];
      break;
    }
    case PRIA_ACTIVITY.MONITORING: {
      const obs = input.lines.filter((l) => l.kind === 'OBSERVATION');
      if (!obs.length) block('Seire leid puudub');
      const tulemid = obs.map((l) => {
        const liik = cls.code('SEIRE_LIIK', l.priaRegister);
        if (!liik) { block(`${l.label}: seire liik puudub`); return null; }
        const [field, group] = OBS_FIELD[liik] ?? [];
        const code = group ? cls.code(group, l.label) : null;
        if (!code) { block(`${l.label}: puudub PRIA klassifikaatorist`); return null; }
        return { seireLiik: liik, [field]: code, ...(OBS_UNIT[liik] ? { esinemine: Math.round(l.quantity), yhik: OBS_UNIT[liik] } : {}) };
      });
      extrasList = [wrapExtras('seire', { tulemid: tulemid.filter(Boolean) })];
      break;
    }
    case 'Mullaproovi võtmine': {
      const labor = cls.code('LABOR', entry.method);
      if (!labor) block(PRIA_ENTRY_MSG.lab);
      extrasList = [wrapExtras('mullaprooviVotmine', { labor, tooTeostaja: (entry.workerName ?? input.tenantName).slice(0, MAX_NAME) })];
      break;
    }
  }

  if (blockers.length) return { blockers };
  const common: PriaPayload = {
    poldAndmevahetuseId: input.priaField!.exchangeId,
    tegevus: tegevus!,
    pindala: r2(area),
    algus: toPriaTime(tallinnMs(fromDay, 0, 0)),
    lopp: toPriaTime(tallinnMs(toDay, 23, 59)),
    ...(entry.notes ? { markused: entry.notes.slice(0, MAX_NOTES) } : {})
  };
  return { parts: extrasList.length ? extrasList.map((lisaomadused) => ({ ...common, lisaomadused })) : [common] };
}
