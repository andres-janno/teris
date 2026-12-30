// src/components/HarvestLotDialog.tsx — saagipartii vaade: kanded, kaalumised, kuivatuskulud, sulgemine
import React, { useCallback, useEffect, useState } from 'react';
import { AlertCircle, ArchiveRestore, Pencil, Plus, Wheat, Trash2 } from 'lucide-react';
import { api } from '../services/api';
import { startLoad } from '../services/backgroundLoad';
import { formatQty } from '../services/units';
import { formatDate, todayTallinn } from '../services/dateFormat';
import { alertDialog, confirmDialog } from './ConfirmDialog';
import { FINANCE_STATUS_LABEL, type Article, type FinanceStatus } from '../types/fieldWork';
import type { Crop } from '../types/crop';
import type { Warehouse } from '../types/stock';
import type { HarvestLotDetail, HarvestLotWeighing } from '../types/harvestLot';
import { HARVEST_LOT_STATUS_LABEL, lotAverageYield } from '../types/harvestLot';
import { WeighingFieldsInput, weighingFieldsError, type WeighingFieldValue } from './WeighingFieldsInput';
import {
  Alert, Badge, Button, Checkbox, StatTile, cn, Dialog, DialogBody, DialogContent, DialogFooter, DialogHeader, Table, TableBody, TableCell, TableEmpty, TableHead, TableHeader, TableRow,
  DateInput, Field, Input, NumberInput, Select
} from './ui';
import { cellSubClass, tableMutedClass } from './ui/variants';

// Saagipartii akna plokid: kitsal aknal (≤ 720px) kaks veergu
const lotHeadClass = 'grid grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,1.6fr)_auto] items-end gap-3 max-[721px]:grid-cols-2';
const lotTilesClass = 'grid grid-cols-4 gap-3 max-[721px]:grid-cols-2';
const lotSectionClass = 'flex flex-col gap-2';
const lotAddClass = 'grid items-end gap-2.5 rounded-md border border-dashed border-border px-3 py-2.5 max-[721px]:grid-cols-2';
const lotAddWeighingClass = 'grid-cols-[140px_150px_minmax(0,1fr)_minmax(0,1.6fr)_minmax(0,1fr)_auto]';
const lotAddCostClass = 'grid-cols-[150px_minmax(0,1.4fr)_110px_minmax(0,1fr)_auto]';
const lotAddExternalClass = 'grid-cols-[130px_130px_minmax(0,1fr)_auto]';

const fmtBunkers = (n: number) => n.toLocaleString('et-EE');
const fmtEur = (n: number) => n.toLocaleString('et-EE', { style: 'currency', currency: 'EUR' });
/** „PROTEIIN (%)“: 12,1 → „proteiin 12,1 %“; nullid jäetakse välja */
const qualityText = (q: Record<string, number>) => Object.entries(q).filter(([, v]) => v !== 0).map(([k, v]) => {
  const m = /^(.*?) \((.+)\)$/.exec(k);
  const unit = m && !['number', 'tk'].includes(m[2].toLowerCase()) ? ` ${m[2].toLowerCase().replace('°c', '°C')}` : '';
  return `${(m?.[1] ?? k).toLowerCase()} ${v.toLocaleString('et-EE')}${unit}`;
}).join(' · ');
const errorText = (err: unknown) => (err instanceof Error ? err.message : 'Toiming ebaõnnestus');

interface Props {
  lotId: string | null; // null = uus partii
  defaultYear: number;
  warehouses: Warehouse[];
  articles: Article[];
  onClose: () => void;
  onSaved: (closeDialog: boolean) => void;
}

