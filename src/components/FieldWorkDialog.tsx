// src/components/FieldWorkDialog.tsx — põllu töö aken (plaan, kanded, lõpetamine). Iseseisev: laeb töö ja selle põllu tööd ise,
// seega avaneb igalt poolt (tahvel, PRIA vaheleht, sõidu aken) ilma vaadet vahetamata. Muudatusest teatab onChanged.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Plus, Check, Pencil, Trash2, RotateCcw, Euro, Info } from 'lucide-react';
import { api } from '../services/api';
import { startLoad } from '../services/backgroundLoad';
import { seasonRegistryCrop } from '../services/cropMatch';
import { formatDate } from '../services/dateFormat';
import { formatQty } from '../services/units';
import { isCropUndetermined, type FarmingSeason } from '../types/season';
import type { MasterField, FieldYearlyRecord } from '../types/fieldRegister';
import type { Crop } from '../types/crop';
import type { RelatedParty } from '../types/party';
import { WORK_PHASE_META, FINANCE_STATUS_BADGE, type FieldWork, type Article, type WorkEntry, type WorkType } from '../types/fieldWork';
import { FINANCE_STATUS_LABEL } from '../types/fieldWork';
import { FieldWorkEntryDialog } from './FieldWorkEntryDialog';
import { FieldWorkPlanForm } from './FieldWorkPlanForm';
import { FinanceModal } from './FinanceModal';
import { confirmDialog, alertDialog } from './ConfirmDialog';
import { AttachmentCount } from './attachments/AttachmentCount';
import { PRIA_ACTIVITY } from '../services/pria';
import { PRIA_STATUS_META } from './pria/priaStatus';
import type { PriaEntryStatus } from '../types/pria';
import { Alert, Badge, Button, Card, Dialog, DialogContent, DialogHeader, DialogBody, ProgressBar, cn, emptyBoxClass, subheadingClass, type BadgeTone, type BadgeVariant } from './ui';
import { phaseLabelClass, cornerActionClass } from './ui/variants';

interface Option { id: string; name: string }

export const STATUS_LABEL = { PLANNED: 'Planeeritud', IN_PROGRESS: 'Töös', DONE: 'Lõpetatud' } as const;
const WORK_STATUS_TONE: Record<FieldWork['status'], { tone: BadgeTone; variant: BadgeVariant }> = {
  PLANNED: { tone: 'neutral', variant: 'soft' },
  IN_PROGRESS: { tone: 'success', variant: 'soft' },
  DONE: { tone: 'success', variant: 'solid' }
};

// Planeerimata: kandeid pole ja plaan on tühi (aega, materjale, töötajat ega märkusi pole)
export const isUnplanned = (w: FieldWork) =>
  w.status === 'PLANNED' && w.entries.length === 0 && !w.plannedDateFrom && !w.plannedDateTo && !w.plannedText &&
  w.lines.length === 0 && !w.plannedWorkerId && !w.notes;

const errorText = (err: unknown) => (err instanceof Error ? err.message : 'Toiming ebaõnnestus');
export const fmtHa = (n: number) => n.toLocaleString('et-EE', { maximumFractionDigits: 2 });
const fmtNum = (n: number | null | undefined, unit: string) =>
  n == null ? null : `${n.toLocaleString('et-EE', { maximumFractionDigits: 2 })} ${unit}`;
const fmtQtyUnit = (n: number | null | undefined, unit: string) => (n == null ? null : `${formatQty(n)} ${unit}`);

const MUTED = 'text-xs text-subtle leading-natural';
/** Kustutusnupu hõljumine (sama toon tahvli „Eemalda kõik tööd“ nupuga). */
export const DELETE_HOVER = 'enabled:hover:bg-destructive/12 enabled:hover:text-danger-text';
/** Töö paneeli kanderida (kompaktne): esimesel real aeg, töötaja/tehnika, pindala, märgid ja tegevused; all lühike kokkuvõte. */
const EntryRow: React.FC<{ when: React.ReactNode; info: React.ReactNode; area: React.ReactNode; corner: React.ReactNode; children?: React.ReactNode }> = ({ when, info, area, corner, children }) => (
  <div className="rounded-md border border-border bg-muted px-2.5 py-1.5">
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      {when}
      <div className="min-w-0 flex-1 truncate text-xs leading-natural text-foreground">{info}</div>
      {area}
      <div className="flex flex-wrap items-center justify-end gap-1.5">{corner}</div>
    </div>
    {children}
  </div>
);
const ENTRY_WHEN = 'flex items-baseline gap-1.5 whitespace-nowrap';

