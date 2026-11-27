// src/components/FieldWorkPlanForm.tsx — töö plaan: vaatamine (kompaktne, ainult lugemiseks) ja muutmine (vorm).
// Ühine koht plaani valideerimisele ja salvestamisele (api.addFieldWork / api.updateFieldWork);
// kasutab põllutööde tahvli valitud töö aken.
import React, { useEffect, useState } from 'react';
import { formatQty } from '../services/units';
import { api } from '../services/api';
import { formatDate, formatDateRange } from '../services/dateFormat';
import { PRIA_ACTIVITY, FERTILIZING_METHODS, PRIA_ACTIVITIES } from '../services/pria';
import type { FieldWork, FieldWorkPlanLine, Article, WorkType } from '../types/fieldWork';
import type { SeedCheck } from '../services/seedCropCheck';
import { PriaLinesEditor, HarvestEditor, planLineToRow, rowToPlanLine, recomputeTotals, recomputeHarvestTotal, type PriaRow, type HarvestRow } from './PriaLinesEditor';
import { Alert, Button, DialogForm, DialogBody, DialogFooter, Table, TableBody, TableCell, TableHead, TableHeader, TableRow, DateInput, FilterSelect, FilterClear, Field, NumberInput, Textarea, emptyBoxClass, subheadingClass, cn, dialogStackBodyClass, workFormGridClass, workFormSectionClass } from './ui';

export interface FieldWorkPlanFormProps {
  fieldSeasonId: number;
  fieldAreaHa: number;
  work: FieldWork | null; // null = uus töö (ainult muutmisrežiimis)
  workTypes: WorkType[];
  articles: Article[];
  workers: { id: string; name: string }[];
  mode: 'view' | 'edit';
  onBusyChange?: (busy: boolean) => void; // salvestamise ajal: kutsuja keelab akna sulgemise
  layout?: 'dialog' | 'inline'; // dialog: DialogBody + DialogFooter (kutsuja paneb DialogContenti ja DialogHeaderi); inline: paneeli sees
  onSaved: () => void;
  onCancel?: () => void;
  seedCheck?: SeedCheck; // seemne ja põllu kultuuri võrdlus
}


const parseNum = (s: string): number | null => {
  const n = Number(s.replace(/\s/g, '').replace(',', '.'));
  return s.trim() === '' || !Number.isFinite(n) ? null : n;
};
const fmt = (n: number | null | undefined) => (n == null ? '' : n.toLocaleString('et-EE', { maximumFractionDigits: 2, useGrouping: false }));
const fmtNum = (n: number | null | undefined) => (n == null ? '–' : n.toLocaleString('et-EE', { maximumFractionDigits: 3, useGrouping: false }));
const PLAN_ROW = 'flex min-w-0 flex-col gap-0.5';
const PLAN_DT = 'text-2xs font-semibold uppercase leading-natural tracking-wider text-muted-foreground';
const PLAN_DD = 'm-0 text-foreground';
const fmtQ = (n: number | null | undefined) => (n == null ? '–' : formatQty(n));

export const FieldWorkPlanForm: React.FC<FieldWorkPlanFormProps> = (props) =>
  props.mode === 'view' && props.work ? <FieldWorkPlanView {...props} work={props.work} /> : <FieldWorkPlanEditor {...props} />;

// --- Vaatamine ---