export const HarvestLotDialog: React.FC<Props> = ({ lotId, defaultYear, warehouses, articles, onClose, onSaved }) => {
  const [lot, setLot] = useState<HarvestLotDetail | null>(null);
  const [busy, setBusy] = useState(false);
  const [crops, setCrops] = useState<Crop[]>([]);
  const [name, setName] = useState('');
  const [year, setYear] = useState<number | null>(defaultYear);
  const [cropId, setCropId] = useState('');
  const [warehouseId, setWarehouseId] = useState(warehouses.find((w) => w.isDefault)?.id ?? '');
  const [notes, setNotes] = useState('');
  const [wDate, setWDate] = useState(todayTallinn());
  const [wTonnes, setWTonnes] = useState<number | null>(null);
  const [wNotes, setWNotes] = useState('');
  const [wWarehouse, setWWarehouse] = useState(''); // tühi = partii ladu
  const [wFields, setWFields] = useState<WeighingFieldValue[]>([]);
  const [editFields, setEditFields] = useState<{ id: string; value: WeighingFieldValue[] } | null>(null);
  // Oma salve kaalumise täismuutmine (Kevili koormal muudetakse ainult põlde, vt editFields)
  const [editW, setEditW] = useState<{ id: string; date: string; tonnes: number | null; warehouseId: string; notes: string; fields: WeighingFieldValue[] } | null>(null);
  const [cDate, setCDate] = useState(todayTallinn());
  const [cArticle, setCArticle] = useState('');
  const [cQty, setCQty] = useState<number | null>(null);
  const [cNotes, setCNotes] = useState('');
  // Kevili koorem salvest (eelmise saagi vili): valitud kaalumine ja lähteladu
  const [toStore, setToStore] = useState<{ id: string; fromId: string } | null>(null);
  // „Importimata põllud“ vorm (null = kinni)
  const [ext, setExt] = useState<{ bunkers: number | null; areaHa: number | null; notes: string } | null>(null);

  const load = useCallback(async (id: string) => {
    const l = await api.getHarvestLot(id);
    setLot(l);
    setName(l.name);
    setWarehouseId(l.warehouseId);
    setNotes(l.notes ?? '');
    return l;
  }, []);

  useEffect(() => {
    if (!lotId) return startLoad('kultuurid', () => api.getCrops(), setCrops);
    load(lotId).catch((e) => void alertDialog(errorText(e)));
  }, [lotId, load]);

  // Tegevus: lukk (busy), vea korral dialoog, õnnestumisel uuesti laadimine
  const run = async (fn: () => Promise<void>, refresh = true) => {
    setBusy(true);
    try {
      await fn();
      if (lotId && refresh) await load(lotId);
      onSaved(false);
    } catch (err) {
      void alertDialog(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      if (lotId) {
        await api.saveHarvestLot({ id: lotId, name, warehouseId, notes: notes || null });
        await load(lotId);
        onSaved(false);
      } else {
        await api.saveHarvestLot({ name, year: year ?? 0, cropId, warehouseId, notes: notes || null });
        onSaved(true);
      }
    } catch (err) {
      void alertDialog(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const closed = lot?.status === 'CLOSED';
  const { tHa: avgYield, final: avgYieldFinal } = lotAverageYield(lot?.fields ?? [], lot?.external);
  const saveToStore = (e: React.FormEvent) => {
    e.preventDefault();
    if (!lot || !toStore) return;
    void run(async () => { await api.moveHarvestLotWeighingToStore(lot.id, toStore.id, toStore.fromId); setToStore(null); });
  };
  const openExternal = () => setExt({ bunkers: lot?.external?.bunkers ?? null, areaHa: lot?.external?.areaHa ?? null, notes: lot?.external?.notes ?? '' });
  const saveExternal = (e: React.FormEvent) => {
    e.preventDefault();
    if (!lot || !ext) return;
    void run(async () => { await api.setHarvestLotExternal(lot.id, { bunkers: ext.bunkers, areaHa: ext.areaHa, notes: ext.notes.trim() || null }); setExt(null); });
  };
  const removeExternal = async () => {
    if (!lot || !(await confirmDialog('Kas eemaldan importimata põllud? Nende punkrid ei lähe enam punkri kaalu arvutusse.'))) return;
    void run(async () => { await api.setHarvestLotExternal(lot.id, { bunkers: null, areaHa: null, notes: null }); setExt(null); });
  };
  const dryingArticles = articles
    .filter((a) => a.isActive && (a.category.group !== 'SERVICE' || a.category.systemKind === 'DRYING_TIME'))
    .sort((a, b) => a.name.localeCompare(b.name, 'et'));
  const activeWarehouses = warehouses.filter((w) => (w.isActive && !w.fieldId) || w.id === warehouseId); // põllu ladu partii hoidlaks ei sobi

  const addWeighing = (e: React.FormEvent) => {
    e.preventDefault();
    if (!lotId || !lot) return;
    const bad = weighingFieldsError(wFields);
    if (bad) return void alertDialog(bad);
    void run(async () => {
      await api.addHarvestLotWeighing(lotId, { date: wDate, tonnes: wTonnes ?? '', notes: wNotes || null, warehouseId: wWarehouse || lot.warehouseId, fields: wFields });
      setWTonnes(null);
      setWNotes('');
      setWFields([]);
    });
  };
  const saveFields = () => {
    if (!lotId || !editFields) return;
    const bad = weighingFieldsError(editFields.value);
    if (bad) return void alertDialog(bad);
    void run(async () => {
      await api.setHarvestLotWeighingFields(lotId, editFields.id, editFields.value);
      setEditFields(null);
    });
  };
  const startEdit = (w: HarvestLotWeighing) => {
    const fields = w.fields.map(({ fieldSeasonId, bunkers }) => ({ fieldSeasonId, bunkers }));
    if (w.load) { setEditW(null); setEditFields({ id: w.id, value: fields }); }
    else { setEditFields(null); setEditW({ id: w.id, date: w.date, tonnes: w.tonnes, warehouseId: w.warehouseId, notes: w.notes ?? '', fields }); }
  };
  const saveWeighing = (e: React.FormEvent) => {
    e.preventDefault();
    if (!lotId || !editW) return;
    const bad = weighingFieldsError(editW.fields);
    if (bad) return void alertDialog(bad);
    void run(async () => {
      await api.updateHarvestLotWeighing(lotId, editW.id, { date: editW.date, tonnes: editW.tonnes ?? '', notes: editW.notes || null, warehouseId: editW.warehouseId, fields: editW.fields });
      setEditW(null);
    });
  };
  const removeWeighing = async (w: HarvestLotWeighing) => {
    if (!lotId || !(await confirmDialog(`Kas kustutan kaalumise ${formatDate(w.date)}, ${formatQty(w.tonnes)} t${w.load ? ` (saateleht ${w.load.waybillNo})` : ''}?`))) return;
    void run(async () => { await api.deleteHarvestLotWeighing(lotId, w.id); });
  };
  const addCost = (e: React.FormEvent) => {
    e.preventDefault();
    if (!lotId) return;
    void run(async () => {
      await api.addHarvestLotCost(lotId, { date: cDate, articleId: cArticle, quantity: cQty ?? '', notes: cNotes || null });
      setCQty(null);
      setCNotes('');
    });
  };
  const closeLot = async () => {
    if (!lotId || !lot) return;
    if (lot.closeError) return void alertDialog(lot.closeError);
    const text = [
      `Kas ${lot.cropNames.length > 1 ? `${lot.grainName} (${lot.cropName})` : lot.cropName} on koristatud ja kogu saak kaalutud? Jagan kaalu punkritele ja arvutan põldude saagikuse.`,
      lot.averageBunkerTonnes != null ? `Punkri kaal tuleb ${formatQty(lot.averageBunkerTonnes)} t.` : '',
      lot.missingFields.length ? `Koristuskanne puudub põldudel: ${lot.missingFields.join(', ')}.` : '',
      lot.lateHarvest ? 'Pärast viimast koristust pole ühtegi kaalumist: kontrolli, kas kõik koormad on kirjas.' : ''
    ].filter(Boolean).join('\n\n');
    if (!(await confirmDialog(text, { title: 'Kultuur koristatud ja kaalutud', confirmLabel: 'Arvuta saagikus' }))) return;
    void run(async () => { await api.closeHarvestLot(lotId); });
  };
  const removeLot = async () => {
    if (!lotId || !(await confirmDialog('Kas kustutan saagipartii?'))) return;
    setBusy(true);
    try {
      await api.deleteHarvestLot(lotId);
      onSaved(true);
    } catch (err) {
      void alertDialog(errorText(err));
      setBusy(false);
    }
  };

  const fieldOptions = (lot?.fields ?? []).map((f) => ({ fieldSeasonId: f.fieldSeasonId, label: `${f.fieldNum} ${f.fieldName}`.trim() }));

  const tile = (label: string, value: React.ReactNode, sub?: React.ReactNode) => (
    <StatTile label={label} value={value} sub={sub} />
  );

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent size={lot ? 'xl' : 'lg'} dismissible={!busy}>
        <DialogHeader
          icon={<Wheat size={20} />}
          title={lot ? `Saagipartii: ${lot.name}` : 'Uus saagipartii'}
          description={lot ? `${lot.cropName} · ${lot.seasonYear} · ${HARVEST_LOT_STATUS_LABEL[lot.status]}` : undefined}
        />
        <DialogBody className="[&>*]:shrink-0">
          <form onSubmit={save} className={lotHeadClass}>
            <Field label="Nimi *" htmlFor="hl-name">
              <Input id="hl-name" required value={name} onChange={(e) => setName(e.target.value)} />
            </Field>
            {!lot && (
              <>
                <Field label="Kultuur *" htmlFor="hl-crop">
                  <Select id="hl-crop" required placeholder="– vali –" value={cropId} onValueChange={setCropId}
                    options={crops.map((c) => ({ value: c.id, label: c.name }))} />
                </Field>
                <Field label="Hooaeg *" htmlFor="hl-year">
                  <NumberInput id="hl-year" required integer value={year} onChange={setYear} />
                </Field>
              </>
            )}
            <Field label="Ladu *" htmlFor="hl-wh">
              <Select id="hl-wh" required placeholder="– vali –" value={warehouseId} onValueChange={setWarehouseId}
                options={activeWarehouses.map((w) => ({ value: w.id, label: w.name }))} />
            </Field>
            <Field label="Märkus" htmlFor="hl-notes">
              <Input id="hl-notes" value={notes} onChange={(e) => setNotes(e.target.value)} />
            </Field>
            <Button type="submit" size="sm" disabled={busy}>{lot ? 'Salvesta' : 'Loo partii'}</Button>
          </form>

          {lot && (
            <>
              <div className={lotTilesClass}>
                {lot.external
                  ? tile('Punkreid', fmtBunkers(lot.bunkers + lot.external.bunkers), `sh ${fmtBunkers(lot.external.bunkers)} importimata põldudelt`)
                  : tile('Punkreid', fmtBunkers(lot.bunkers))}
                {tile('Kaalutud', `${formatQty(lot.weighedTonnes)} t`)}
                {closed
                  ? tile('Punkri kaal', lot.bunkerTonnes != null ? `${formatQty(lot.bunkerTonnes)} t` : '–')
                  : tile('Punkri kaal seni kaalutust', lot.averageBunkerTonnes != null ? `${formatQty(lot.averageBunkerTonnes)} t` : '–')}
                {tile(avgYieldFinal ? 'Keskmine saagikus' : 'Keskmine saagikus seni kaalutust', avgYield != null ? `${formatQty(avgYield)} t/ha` : '–')}
              </div>

              {!closed && lot.missingFields.length > 0 && (
                <Alert tone="warning"><AlertCircle size={18} className="shrink-0" /><span>Koristuskanne puudub põldudel: {lot.missingFields.join(', ')}</span></Alert>
              )}

              <section className={lotSectionClass}>
                <h4>Põllud</h4>
                <Table scroll="sm" bordered>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Põld</TableHead><TableHead numeric>Koristatud, ha</TableHead><TableHead numeric>Punkreid</TableHead><TableHead numeric>Oma koormad, t</TableHead>
                      <TableHead numeric>Punkri kaal, t</TableHead><TableHead numeric>Saak, t</TableHead><TableHead numeric>Saagikus, t/ha</TableHead><TableHead>Põld kaalutud</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {lot.fields.length === 0 && <TableEmpty colSpan={8}>Koristuskandeid pole.</TableEmpty>}
                    {lot.fields.map((f) => {
                      const value = (n: number | null) => (n == null ? <span className={tableMutedClass}>–</span>
                        : f.known ? formatQty(n) : <span className={tableMutedClass} title="Seni kaalutud koormate järgi; lõplik selgub, kui kultuur on koristatud ja kaalutud">{formatQty(n)}</span>);
                      return (
                        <TableRow key={f.fieldSeasonId}>
                          <TableCell wrap>{f.fieldNum} {f.fieldName}</TableCell>
                          <TableCell numeric>{formatQty(f.areaHa)}</TableCell>
                          <TableCell numeric>{fmtBunkers(f.bunkers)}</TableCell>
                          <TableCell numeric>{f.taggedTonnes ? formatQty(f.taggedTonnes) : '–'}</TableCell>
                          <TableCell numeric>{f.deviates && <Badge tone="warning" title="Erineb teiste põldude punkri kaalust üle 25%: kontrolli, kas kõik selle põllu koormad on kirjas">kontrolli</Badge>} {value(f.bunkerTonnes)}</TableCell>
                          <TableCell numeric>{value(f.tonnes)}</TableCell>
                          <TableCell numeric>{value(f.yieldTHa)}</TableCell>
                          <TableCell>
                            <Checkbox aria-label={`Põld kaalutud: ${f.fieldName}`} checked={f.weighed} disabled={busy || closed || (!f.weighed && (!f.taggedTonnes || !f.bunkers))}
                              onCheckedChange={(on) => void run(async () => { await api.setHarvestLotFieldWeighed(lot.id, f.fieldSeasonId, on); })} />
                          </TableCell>
                        </TableRow>
                      );
                    })}
                    {lot.external && (() => {
                      const x = lot.external;
                      const value = (n: number | null) => (n == null ? <span className={tableMutedClass}>–</span> : x.known ? formatQty(n) : <span className={tableMutedClass}>{formatQty(n)}</span>);
                      return (
                        <TableRow>
                          <TableCell wrap>
                            <span className="italic">Importimata põllud</span>
                            {x.notes && <div className={cellSubClass}>{x.notes}</div>}
                          </TableCell>
                          <TableCell numeric>{x.areaHa != null ? formatQty(x.areaHa) : '–'}</TableCell>
                          <TableCell numeric>{fmtBunkers(x.bunkers)}</TableCell>
                          <TableCell numeric>–</TableCell>
                          <TableCell numeric>{value(x.bunkerTonnes)}</TableCell>
                          <TableCell numeric>{value(x.tonnes)}</TableCell>
                          <TableCell numeric>{value(x.yieldTHa)}</TableCell>
                          <TableCell>
                            {!closed && (
                              <>
                                <Button type="button" variant="ghost" size="icon-sm" title="Muuda" aria-label="Muuda importimata põlde" disabled={busy} onClick={openExternal}><Pencil size={14} /></Button>
                                <Button type="button" variant="danger-ghost" size="icon-sm" title="Eemalda" aria-label="Eemalda importimata põllud" disabled={busy} onClick={() => void removeExternal()}><Trash2 size={14} /></Button>
                              </>
                            )}
                          </TableCell>
                        </TableRow>
                      );
                    })()}
                  </TableBody>
                </Table>
                {!closed && ext && (
                  <form className={cn(lotAddClass, lotAddExternalClass)} onSubmit={saveExternal}>
                    <Field label="Punkreid" htmlFor="hl-x-b">
                      <NumberInput id="hl-x-b" required decimals={2} value={ext.bunkers} onChange={(bunkers) => setExt({ ...ext, bunkers })} />
                    </Field>
                    <Field label="Pindala" htmlFor="hl-x-ha">
                      <NumberInput id="hl-x-ha" required decimals={2} end="ha" value={ext.areaHa} onChange={(areaHa) => setExt({ ...ext, areaHa })} />
                    </Field>
                    <Field label="Märkus" htmlFor="hl-x-notes">
                      <Input id="hl-x-notes" placeholder="nt operaatori nimi, põllud" value={ext.notes} onChange={(e) => setExt({ ...ext, notes: e.target.value })} />
                    </Field>
                    <div className="flex gap-2">
                      <Button type="submit" size="sm" disabled={busy}>Salvesta</Button>
                      <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => setExt(null)}>Tühista</Button>
                    </div>
                  </form>
                )}
                {!closed && !ext && !lot.external && (
                  <div>
                    <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={openExternal}><Plus size={14} /><span>Lisa importimata põllud</span></Button>
                  </div>
                )}
                {!closed && (
                  <p className={cellSubClass}>
                    Hallid numbrid on arvutatud seni kaalutud koormatest ja muutuvad. Kui põllu kõik koormad on põlluga märgitud, pane linnuke „Põld kaalutud“: siis selgub selle põllu saagikus kohe.
                  </p>
                )}
              </section>

              <section className={lotSectionClass}>
                <h4>Koristuskanded</h4>
                <Table scroll="sm" bordered>
                  <TableHeader>
                    <TableRow><TableHead>Kuupäev</TableHead><TableHead>Põld</TableHead><TableHead numeric>Punkreid</TableHead><TableHead numeric>Tonnid</TableHead><TableHead>Finants</TableHead></TableRow>
                  </TableHeader>
                  <TableBody>
                    {lot.entries.length === 0 && <TableEmpty colSpan={5}>Kandeid pole.</TableEmpty>}
                    {lot.entries.map((e) => (
                      <TableRow key={e.id}>
                        <TableCell>{formatDate(e.date)}</TableCell>
                        <TableCell wrap>{e.fieldName}</TableCell>
                        <TableCell numeric>{e.bunkers == null ? '–' : fmtBunkers(e.bunkers)}</TableCell>
                        <TableCell numeric>
                          {e.manual && <span className={tableMutedClass} title="Tonnid sisestatud käsitsi">käsitsi </span>}
                          {!e.manual && !(e.tonnes != null && e.tonnes > 0) ? <span className={tableMutedClass}>kaalumata</span> : formatQty(e.tonnes ?? 0)}
                        </TableCell>
                        <TableCell>{e.financeStatus ? FINANCE_STATUS_LABEL[e.financeStatus as FinanceStatus] : ''}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </section>

              <section className={lotSectionClass}>
                <h4>Kaalumised</h4>
                <Table scroll="sm" bordered>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Kuupäev</TableHead><TableHead>Saateleht</TableHead><TableHead>Ladu</TableHead><TableHead>Põld</TableHead>
                      <TableHead numeric>Märg, t</TableHead><TableHead numeric>Niiskus, %</TableHead><TableHead numeric>Puhas, t</TableHead>
                      <TableHead>Märkus ja kvaliteet</TableHead><TableHead actions><span className="sr-only">Tegevused</span></TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {lot.weighings.length === 0 && <TableEmpty colSpan={9}>Kaalumisi pole.</TableEmpty>}
                    {lot.weighings.map((w) => (
                      <React.Fragment key={w.id}>
                        <TableRow>
                          <TableCell>{formatDate(w.date)}</TableCell>
                          <TableCell>{w.load ? <>{w.load.waybillNo}{w.load.vehicleNo && <div className={cellSubClass}>{w.load.vehicleNo}</div>}</> : '–'}</TableCell>
                          <TableCell>{w.warehouseName}</TableCell>
                          <TableCell wrap>
                            {w.fields.length === 0 ? <span className={tableMutedClass}>teadmata</span>
                              : w.fields.map((f) => `${f.fieldName}${w.fields.length > 1 ? ` (${fmtBunkers(f.bunkers ?? 0)} p)` : ''}`).join(', ')}
                          </TableCell>
                          <TableCell numeric>{w.load ? formatQty(w.load.wetTonnes) : '–'}</TableCell>
                          <TableCell numeric>{w.load?.moisturePct == null ? '–' : formatQty(w.load.moisturePct)}</TableCell>
                          <TableCell numeric>{formatQty(w.tonnes)}</TableCell>
                          <TableCell wrap>
                            {[w.load?.goodsDetail, w.notes].filter(Boolean).join(' · ')}
                            {w.load && <div className={cellSubClass}>{qualityText(w.load.quality)}</div>}
                          </TableCell>
                          <TableCell actions>
                            {!closed && (
                              <>
                                <Button type="button" variant="ghost" size="icon-sm" title={w.load ? 'Muuda põldu' : 'Muuda'} aria-label={w.load ? 'Muuda põldu' : 'Muuda kaalumist'} disabled={busy}
                                  onClick={() => startEdit(w)}><Pencil size={14} /></Button>
                                {w.load && (
                                  <Button type="button" variant="ghost" size="icon-sm" title="Viidi salvest (varasem saak, mitte selle partii saak)" aria-label="Viidi salvest" disabled={busy}
                                    onClick={() => { setEditW(null); setEditFields(null); setToStore({ id: w.id, fromId: '' }); }}><ArchiveRestore size={14} /></Button>
                                )}
                                <Button type="button" variant="danger-ghost" size="icon-sm" title="Kustuta" aria-label="Kustuta kaalumine" disabled={busy}
                                  onClick={() => void removeWeighing(w)}><Trash2 size={14} /></Button>
                              </>
                            )}
                          </TableCell>
                        </TableRow>
                        {toStore?.id === w.id && !closed && (
                          <TableRow>
                            <TableCell colSpan={9}>
                              <form className={cn(lotAddClass, 'grid-cols-[minmax(0,1fr)_auto]')} onSubmit={saveToStore}>
                                <Field label="Koorem viidi salvest — vali ladu, kus vili seisis" htmlFor="hl-ts-wh" hint="Kaalumine eemaldatakse partiist (ei lähe saagi arvestusse) ja asemele tuleb laoülekanne sellest laost Kevili lattu.">
                                  <Select id="hl-ts-wh" required placeholder="– vali –" value={toStore.fromId} onValueChange={(fromId) => setToStore({ ...toStore, fromId })}
                                    options={activeWarehouses.filter((x) => x.id !== w.warehouseId).map((x) => ({ value: x.id, label: x.name }))} />
                                </Field>
                                <div className="flex gap-2">
                                  <Button type="submit" size="sm" disabled={busy || !toStore.fromId}>Muuda laoülekandeks</Button>
                                  <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => setToStore(null)}>Tühista</Button>
                                </div>
                              </form>
                            </TableCell>
                          </TableRow>
                        )}
                        {editW?.id === w.id && !closed && (
                          <TableRow>
                            <TableCell colSpan={9}>
                              <form className={cn(lotAddClass, lotAddWeighingClass)} onSubmit={saveWeighing}>
                                <Field label="Kuupäev" htmlFor="hl-ew-date">
                                  <DateInput id="hl-ew-date" value={editW.date} onChange={(date) => setEditW({ ...editW, date })} required />
                                </Field>
                                <Field label="Kaal pärast kuivatamist" htmlFor="hl-ew-t">
                                  <NumberInput id="hl-ew-t" required decimals={6} end="t" value={editW.tonnes} onChange={(tonnes) => setEditW({ ...editW, tonnes })} />
                                </Field>
                                <Field label="Ladu" htmlFor="hl-ew-wh">
                                  <Select id="hl-ew-wh" required value={editW.warehouseId} onValueChange={(warehouseId) => setEditW({ ...editW, warehouseId })}
                                    options={warehouses.filter((x) => (x.isActive && !x.fieldId) || x.id === editW.warehouseId).map((x) => ({ value: x.id, label: x.name }))} />
                                </Field>
                                <Field label="Põld (kui on teada)" htmlFor="hl-ew-field">
                                  <WeighingFieldsInput size="md" id="hl-ew-field" value={editW.fields} onChange={(fields) => setEditW({ ...editW, fields })} options={fieldOptions} disabled={busy} />
                                </Field>
                                <Field label="Märkus" htmlFor="hl-ew-notes">
                                  <Input id="hl-ew-notes" value={editW.notes} onChange={(e) => setEditW({ ...editW, notes: e.target.value })} />
                                </Field>
                                <div className="flex gap-2">
                                  <Button type="submit" variant="primary" size="sm" disabled={busy}>Salvesta</Button>
                                  <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => setEditW(null)}>Loobu</Button>
                                </div>
                              </form>
                            </TableCell>
                          </TableRow>
                        )}
                        {editFields?.id === w.id && !closed && (
                          <TableRow>
                            <TableCell colSpan={9}>
                              <div className="flex max-w-xl items-end gap-2">
                                <Field label="Koorma põld" className="flex-1">
                                  <WeighingFieldsInput value={editFields.value} onChange={(value) => setEditFields({ id: w.id, value })} options={fieldOptions} disabled={busy} />
                                </Field>
                                <Button type="button" variant="primary" size="sm" disabled={busy} onClick={saveFields}>Salvesta</Button>
                                <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => setEditFields(null)}>Loobu</Button>
                              </div>
                            </TableCell>
                          </TableRow>
                        )}
                      </React.Fragment>
                    ))}
                  </TableBody>
                </Table>
                {/* Kaalumise muutmise ajal lisamise vormi ei näidata (muidu pole selge, mida täidetakse) */}
                {!closed && !editW && !editFields && (
                  <form className={cn(lotAddClass, lotAddWeighingClass)} onSubmit={addWeighing}>
                    <Field label="Kuupäev" htmlFor="hl-w-date">
                      <DateInput id="hl-w-date" value={wDate} onChange={setWDate} required />
                    </Field>
                    <Field label="Kaal pärast kuivatamist" htmlFor="hl-w-t">
                      <NumberInput id="hl-w-t" required decimals={6} end="t" value={wTonnes} onChange={setWTonnes} />
                    </Field>
                    <Field label="Ladu" htmlFor="hl-w-wh">
                      <Select id="hl-w-wh" required value={wWarehouse || lot.warehouseId} onValueChange={setWWarehouse}
                        options={warehouses.filter((w) => (w.isActive && !w.fieldId) || w.id === lot.warehouseId).map((w) => ({ value: w.id, label: w.name }))} />
                    </Field>
                    <Field label="Põld (kui on teada)" htmlFor="hl-w-field">
                      <WeighingFieldsInput size="md" id="hl-w-field" value={wFields} onChange={setWFields} options={fieldOptions} />
                    </Field>
                    <Field label="Märkus" htmlFor="hl-w-notes">
                      <Input id="hl-w-notes" value={wNotes} onChange={(e) => setWNotes(e.target.value)} />
                    </Field>
                    <Button type="submit" size="sm" disabled={busy}>Lisa kaalumine</Button>
                  </form>
                )}
              </section>

              <section className={lotSectionClass}>
                <h4>Kuivatuskulud</h4>
                <Table scroll="sm" bordered>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Kuupäev</TableHead><TableHead>Artikkel</TableHead><TableHead numeric>Kogus</TableHead><TableHead numeric>Ühikuhind</TableHead><TableHead numeric>Summa</TableHead>
                      <TableHead actions><span className="sr-only">Tegevused</span></TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {lot.costs.length === 0 && <TableEmpty colSpan={6}>Kuivatuskulusid pole.</TableEmpty>}
                    {lot.costs.map((c) => (
                      <TableRow key={c.id}>
                        <TableCell>{formatDate(c.date)}</TableCell>
                        <TableCell wrap>{c.articleName}</TableCell>
                        <TableCell numeric>{formatQty(c.quantity)} {c.unit}</TableCell>
                        <TableCell numeric>{c.unitPrice == null ? <span className={tableMutedClass}>hindamata</span> : fmtEur(c.unitPrice)}</TableCell>
                        <TableCell numeric>{c.total == null ? <span className={tableMutedClass}>hindamata</span> : fmtEur(c.total)}</TableCell>
                        <TableCell actions>
                          <Button type="button" variant="danger-ghost" size="icon-sm" title="Kustuta" aria-label="Kustuta kuivatuskulu" disabled={busy}
                            onClick={() => void run(async () => { await api.deleteHarvestLotCost(lot.id, c.id); })}><Trash2 size={14} /></Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
                <form className={cn(lotAddClass, lotAddCostClass)} onSubmit={addCost}>
                  <Field label="Kuupäev" htmlFor="hl-c-date">
                    <DateInput id="hl-c-date" value={cDate} onChange={setCDate} required />
                  </Field>
                  <Field label="Artikkel" htmlFor="hl-c-art">
                    <Select id="hl-c-art" required placeholder="– vali –" value={cArticle} onValueChange={setCArticle}
                      options={dryingArticles.map((a) => ({ value: a.id, label: `${a.name} (${a.unit})` }))} />
                  </Field>
                  <Field label="Kogus" htmlFor="hl-c-qty">
                    <NumberInput id="hl-c-qty" required decimals={6} value={cQty} onChange={setCQty} />
                  </Field>
                  <Field label="Märkus" htmlFor="hl-c-notes">
                    <Input id="hl-c-notes" value={cNotes} onChange={(e) => setCNotes(e.target.value)} />
                  </Field>
                  <Button type="submit" size="sm" disabled={busy}>Lisa kulu</Button>
                </form>
              </section>
            </>
          )}
        </DialogBody>
        {lot && (
          <DialogFooter>
            {lot.entries.length === 0 && (
              <Button type="button" variant="ghost" disabled={busy} onClick={() => void removeLot()}>Kustuta partii</Button>
            )}
            {closed
              ? <Button type="button" disabled={busy} onClick={() => void run(async () => { await api.reopenHarvestLot(lot.id); })}>Ava uuesti</Button>
              : <Button type="button" variant="primary" disabled={busy} onClick={() => void closeLot()}>Kultuur koristatud ja kaalutud</Button>}
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  );
};
