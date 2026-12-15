// src/server/ppp/checkEngine.ts — taimekaitsevahendi kontroll: puhas funktsioon (andmebaasi ei puuduta).
// Hoiatab, ei keela. Reeglid: docs/superpowers/specs/2026-12-15-taimekaitse-kontroll-design.md
import { convertQty } from '../../services/units.ts';
import { baseUnit, nameKey } from '../../services/pria.ts';
import type { PppCheckResult, PppCode, PppMessage, PppSeverity } from '../../types/ppp.ts';

export interface PppUse {
  cropLabel: string; eppoCode: string | null;
  doseMin: number | null; doseMax: number | null; unit: string; place: string;
  maxApplications: number | null; minIntervalDays: number | null; phiDays: number | null;
  waterBufferM: number | null; pollinatorNightOnly: boolean;
}
export interface PppProduct {
  id: string; regNo: string; name: string;
  activeInRegister: boolean;
  inactiveSince: string | null;       // YYYY-MM-DD: millal register toote välja jättis
  authorizationEndsAt: string | null; // YYYY-MM-DD: müügiloa lõpptähtaeg
  uses: PppUse[];
}
/** Sama hooaja ja põllu teine taimekaitsekanne või kandeta plaan (kordade ja vahe loenduseks). */
export interface PppHistoryItem { key: string; kind: 'entry' | 'plan'; workId: string; date: string; dateTo: string | null; regNos: string[] }
export interface PppCheckSelf {
  mode: 'entry' | 'plan';
  workId: string | null;              // töö, mille kanne/plaan see on (plaani kontrollil jäetakse töö enda kanded välja)
  key: string;                        // järjestuse viigilahendus: 'e:<id>', 'w:<id>', uuel '~'
  date: string | null;                // kande kuupäev / plaani algus (YYYY-MM-DD); null = kuupäevast sõltuvaid reegleid ei kontrollita
  dateTo: string | null;
  startTime: string | null;           // HH:MM
  endTime: string | null;
  lines: { product: PppProduct; ratePerHa: number | null; unit: string }[];
}
export interface PppCheckContext {
  cropName: string | null;
  cropLabels: string[] | null;        // null = hooajal kultuuri pole; [] = kultuur pole registriga seotud
  history: PppHistoryItem[];          // ilma kontrollitava endata
  harvest: { doneFrom: string | null; plannedFrom: string | null };
  waterBuffer: { names: string[] } | null; // null = puhvriandmeid pole (hooaeg arvutamata või veekaitset pole)
  registryAsOf: string | null;        // ISO
  today: string;                      // YYYY-MM-DD Tallinna ajas
}

