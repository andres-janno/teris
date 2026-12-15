// src/components/FieldWorkEntryDialog.tsx — kande lisamine/muutmine: töötaja sisestab ainult kogused.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Info, Radio, Clock } from 'lucide-react';
import { api } from '../services/api';
import { alertDialog, confirmDialog } from './ConfirmDialog';
import { useAttachments } from './attachments/useAttachments';
import { AttachmentsPanel } from './attachments/AttachmentsPanel';
import type { FieldWork, Article, WorkEntry, WorkEntryObservation, TelemetrySuggestion } from '../types/fieldWork';
import type { Warehouse } from '../types/stock';
import TripRouteView from './TripRouteView';
import { formatQty } from '../services/units';
import { PRIA_ACTIVITY } from '../services/pria';
import { usePriaClassifier, priaOptions } from './pria/usePriaClassifier';
import { PriaEntryPanel } from './pria/PriaEntryPanel';
import { priaEntryFormGaps } from '../services/priaEntryChecks';
import { bbchStages } from '../services/bbch';
import type { SeedCheck } from '../services/seedCropCheck';
import { formatDate } from '../services/dateFormat';
import { ArticleFormDialog } from './ArticleFormDialog';
import { PppCheckPanel } from './ppp/PppCheckPanel';
import type { PppCheckRequest } from '../types/ppp';

const timeOptions = (empty: string, times: string[]): FilterSelectOption[] => [{ value: '', label: empty }, ...times.map((t) => ({ value: t, label: t }))];
import { PriaLinesEditor, HarvestEditor, ObservationsEditor, planLineToRow, entryRowFromLine, fillDefaultCertificates, rowPria, rowSeed, recomputeTotals, recomputeHarvestTotal, type PriaRow, type HarvestRow } from './PriaLinesEditor';
import { Alert, Badge, Button, CardButton, Dialog, DialogContent, DialogHeader, DialogForm, DialogBody, DialogFooter, ToggleGroup, ToggleGroupItem, DateInput, FilterSelect, type FilterSelectOption, FilterClear, Field, Input, NumberInput, Textarea, CheckboxField, RadioGroup, RadioField, cn, dialogStackBodyClass, workFormGridClass, workFormSectionClass, workFormHintClass } from './ui';

// Kande vormi ruudustike veerud (ruudustiku enda kest: workFormGridClass); kitsal ekraanil kaks veergu
const GRID_TOP = 'grid-cols-none grid-flow-col auto-cols-[minmax(0,1fr)] max-[681px]:grid-cols-2 max-[681px]:grid-flow-row';
const GRID_AREA = 'grid-cols-[130px_150px] max-[681px]:grid-cols-2 max-[681px]:grid-flow-row';
// Tegevuse lisaväljad (väetamisviis, fosfor, kasvufaas, labor) teisel real pindala kõrval
const ACTIVITY_FIELDS = 'flex flex-wrap items-start gap-2.5';
const GRID_FOUR = 'grid-cols-[minmax(0,1fr)_minmax(0,1fr)_110px_110px]';
// Telemeetria soovitus: roheline identiteet (primary); valitud olek = töö valiku roheline (primary-strong)
const PILL = 'flex flex-wrap items-center justify-between gap-2.5 border-primary/35 px-3 py-2 hover:-translate-y-px hover:border-primary hover:bg-primary/12 hover:shadow-sm';
const PILL_ON = 'border-primary-strong bg-primary-strong/8 hover:translate-y-0 hover:border-primary-strong hover:bg-primary-strong/8 hover:shadow-none';

interface Option {
  id: string;
  name: string;
}

interface FieldWorkEntryDialogProps {
  work: FieldWork;
  entry: WorkEntry | null; // null = uus kanne
  fieldLabel: string; // "Nr 6 Kodu ümber · Suvioder · 27,52 ha"
  fieldAreaHa: number;
  workers: Option[];
  vehicles: Option[];
  implementsList: Option[];
  articles: Article[];
  onClose: () => void;
  onSaved: () => void;
  canManageFinance: boolean; // artikli vorm (hinnaväljad)
  onArticlesChanged: () => void; // artikli parandamise järel laeb vanem artiklid uuesti
  telemetryEnabled?: boolean; // false: telemeetria moodul pole litsentsis → soovitusi ei küsita
  seedCheck?: SeedCheck; // seemne ja põllu kultuuri võrdlus
}

const todayIso = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Tallinn' }).format(new Date());
// Eesti sisend: koma või punkt
const parseNum = (s: string): number | null => {
  const n = Number(s.replace(/\s/g, '').replace(',', '.'));
  return s.trim() === '' || !Number.isFinite(n) ? null : n;
};
const fmt = (n: number | null | undefined, digits = 2) =>
  n == null ? '' : n.toLocaleString('et-EE', { maximumFractionDigits: digits, useGrouping: false });
// Number, mis on ümardatud nagu varem tekstiväljal (fmt → parseNum); salvestatav väärtus jääb samaks
const rnd = (n: number | null | undefined, digits = 2): number | null => parseNum(fmt(n, digits));
const fmtHa = (n: number) => n.toLocaleString('et-EE', { maximumFractionDigits: 2 });

const AREA_PERCENTAGES = [10, 25, 33, 50, 66, 75, 90, 100] as const;

const TIME_OPTIONS: string[] = [];
for (let h = 7; h <= 24; h++) {
  if (h === 24) {
    TIME_OPTIONS.push('24:00');
  } else {
    for (let m = 0; m < 60; m += 15) {
      TIME_OPTIONS.push(`${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`);
    }
  }
}

const timeToMinutes = (t: string): number => {
  if (!t) return 0;
  const [h, m] = t.split(':').map(Number);
  return h * 60 + (m || 0);
};