/** Töö põllu kontekst tahvli aasta (year) vaates: hooaeg Y või järgmise hooaja (Y+1) sügistöö. */
export type WorkFieldContext = {
  field: MasterField; rec: FieldYearlyRecord | null; nextRec: FieldYearlyRecord | null; isNext: boolean;
  label: string; entryLabel: string; areaHa: number; seedCheck: { seasonCrop: Crop | null; crops: Crop[] };
};
export function workFieldContext(work: FieldWork, masterFields: MasterField[], crops: Crop[], year: number): WorkFieldContext | null {
  const field = masterFields.find((f) => f.history.some((h) => h.fieldSeasonId === work.fieldSeasonId));
  if (!field) return null;
  const rec = field.history.find((h) => h.year === year) ?? null;
  const nextRec = field.history.find((h) => h.year === year + 1) ?? null;
  const isNext = work.isNextSeasonWinterSowing || (!!nextRec && nextRec.fieldSeasonId === work.fieldSeasonId);
  const own = isNext ? nextRec : rec;
  const areaHa = own?.areaHa ?? rec?.areaHa ?? 0;
  const head = `Nr ${field.num ?? '–'} ${field.name}`;
  const nextLabel = `${head} · ${nextRec?.crop ?? 'Talivili'} (Sügiskülv ${year}, saak ${year + 1})`;
  const curLabel = `${head} · ${isCropUndetermined(rec?.crop) ? 'kultuur valimata' : rec?.crop} · ${fmtHa(rec?.areaHa ?? 0)} ha · hooaeg ${year}`;
  return {
    field, rec, nextRec, isNext, areaHa,
    label: isNext ? `${nextLabel} · ${fmtHa(areaHa)} ha` : curLabel,
    entryLabel: isNext ? nextLabel : curLabel,
    seedCheck: { seasonCrop: seasonRegistryCrop(own, crops), crops }
  };
}

export interface FieldWorkDialogProps {
  workId: string;
  year: number; // tahvli aasta, mille vaates tööd näidatakse (järgmise hooaja sügistöö = year + 1 hooaeg)
  fieldId?: number | string | null; // teadaolev põld: laeb ainult selle põllu tööd
  seasons: FarmingSeason[];
  masterFields: MasterField[];
  crops: Crop[];
  parties: RelatedParty[];
  vehicles: Option[];
  implementsList: Option[];
  canManageFinance?: boolean;
  telemetryEnabled?: boolean;
  onClose: () => void;
  onChanged?: () => void; // töö või kanne muutus (avaja värskendab oma vaadet)
}