const EPS = 1e-6;
const DAY = 86_400_000;
const LICENSE_WARN_DAYS = 60;
const LICENSE_GRACE_MONTHS = 18; // müügiloa lõppemise järel kasutamise ajapikenduse eeldatav pikkus
const STALE_DAYS = 14;
const dayNo = (iso: string) => Math.round(Date.parse(`${iso.slice(0, 10)}T00:00:00Z`) / DAY);
const addDays = (iso: string, n: number) => new Date((dayNo(iso) + n) * DAY).toISOString().slice(0, 10);
const addMonths = (iso: string, n: number) => {
  const d = new Date(`${iso.slice(0, 10)}T00:00:00Z`), day = d.getUTCDate();
  d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + n);
  d.setUTCDate(Math.min(day, new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate()));
  return d.toISOString().slice(0, 10);
};
const fmtDate = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`;
const fmtN = (n: number) => String(Math.round(n * 1000) / 1000).replace('.', ',');
/** HH:MM → minutid (24:00 lubatud); vigane aeg → null (käsitletakse puuduvana). */
const toMin = (t: string | null): number | null => {
  const m = /^(\d{1,2}):(\d{2})$/.exec((t ?? '').trim());
  if (!m) return null;
  const h = Number(m[1]), mi = Number(m[2]);
  return h > 24 || mi > 59 || (h === 24 && mi > 0) ? null : h * 60 + mi;
};
/** Kas töö ajavahemik [s, e] (e < s = üle südaöö) kattub keelatud aknaga 05:00–22:00 (piirid ise on lubatud). */
const overlapsDay = (s: number, e: number | null): boolean => {
  if (e === null) return s > 300 && s < 1320;
  const end = e < s ? e + 1440 : e;
  return (s < 1320 && end > 300) || (s < 2760 && end > 1740);
};
const isPerHa = (u: string) => /\/\s*ha$/i.test(u.trim());
const perHaBase = (u: string) => u.trim().replace(/\s*\/\s*ha$/i, '');
const doseBasis = (r: PppUse) => {
  const { doseMin: lo, doseMax: hi } = r;
  if (lo == null && hi == null) return `Registri järgi ${r.cropLabel}: norm puudub`;
  const range = lo != null && hi != null && lo !== hi ? `${fmtN(lo)}–${fmtN(hi)}` : fmtN((hi ?? lo)!);
  return `Registri järgi ${r.cropLabel}: ${range} ${r.unit}`;
};

export function checkPlantProtection(self: PppCheckSelf, ctx: PppCheckContext): PppCheckResult {
  const out: PppMessage[] = [];
  const add = (severity: PppSeverity, code: PppCode, product: PppProduct | null, message: string, basis: string | null = null) =>
    out.push({ severity, code, productId: product?.id ?? null, productName: product?.name ?? null, message, basis });
  const { date } = self;
  const labelSet = ctx.cropLabels && ctx.cropLabels.length ? new Set(ctx.cropLabels.map(nameKey)) : null;
  // kanne loeb ainult tehtud töid; plaan loeb ka teisi plaane, aga mitte oma töö kandeid
  const history = ctx.history.filter((h) => (self.mode === 'entry' ? h.kind === 'entry' : !(h.kind === 'entry' && self.workId != null && h.workId === self.workId)));
  const isBefore = (h: PppHistoryItem) => !!date && (h.date < date || (h.date === date && h.key < self.key));
  let unlinkedReported = false;

  for (const { product, ratePerHa, unit } of self.lines) {
    // Luba
    if (date) {
      const inactive = !product.activeInRegister && (!product.inactiveSince || date >= product.inactiveSince);
      if (inactive) {
        add("error", "LICENSE_INACTIVE", product, `„${product.name}“ pole taimekaitsevahendite registris`,
          product.inactiveSince ? `Registrist väljas alates ${fmtDate(product.inactiveSince)}` : "Registrist väljas");
      } else if (product.authorizationEndsAt) {
        const end = product.authorizationEndsAt;
        if (date > end) {
          // turulelaskmise loa lõpp ≠ kasutuskeeld: ajapikendus lubab tavaliselt kasutada veel kuni 18 kuud
          if (date <= addMonths(end, LICENSE_GRACE_MONTHS)) add("warning", "LICENSE_EXPIRED", product, `Toote turulelaskmise luba lõppes ${fmtDate(end)} — kasutamise ajapikendus võib kehtida, kontrolli PMA registrist`, `„${product.name}“ turulelaskmise loa lõpptähtaeg ${fmtDate(end)}`);
          else add("error", "LICENSE_EXPIRED", product, `„${product.name}“ müügiluba lõppes ${fmtDate(end)}, ajapikendus (${LICENSE_GRACE_MONTHS} kuud) on möödas`, `Müügiloa lõpptähtaeg ${fmtDate(end)}`);
        }
        else if (dayNo(end) - dayNo(date) <= LICENSE_WARN_DAYS) add("warning", "LICENSE_ENDING", product, `„${product.name}“ müügiluba lõpeb ${fmtDate(end)}`, `${dayNo(end) - dayNo(date)} päeva pärast ${fmtDate(date)}`);
      }
    }

    // Kultuur
    const open = product.uses.filter((u) => u.place === 'Avamaa');
    const rows = labelSet ? open.filter((u) => labelSet.has(nameKey(u.cropLabel))) : [];
    let cropKnown = false;
    if (!labelSet) {
      if (!unlinkedReported) {
        unlinkedReported = true;
        add('warning', 'CROP_UNLINKED', null,
          ctx.cropName ? `Kultuur „${ctx.cropName}“ pole taimekaitseregistriga seotud — kultuuri nõudeid ei kontrollita` : "Põllu kultuur on valimata — kultuuri nõudeid ei kontrollita",
          ctx.cropName ? 'Seo kultuur registriga kultuuri vormil (Taimekaitseregistri kultuurid)' : null);
      }
    } else if (product.uses.length > 0 && rows.length === 0) {
      const labels = [...new Set(open.map((u) => u.cropLabel))];
      add("error", "CROP_NOT_ALLOWED", product, `„${product.name}“ pole registri järgi avamaal kultuurile „${ctx.cropName}“ lubatud`,
        labels.length ? `Registri järgi avamaal: ${labels.slice(0, 6).join(", ")}${labels.length > 6 ? ` ja veel ${labels.length - 6}` : ""}` : "Registris on ainult kasvuhoone- või siseruumide kasutus");
    } else cropKnown = rows.length > 0;
    const ruleRows = rows.length ? rows : open; // kultuurist sõltumatud piirangud (puhver, kellaaeg)

    if (cropKnown) {
      // Kulunorm (kogus ha kohta registri ühikusse)
      const perHa = rows.filter((r) => isPerHa(r.unit));
      // rida ilma normita (min ja max puuduvad) = kulule piirangut pole
      if (perHa.length && ratePerHa != null && !perHa.some((r) => r.doseMin == null && r.doseMax == null)) {
        const conv = perHa.map((r) => ({ r, rate: convertQty(ratePerHa, baseUnit(unit), perHaBase(r.unit)) })).filter((x): x is { r: PppUse; rate: number } => x.rate !== null);
        if (!conv.length) {
          add("warning", "UNIT_INCOMPARABLE", product, `Ühikut „${baseUnit(unit)}“ ei saa registri normiga (${perHa[0].unit}) võrrelda`, doseBasis(perHa[0]));
        } else if (conv.every((x) => x.r.doseMax != null && x.rate > x.r.doseMax + EPS)) {
          const ref = conv.reduce((a, b) => (b.r.doseMax! > a.r.doseMax! ? b : a));
          add("error", "DOSE_ABOVE_MAX", product, `Kogus ${fmtN(ref.rate)} ${ref.r.unit} ületab registri lubatud normi`, doseBasis(ref.r));
        } else if (conv.every((x) => x.r.doseMin != null && x.rate < x.r.doseMin - EPS)) {
          const ref = conv.reduce((a, b) => (b.r.doseMin! < a.r.doseMin! ? b : a));
          add("warning", "DOSE_BELOW_MIN", product, `Kogus ${fmtN(ref.rate)} ${ref.r.unit} on registri normist väiksem`, doseBasis(ref.r));
        }
      }
      if (date) {
        // Töötluskorrad ja vahe (leebeim rida: null = piirangut pole)
        const maxApp = rows.some((r) => r.maxApplications == null) ? null : Math.max(...rows.map((r) => r.maxApplications!));
        const sameBefore = history.filter((h) => h.regNos.includes(product.regNo) && isBefore(h));
        const nth = sameBefore.length + 1;
        if (maxApp != null && nth > maxApp) {
          add("error", "APPLICATIONS_EXCEEDED", product, `${nth}. töötlus sellel hooajal samal põllul, lubatud kuni ${maxApp}`, `Registri järgi kuni ${maxApp} töötlust kasvuperioodil (${rows[0].cropLabel})`);
        }
        const minGap = rows.some((r) => r.minIntervalDays == null) ? null : Math.min(...rows.map((r) => r.minIntervalDays!));
        const prevEnd = sameBefore.map((h) => h.dateTo ?? h.date).sort().at(-1);
        if (minGap && prevEnd) {
          const gap = dayNo(date) - dayNo(prevEnd);
          if (gap < minGap) add("error", "INTERVAL_TOO_SHORT", product, `Eelmine töötlus ${fmtDate(prevEnd)}: vahe ${gap} päeva, registri järgi vähemalt ${minGap}`, `Registri järgi töötluste vahe vähemalt ${minGap} päeva`);
        }
        // Ooteaeg (leebeim = lühim; puudub = piirangut pole)
        const phi = rows.some((r) => r.phiDays == null) ? null : Math.min(...rows.map((r) => r.phiDays!));
        if (phi) {
          const last = self.dateTo ?? date;
          const safeFrom = addDays(last, phi);
          const { doneFrom, plannedFrom } = ctx.harvest;
          const basis = `Ooteaeg ${phi} päeva pärast viimast töötlust ${fmtDate(last)}`;
          if (doneFrom) {
            if (doneFrom >= last && doneFrom < safeFrom) add("error", "PHI_VIOLATED", product, `Koristus ${fmtDate(doneFrom)} on enne ooteaja lõppu (${fmtDate(safeFrom)})`, basis);
          } else if (plannedFrom && plannedFrom >= last && plannedFrom < safeFrom) {
            add("warning", "PHI_HARVEST_PLANNED", product, `Planeeritud koristus ${fmtDate(plannedFrom)} on enne ooteaja lõppu (${fmtDate(safeFrom)})`, basis);
          }
        }
      }
    }

    if (self.mode === 'entry') {
      // Puhvervöönd pinnaveekogust (ainult hoiatus, hooaja piirangute arvutusest)
      if (ctx.waterBuffer && ruleRows.length && ruleRows.every((r) => r.waterBufferM != null)) {
        const m = Math.min(...ruleRows.map((r) => r.waterBufferM!));
        add("warning", "WATER_BUFFER", product, `Jäta ${m} m pritsimata puhver (${ctx.waterBuffer.names.join(" / ")})`, `Registri järgi mittepritsitav puhvervöönd pinnaveekogust ${m} m`);
      }
      // Tolmeldajad: lubatud ainult 22:00–05:00
      if (ruleRows.length && ruleRows.every((r) => r.pollinatorNightOnly)) {
        const basis = 'Registri järgi tohib tolmeldajate kaitseks pritsida ainult kella 22:00–05:00';
        const st = toMin(self.startTime), et = toMin(self.endTime);
        if (st === null && et === null) add('warning', 'POLLINATOR_TIME_MISSING', product, 'Kellaaeg puudub — tolmeldajate kaitseks tohib pritsida ainult 22:00–05:00', basis);
        else {
          const bad = st !== null ? overlapsDay(st, et) : overlapsDay(et!, null);
          if (bad) add("error", "POLLINATOR_TIME", product, `Pritsimine kell ${[self.startTime, self.endTime].filter((t) => toMin(t) !== null).join('–')} — tolmeldajate kaitseks lubatud ainult 22:00–05:00`, basis);
        }
      }
    }
  }

  if (self.lines.length) {
    const age = ctx.registryAsOf ? dayNo(ctx.today) - dayNo(ctx.registryAsOf) : null;
    if (age === null || age > STALE_DAYS) {
      add("warning", "REGISTRY_STALE", null, age === null ? "Taimekaitseregistrit pole veel laaditud" : `Taimekaitseregistri andmed on aegunud (uuendatud ${fmtDate(ctx.registryAsOf!)})`);
    }
  }
  out.sort((a, b) => (a.severity === b.severity ? 0 : a.severity === 'error' ? -1 : 1));
  return { messages: out, checkedProducts: self.lines.length, registryAsOf: ctx.registryAsOf };
}
