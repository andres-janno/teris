// src/components/pria/PriaExportView.tsx — Põllutööd → PRIA: kanded, mida saab e-põlluraamatusse saata; toomine, sidumine, saatmine.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Calendar, Download, Send, Link2, RefreshCw } from 'lucide-react';
import { api } from '../../services/api';
import { formatDate, formatDateTimeTallinn } from '../../services/dateFormat';
import { formatQty } from '../../services/units';
import type { AuthUser } from '../../types/auth';
import type { PriaAccess, PriaEntryStatus, PriaFetchSummary, PriaOverview, PriaOverviewRow, PriaSendResult } from '../../types/pria';
import {
  Alert, Button, Checkbox, Dialog, DialogContent, DialogHeader, DialogBody, DialogFooter, EmptyState, FilterBar, FilterBarItem, FilterClear, FilterSelect, PageHeader,
  Select, Table, TableHeader, TableBody, TableRow, TableHead, TableCell, ToggleGroup, ToggleGroupItem, Badge
} from '../ui';
import { boardViewClass, boardMainClass, boardBodyClass, boardContentClass, yearSelectorGroupClass, yearLabelClass } from '../ui/variants';
import { PriaStatusBadge } from './PriaStatusBadge';
import { PriaFieldLinkDialog } from './PriaFieldLinkDialog';
import { PersonalCodeDialog } from './PersonalCodeDialog';
import { PRIA_STATUS_META, SENDABLE, filterRows, sendCounts, selectedVisible, pruneSelection, type RowFilter } from './priaStatus';

const errText = (e: unknown, fallback: string) => (e instanceof Error ? e.message : fallback);
/** 422: server saadab PRIA veateated; api.ts paneb need veale `details` loetavate ridadena. */
const errDetails = (e: unknown): string[] => (e as { details?: string[] } | null)?.details ?? [];
const STATUS_ORDER = Object.keys(PRIA_STATUS_META) as PriaEntryStatus[];