const FieldWorkPlanView: React.FC<FieldWorkPlanFormProps & { work: FieldWork }> = ({ work, fieldAreaHa, workers }) => {
  const activity = work.priaCode ?? '';
  const isSeed = activity === PRIA_ACTIVITY.SOWING;
  const isFert = activity === PRIA_ACTIVITY.FERTILIZING || activity === PRIA_ACTIVITY.LIMING;
  const isTkv = activity === PRIA_ACTIVITY.PLANT_PROTECTION;
  const articleLines = work.lines.filter((l) => l.kind === 'MATERIAL');
  const harvestLine = work.lines.find((l) => l.kind === 'HARVEST');
  const method = activity === PRIA_ACTIVITY.FERTILIZING ? work.method : null;
  const workerName = isTkv && work.plannedWorkerId
    ? work.plannedWorkerName ?? workers.find((w) => w.id === work.plannedWorkerId)?.name ?? work.plannedWorkerId
    : null;
  const hasDate = !!(work.plannedDateFrom || work.plannedDateTo || work.plannedText?.trim());

  const isEmpty = !hasDate && work.plannedAreaHa == null && !method && !workerName
    && articleLines.length === 0 && !harvestLine && !work.notes;
  if (isEmpty) return <div className="flex flex-col gap-2.5"><div className={emptyBoxClass}>Plaan puudub</div></div>;

  const planned = work.plannedDateFrom
    ? (work.plannedDateTo && work.plannedDateTo !== work.plannedDateFrom ? formatDateRange(work.plannedDateFrom, work.plannedDateTo) : formatDate(work.plannedDateFrom))
    // Kuupäeva puudumisel plaani ligikaudne aeg (nt "Aprill 2027"), nagu tahvli kaardil
    : work.plannedDateTo ? `– ${formatDate(work.plannedDateTo)}` : work.plannedText?.trim() || '–';
  const dash = (s: string | null | undefined) => (s && s.trim() ? s : '–');

  const columns: { label: string; num?: boolean; value: (l: FieldWorkPlanLine) => string }[] = [
    { label: 'Register/materjal', value: (l) => dash(l.priaRegister) },
    { label: isSeed ? 'Sort' : 'Toode', value: (l) => dash(l.label) },
    { label: isSeed || isTkv ? 'Liik' : 'Väetise liik', value: (l) => dash(l.priaKind) },
    ...(isSeed ? [{ label: 'Kategooria', value: (l: FieldWorkPlanLine) => dash(l.priaSpec) }] : []),
    ...(isTkv ? [{ label: 'Toimeaine', value: (l: FieldWorkPlanLine) => dash(l.activeIngredient) }] : []),
    { label: 'Kogus/ha', num: true, value: (l) => (l.ratePerHa == null ? '–' : `${fmtQ(l.ratePerHa)} ${l.unit}`) },
    // Kokku = norm × planeeritud pindala
    { label: 'Kokku', num: true, value: (l) => (l.ratePerHa == null ? '–' : `${fmtQ(l.ratePerHa * (work.plannedAreaHa ?? fieldAreaHa))} ${l.unit}`) },
    ...(isFert ? [
      { label: 'N kg/ha', num: true, value: (l: FieldWorkPlanLine) => fmtQ(l.nKgHa) },
      { label: 'P kg/ha', num: true, value: (l: FieldWorkPlanLine) => fmtQ(l.pKgHa) },
      { label: 'K kg/ha', num: true, value: (l: FieldWorkPlanLine) => fmtQ(l.kKgHa) }
    ] : [])
  ];

  return (
    <div className="flex flex-col gap-2.5">
      <dl className="m-0 flex flex-wrap gap-x-8 gap-y-1.5 text-sm leading-natural">
        <div className={PLAN_ROW}><dt className={PLAN_DT}>Tegevus</dt><dd className={PLAN_DD} title={work.priaName}>{work.workTypeName}</dd></div>
        <div className={PLAN_ROW}><dt className={PLAN_DT}>Planeeritud</dt><dd className={PLAN_DD}>{planned}</dd></div>
        <div className={PLAN_ROW}><dt className={PLAN_DT}>Pindala</dt><dd className="m-0 tabular-nums text-foreground">{fmtNum(work.plannedAreaHa ?? fieldAreaHa)} ha</dd></div>
        {method && <div className={PLAN_ROW}><dt className={PLAN_DT}>Väetamisviis</dt><dd className={PLAN_DD}>{method}</dd></div>}
        {workerName && <div className={PLAN_ROW}><dt className={PLAN_DT}>Teostaja</dt><dd className={PLAN_DD}>{workerName}</dd></div>}
      </dl>
      {articleLines.length > 0 && (
        <div className="flex flex-col gap-1">
          <div className={subheadingClass}>Planeeritud materjalid</div>
          {/* shrink-0: akna flex-veerus ei tohi tabel kokku suruda (muidu jääb nähtavaks ainult päis); tekst murdub, et kõrvalekerimist ei oleks */}
          <Table dense containerClassName="shrink-0">
            <TableHeader>
              <TableRow>{columns.map((c) => <TableHead key={c.label} numeric={c.num}>{c.label}</TableHead>)}</TableRow>
            </TableHeader>
            <TableBody>
              {articleLines.map((l, i) => (
                <TableRow key={l.id ?? i}>{columns.map((c) => <TableCell key={c.label} numeric={c.num} wrap={!c.num}>{c.value(l)}</TableCell>)}</TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      {harvestLine && (
        <div className="flex flex-col gap-1">
          <div className={subheadingClass}>Planeeritud saak</div>
          <Table dense containerClassName="shrink-0">
            <TableHeader>
              <TableRow><TableHead>Kultuuri tüüp</TableHead><TableHead>Saagi tüüp</TableHead><TableHead numeric>Saak t/ha</TableHead></TableRow>
            </TableHeader>
            <TableBody>
              <TableRow><TableCell>{dash(harvestLine.priaSpec)}</TableCell><TableCell>{dash(harvestLine.priaKind)}</TableCell><TableCell numeric>{fmtQ(harvestLine.ratePerHa)}</TableCell></TableRow>
            </TableBody>
          </Table>
        </div>
      )}
      {work.notes && (
        <div className="flex flex-col gap-1">
          <div className={subheadingClass}>Märkused</div>
          <div className="whitespace-pre-line text-sm leading-natural text-foreground">{work.notes}</div>
        </div>
      )}
    </div>
  );
};

// --- Muutmine ---

const FieldWorkPlanEditor: React.FC<FieldWorkPlanFormProps> = ({ fieldSeasonId, fieldAreaHa, work, workTypes, articles, workers, layout = 'inline', onBusyChange, onSaved, onCancel, seedCheck }) => {
  // PRIA tegevused tööloogika järjekorras; muudetava töö tüüp jääb valikusse ka siis, kui see pole enam aktiivne
  const ordered = workTypes.filter((w) => (w.isActive && w.priaCode) || w.id === work?.workTypeId)
    .sort((a, b) => PRIA_ACTIVITIES.findIndex((p) => p.name === a.priaCode) - PRIA_ACTIVITIES.findIndex((p) => p.name === b.priaCode));
  const [workTypeId, setWorkTypeId] = useState(work?.workTypeId ?? '');
  const workType = workTypes.find((w) => w.id === workTypeId);
  const activity = workType?.priaCode ?? work?.priaCode ?? '';
  const [dateFrom, setDateFrom] = useState(work?.plannedDateFrom ?? '');
  const [dateTo, setDateTo] = useState(work?.plannedDateTo ?? '');
  const [plannedText] = useState(work?.plannedText ?? '');
  const [areaHa, setAreaHa] = useState<number | null>(parseNum(fmt(work?.plannedAreaHa ?? fieldAreaHa)));
  const [method, setMethod] = useState(work?.method ?? '');
  const [workerId, setWorkerId] = useState(work?.plannedWorkerId ?? '');
  const [notes, setNotes] = useState(work?.notes ?? '');
  const area = areaHa ?? fieldAreaHa;
  const [rows, setRows] = useState<PriaRow[]>(() => work?.lines.filter((l) => l.kind === 'MATERIAL').map((l) => planLineToRow(l, area)) ?? []);
  const harvestLine = work?.lines.find((l) => l.kind === 'HARVEST');
  const [harvest, setHarvest] = useState<HarvestRow>(() => recomputeHarvestTotal({ ratePerHa: fmt(harvestLine?.ratePerHa), total: '', priaKind: harvestLine?.priaKind ?? '', priaSpec: harvestLine?.priaSpec ?? '' }, area));
  // Pindala muutmisel arvutatakse materjalide ja saagi kogus kokku normist uuesti
  const changeArea = (v: number | null) => {
    setAreaHa(v);
    const a = v ?? fieldAreaHa;
    setRows((rs) => recomputeTotals(rs, a));
    setHarvest((h) => recomputeHarvestTotal(h, a));
  };
  const [busy, setBusy] = useState(false);
  useEffect(() => { onBusyChange?.(busy); }, [busy, onBusyChange]);
  // Akna sulgumisel (lahtiühendamine) vabasta kutsuja sulgemislukk
  useEffect(() => () => onBusyChange?.(false), [onBusyChange]);
  const [error, setError] = useState<string | null>(null);

  const usesMaterials = workType?.usesMaterials ?? work?.usesMaterials ?? false;
  const isHarvest = activity === PRIA_ACTIVITY.HARVEST;
  // Plaanitud teostaja, keda pole töötajate loendis (nt PRIA impordist), jääb valikusse
  const workerOptions = work?.plannedWorkerId && !workers.some((w) => w.id === work.plannedWorkerId)
    ? [...workers, { id: work.plannedWorkerId, name: work.plannedWorkerName ?? work.plannedWorkerId }]
    : workers;

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!workTypeId) return setError('Vali tegevus');
    if (dateTo && dateFrom && dateTo < dateFrom) return setError('Lõpp ei saa olla enne algust');
    const lines: FieldWorkPlanLine[] = [
      ...(usesMaterials ? rows.map(rowToPlanLine).filter((l): l is FieldWorkPlanLine => l !== null) : []),
      ...(isHarvest && (harvest.ratePerHa || harvest.priaKind || harvest.priaSpec)
        ? [{ kind: 'HARVEST' as const, articleId: null, label: 'Saak', unit: 't', ratePerHa: parseNum(harvest.ratePerHa), priaRegister: null, priaKind: harvest.priaKind || null, priaSpec: harvest.priaSpec || null, activeIngredient: null, nKgHa: null, pKgHa: null, kKgHa: null }]
        : [])
    ];
    const plan = {
      plannedText: plannedText.trim() || null, plannedDateFrom: dateFrom || null, plannedDateTo: dateTo || null,
      plannedAreaHa: areaHa, method: method || null, plannedWorkerId: workerId || null, notes: notes.trim() || null, lines
    };
    setBusy(true);
    try {
      if (work) await api.updateFieldWork(work.id, plan);
      else await api.addFieldWork({ fieldSeasonId, workTypeId, ...plan });
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Salvestamine ebaõnnestus');
    } finally {
      setBusy(false);
    }
  };

  const dialog = layout === 'dialog';
  const Form = dialog ? DialogForm : 'form';
  const Body = dialog ? DialogBody : 'div';
  const Footer = dialog ? DialogFooter : 'div';
  return (
    <Form onSubmit={save}>
      <Body className={dialogStackBodyClass}>
        <div className={cn(workFormGridClass, 'grid-flow-col auto-cols-fr max-[681px]:grid-cols-2 max-[681px]:grid-flow-row')}>
          <Field label="Tegevus *" htmlFor="wp-type">
            <FilterSelect fill id="wp-type" value={workTypeId} disabled={!!work} onChange={setWorkTypeId} options={[
              { value: '', label: '– vali –' },
              ...ordered.map((w) => ({ value: w.id, label: w.shortName?.trim() ? `${w.shortName.trim()} (${w.name})` : w.name }))
            ]} />
          </Field>
          {activity === PRIA_ACTIVITY.FERTILIZING && (
            <Field label="Väetamisviis" htmlFor="wp-method">
              <FilterClear fill active={!!method} onClear={() => setMethod('')}>
                <FilterSelect fill id="wp-method" value={method} onChange={setMethod} options={[
                  { value: '', label: '– vali –' },
                  ...FERTILIZING_METHODS.map((m) => ({ value: m, label: m })),
                  ...(method && !(FERTILIZING_METHODS as readonly string[]).includes(method) ? [{ value: method, label: method }] : [])
                ]} />
              </FilterClear>
            </Field>
          )}
          {activity === PRIA_ACTIVITY.PLANT_PROTECTION && (
            <Field label="Teostaja" htmlFor="wp-worker">
              <FilterClear fill active={!!workerId} onClear={() => setWorkerId('')}>
                <FilterSelect fill id="wp-worker" value={workerId} onChange={setWorkerId}
                  options={[{ value: '', label: '– valimata –' }, ...workerOptions.map((w) => ({ value: w.id, label: w.name }))]} />
              </FilterClear>
            </Field>
          )}
          {/* Ligikaudset aega vormis ei küsita; olemasolev väärtus (nt mallist "Sügis 2025") jääb salvestamisel alles */}
          <Field label="Planeeritud algus" htmlFor="wp-from"><DateInput id="wp-from" value={dateFrom} onChange={setDateFrom} /></Field>
          <Field label="Planeeritud lõpp" htmlFor="wp-to"><DateInput id="wp-to" value={dateTo} onChange={setDateTo} /></Field>
          <Field label="Pindala, ha" htmlFor="wp-area">
            <NumberInput id="wp-area" value={areaHa} onChange={changeArea} />
          </Field>
        </div>
        {usesMaterials && (
          <section className={workFormSectionClass}>
            <h4>Planeeritud materjalid</h4>
            <PriaLinesEditor activity={activity} rows={rows} onChange={setRows} articles={articles} areaHa={area} showTotals seedCheck={seedCheck} />
          </section>
        )}
        {isHarvest && (
          <section className={workFormSectionClass}>
            <h4>Planeeritud saak</h4>
            <HarvestEditor value={harvest} onChange={setHarvest} areaHa={area} showTotals />
          </section>
        )}
        <Field label="Märkused" htmlFor="wp-notes">
          <Textarea id="wp-notes" rows={3} maxLength={1000} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </Field>
        {error && <Alert tone="error">{error}</Alert>}
      </Body>
      <Footer className={dialog ? undefined : 'mt-2.5 flex justify-end gap-2'}>
        <Button type="button" variant="ghost" onClick={onCancel}>Loobu</Button>
        <Button type="submit" variant="primary" disabled={busy}>Salvesta</Button>
      </Footer>
    </Form>
  );
};
