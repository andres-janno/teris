// src/components/FieldWorkPlanForm.tsx — töö plaan: vaatamine (kompaktne, ainult lugemiseks) ja muutmine (vorm).
// Ühine koht plaani valideerimisele ja salvestamisele (api.addFieldWork / api.updateFieldWork);
// kasutab põllutööde tahvli valitud töö aken.
import React, { useEffect, useMemo, useState } from 'react';
import { formatQty } from '../services/units';
import { api } from '../services/api';
import { formatDate, formatDateRange } from '../services/dateFormat';
import { PRIA_ACTIVITY, PRIA_ACTIVITIES } from '../services/pria';
import { usePriaClassifier, usePriaMethodLabel, priaOptions } from './pria/usePriaClassifier';
import type { FieldWork, FieldWorkPlanLine, Article, WorkType } from '../types/fieldWork';
import type { SeedCheck } from '../services/seedCropCheck';
import { PppCheckPanel } from './ppp/PppCheckPanel';
import type { PppCheckRequest } from '../types/ppp';
import { PriaLinesEditor, planLineToRow, rowToPlanLine, recomputeTotals, type PriaRow } from './PriaLinesEditor';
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
  const articleLines = work.lines.filter((l) => l.kind === 'MATERIAL');
  const method = activity === PRIA_ACTIVITY.FERTILIZING ? work.method : null;
  const methodLabel = usePriaMethodLabel();
  const workerName = work.plannedWorkerId
    ? work.plannedWorkerName ?? workers.find((w) => w.id === work.plannedWorkerId)?.name ?? work.plannedWorkerId
    : null;
  const hasDate = !!(work.plannedDateFrom || work.plannedDateTo || work.plannedText?.trim());

  const isEmpty = !hasDate && work.plannedAreaHa == null && !method && !workerName
    && articleLines.length === 0 && !work.notes;
  if (isEmpty) return <div className="flex flex-col gap-2.5"><div className={emptyBoxClass}>Plaan puudub</div></div>;

  const planned = work.plannedDateFrom
    ? (work.plannedDateTo && work.plannedDateTo !== work.plannedDateFrom ? formatDateRange(work.plannedDateFrom, work.plannedDateTo) : formatDate(work.plannedDateFrom))
    // Kuupäeva puudumisel plaani ligikaudne aeg (nt "Aprill 2027"), nagu tahvli kaardil
    : work.plannedDateTo ? `– ${formatDate(work.plannedDateTo)}` : work.plannedText?.trim() || '–';
  const dash = (s: string | null | undefined) => (s && s.trim() ? s : '–');

  const columns: { label: string; num?: boolean; value: (l: FieldWorkPlanLine) => string }[] = [
    { label: isSeed ? 'Sort' : 'Toode', value: (l) => dash(l.label) },
    { label: 'Kogus/ha', num: true, value: (l) => (l.ratePerHa == null ? '–' : `${fmtQ(l.ratePerHa)} ${l.unit}`) },
    // Kokku = norm × planeeritud pindala
    { label: 'Kokku', num: true, value: (l) => (l.ratePerHa == null ? '–' : `${fmtQ(l.ratePerHa * (work.plannedAreaHa ?? fieldAreaHa))} ${l.unit}`) },
  ];

  return (
    <div className="flex flex-col gap-2.5">
      <dl className="m-0 flex flex-wrap gap-x-8 gap-y-1.5 text-sm leading-natural">
        {/* Tegevus on akna päises; esimesena töötaja */}
        <div className={PLAN_ROW}><dt className={PLAN_DT}>Töötaja</dt><dd className={cn(PLAN_DD, !workerName && 'text-muted-foreground')}>{workerName || 'määramata'}</dd></div>
        <div className={PLAN_ROW}><dt className={PLAN_DT}>Planeeritud</dt><dd className={PLAN_DD}>{planned}</dd></div>
        <div className={PLAN_ROW}><dt className={PLAN_DT}>Pindala</dt><dd className="m-0 tabular-nums text-foreground">{fmtNum(work.plannedAreaHa ?? fieldAreaHa)} ha</dd></div>
        {method && <div className={PLAN_ROW}><dt className={PLAN_DT}>Väetamisviis</dt><dd className={PLAN_DD}>{methodLabel(method)}</dd></div>}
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
  const fertilizingMethods = usePriaClassifier(activity === PRIA_ACTIVITY.FERTILIZING ? 'VAETAMISVIIS' : '');
  const [workerId, setWorkerId] = useState(work?.plannedWorkerId ?? '');
  const [notes, setNotes] = useState(work?.notes ?? '');
  const area = areaHa ?? fieldAreaHa;
  const [rows, setRows] = useState<PriaRow[]>(() => work?.lines.filter((l) => l.kind === 'MATERIAL').map((l) => planLineToRow(l, area)) ?? []);
  // Pindala muutmisel arvutatakse materjalide kogus kokku normist uuesti
  const changeArea = (v: number | null) => {
    setAreaHa(v);
    const a = v ?? fieldAreaHa;
    setRows((rs) => recomputeTotals(rs, a));
  };
  const [busy, setBusy] = useState(false);
  useEffect(() => { onBusyChange?.(busy); }, [busy, onBusyChange]);
  // Akna sulgumisel (lahtiühendamine) vabasta kutsuja sulgemislukk
  useEffect(() => () => onBusyChange?.(false), [onBusyChange]);
  const [error, setError] = useState<string | null>(null);

  const usesMaterials = workType?.usesMaterials ?? work?.usesMaterials ?? false;
  // taimekaitse kontrolli päring: ainult taimekaitseplaan koos registriga seotud materjaliga; kuupäevata plaani puhul kontrollib server ainult kultuuri ja normi
  const pppRequest = useMemo<PppCheckRequest | null>(() => {
    if (activity !== PRIA_ACTIVITY.PLANT_PROTECTION || !usesMaterials) return null;
    const registered = new Set(articles.filter((a) => a.priaPlantProtectionId).map((a) => a.id));
    const lines = rows.filter((r) => r.articleId && registered.has(r.articleId)).map((r) => ({ articleId: r.articleId, ratePerHa: parseNum(r.ratePerHa), quantity: parseNum(r.total), unit: r.unit }));
    if (!lines.length) return null;
    return { mode: 'plan', fieldSeasonId, fieldWorkId: work?.id ?? null, entryId: null, date: dateFrom || null, dateTo: dateTo || null,
      startTime: null, endTime: null, areaHa: area, lines };
  }, [activity, usesMaterials, rows, articles, fieldSeasonId, work?.id, dateFrom, dateTo, area]);
  // Plaanitud töötaja, keda pole töötajate loendis (nt PRIA impordist), jääb valikusse
  const workerOptions = work?.plannedWorkerId && !workers.some((w) => w.id === work.plannedWorkerId)
    ? [...workers, { id: work.plannedWorkerId, name: work.plannedWorkerName ?? work.plannedWorkerId }]
    : workers;

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!workTypeId) return setError('Vali tegevus');
    if (dateTo && dateFrom && dateTo < dateFrom) return setError('Lõpp ei saa olla enne algust');
    const lines: FieldWorkPlanLine[] = [
      ...(usesMaterials ? rows.map(rowToPlanLine).filter((l): l is FieldWorkPlanLine => l !== null) : [])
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
          {/* Olemasoleva töö tegevust muuta ei saa; see on akna päises */}
          {!work && (
            <Field label="Tegevus *" htmlFor="wp-type">
              <FilterSelect fill id="wp-type" value={workTypeId} onChange={setWorkTypeId} options={[
                { value: '', label: '– vali –' },
                ...ordered.map((w) => ({ value: w.id, label: w.shortName?.trim() ? `${w.shortName.trim()} (${w.name})` : w.name }))
              ]} />
            </Field>
          )}
          <Field label="Töötaja" htmlFor="wp-worker">
            <FilterClear fill active={!!workerId} onClear={() => setWorkerId('')}>
              <FilterSelect fill id="wp-worker" value={workerId} onChange={setWorkerId}
                options={[{ value: '', label: '– valimata –' }, ...workerOptions.map((w) => ({ value: w.id, label: w.name }))]} />
            </FilterClear>
          </Field>
          {/* Ligikaudset aega vormis ei küsita; olemasolev väärtus (nt mallist "Sügis 2025") jääb salvestamisel alles */}
          <Field label="Planeeritud algus" htmlFor="wp-from"><DateInput id="wp-from" value={dateFrom} onChange={setDateFrom} /></Field>
          <Field label="Planeeritud lõpp" htmlFor="wp-to"><DateInput id="wp-to" value={dateTo} onChange={setDateTo} /></Field>
          <Field label="Pindala, ha" htmlFor="wp-area">
            <NumberInput id="wp-area" value={areaHa} onChange={changeArea} />
          </Field>
        </div>
        {/* Tegevuse lisaväljad teisel real */}
        {activity === PRIA_ACTIVITY.FERTILIZING && (
          <div className="grid grid-flow-col auto-cols-[210px] items-start gap-2.5 max-[681px]:grid-flow-row max-[681px]:grid-cols-2">
            <Field label="Väetamisviis" htmlFor="wp-method">
              <FilterClear fill active={!!method} onClear={() => setMethod('')}>
                <FilterSelect fill id="wp-method" value={method} onChange={setMethod} options={priaOptions(fertilizingMethods, method)} />
              </FilterClear>
            </Field>
          </div>
        )}
        {usesMaterials && (
          <section className={workFormSectionClass}>
            <h4>Planeeritud materjalid</h4>
            <PriaLinesEditor activity={activity} rows={rows} onChange={setRows} articles={articles} areaHa={area} showTotals mode="plan" seedCheck={seedCheck} />
          </section>
        )}
        <PppCheckPanel request={pppRequest} compact />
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