export function PriaExportView({ year, availableYears, onSelectYear, onOpenWork, reloadKey = 0, user, onUserChange }: {
  year: number; availableYears: number[]; onSelectYear: (y: number) => void; onOpenWork: (fieldWorkId: string) => void; reloadKey?: number;
  user: AuthUser; onUserChange: (u: AuthUser) => void;
}) {
  const [access, setAccess] = useState<PriaAccess | null>(null);
  const [overview, setOverview] = useState<PriaOverview | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [filter, setFilter] = useState<RowFilter>({ status: '', field: '', work: '' });
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState<'fetch' | 'send' | 'client' | null>(null);
  const [fetchResult, setFetchResult] = useState<PriaFetchSummary | null>(null);
  const [sendResult, setSendResult] = useState<PriaSendResult | null>(null);
  const [actionError, setActionErrorText] = useState<string | null>(null);
  const [actionDetails, setActionDetails] = useState<string[]>([]);
  const setActionError = (m: string | null, e?: unknown) => { setActionErrorText(m); setActionDetails(m && e ? errDetails(e) : []); };
  const reqRef = useRef(0); // viimane koondvaate päring: vanema aasta hilinenud vastus ignoreeritakse
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [linkOpen, setLinkOpen] = useState(false);
  const [codeOpen, setCodeOpen] = useState(false);
  const [clientId, setClientId] = useState('');

  const loadAccess = useCallback(async () => {
    try { setAccess(await api.priaAccess()); }
    catch (e) { setAccess({ state: 'UNAVAILABLE', message: errText(e, 'PRIA ühenduse olek pole saadaval') }); }
  }, []);
  const loadOverview = useCallback(async () => {
    const id = ++reqRef.current;
    try {
      const o = await api.priaOverview(year);
      if (id !== reqRef.current) return;
      setOverview(o); setLoadError(null);
      const keys = new Set(o.rows.map((r) => r.key));
      setSelected((s) => new Set([...s].filter((k) => keys.has(k))));
    } catch (e) { if (id === reqRef.current) setLoadError(errText(e, 'PRIA koondvaade pole saadaval')); }
  }, [year]);
  useEffect(() => { void loadAccess(); }, [loadAccess]);
  useEffect(() => () => { reqRef.current++; }, []);
  useEffect(() => { setOverview(null); setSelected(new Set()); setFetchResult(null); setSendResult(null); setActionError(null); void loadOverview(); }, [loadOverview]);
  // Töö aken suleti (kanne võis muutuda): koondvaade värskeks, valik ja tulemused jäävad
  useEffect(() => { if (reloadKey) void loadOverview(); }, [reloadKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const connected = access?.state === 'OK' || access?.state === 'VIEW_ONLY';
  const canSend = access?.state === 'OK' && overview?.fetchedAt != null && busy === null;
  const rows = overview?.rows ?? [];
  const visible = useMemo(() => filterRows(rows, filter), [rows, filter]);
  const sendableVisible = visible.filter((r) => SENDABLE.has(r.status));
  const counts = useMemo(() => STATUS_ORDER.map((s) => ({ s, n: rows.filter((r) => r.status === s).length })).filter((c) => c.n > 0), [rows]);
  const fieldOptions = useMemo(() => [...new Set(rows.map((r) => r.fieldName))].sort((a, b) => a.localeCompare(b, 'et')).map((v) => ({ value: v, label: v })), [rows]);
  const workOptions = useMemo(() => [...new Set(rows.map((r) => r.workName))].sort((a, b) => a.localeCompare(b, 'et')).map((v) => ({ value: v, label: v })), [rows]);
  const statusOptions = STATUS_ORDER.map((s) => ({ value: s, label: PRIA_STATUS_META[s].label }));
  const allVisibleSelected = sendableVisible.length > 0 && sendableVisible.every((r) => selected.has(r.key));
  const chosen = useMemo(() => selectedVisible(rows, filter, selected), [rows, filter, selected]);
  const selectedCount = chosen.length;
  const updateFilter = (patch: Partial<RowFilter>) => {
    const next = { ...filter, ...patch };
    setFilter(next);
    setSelected((s) => pruneSelection(rows, next, s));
  };
  const toggle = (key: string, on: boolean) => setSelected((s) => { const n = new Set(s); if (on) n.add(key); else n.delete(key); return n; });

  const doFetch = async () => {
    setBusy('fetch'); setActionError(null); setFetchResult(null);
    try { setFetchResult(await api.priaFetch(year)); await loadOverview(); }
    catch (e) { setActionError(errText(e, 'PRIA andmete toomine ebaõnnestus'), e); }
    finally { setBusy(null); }
  };
  const chooseClient = async () => {
    setBusy('client'); setActionError(null);
    try { await api.priaChooseClient(Number(clientId)); await loadAccess(); }
    catch (e) { setActionError(errText(e, 'PRIA kliendi valik ebaõnnestus'), e); }
    finally { setBusy(null); }
  };
  const doSend = async () => {
    setConfirmOpen(false); setBusy('send'); setActionError(null); setSendResult(null);
    try {
      setSendResult(await api.priaSend(year, chosen.filter((r) => r.entryId !== null).map((r) => r.entryId!),
        chosen.filter((r) => r.entryId === null && r.status === 'PENDING_DELETE').flatMap((r) => r.syncIds)));
      setSelected(new Set());
    } catch (e) { setActionError(errText(e, 'PRIA-sse saatmine ebaõnnestus'), e); }
    finally { setBusy(null); await loadOverview(); }
  };
  const sendAllReady = () => { setSelected(new Set(sendableVisible.map((r) => r.key))); setConfirmOpen(true); };
  const confirmCounts = sendCounts(chosen, new Set(chosen.map((r) => r.key)));

  const openRow = (r: PriaOverviewRow) => { if (r.fieldWorkId) onOpenWork(r.fieldWorkId); };
  const reasonCell = (r: PriaOverviewRow) => {
    const items = [...r.blockers.map((b) => ({ text: b.message, target: b.target })), ...r.errors.filter(Boolean).map((text) => ({ text, target: 'ENTRY' as const }))];
    if (!items.length) return null;
    const first = items[0];
    return (
      <span title={items.map((i) => i.text).join('\n')}>
        {first.text}
        {first.target === 'FIELD_LINK' && <> · <Button type="button" variant="link" size="inline" onClick={(e) => { e.stopPropagation(); setLinkOpen(true); }}>Seo põld</Button></>}
        {first.target === 'ARTICLE' && <> · <span className="text-muted-foreground">Paranda artiklis</span></>}
        {items.length > 1 && <span className="text-muted-foreground"> +{items.length - 1}</span>}
      </span>
    );
  };

  const accessLine = () => {
    if (!access) return <span className="text-sm text-muted-foreground">Kontrollin PRIA ühendust…</span>;
    if (access.state === 'OK' || access.state === 'VIEW_ONLY') return (
      <span className="text-sm">
        Saadad nimega {access.senderName} · {access.rights} · klient {access.clientName}
        {access.state === 'VIEW_ONLY' && <span className="text-warning-text"> · Saatmiseks on vaja PRIA-s sisestamise õigust</span>}
      </span>
    );
    if (!('message' in access)) return null;
    if (access.state === 'NO_PERSONAL_CODE') return (
      <Alert tone="warning" className="w-full"><span className="flex-1">{access.message}</span><Button size="sm" onClick={() => setCodeOpen(true)}>Lisa isikukood</Button></Alert>
    );
    if (access.state === 'NO_CLIENT') return user.isAdmin ? (
      <Alert tone="warning" className="w-full">
        <span className="flex-1">{access.message}</span>
        <Select className="w-72" value={clientId} onValueChange={setClientId} placeholder="Vali PRIA klient"
          options={(access.clients ?? []).map((c) => ({ value: String(c.id), label: `${c.name}${c.registryCode ? ` (${c.registryCode})` : ''}` }))} />
        <Button size="sm" variant="primary" disabled={!clientId || busy !== null} onClick={() => void chooseClient()}>Kinnita</Button>
      </Alert>
    ) : <Alert tone="warning" className="w-full"><span>Ettevõtte PRIA kliendi valib admin</span></Alert>;
    return <Alert tone="warning" className="w-full"><span>{access.message}</span></Alert>;
  };

  return (
    <div className={boardViewClass}>
      <main className={boardMainClass}>
        <PageHeader icon={<Send />} title="Põllutööd" subtitle="Tööde saatmine PRIA e-põlluraamatusse" />
        <div className={boardBodyClass}>
          <div className={boardContentClass}>
            <div className="flex flex-wrap items-center gap-2.5">
              <div className={yearSelectorGroupClass}>
                <span className={yearLabelClass}><Calendar size={15} /><span>Hooaeg:</span></span>
                <ToggleGroup variant="pills" aria-label="Hooaasta" disabled={busy !== null} value={String(year)} onValueChange={(v) => v && onSelectYear(Number(v))}>
                  {availableYears.map((y) => <ToggleGroupItem key={y} value={String(y)}>{y}</ToggleGroupItem>)}
                </ToggleGroup>
              </div>
              {accessLine()}
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <Button variant="primary" disabled={!connected || busy !== null} onClick={() => void doFetch()}>
                <Download size={16} /><span>{busy === 'fetch' ? 'Toon…' : 'Too PRIA andmed'}</span>
              </Button>
              <span className="text-sm text-muted-foreground">
                {overview?.fetchedAt ? `Viimati toodud ${formatDateTimeTallinn(overview.fetchedAt)}${overview.fetchedBy ? ` (${overview.fetchedBy})` : ''}` : overview ? 'Pole veel toodud — enne esimest saatmist too PRIA andmed' : ''}
              </span>
              <Button size="icon-sm" title="Värskenda koondvaadet" aria-label="Värskenda koondvaadet" disabled={busy !== null} onClick={() => void loadOverview()}><RefreshCw size={14} /></Button>
            </div>

            {actionError && (
              <Alert tone="error">
                <div className="flex flex-col gap-1">
                  <span>{actionError}</span>
                  {actionDetails.length > 0 && <ul className="m-0 list-disc pl-4">{actionDetails.map((d, i) => <li key={i}>{d}</li>)}</ul>}
                </div>
              </Alert>
            )}
            {fetchResult && <Alert tone="success"><span>Põlde {fetchResult.fields}, automaatselt seotud {fetchResult.autoLinked}, olemasolevaid tegevusi seotud {fetchResult.activitiesLinked}, ainult PRIA-s {fetchResult.priaOnly}{fetchResult.phosphorusFilled ? `, fosfori märge PRIA-st ${fetchResult.phosphorusFilled} väetamisele` : ''}</span></Alert>}
            {sendResult && (sendResult.aborted
              ? <Alert tone="error"><span>{sendResult.aborted}</span></Alert>
              : <Alert tone={sendResult.failed ? 'warning' : 'success'}><span>Lisatud {sendResult.added}, üle kirjutatud {sendResult.updated}, kustutatud {sendResult.deleted}, vigaseid {sendResult.failed}, vahele jäetud (puuduvad andmed) {sendResult.skipped}</span></Alert>)}
            {sendResult && sendResult.errors.length > 0 && (
              <Alert tone="warning">
                <div className="flex flex-col gap-1">
                  <ul className="m-0 list-disc pl-4">{sendResult.errors.slice(0, 10).map((e, i) => <li key={i}>{e.message}</li>)}</ul>
                  {sendResult.errors.length > 10 && <span>+{sendResult.errors.length - 10} veel</span>}
                </div>
              </Alert>
            )}
            {loadError && <Alert tone="error"><span>{loadError}</span></Alert>}

            {overview && overview.needsLink > 0 && (
              <Alert tone="warning">
                <span className="flex-1"><span className="num">{overview.needsLink}</span> põldu vajab PRIA põlluga sidumist</span>
                <Button size="sm" onClick={() => setLinkOpen(true)}><Link2 size={14} /><span>Seo põllud</span></Button>
              </Alert>
            )}

            <FilterBar actions={counts.length > 0 && (
              <span className="text-xs text-muted-foreground">{counts.map((c) => `${PRIA_STATUS_META[c.s].label} ${c.n}`).join(' · ')}</span>
            )}>
              <FilterBarItem>
                <FilterClear active={!!filter.status} onClear={() => updateFilter({ status: '' })}>
                  <FilterSelect ariaLabel="Staatus" value={filter.status} onChange={(v) => updateFilter({ status: v as PriaEntryStatus | '' })} options={[{ value: '', label: 'Kõik staatused' }, ...statusOptions]} />
                </FilterClear>
              </FilterBarItem>
              <FilterBarItem>
                <FilterClear active={!!filter.field} onClear={() => updateFilter({ field: '' })}>
                  <FilterSelect ariaLabel="Põld" value={filter.field} onChange={(v) => updateFilter({ field: v })} options={[{ value: '', label: 'Kõik põllud' }, ...fieldOptions]} />
                </FilterClear>
              </FilterBarItem>
              <FilterBarItem>
                <FilterClear active={!!filter.work} onClear={() => updateFilter({ work: '' })}>
                  <FilterSelect ariaLabel="Töö" value={filter.work} onChange={(v) => updateFilter({ work: v })} options={[{ value: '', label: 'Kõik tööd' }, ...workOptions]} />
                </FilterClear>
              </FilterBarItem>
            </FilterBar>

            <div className="flex flex-wrap items-center gap-2.5">
              <Button variant="primary" disabled={!canSend || selectedCount === 0} onClick={() => setConfirmOpen(true)}>
                <Send size={16} /><span>Saada valitud ({selectedCount})</span>
              </Button>
              <Button disabled={!canSend || sendableVisible.length === 0} onClick={sendAllReady}>Saada kõik valmis</Button>
              {access?.state === 'OK' && overview && overview.fetchedAt === null && <span className="text-xs text-muted-foreground">Saatmiseks too enne PRIA andmed</span>}
            </div>

            {!overview && !loadError ? (
              <p className="text-sm text-muted-foreground">Laadin…</p>
            ) : overview && visible.length === 0 ? (
              <EmptyState title="Kandeid pole" description={rows.length ? 'Filtrile vastavaid kandeid ei leitud.' : 'Sellel aastal pole PRIA tegevusega töid.'} />
            ) : overview && (
              <Table dense>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-8">
                      <Checkbox aria-label="Vali kõik nähtavad saadetavad" checked={allVisibleSelected} disabled={sendableVisible.length === 0}
                        onCheckedChange={(on) => setSelected((s) => { const n = new Set(s); sendableVisible.forEach((r) => (on ? n.add(r.key) : n.delete(r.key))); return n; })} />
                    </TableHead>
                    <TableHead>Põld</TableHead>
                    <TableHead>Töö</TableHead>
                    <TableHead>Kuupäev</TableHead>
                    <TableHead numeric>Pindala ha</TableHead>
                    <TableHead>Staatus</TableHead>
                    <TableHead>Põhjus</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {visible.map((r) => (
                    <TableRow key={r.key} onClick={r.fieldWorkId ? () => openRow(r) : undefined}>
                      <TableCell onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
                        <Checkbox aria-label="Vali kanne" checked={selected.has(r.key)} disabled={!SENDABLE.has(r.status)} onCheckedChange={(on) => toggle(r.key, on)} />
                      </TableCell>
                      <TableCell>{r.fieldName}</TableCell>
                      <TableCell>{r.workName}</TableCell>
                      <TableCell>{formatDate(r.date)}</TableCell>
                      <TableCell numeric className="num">{r.areaHa != null ? formatQty(r.areaHa) : '–'}</TableCell>
                      <TableCell>
                        <div className="flex flex-col items-start gap-0.5">
                          <span className="inline-flex items-center gap-1">
                            <PriaStatusBadge status={r.status} />
                            {r.parts > 1 && <span className="text-xs text-muted-foreground">· {r.parts} osa</span>}
                          </span>
                          {r.adjusted && <span className="text-2xs text-muted-foreground" title="PRIA salvestas osa väärtusi teisiti, nt täitis toote liigi registrist">PRIA täpsustas andmeid</span>}
                        </div>
                      </TableCell>
                      <TableCell>{reasonCell(r)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}

            {overview && overview.priaOnly.length > 0 && (
              <details className="rounded-md border border-border p-3">
                <summary className="cursor-pointer text-sm font-medium">Ainult PRIA-s <Badge>{overview.priaOnly.length}</Badge></summary>
                <p className="my-2 text-xs text-muted-foreground">Need tegevused on PRIA-s, kuid Terises neile kannet ei leitud. Teris neid ei muuda ega kustuta.</p>
                <Table dense>
                  <TableHeader>
                    <TableRow><TableHead>PRIA põld nr</TableHead><TableHead>Tegevus</TableHead><TableHead>Kuupäev</TableHead><TableHead numeric>Pindala ha</TableHead></TableRow>
                  </TableHeader>
                  <TableBody>
                    {overview.priaOnly.map((a) => (
                      <TableRow key={a.exchangeId}>
                        <TableCell>{a.fieldNo ?? '–'}</TableCell>
                        <TableCell>{a.tegevusName ?? a.tegevus}</TableCell>
                        <TableCell>{formatDate(a.date)}</TableCell>
                        <TableCell numeric className="num">{formatQty(a.pindala)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </details>
            )}
          </div>
        </div>
      </main>

      <Dialog open={confirmOpen} onOpenChange={(o) => { if (!o) setConfirmOpen(false); }}>
        <DialogContent size="sm">
          <DialogHeader title="Saada PRIA-sse" />
          <DialogBody>
            <p className="m-0 text-sm">Lisatakse {confirmCounts.add}, kirjutatakse üle {confirmCounts.update}, kustutatakse {confirmCounts.remove}. Saata PRIA-sse?</p>
          </DialogBody>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setConfirmOpen(false)}>Loobu</Button>
            <Button variant="primary" disabled={confirmCounts.total === 0} onClick={() => void doSend()}>Saada</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <PriaFieldLinkDialog open={linkOpen} year={year} canEdit={user.isAdmin} onOpenChange={setLinkOpen} onChanged={() => void loadOverview()} />
      <PersonalCodeDialog open={codeOpen} onOpenChange={setCodeOpen} masked={user.personalCodeMasked} country={user.personalCodeCountry}
        onSaved={(masked, country) => { onUserChange({ ...user, personalCodeMasked: masked, personalCodeCountry: country }); void loadAccess(); }} />
    </div>
  );
}