export const FieldWorkDialog: React.FC<FieldWorkDialogProps> = ({
  workId, year, fieldId = null, seasons, masterFields, crops, parties, vehicles, implementsList,
  canManageFinance = false, telemetryEnabled = true, onClose, onChanged
}) => {
  const [works, setWorks] = useState<FieldWork[] | null>(null); // töö põllu tööd (hooaeg Y ja Y+1 sügistööd)
  const [workTypes, setWorkTypes] = useState<WorkType[]>([]);
  const [articles, setArticles] = useState<Article[]>([]);
  const [editingPlan, setEditingPlan] = useState(false);
  const [planBusy, setPlanBusy] = useState(false); // plaani salvestamine käib: Esc ei sulge
  const [entryDialog, setEntryDialog] = useState<{ entry: WorkEntry | null } | null>(null);
  const [financeEntryId, setFinanceEntryId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const fieldIdRef = useRef<number | string | null>(fieldId);
  const firstLoad = useRef(true);
  // Avaja annab need tavaliselt igal renderdusel uuesti: laadimine ei tohi nende pärast korduda
  const latest = useRef({ onClose, masterFields, locked: false });

  const locked = seasons.find((s) => s.year === year)?.isLocked ?? false;
  latest.current = { onClose, masterFields, locked };
  const work = works?.find((w) => w.id === workId) ?? null;
  const ctx = work ? workFieldContext(work, masterFields, crops, year) : null;

  const load = useCallback(async () => {
    const { onClose: close, masterFields: fields, locked: isLocked } = latest.current;
    const list = await api.getFieldWorks(year, fieldIdRef.current ?? undefined);
    const w = list.find((x) => x.id === workId);
    if (!w) {
      if (firstLoad.current) { void alertDialog('Tööd ei leitud (võib-olla kustutatud).'); close(); }
      return;
    }
    // Põld teadmata (nt sõidu aknast): ainult selle põllu tööd, edaspidi laetakse ainult need
    const fieldOf = (fsId: number) => fields.find((f) => f.history.some((h) => h.fieldSeasonId === fsId))?.id ?? null;
    const serverFiltered = fieldIdRef.current != null; // päring tehti juba põllu kaupa
    const fid = fieldIdRef.current ?? fieldOf(w.fieldSeasonId);
    const own = serverFiltered ? list : fid != null ? list.filter((x) => fieldOf(x.fieldSeasonId) === fid) : [w];
    fieldIdRef.current = fid;
    if (firstLoad.current) {
      firstLoad.current = false;
      // Planeerimata töö algab kohe plaani muutmisega (lukus hooajal ei saa muuta)
      setEditingPlan(isUnplanned(w) && !isLocked);
    }
    setWorks(own);
  }, [year, workId]);

  useEffect(() => {
    load().catch((err) => { void alertDialog(errorText(err)); latest.current.onClose(); });
  }, [load]);

  useEffect(() => {
    Promise.all([api.getWorkTypes(), api.getArticles()])
      .then(([t, a]) => { setWorkTypes(t); setArticles(a); })
      .catch((err) => alertDialog(errorText(err)));
  }, []);

  // Kannete PRIA olek kaartidele (PRIA tegevuseta töö kanded jäävad märgita; vea korral märke pole ja allservas on teade)
  const [priaStatus, setPriaStatus] = useState<Record<string, PriaEntryStatus>>({});
  useEffect(() => {
    const ids = (works ?? []).find((x) => x.id === workId)?.entries.map((e) => e.id) ?? [];
    return startLoad('kannete PRIA olek', () => api.priaEntryStatuses(ids), setPriaStatus, () => setPriaStatus({}));
  }, [works, workId]);

  const changed = async () => {
    try { await load(); } catch (err) { void alertDialog(errorText(err)); }
    onChanged?.();
  };
  const run = async (fn: () => Promise<unknown>, after: () => Promise<void> | void = changed) => {
    setBusy(true);
    try {
      await fn();
      await after();
    } catch (err) {
      void alertDialog(errorText(err));
    } finally {
      setBusy(false);
    }
  };
  const closeAfterChange = () => { onChanged?.(); onClose(); };

  if (!work || !ctx) return null;

  const workers = parties.filter((p) => p.roles.includes('DRIVER')).map((p) => ({ id: p.id, name: p.name }));
  // Lõpetatud tööd ei saa muuta enne uuesti avamist
  const workLocked = locked || work.status === 'DONE';
  const doneHa = work.entries.reduce((s, e) => s + (e.areaHa ?? 0), 0);
  const fieldWorks = works ?? [];
  const fieldHasEntries = fieldWorks.some((w) => w.entries.length > 0);

  // Uue kande võib lisada ka 100% tehtud tööle; kande aken hoiatab üle põllu pindala
  const openNewEntry = () => setEntryDialog({ entry: null });
  const deleteEntry = async (e: WorkEntry) => {
    if (!await confirmDialog(`Kas soovid kindlasti kustutada kande ${formatDate(e.date)}?`)) return;
    void run(() => api.deleteWorkEntry(e.id));
  };
  const removeWork = async () => {
    if (!await confirmDialog(`Kas soovid kindlasti eemaldada töö "${work.workTypeName}" sellelt põllult?`)) return;
    void run(() => api.deleteFieldWork(work.id), closeAfterChange);
  };
  const clearFieldWorks = async () => {
    if (fieldHasEntries) {
      void alertDialog(`Põllu "${ctx.field.name}" töödel on juba kandeid. Kandeid omavaid töid ei saa eemaldada.`);
      return;
    }
    if (!await confirmDialog(`Kas soovid kindlasti eemaldada põllult "${ctx.field.name}" kõik tööd (${fieldWorks.length} tk)?`)) return;
    if (!ctx.rec?.fieldSeasonId) return;
    void run(() => api.clearFieldWorks(ctx.rec!.fieldSeasonId!, ctx.nextRec?.fieldSeasonId ?? null), closeAfterChange);
  };

  return (
    <>
      <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
        <DialogContent size="lg" dismissible={!busy}>
          <DialogHeader title={<span title={work.priaName}>{work.workTypeName}</span>} description={ctx.label}>
            {/* Faasi märk paremal, sulgemisnupu ees */}
            <span className={phaseLabelClass} data-tone={WORK_PHASE_META[work.phase].tone}>{WORK_PHASE_META[work.phase].label.toUpperCase()}</span>
          </DialogHeader>

          <DialogBody className="flex flex-1 flex-col gap-3 overflow-y-auto px-6 py-4">
            <div className="flex items-center gap-2.5">
              {isUnplanned(work) ? (
                <Badge tone="warning" size="md">Planeerimata</Badge>
              ) : (
                <Badge tone={WORK_STATUS_TONE[work.status].tone} variant={WORK_STATUS_TONE[work.status].variant} size="md">{STATUS_LABEL[work.status]}</Badge>
              )}
              <span className={MUTED}>
                {work.status === 'PLANNED' && (isUnplanned(work) ? 'Lisa plaan: aeg, materjalid või töötaja.' : 'Esimene kanne muudab töö olekuks „Töös“.')}
                {work.status === 'IN_PROGRESS' && 'Töö on pooleli, kuni see märgitakse lõpetatuks.'}
                {work.status === 'DONE' && `Lõpetatud${work.finishedAt ? ` ${formatDate(work.finishedAt)}` : ''}${locked ? '' : ' · muutmiseks ava töö uuesti'}`}
              </span>
            </div>

            {work.isNextSeasonWinterSowing && (
              <Alert>
                <Info size={14} />
                <span>See on {year}. a sügisene ettevalmistus/külv järgmise hooaja ({year + 1}) taliviljale {ctx.nextRec?.crop ?? ''}.</span>
              </Alert>
            )}
            {work.carriedOverFromYear && (
              <Alert>
                <Info size={14} />
                <span>See töö teostati eelmise aasta ({work.carriedOverFromYear}) sügisel ja see on üle kantud käesolevasse hooaega.</span>
              </Alert>
            )}
            {work.carriedOverToYear && !work.isNextSeasonWinterSowing && (
              <Alert>
                <Info size={14} />
                <span>See töö kuulub talivilja {work.carriedOverToYear}. a saagiaasta tsüklisse ning teostatakse {work.carriedOverToYear}. a hooajal.</span>
              </Alert>
            )}

            <Card asChild variant="tile" padding="sm" className="relative flex shrink-0 flex-col gap-2"><section>
              <div className={cn(subheadingClass, 'flex min-h-6.5 items-center', !workLocked && 'pr-16')}>Plaan</div>
              {!workLocked && (
                <span className={cn(cornerActionClass, 'flex gap-0.5')}>
                  <Button type="button" variant="ghost" size="icon-sm" title="Muuda plaani" aria-label="Muuda plaani" onClick={() => setEditingPlan(true)}>
                    <Pencil size={14} />
                  </Button>
                  <Button
                    type="button"
                    variant="danger-ghost"
                    size="icon-sm"
                    title={work.entries.length ? 'Kannetega tööd ei saa eemaldada' : 'Eemalda töö põllult'}
                    aria-label="Eemalda töö põllult"
                    disabled={busy || work.entries.length > 0}
                    onClick={() => removeWork()}
                  >
                    <Trash2 size={14} />
                  </Button>
                </span>
              )}
              <FieldWorkPlanForm
                key={work.id}
                fieldSeasonId={work.fieldSeasonId}
                fieldAreaHa={ctx.areaHa}
                work={work}
                workTypes={workTypes}
                articles={articles}
                workers={workers}
                seedCheck={ctx.seedCheck}
                mode="view"
                onSaved={() => undefined}
                onCancel={() => undefined}
              />
            </section></Card>

            {/* Plaani muutmine eraldi aknas (nagu kande lisamine); Esc sulgeb ainult selle akna */}
            {editingPlan && !workLocked && (
              <Dialog open onOpenChange={(open) => { if (!open) setEditingPlan(false); }}>
                <DialogContent size="lg" dismissible={!planBusy}>
                  <DialogHeader title={`${isUnplanned(work) ? 'Lisa plaan' : 'Muuda plaani'}: ${work.workTypeName}`} description={ctx.label} />
                  <FieldWorkPlanForm
                    key={`edit-${work.id}`}
                    fieldSeasonId={work.fieldSeasonId}
                    fieldAreaHa={ctx.areaHa}
                    work={work}
                    workTypes={workTypes}
                    articles={articles}
                    workers={workers}
                    seedCheck={ctx.seedCheck}
                    mode="edit"
                    layout="dialog"
                    onBusyChange={setPlanBusy}
                    onSaved={() => { setEditingPlan(false); void changed(); }}
                    onCancel={() => setEditingPlan(false)}
                  />
                </DialogContent>
              </Dialog>
            )}

            {ctx.areaHa > 0 && (() => {
              const pct = Math.min(100, Math.round((doneHa / ctx.areaHa) * 100));
              return (
                <div className="flex flex-col gap-1">
                  <div className="flex justify-between text-xs leading-natural text-muted-foreground"><span>Tehtud pindala</span><strong className="text-foreground">{fmtHa(doneHa)} / {fmtHa(ctx.areaHa)} ha ({pct}%)</strong></div>
                  <ProgressBar value={pct} aria-label="Tehtud pindala" />
                </div>
              );
            })()}

            <div className={cn(subheadingClass, 'flex items-center justify-between gap-2')}>
              <span>Kanded {work.entries.length > 0 && <span className={MUTED}>({work.entries.length})</span>}</span>
              {!workLocked && (
                <Button type="button" size="sm" onClick={openNewEntry}>
                  <Plus size={13} />
                  <span>Lisa kanne…</span>
                </Button>
              )}
            </div>
            {work.entries.length === 0 && (
              <div className={emptyBoxClass}>Kandeid pole. Lisa iga tööpäeva kohta kanne koos kulunud aja ja materjalidega.</div>
            )}
            {work.entries.map((e) => (
              <EntryRow key={e.id}
                when={(
                  <div className={ENTRY_WHEN}>
                    <strong className="text-sm leading-natural text-foreground">{formatDate(e.date)}</strong>
                    {(e.startTime || e.endTime) && <span className="text-xs leading-natural text-muted-foreground">{[e.startTime, e.endTime].filter(Boolean).join('–')}</span>}
                  </div>
                )}
                corner={(
                  <>
                  {priaStatus[e.id] && (
                    priaStatus[e.id] === 'EXCLUDED'
                      ? <Badge tone="warning" title="Kandel on „Ära saada PRIA-sse“">Ei lähe PRIA-sse</Badge>
                      : <Badge tone={PRIA_STATUS_META[priaStatus[e.id]].tone} title={priaStatus[e.id] === 'BLOCKED' ? 'Läheb PRIA-sse, kui puudused on täidetud (ava kanne)' : 'Kanne läheb PRIA-sse'}>
                          PRIA: {PRIA_STATUS_META[priaStatus[e.id]].label.toLowerCase()}
                        </Badge>
                  )}
                  {canManageFinance ? (
                    <Button
                      variant="plain"
                      size="inline"
                      className="w-auto rounded-full enabled:hover:-translate-y-px enabled:hover:brightness-92 enabled:hover:shadow-sm"
                      title="Ava kande finants ja määra ühikuhinnad"
                      onClick={() => setFinanceEntryId(e.id)}
                    >
                      <Badge tone={FINANCE_STATUS_BADGE[e.financeStatus].tone} variant={FINANCE_STATUS_BADGE[e.financeStatus].variant}>
                        <Euro size={10} />
                        {FINANCE_STATUS_LABEL[e.financeStatus]}
                      </Badge>
                    </Button>
                  ) : (
                    <Badge tone={FINANCE_STATUS_BADGE[e.financeStatus].tone} variant={FINANCE_STATUS_BADGE[e.financeStatus].variant}>{FINANCE_STATUS_LABEL[e.financeStatus]}</Badge>
                  )}
                  {!workLocked && (
                    <span className="flex gap-0.5">
                      <Button type="button" variant="ghost" size="icon-sm" title="Muuda kannet" aria-label="Muuda kannet" onClick={() => setEntryDialog({ entry: e })}>
                        <Pencil size={14} />
                      </Button>
                      <Button type="button" variant="danger-ghost" size="icon-sm" title="Kustuta kanne" aria-label="Kustuta kanne" onClick={() => deleteEntry(e)}>
                        <Trash2 size={14} />
                      </Button>
                    </span>
                  )}
                  </>
                )}
                info={(
                  <>
                    {e.workerName ?? <span className="text-muted-foreground">Töötaja määramata</span>}
                    {(e.vehicleName || e.implementName) && ` · ${[e.vehicleName, e.implementName].filter(Boolean).join(' + ')}`}
                  </>
                )}
                area={(
                  <div className={cn(ENTRY_WHEN, 'num tabular-nums')}>
                    {e.telemetryAreaHa ? <span className="text-xs leading-natural tabular-nums text-muted-foreground">{fmtHa(e.telemetryAreaHa)} ha GPS</span> : null}
                    <strong className="text-sm leading-natural tabular-nums text-foreground">{e.areaHa ? `${fmtHa(e.areaHa)} ha` : '–'}</strong>
                  </div>
                )}
              >
                  {(() => {
                    const summary = [
                      fmtNum(e.laborHours, 'h tööaeg'),
                      fmtNum(e.equipmentHours, 'h masin'),
                      fmtNum(e.fuelLiters, 'l kütust'),
                      ...e.articles.map((m) => `${m.name} ${formatQty(m.quantity)} ${m.unit}`),
                      // Punkritega kanne: punkrid ja tonnid või „kaalumata“, kuni kaal pole teada
                      e.harvestBunkers ? fmtNum(e.harvestBunkers, e.harvestBunkers === 1 ? 'punker' : 'punkrit') : null,
                      e.harvestBunkers && !e.harvestTonnesManual && !e.harvestTonnes ? 'kaalumata' : fmtQtyUnit(e.harvestTonnes, 't saaki')
                    ].filter(Boolean).join(' · ');
                    // Tühja kokkuvõtte puhul meeldetuletus ainult siis, kui tööl on midagi sisestada (materjalid või saak)
                    const missing = work.priaName === PRIA_ACTIVITY.HARVEST ? 'saak sisestamata' : work.usesMaterials ? 'kogused sisestamata' : '';
                    return summary || missing ? <div className="mt-0.5 text-xs leading-natural text-muted-foreground">{summary || missing}</div> : null;
                  })()}
                  {!!e.attachmentCount && <div className="mt-0.5"><AttachmentCount count={e.attachmentCount} /></div>}
              </EntryRow>
            ))}
          </DialogBody>

          {!locked && (
            <div className="flex items-center gap-2.5 border-t border-border px-6 py-3">
              {work.status === 'DONE' ? (
                <Button type="button" className="flex-1 justify-center" disabled={busy} onClick={() => void run(() => api.updateFieldWork(work.id, { status: 'REOPEN' }))}>
                  <RotateCcw size={14} />
                  <span>Ava uuesti</span>
                </Button>
              ) : (
                <Button type="button" variant="primary" className="flex-1 justify-center" disabled={busy} title="Töö on tehtud – rohkem kandeid ei oodata" onClick={() => void run(() => api.updateFieldWork(work.id, { status: 'DONE' }))}>
                  <Check size={14} />
                  <span>Märgi lõpetatuks</span>
                </Button>
              )}
            </div>
          )}

          {!locked && !fieldHasEntries && fieldWorks.length > 1 && (
            <div className="flex justify-center px-6 pb-3">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className={cn('w-full justify-center text-xs text-subtle', DELETE_HOVER)}
                disabled={busy}
                onClick={() => clearFieldWorks()}
              >
                <Trash2 size={12} />
                <span>Eemalda kõik selle põllu tööd ({fieldWorks.length})</span>
              </Button>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {entryDialog && (
        <FieldWorkEntryDialog
          work={work}
          entry={entryDialog.entry}
          fieldLabel={ctx.entryLabel}
          fieldAreaHa={ctx.areaHa}
          workers={workers}
          vehicles={vehicles}
          implementsList={implementsList}
          articles={articles}
          telemetryEnabled={telemetryEnabled}
          seedCheck={ctx.seedCheck}
          canManageFinance={canManageFinance}
          onArticlesChanged={() => { void api.getArticles().then(setArticles).catch((err) => alertDialog(errorText(err))); }}
          onClose={() => setEntryDialog(null)}
          onSaved={() => { setEntryDialog(null); void changed(); }}
        />
      )}

      {financeEntryId && (
        <FinanceModal
          isOpen
          onClose={() => setFinanceEntryId(null)}
          year={year}
          initialEntryId={financeEntryId}
          onEntryUpdated={changed}
        />
      )}
    </>
  );
};