export const FieldWorkEntryDialog: React.FC<FieldWorkEntryDialogProps> = ({
  work,
  entry,
  fieldLabel,
  fieldAreaHa,
  workers,
  vehicles,
  implementsList,
  articles,
  onClose,
  onSaved,
  canManageFinance,
  onArticlesChanged,
  telemetryEnabled = true,
  seedCheck
}) => {
  const activity = work.priaCode ?? '';
  // PRIA tegevuseta (vana) töö puhul jääb saagi tunnuseks koristusfaas
  const isHarvest = activity ? activity === PRIA_ACTIVITY.HARVEST : work.phase === 'HARVEST';
  const imported = entry?.source === 'PRIA_IMPORT'; // imporditud kandel pole kellaaegu ega alati töötajat
  const others = work.entries.filter((e) => e.id !== entry?.id);
  const doneBefore = others.reduce((s, e) => s + (e.areaHa ?? 0), 0);

  const [date, setDate] = useState(entry?.date ?? todayIso());
  const [method, setMethod] = useState(entry?.method ?? work.method ?? '');
  // PRIA väljad (kande tase)
  const [priaExcluded, setPriaExcluded] = useState(entry?.priaExcluded ?? false);
  const [priaGrowthStage, setPriaGrowthStage] = useState(entry?.priaGrowthStage ?? '');
  const bbchOptions = bbchStages(seedCheck?.seasonCrop?.name);
  const [priaHighPhosphorus, setPriaHighPhosphorus] = useState<boolean | null>(entry?.priaHighPhosphorus ?? null);
  const [priaPhosphorusContent, setPriaPhosphorusContent] = useState<number | null>(entry?.priaPhosphorusContent ?? null);
  const [priaSoilSampleYear, setPriaSoilSampleYear] = useState<number | null>(entry?.priaSoilSampleYear ?? null);
  // „Jah“ valimisel täidetakse tühjad mulla P ja proovi aasta põllu viimasest mullaproovist
  const changeHighPhosphorus = (yes: boolean) => {
    setPriaHighPhosphorus(yes);
    if (!yes || (priaPhosphorusContent != null && priaSoilSampleYear != null)) return;
    api.getSoilPhosphorus(work.fieldSeasonId)
      .then((d) => {
        if (d.phosphorus != null) setPriaPhosphorusContent((v) => v ?? d.phosphorus);
        if (d.year != null) setPriaSoilSampleYear((v) => v ?? d.year);
      })
      .catch(() => undefined);
  };
  const isSoilSampling = activity === PRIA_ACTIVITY.SOIL_SAMPLING;
  const growthStages = usePriaClassifier(activity === PRIA_ACTIVITY.PLANT_PROTECTION ? 'KASVUFAAS' : '');
  const labs = usePriaClassifier(isSoilSampling ? 'LABOR' : '');
  const fertilizingMethods = usePriaClassifier(activity === PRIA_ACTIVITY.FERTILIZING ? 'VAETAMISVIIS' : '');
  const [workerId, setWorkerId] = useState(entry?.workerId ?? (entry ? '' : work.plannedWorkerId ?? (workers.length === 1 ? workers[0].id : '')));
  const [startTime, setStartTime] = useState(entry?.startTime ?? '');
  const [endTime, setEndTime] = useState(entry?.endTime ?? '');
  const [laborHours, setLaborHours] = useState(fmt(entry?.laborHours));

  const startOptions = useMemo(() => {
    if (startTime && !TIME_OPTIONS.includes(startTime)) {
      return [...TIME_OPTIONS, startTime].sort();
    }
    return TIME_OPTIONS;
  }, [startTime]);

  const endOptions = useMemo(() => {
    const startMins = startTime ? timeToMinutes(startTime) : 0;
    const filtered = TIME_OPTIONS.filter((t) => !startTime || timeToMinutes(t) > startMins);
    if (endTime && !filtered.includes(endTime) && (!startTime || timeToMinutes(endTime) > startMins)) {
      return [...filtered, endTime].sort();
    }
    return filtered;
  }, [startTime, endTime]);

  const handleStartTimeChange = (val: string) => {
    setStartTime(val);
    let curEnd = endTime;
    if (val && curEnd && timeToMinutes(curEnd) <= timeToMinutes(val)) {
      curEnd = '';
      setEndTime('');
    }
    if (val && curEnd && timeToMinutes(curEnd) > timeToMinutes(val)) {
      const diff = timeToMinutes(curEnd) - timeToMinutes(val);
      const h = Math.round((diff / 60) * 100) / 100;
      setLaborHours(fmt(h));
    } else {
      setLaborHours('');
    }
  };

  const handleEndTimeChange = (val: string) => {
    setEndTime(val);
    if (startTime && val) {
      if (timeToMinutes(val) <= timeToMinutes(startTime)) {
        setLaborHours('');
        return;
      }
      const diff = timeToMinutes(val) - timeToMinutes(startTime);
      const h = Math.round((diff / 60) * 100) / 100;
      setLaborHours(fmt(h));
    } else {
      setLaborHours('');
    }
  };
  const [vehicleId, setVehicleId] = useState(entry?.vehicleId ?? '');
  const [implementId, setImplementId] = useState(entry?.implementId ?? '');
  const [equipmentHours, setEquipmentHours] = useState<number | null>(rnd(entry?.equipmentHours));
  const [fuelLiters, setFuelLiters] = useState<number | null>(rnd(entry?.fuelLiters, 1));
  // Uue kande pindala jääb tühjaks: täidetakse telemeetriast, protsendivalikust või käsitsi
  const [areaHa, setAreaHa] = useState<number | null>(rnd(entry?.areaHa));
  const [telemetryAreaHa, setTelemetryAreaHa] = useState(fmt(entry?.telemetryAreaHa));
  const [notes, setNotes] = useState(entry?.notes ?? '');
  const initialTotal = doneBefore + (entry?.areaHa ?? 0);
  const initial100 = !!entry && fieldAreaHa > 0 && initialTotal >= fieldAreaHa - 0.01;
  const [finish, setFinish] = useState(initial100);
  // Materjalid: olemasolevast kandest või uue kande puhul töö plaanist (norm ha kohta; kogus kokku 0, kuni pindala on sisestatud)
  const [rows, setRows] = useState<PriaRow[]>(() =>
    entry
      ? entry.articles.map((m) => ({ ...entryRowFromLine(m, entry.areaHa ?? fieldAreaHa, activity), warehouseId: m.warehouseId ?? entry.warehouseId ?? '' }))
      : work.lines.filter((l) => l.kind === 'MATERIAL').map((l) => planLineToRow(l, 0))
  );
  // Uue külvikande plaanist tulnud read: sertifikaadi algväärtus, kui päris sertifikaadiloend on laaditud (üks kord)
  const certificates = usePriaClassifier(!entry && activity === PRIA_ACTIVITY.SOWING ? 'SERTIFIKAAT' : '');
  const certificatesApplied = useRef(false);
  useEffect(() => {
    if (certificatesApplied.current || certificates.length === 0) return;
    certificatesApplied.current = true;
    setRows((rs) => fillDefaultCertificates(rs, articles, certificates.map((c) => c.code)));
  }, [certificates, articles]);
  const [harvest, setHarvest] = useState<HarvestRow>(() => {
    if (entry) {
      const tonnes = entry.harvest?.tonnes ?? entry.harvestTonnes;
      return { ratePerHa: fmt(entry.harvest?.ratePerHa, 3), total: fmt(tonnes, 3), priaKind: entry.harvest?.priaKind ?? '', priaSpec: entry.harvest?.priaSpec ?? '', bunkers: fmt(entry.harvestBunkers) };
    }
    // Saagi tüübid täidab uuel kandel harvest-defaults (allpool)
    return { ratePerHa: '', total: '', priaKind: '', priaSpec: '' };
  });
  const [editArticle, setEditArticle] = useState<Article | null>(null);
  // Koristuskande partii ja tonnide käsitsi sisestus (imporditud kanne on alati käsitsi)
  const [manual, setManual] = useState(imported || (entry?.harvestTonnesManual ?? false));
  const [lotId, setLotId] = useState(entry?.harvestLotId ?? '');
  const [openLots, setOpenLots] = useState<{ id: string; name: string }[]>([]);
  useEffect(() => {
    if (!isHarvest) return;
    api.getOpenHarvestLots(work.fieldSeasonId).then(setOpenLots).catch(() => setOpenLots([]));
  }, [isHarvest, work.fieldSeasonId]);
  // Uue koristuskande saagi tüübid hooaja vaikeväärtustest (tühja välja täidab, kasutaja muudab vabalt)
  useEffect(() => {
    if (!isHarvest || entry) return;
    let cancelled = false;
    api.getHarvestDefaults(work.fieldSeasonId).then((d) => {
      if (cancelled) return;
      setHarvest((h) => ({ ...h, priaSpec: h.priaSpec || d.priaSpec || '', priaKind: h.priaKind || d.priaKind || '' }));
    }).catch(() => {});
    return () => { cancelled = true; };
  }, [isHarvest, entry, work.fieldSeasonId]);
  const [observations, setObservations] = useState<WorkEntryObservation[]>(entry?.observations ?? []);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [warehouseId, setWarehouseId] = useState<string>(entry?.warehouseId ?? '');
  const defaultWarehouseId = warehouses.find((w) => w.isDefault)?.id ?? '';
  const [busy, setBusy] = useState(false);
  // taimekaitse kontrolli päring: ainult taimekaitsetöö, ainult kui on materjalirida; fieldWorkId ja entryId lähevad alati kaasa,
  // et server ei loeks töö plaani ja muudetavat kannet topelt
  const pppRequest = useMemo<PppCheckRequest | null>(() => {
    if (activity !== PRIA_ACTIVITY.PLANT_PROTECTION || !date) return null;
    const registered = new Set(articles.filter((a) => a.priaPlantProtectionId).map((a) => a.id));
    const lines = rows.filter((r) => r.articleId && registered.has(r.articleId)).map((r) => ({ articleId: r.articleId, ratePerHa: parseNum(r.ratePerHa), quantity: parseNum(r.total), unit: r.unit }));
    if (!lines.length) return null;
    return { mode: 'entry', fieldSeasonId: work.fieldSeasonId, fieldWorkId: work.id, entryId: entry?.id ?? null, date, dateTo: null,
      startTime: startTime || null, endTime: endTime || null, areaHa, lines };
  }, [activity, date, startTime, endTime, areaHa, rows, articles, work.fieldSeasonId, work.id, entry?.id]);
  const [error, setError] = useState<string | null>(null);

  // Manused: olemasoleval kandel laetakse kohe üles; uuel ootavad brauseris kuni salvestamiseni (flushTo)
  const attachmentsChanged = useRef(false);
  const attachments = useAttachments(entry ? { type: 'workEntry', id: entry.id } : null, () => { attachmentsChanged.current = true; });
  const requestClose = async () => {
    if (busy) return; // salvestamise ajal ei sulgeta (nagu X ja Esc)
    if (attachments.hasUnsent && !(await confirmDialog(
      'Valitud pildid pole veel üles laaditud ja lähevad sulgemisel kaotsi. Kas sulgeda?',
      { confirmLabel: 'Sulge ilma piltideta', danger: true }
    ))) return;
    if (attachmentsChanged.current) onSaved(); // värskendab kandeloendi manuste arvu
    else onClose();
  };

  const [telemetrySuggestions, setTelemetrySuggestions] = useState<TelemetrySuggestion[]>([]);
  const [loadingSuggestions, setLoadingSuggestions] = useState(false);
  // Kande seos sõitude registri sõiduga (tühi = seoseta)
  const autoFuelRef = useRef<number | null>(null); // viimati soovitusest täidetud kütuse väärtus
  const [tripId, setTripId] = useState<string | null>(entry?.tripId ?? null);

  useEffect(() => {
    api.getWarehouses().then((ws) => {
      const usable = ws.filter((w) => !w.fieldId); // põllu laod on ainult punkrite jaoks
      const def = ws.find((w) => w.isDefault)?.id || '';
      setWarehouses(usable);
      setWarehouseId((cur) => cur || def);
      // Ladu puudub (uus kanne plaanist): materjali vaikimisi ladu, muidu põhiladu
      setRows((rs) => rs.map((r) => {
        if (r.warehouseId) return r;
        const artWh = articles.find((m) => m.id === r.articleId)?.defaultWarehouseId;
        return { ...r, warehouseId: artWh && usable.some((w) => w.id === artWh && w.isActive) ? artWh : def };
      }));
    }).catch(() => setWarehouses([]));
  }, []);

  useEffect(() => {
    let isMounted = true;
    if (!telemetryEnabled || !work.fieldSeasonId || !date) {
      setTelemetrySuggestions([]);
      return;
    }
    setLoadingSuggestions(true);
    api.getTelemetrySuggestions(work.fieldSeasonId, date, entry?.id)
      .then((res) => {
        if (isMounted) setTelemetrySuggestions(res);
      })
      .catch((err) => {
        console.error('Telemeetria soovituste laadimine ebaõnnestus:', err);
        if (isMounted) setTelemetrySuggestions([]);
      })
      .finally(() => {
        if (isMounted) setLoadingSuggestions(false);
      });
    return () => {
      isMounted = false;
    };
  }, [telemetryEnabled, work.fieldSeasonId, date, entry?.id]);

  const applySuggestion = (s: TelemetrySuggestion) => {
    setTripId(s.tripId);
    if (s.vehicleId) setVehicleId(s.vehicleId);
    setImplementId(s.implementId || '');
    if (s.workerId) setWorkerId(s.workerId);
    // Kande aeg, tööaeg ning masina ja haakeriista töötunnid sõidu järgi (pausid sees)
    setStartTime(s.startTime);
    setEndTime(s.endTime);
    const tripMins = timeToMinutes(s.endTime) - timeToMinutes(s.startTime);
    const hStr = tripMins > 0 ? fmt(Math.round((tripMins / 60) * 100) / 100) : '';
    setLaborHours(hStr);
    setEquipmentHours(tripMins > 0 ? rnd(Math.round((tripMins / 60) * 100) / 100) : null);
    // Kütus: põllu kütus + osa teekütusest (sõitude registrist)
    // Tühja kütusega sõit ei jäta eelmise soovituse kütust; kasutaja sisestatut ei puututa
    if (s.fuelLiters != null) {
      const v = rnd(s.fuelLiters, 1);
      setFuelLiters(v);
      autoFuelRef.current = v;
    } else {
      setFuelLiters((cur) => (autoFuelRef.current !== null && cur === autoFuelRef.current ? null : cur));
      autoFuelRef.current = null;
    }
    setTelemetryAreaHa(fmt(s.workedAreaHa));
    // Tehtud pindala eeltäidetakse telemeetriast (kasutaja saab muuta); tühi/0 ha (laius puudub) ei kirjuta üle
    if (s.workedAreaHa != null && s.workedAreaHa > 0) changeArea(rnd(Math.round(s.workedAreaHa * 100) / 100));
  };

  // Kande seos sõiduga: 'linked' = salvestatud seos, 'selected' = valitud (salvestamata)
  const suggestionState = (s: TelemetrySuggestion): 'selected' | 'linked' | null =>
    s.tripId !== tripId ? null : tripId === (entry?.tripId ?? null) ? 'linked' : 'selected';
  const hasSelectedSuggestion = telemetrySuggestions.some((s) => suggestionState(s) !== null);
  // Seose eemaldamine: nupp on soovituse sees (klõps ei tohi soovitust uuesti valida).
  // Tühjendab sõidust tulnud väärtused: telemeetria pindala ja automaatselt täidetud kütus;
  // kasutaja sisestatut, kellaaegu ja tehtud pindala ei puututa
  const unlinkTrip = () => {
    setTripId(null);
    setTelemetryAreaHa('');
    setFuelLiters((cur) => (autoFuelRef.current !== null && cur === autoFuelRef.current ? null : cur));
    autoFuelRef.current = null;
  };

  const vehicleOptions = useMemo(() => {
    const list = [...vehicles];
    for (const s of telemetrySuggestions) {
      if (s.vehicleId && s.vehicleName && !list.some((v) => v.id === s.vehicleId)) {
        list.push({ id: s.vehicleId, name: s.vehicleName });
      }
    }
    return list;
  }, [vehicles, telemetrySuggestions]);

  const implementOptions = useMemo(() => {
    const list = [...implementsList];
    for (const s of telemetrySuggestions) {
      if (s.implementId && s.implementName && !list.some((i) => i.id === s.implementId)) {
        list.push({ id: s.implementId, name: s.implementName });
      }
    }
    return list;
  }, [implementsList, telemetrySuggestions]);

  const workerOptions = useMemo(() => {
    const list = [...workers];
    // Kande töötaja, keda pole loendis (nt PRIA impordist), jääb valikusse
    if (entry?.workerId && entry.workerName && !list.some((w) => w.id === entry.workerId)) {
      list.push({ id: entry.workerId, name: entry.workerName });
    }
    for (const s of telemetrySuggestions) {
      if (s.workerId && s.workerName && !list.some((w) => w.id === s.workerId)) {
        list.push({ id: s.workerId, name: s.workerName });
      }
    }
    return list;
  }, [workers, telemetrySuggestions, entry?.workerId, entry?.workerName]);

  const areaNum = areaHa ?? 0;
  const totalAfter = doneBefore + areaNum;
  // Eelseadistuse siht: kogu põllu täitumine (varasemad + see kanne) hektarites
  const presetTarget = (pct: number) => (pct === 100 ? fieldAreaHa : Math.round(((fieldAreaHa * pct) / 100) * 100) / 100);

  // Tehtud pindala muutmine (käsitsi või telemeetriast): kogu põllu täitumisel märgitakse töö lõpetatuks
  // Kande pindala muutmine (käsitsi, kiirvalik, telemeetria): read ja saak arvutatakse normist uuesti
  const setArea = (val: number | null) => {
    setAreaHa(val);
    const area = val ?? 0;
    setRows((rs) => recomputeTotals(rs, area));
    setHarvest((h) => recomputeHarvestTotal(h, area));
  };

  const changeArea = (val: number | null) => {
    setArea(val);
    if (fieldAreaHa > 0) {
      setFinish(doneBefore + (val ?? 0) >= fieldAreaHa - 0.01);
    }
  };

  const applyPercentage = (pct: number) => {
    if (fieldAreaHa <= 0) return;
    const targetTotal = presetTarget(pct);
    const needed = Math.max(0, targetTotal - doneBefore);
    const roundedNeeded = Math.round(needed * 100) / 100;
    setArea(rnd(roundedNeeded));
    if (pct === 100 || targetTotal >= fieldAreaHa - 0.01) {
      setFinish(true);
    } else {
      setFinish(false);
    }
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!date) return setError('Kuupäev on kohustuslik');
    if (activity === PRIA_ACTIVITY.PLANT_PROTECTION && !workerId) return setError('Taimekaitsetöö teostaja on kohustuslik');
    if (!workerId && !imported) return setError('Vali töötaja');
    if ((!startTime || !endTime) && !imported) return setError('Vali algus- ja lõpukellaaeg');
    if (equipmentHours != null && !vehicleId && !implementId) return setError('Vali masin ja/või haakeriist, mille töötunnid sisestasid');
    if (startTime && endTime && timeToMinutes(endTime) <= timeToMinutes(startTime)) {
      return setError('Lõpukellaaeg peab olema alguse omast suurem');
    }
    // Kandel peab materjal olema Kulumaterjalide registris (plaanis on vabatekst lubatud)
    if (rows.some((r) => !r.articleId && r.label.trim())) return setError('Vali toode Kulumaterjalidest');
    // Valitud toode ilma koguseta jääks salvestamisel kõrvale (ka imporditud PRIA rida) — nõua kogust
    const noQuantity = rows.find((r) => r.articleId && !((parseNum(r.total) ?? 0) > 0));
    if (isHarvest && !manual && !entry?.harvestLotId && openLots.length > 1 && !lotId) return setError('Vali saagipartii');
    if (isHarvest && !manual && parseNum(harvest.bunkers ?? '') == null) return setError('Sisesta punkrite arv');
    // Materjali kogus kokku arvutatakse pindalast — ilma pindalata oleks see 0
    if (noQuantity && !(areaNum > 0) && parseNum(noQuantity.ratePerHa) != null) return setError('Sisesta tehtud pindala');
    if (noQuantity) return setError(`Sisesta kogus: ${noQuantity.label || articles.find((m) => m.id === noQuantity.articleId)?.name || 'toode'}`);
    setBusy(true);
    try {
      const saved = await api.saveWorkEntry(
        {
          fieldWorkId: work.id,
          date,
          method: method || null,
          priaExcluded,
          priaGrowthStage: activity === PRIA_ACTIVITY.PLANT_PROTECTION ? priaGrowthStage.trim() || null : null,
          priaHighPhosphorus: activity === PRIA_ACTIVITY.FERTILIZING ? priaHighPhosphorus : null,
          priaPhosphorusContent: activity === PRIA_ACTIVITY.FERTILIZING && priaHighPhosphorus ? priaPhosphorusContent : null,
          priaSoilSampleYear: activity === PRIA_ACTIVITY.FERTILIZING && priaHighPhosphorus ? priaSoilSampleYear : null,
          workerId: workerId || null,
          laborHours: parseNum(laborHours),
          startTime: startTime || null,
          endTime: endTime || null,
          vehicleId: vehicleId || null,
          implementId: implementId || null,
          equipmentHours,
          fuelLiters,
          areaHa,
          telemetryAreaHa: parseNum(telemetryAreaHa),
          tripId,
          warehouseId: warehouseId || null,
          articles: rows
            .map((r) => ({ articleId: r.articleId, quantity: parseNum(r.total) ?? 0, ratePerHa: parseNum(r.ratePerHa), pria: activity === PRIA_ACTIVITY.SOWING ? { ...rowPria(r), ...rowSeed(r) } : rowPria(r), warehouseId: r.warehouseId || null }))
            .filter((r) => r.articleId && r.quantity > 0),
          // Saagi ja kultuuri tüüp salvestuvad ka ilma koguseta
          harvest: isHarvest && (manual ? (parseNum(harvest.total) != null || harvest.priaKind || harvest.priaSpec) : (harvest.priaKind || harvest.priaSpec))
            ? {
                tonnes: manual ? parseNum(harvest.total) : null,
                ratePerHa: manual ? parseNum(harvest.ratePerHa) : null,
                priaKind: harvest.priaKind || null,
                priaSpec: harvest.priaSpec || null
              }
            : null,
          // Muutmisel saadetakse partii ainult siis, kui kasutaja valis teise; muidu jääb senine (kultuur võis vahepeal muutuda)
          harvestLotId: isHarvest && lotId && lotId !== (entry?.harvestLotId ?? '') ? lotId : null,
          harvestTonnesManual: isHarvest ? manual : false,
          harvestTonnes: null,
          harvestBunkers: isHarvest ? parseNum(harvest.bunkers ?? '') : null,
          observations: observations.filter((o) => o.label.trim()),
          notes: notes.trim() || null,
          finish
        },
        entry?.id
      );
      // Pildid: uue kande ootel failid laetakse nüüd üles; olemasoleva kande pooleli üleslaadimised ootame ära
      const { failed } = await attachments.flushTo({ type: 'workEntry', id: saved.id });
      if (failed > 0) await alertDialog(`Kanne on salvestatud, aga ${failed} faili jäi üles laadimata. Ava kanne uuesti ja lisa need käsitsi.`);
      if (saved.inventoryNotice) await alertDialog(saved.inventoryNotice);
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Salvestamine ebaõnnestus');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
    <Dialog open onOpenChange={(open) => { if (!open) void requestClose(); }}>
      <DialogContent size="wide" dismissible={!busy}>
        <DialogForm onSubmit={save}>
          <DialogHeader title={`${entry ? 'Muuda kannet' : 'Lisa kanne'}: ${work.workTypeName}`} description={fieldLabel}>
            {activity && <PriaEntryPanel entryId={entry?.id ?? null} compact excluded={priaExcluded} formGaps={priaEntryFormGaps(activity, {
              areaHa: areaHa ?? (fieldAreaHa || null), materialCount: rows.filter((r) => r.articleId).length, method,
              highPhosphorus: priaHighPhosphorus, phosphorusContent: priaPhosphorusContent, soilSampleYear: priaSoilSampleYear,
              growthStage: priaGrowthStage, seasonYear: work.seasonYear ?? new Date().getFullYear()
            })} />}
          </DialogHeader>

          <DialogBody className={dialogStackBodyClass}>
            {(others.length > 0 || fieldAreaHa > 0) && (
              <div className="flex flex-col gap-1.5 rounded-md border border-border bg-muted px-3 py-2.5">
                <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-sm leading-natural text-muted-foreground [&_strong]:text-foreground">
                  <strong>Varasemad kanded: {others.length}</strong>
                  {fieldAreaHa > 0 && (
                    <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1">
                      <span className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-xs bg-primary" />Enne tehtud <strong>{fmtHa(doneBefore)} ha</strong></span>
                      <span className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-xs bg-primary/40" />See kanne <strong>{fmtHa(areaNum)} ha</strong></span>
                      {totalAfter > fieldAreaHa + 0.005
                        ? <span className="inline-flex items-center gap-1.5 text-destructive">Üle põllu pindala <strong className="text-destructive!">{fmtHa(totalAfter - fieldAreaHa)} ha</strong></span>
                        : <span className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-xs border border-border bg-background" />Jääb teha <strong>{fmtHa(fieldAreaHa - totalAfter)} ha</strong></span>}
                      <span>Põld {fmtHa(fieldAreaHa)} ha</span>
                    </div>
                  )}
                </div>
                {fieldAreaHa > 0 && (
                  // Kaheosaline riba: enne tehtud (täis) + see kanne (hele); ülejäänu on tühi
                  <div role="progressbar" aria-label="Tehtud pindala" aria-valuemin={0} aria-valuemax={100}
                    aria-valuenow={Math.round(Math.min(100, (totalAfter / fieldAreaHa) * 100))}
                    className="flex h-2 overflow-hidden rounded-sm border border-border bg-background">
                    <div className="h-full bg-primary" style={{ width: `${Math.min(100, (doneBefore / fieldAreaHa) * 100)}%` }} />
                    <div className="h-full bg-primary/40" style={{ width: `${Math.max(0, Math.min(100, (totalAfter / fieldAreaHa) * 100) - Math.min(100, (doneBefore / fieldAreaHa) * 100))}%` }} />
                  </div>
                )}
              </div>
            )}

            {entry?.financeStatus === 'CONFIRMED' && (
              <Alert tone="info">
                <Info size={14} />
                <span>Kande finants on kinnitatud. Koguste muutmisel tuleb finantsjuhil kanne uuesti kinnitada.</span>
              </Alert>
            )}

            {loadingSuggestions && (
              <Alert tone="success">
                <Radio size={14} />
                <span>Kontrollin telemeetriat...</span>
              </Alert>
            )}

            {telemetrySuggestions.length > 0 && (
              <div className="flex flex-col gap-2 rounded-md border border-primary/30 bg-linear-135 from-primary/8 to-primary/4 px-3 py-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-sm font-semibold leading-natural text-success-text">
                    <Radio size={14} />
                    <span>Telemeetria tuvastatud põllusõidud ({telemetrySuggestions.length}):</span>
                  </div>
                  <span className="text-xs leading-natural text-muted-foreground">Klõpsa kande eeltäitmiseks</span>
                </div>
                <div className="flex flex-col gap-1.5">
                  {telemetrySuggestions.map((s) => {
                    const state = suggestionState(s);
                    const isSelected = state !== null;
                    return (
                      <div key={s.id} className="flex flex-col items-stretch gap-1">
                      <CardButton
                        variant="tile"
                        padding="none"
                        aria-pressed={isSelected}
                        className={cn('bg-popover hover:bg-popover', PILL, isSelected && PILL_ON)}
                        onClick={() => applySuggestion(s)}
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-base font-medium leading-natural text-foreground">🚜 {s.vehicleName || 'Tehnika'}</span>
                          {s.implementName ? (
                            <Badge tone="info" size="md">+{s.implementName}</Badge>
                          ) : (
                            <Badge tone="danger" size="md">(haakeriist puudub)</Badge>
                          )}
                          <Badge tone="success" size="md">
                            <Clock size={12} /> {s.startTime} – {s.endTime}
                            {s.workedAreaHa != null && s.workedAreaHa > 0 ? (
                              <span> · {fmtHa(s.workedAreaHa)} ha</span>
                            ) : (
                              s.workedAreaHa == null ? (
                                <span className="text-destructive" title="Haakeriista või selle töölaiust pole seoste registris">
                                  {' · '}ha puudub
                                </span>
                              ) : (
                                <span title="GPS järgi kaetud pindala ~0 ha">{' · '}0 ha</span>
                              )
                            )}
                            {s.fuelLiters != null && <span> · {formatQty(s.fuelLiters)} l</span>}
                          </Badge>
                        </div>
                        <div className="flex items-center gap-2">
                          {s.workerName && <span className="text-sm leading-natural text-muted-foreground">👤 {s.workerName}</span>}
                          <span className="text-xs leading-natural text-muted-foreground tabular-nums" title="Põllu piirides oldud aeg; pindala arvutatakse ainult põllu piirides sõidust">
                            Põllul {s.fieldStartTime} – {s.fieldEndTime}
                          </span>
                          <Badge tone="success" variant={isSelected ? 'solid' : 'soft'}>
                            {state === 'linked' ? '✓ Seotud' : state === 'selected' ? '✓ Valitud' : 'Vali see sõit'}
                          </Badge>
                        </div>
                        {s.route && <TripRouteView route={s.route} compact highlightPlaceId={String(work.fieldSeasonId)} />}
                      </CardButton>
                      {isSelected && (
                        <Button type="button" size="sm" className="self-end" onClick={unlinkTrip}>
                          Eemalda seos
                        </Button>
                      )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            <div className={cn(workFormGridClass, GRID_TOP, 'items-start')}>
              {entry?.dateTo && entry.dateTo !== entry.date ? (
                <Field label="Kuupäev">
                  <span className="text-sm leading-natural">{formatDate(entry.date)} – {formatDate(entry.dateTo)} (PRIA-st)</span>
                </Field>
              ) : (
                <Field label="Kuupäev *" htmlFor="we-date">
                  <DateInput id="we-date" value={date} onChange={setDate} />
                </Field>
              )}
              <Field label={`Töötaja${imported ? '' : ' *'}`} htmlFor="we-worker">
                <FilterClear fill active={!!workerId} onClear={() => setWorkerId('')}>
                  <FilterSelect fill id="we-worker" value={workerId} onChange={setWorkerId}
                    options={[{ value: '', label: '– valimata –' }, ...workerOptions.map((w) => ({ value: w.id, label: w.name }))]} />
                </FilterClear>
              </Field>
              <Field label={`Algus${imported ? '' : ' *'}`} htmlFor="we-start-time">
                <FilterSelect fill id="we-start-time" value={startTime} onChange={handleStartTimeChange}
                  options={timeOptions('– algus –', startOptions)} />
              </Field>
              <Field label={`Lõpp${imported ? '' : ' *'}`} htmlFor="we-end-time">
                <FilterSelect fill id="we-end-time" value={endTime} onChange={handleEndTimeChange}
                  options={timeOptions('– lõpp –', endOptions)} />
              </Field>
              <Field label="Tööaeg, h" htmlFor="we-labor">
                <Input
                  id="we-labor"
                  numeric
                  readOnly
                  tabIndex={-1}
                  value={laborHours}
                  placeholder="–"
                  title="Arvutatakse alguse ja lõpu kellaajast"
                />
              </Field>
            </div>

            {/* Tehtud pindala enne masinat ja materjale: materjalide kogused arvutatakse selle pealt */}
            <div className={workFormSectionClass}>
              <div className="flex flex-wrap items-start gap-2.5">
                {/* Tegevuse lisaväljad vasakul, pindala väljad paremal */}
                {(activity === PRIA_ACTIVITY.FERTILIZING || activity === PRIA_ACTIVITY.PLANT_PROTECTION || isSoilSampling) && (
                  <div className={ACTIVITY_FIELDS}>
                    {activity === PRIA_ACTIVITY.FERTILIZING && (
                      <Field label="Väetamisviis *" htmlFor="we-method" className="w-[180px]">
                        <FilterClear fill active={!!method} onClear={() => setMethod('')}>
                          <FilterSelect fill id="we-method" value={method} onChange={setMethod} options={priaOptions(fertilizingMethods, method)} />
                        </FilterClear>
                      </Field>
                    )}
                    {activity === PRIA_ACTIVITY.PLANT_PROTECTION && (
                      // Kasvufaasi valik põllu kultuuri järgi kirjeldusega; valik kirjutab BBCH koodi kõrvallahtrisse
                      <Field label={`Kasvufaas${seedCheck?.seasonCrop ? ` (${seedCheck.seasonCrop.name})` : ''}`} htmlFor="we-bbch-help" className="w-[300px]">
                        <FilterSelect fill id="we-bbch-help" value={bbchOptions.some((o) => o.code === priaGrowthStage) ? priaGrowthStage : ''}
                          onChange={(v) => { if (v) setPriaGrowthStage(v); }}
                          options={[{ value: '', label: '– vali, täidab BBCH koodi –' }, ...bbchOptions.map((o) => ({ value: o.code, label: `${o.code} – ${o.label}` }))]} />
                      </Field>
                    )}
                    {activity === PRIA_ACTIVITY.PLANT_PROTECTION && (
                      <Field label="BBCH kood *" htmlFor="we-growth-stage" className="w-[200px]">
                        {growthStages.length > 0 ? (
                          <FilterClear fill active={!!priaGrowthStage} onClear={() => setPriaGrowthStage('')}>
                            <FilterSelect fill id="we-growth-stage" value={priaGrowthStage} onChange={setPriaGrowthStage} options={[
                              { value: '', label: '– vali –' },
                              ...growthStages.map((g) => ({ value: g.code, label: g.name })),
                              ...(priaGrowthStage && !growthStages.some((g) => g.code === priaGrowthStage) ? [{ value: priaGrowthStage, label: priaGrowthStage }] : [])
                            ]} />
                          </FilterClear>
                        ) : (
                          <Input id="we-growth-stage" value={priaGrowthStage} onChange={(e) => setPriaGrowthStage(e.target.value)} />
                        )}
                      </Field>
                    )}
                    {isSoilSampling && (
                      <Field label="Labor *" htmlFor="we-lab" className="w-[200px]">
                        {labs.length > 0 ? (
                          <FilterClear fill active={!!method} onClear={() => setMethod('')}>
                            <FilterSelect fill id="we-lab" value={method} onChange={setMethod} options={priaOptions(labs, method)} />
                          </FilterClear>
                        ) : (
                          <Input id="we-lab" value={method} onChange={(e) => setMethod(e.target.value)} />
                        )}
                      </Field>
                    )}
                    {activity === PRIA_ACTIVITY.FERTILIZING && (
                      <Field label="Suur fosfori kogus *" className="w-[140px]">
                        {/* Sisestusvälja kõrgune rida, et raadionupud oleksid naaberväljadega ühel joonel */}
                        <div className="flex h-8 items-center">
                          <FilterClear inline active={priaHighPhosphorus != null} onClear={() => setPriaHighPhosphorus(null)}>
                            <RadioGroup value={priaHighPhosphorus == null ? '' : priaHighPhosphorus ? 'yes' : 'no'}
                              onValueChange={(v) => changeHighPhosphorus(v === 'yes')} aria-label="Suur fosfori kogus">
                              <RadioField value="yes" label="Jah" />
                              <RadioField value="no" label="Ei" />
                            </RadioGroup>
                          </FilterClear>
                        </div>
                      </Field>
                    )}
                    {activity === PRIA_ACTIVITY.FERTILIZING && priaHighPhosphorus && (
                      <>
                        <Field label="Mulla P, mg/kg *" htmlFor="we-p-content" className="w-[110px]">
                          <NumberInput id="we-p-content" decimals={2} value={priaPhosphorusContent} onChange={setPriaPhosphorusContent} />
                        </Field>
                        <Field label="Proovi aasta *" htmlFor="we-soil-year" className="w-[110px]">
                          <NumberInput id="we-soil-year" integer value={priaSoilSampleYear} onChange={setPriaSoilSampleYear} />
                        </Field>
                      </>
                    )}
                  </div>
                )}
                <div className={cn(workFormGridClass, GRID_AREA, 'ml-auto')}>
                  <Field label="Tehtud pindala, ha *" htmlFor="we-area">
                    <NumberInput
                      id="we-area"
                      value={areaHa}
                      onChange={changeArea}
                      placeholder="0,00"
                      title="Sisesta pindala või vali allolevatest kiirvalikutest (10% – 100%)"
                    />
                  </Field>
                  <Field label="Telemeetria pindala, ha" htmlFor="we-telemetry-area">
                    <Input
                      id="we-telemetry-area"
                      numeric
                      readOnly
                      tabIndex={-1}
                      value={telemetryAreaHa}
                      placeholder="–"
                      aria-invalid={(telemetryAreaHa.trim() === '' && hasSelectedSuggestion) || undefined}
                      title={
                        (telemetryAreaHa.trim() === '' && hasSelectedSuggestion)
                          ? 'Haakeriista või selle töölaiust pole seoste registris'
                          : (parseNum(telemetryAreaHa) === 0 && hasSelectedSuggestion)
                            ? 'GPS järgi kaetud pindala ~0 ha'
                            : 'Telemeetriast (GPS) arvutatud tehtud pindala põllu piirides (mittemuudetav)'
                      }
                    />
                  </Field>
                </div>
              </div>

              {fieldAreaHa > 0 && (() => {
                // Märgitakse eelseadistus ainult siis, kui kogu põllu täitumine (varasemad + see kanne) võrdub selle sihiga
                const matchedPct = areaNum > 0
                  ? AREA_PERCENTAGES.find((pct) => Math.abs(totalAfter - presetTarget(pct)) < 0.005) ?? null
                  : null;
                return (
                <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1.5 rounded-md border border-border bg-muted px-2.5 py-2">
                  <span className="mr-0.5 text-xs font-medium leading-natural text-muted-foreground">Põllust tehtud:</span>
                  {/* Eelseadistus ei ole püsiv valik: klõps täidab pindala välja, märgitud on ainult täpne vaste.
                      Klõps rakendab eelseadistuse alati (onClick), ka märgitud oma uuesti; onValueChange ei tee midagi. */}
                  <ToggleGroup aria-label="Pindala osa" value={matchedPct == null ? '' : String(matchedPct)} onValueChange={() => undefined}>
                    {AREA_PERCENTAGES.map((pct) => {
                      const targetTotal = presetTarget(pct);
                      const needed = Math.max(0, targetTotal - doneBefore);
                      const roundedNeeded = Math.round(needed * 100) / 100;
                      const isExceeded = doneBefore >= targetTotal && pct < 100;
                      return (
                        <ToggleGroupItem
                          key={pct}
                          value={String(pct)}
                          disabled={isExceeded}
                          onClick={() => applyPercentage(pct)}
                          title={
                            isExceeded
                              ? `Varasemate kannetega on juba tehtud ${fmtHa(doneBefore)} ha (rohkem kui ${pct}%)`
                              : `Vali ${pct}% (${fmtHa(targetTotal)} ha) → sellesse kandesse ${fmtHa(roundedNeeded)} ha`
                          }
                        >
                          {pct}%
                        </ToggleGroupItem>
                      );
                    })}
                  </ToggleGroup>
                </div>
                );
              })()}
            </div>

            <section className={workFormSectionClass}>
              <h4>Masin ja haakeriist</h4>
              <div className={cn(workFormGridClass, GRID_FOUR)}>
                <Field label="Masin" htmlFor="we-vehicle">
                  <FilterClear fill active={!!vehicleId} onClear={() => setVehicleId('')}>
                    <FilterSelect fill id="we-vehicle" value={vehicleId} onChange={setVehicleId}
                      options={[{ value: '', label: '– pole –' }, ...vehicleOptions.map((v) => ({ value: v.id, label: v.name }))]} />
                  </FilterClear>
                </Field>
                <Field label="Haakeriist" htmlFor="we-impl">
                  <FilterClear fill active={!!implementId} onClear={() => setImplementId('')}>
                    <FilterSelect fill id="we-impl" value={implementId} onChange={setImplementId}
                      options={[{ value: '', label: '– pole –' }, ...implementOptions.map((i) => ({ value: i.id, label: i.name }))]} />
                  </FilterClear>
                </Field>
                <Field label="Töötunnid" htmlFor="we-eqh">
                  <NumberInput id="we-eqh" value={equipmentHours} onChange={setEquipmentHours} />
                </Field>
                <Field label="Kütus, l" htmlFor="we-fuel">
                  <NumberInput id="we-fuel" decimals={1} value={fuelLiters} onChange={setFuelLiters} />
                </Field>
              </div>
              <p className={workFormHintClass}><Info size={13} /> Töötunnid kehtivad nii masinale kui haakeriistale. Haakeriista vahetusel lisa uus kanne.</p>
            </section>

            {(work.usesMaterials || rows.length > 0) && (
              <section className={workFormSectionClass}>
                <h4>Materjalid</h4>
                <PriaLinesEditor activity={activity} rows={rows} onChange={setRows} articles={articles} areaHa={areaNum} showTotals mode="entry" seedCheck={seedCheck}
                  onOpenArticle={(id) => setEditArticle(articles.find((a) => a.id === id) ?? null)}
                  warehouses={warehouses} defaultWarehouseId={defaultWarehouseId} />
              </section>
            )}

            <PppCheckPanel request={pppRequest} />

            {isHarvest && (
              <section className={workFormSectionClass}>
                <h4>Saak</h4>
                {(openLots.length > 1 || (openLots.length > 0 && !!entry?.harvestLotId && !openLots.some((l) => l.id === entry.harvestLotId))) && (
                  <Field label="Saagipartii" htmlFor="we-lot">
                    <FilterSelect fill id="we-lot" value={lotId} onChange={setLotId} options={[
                      ...(!entry?.harvestLotId ? [{ value: '', label: '– vali partii –' }] : []),
                      ...(entry?.harvestLotId && !openLots.some((l) => l.id === entry.harvestLotId) ? [{ value: entry.harvestLotId, label: entry.harvestLotName ?? '' }] : []),
                      ...openLots.map((l) => ({ value: l.id, label: l.name }))
                    ]} />
                  </Field>
                )}
                {entry?.harvestLotName && !(openLots.length > 1 || (openLots.length > 0 && !!entry?.harvestLotId && !openLots.some((l) => l.id === entry.harvestLotId))) && (
                  <p className="text-sm">Partii: {entry.harvestLotName}</p>
                )}
                <CheckboxField checked={manual} disabled={imported} onCheckedChange={setManual} label="Sisesta tonnid käsitsi" />
                <HarvestEditor
                  value={harvest}
                  onChange={setHarvest}
                  areaHa={areaNum}
                  showTotals
                  showBunkers
                  tonnesText={manual ? undefined : (entry?.harvest?.tonnes ?? entry?.harvestTonnes ?? 0) > 0 ? `${formatQty(entry!.harvest?.tonnes ?? entry!.harvestTonnes ?? 0)} t` : 'kaalumata'}
                />
              </section>
            )}

            {activity === PRIA_ACTIVITY.MONITORING && (
              <section className={workFormSectionClass}>
                <h4>Seire leiud</h4>
                <ObservationsEditor rows={observations} onChange={setObservations} />
              </section>
            )}

            <Field label="Märkus" htmlFor="we-notes">
              <Textarea id="we-notes" rows={2} placeholder="nt mullaniiskus, katkestused, tähelepanekud" value={notes} onChange={(e) => setNotes(e.target.value)} />
            </Field>

            <div className="flex flex-wrap items-stretch gap-2.5">
              <div className={cn('flex flex-1 items-start gap-2.5 rounded-md border border-border px-3 py-2.5', finish && 'border-primary-strong bg-primary-strong/8')}>
                <CheckboxField checked={finish} onCheckedChange={setFinish} label={<strong>Töö on sellega lõpetatud</strong>}
                  hint="Kui rohkem kandeid ei tule; 100% korral lõpetatakse ise" />
              </div>
              {activity && (
                <div className="flex flex-1 items-start gap-2.5 rounded-md border border-border px-3 py-2.5">
                  <CheckboxField checked={priaExcluded} onCheckedChange={setPriaExcluded} label={<strong>Ära saada PRIA-sse</strong>}
                    hint="Kannet ei saadeta; varem saadetud kanne kustutatakse PRIA-st" />
                </div>
              )}
            </div>
            <AttachmentsPanel controller={attachments} title="Pildid ja failid" />
            {error && <Alert tone="error">{error}</Alert>}
          </DialogBody>

          <DialogFooter>
            <Button type="button" variant="ghost" disabled={busy} onClick={() => void requestClose()}>Loobu</Button>
            <Button type="submit" variant="primary" disabled={busy}>
              {finish ? 'Salvesta ja lõpeta töö' : 'Salvesta kanne'}
            </Button>
          </DialogFooter>
        </DialogForm>
      </DialogContent>
    </Dialog>
    {editArticle && (
      <ArticleFormDialog initial={editArticle} canManageFinance={canManageFinance} onClose={() => setEditArticle(null)}
        onSaved={() => { setEditArticle(null); onArticlesChanged(); }} />
    )}
    </>
  );
};
