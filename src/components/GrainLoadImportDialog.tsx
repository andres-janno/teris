// src/components/GrainLoadImportDialog.tsx — Kevili koormate import: fail → eelvaade (partii, põld, kust tuli) → kaalumised ja laoülekanded
import React, { useMemo, useRef, useState } from 'react';
import { AlertCircle, Check, FileSpreadsheet, RefreshCw, UploadCloud } from 'lucide-react';
import { api } from '../services/api';
import { formatDate } from '../services/dateFormat';
import { formatQty } from '../services/units';
import type { GrainLoadImportResult, GrainLoadLotOption, GrainLoadPreview, GrainLoadRow } from '../types/grainLoad';
import type { Warehouse } from '../types/stock';
import { WeighingFieldsInput, weighingFieldsError, type WeighingFieldValue } from './WeighingFieldsInput';
import {
  Alert, Button, Checkbox, Dialog, DialogBody, DialogContent, DialogFooter, DialogHeader, Dropzone, Field, Select,
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow, dropzoneIconClass, dropzoneStateClass, fileReuploadHintClass
} from './ui';
import { cellSubClass } from './ui/variants';

const FIELD = 'FIELD'; // põllult või kuivatist (kaalumata vili); muu väärtus = salve (lao) id, kus vili on juba kaalutud
const errorText = (err: unknown) => (err instanceof Error ? err.message : 'Toiming ebaõnnestus');

interface Choice { lotId: string; source: string; fields: WeighingFieldValue[] }

interface Props {
  warehouses: Warehouse[];
  onClose: () => void;
  onImported: () => void;
}

const yearOf = (l: GrainLoadRow) => Number(l.date.slice(0, 4));
/** Põllult tulnud koorem läheb sama aasta partiisse; oma salvest võib viia ka eelmise aasta vilja. */
const lotsFor = (preview: GrainLoadPreview, l: GrainLoadRow, source: string): GrainLoadLotOption[] =>
  (preview.lots[l.waybillNo] ?? []).filter((o) => source !== FIELD || o.year === yearOf(l));
const onlyLot = (lots: GrainLoadLotOption[]) => (lots.length === 1 ? lots[0].id : '');

export const GrainLoadImportDialog: React.FC<Props> = ({ warehouses, onClose, onImported }) => {
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loads, setLoads] = useState<GrainLoadRow[]>([]); // ainult uued koormad
  const [skipped, setSkipped] = useState(0);
  const [preview, setPreview] = useState<GrainLoadPreview | null>(null);
  const [choices, setChoices] = useState<Record<string, Choice>>({});
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [warehouseId, setWarehouseId] = useState('');
  const [result, setResult] = useState<GrainLoadImportResult | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const stores = warehouses.filter((w) => w.isActive && !w.fieldId);

  const readFile = async (file: File) => {
    setError(null);
    setResult(null);
    setPreview(null);
    setBusy(true);
    try {
      if (!/\.xlsx?$/i.test(file.name)) throw new Error('Vali Kevili sissetulekute Exceli fail (.xlsx)');
      const { parseGrainLoadFile } = await import('../services/grainLoadWorkbook');
      const rows = parseGrainLoadFile(await file.arrayBuffer());
      const p = await api.previewGrainLoads(rows);
      const known = new Set(p.imported);
      const fresh = rows.filter((r) => !known.has(r.waybillNo));
      setLoads(fresh);
      setSkipped(rows.length - fresh.length);
      setChecked(new Set());
      setWarehouseId((prev) => prev || (stores.some((w) => w.id === p.warehouseId) ? p.warehouseId! : ''));
      // „Kodulaost“ koormal jääb salv kasutaja valida
      setChoices(Object.fromEntries(fresh.map((l) => {
        const source = l.fromStore ? '' : FIELD;
        return [l.waybillNo, { source, lotId: onlyLot(lotsFor(p, l, source)), fields: [] }];
      })));
      setPreview(p);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = ''; // sama faili saab uuesti valida
    }
  };

  /** Muudab ühte või mitut koormat; partii, mis koormale ei sobi, jääb muutmata */
  const change = (ids: string[], patch: Partial<Choice>) => {
    if (!preview) return;
    setChoices((prev) => {
      const next = { ...prev };
      for (const l of loads) {
        if (!ids.includes(l.waybillNo)) continue;
        const c = { ...next[l.waybillNo] };
        if (patch.source !== undefined) c.source = patch.source;
        const lots = lotsFor(preview, l, c.source);
        if (patch.lotId !== undefined && (!patch.lotId || lots.some((o) => o.id === patch.lotId))) c.lotId = patch.lotId;
        if (!lots.some((o) => o.id === c.lotId)) c.lotId = patch.lotId === '' ? '' : onlyLot(lots);
        if (patch.fields) c.fields = patch.fields;
        const known = lots.find((o) => o.id === c.lotId)?.fields ?? [];
        c.fields = c.source === FIELD ? c.fields.filter((f) => known.some((k) => k.fieldSeasonId === f.fieldSeasonId)) : [];
        next[l.waybillNo] = c;
      }
      return next;
    });
  };

  const ready = loads.filter((l) => choices[l.waybillNo]?.lotId && choices[l.waybillNo].source);
  const totals = useMemo(() => {
    const m = new Map<string, { count: number; wet: number; net: number }>();
    for (const l of loads) {
      const t = m.get(l.goods) ?? { count: 0, wet: 0, net: 0 };
      m.set(l.goods, { count: t.count + 1, wet: t.wet + l.wetTonnes, net: t.net + l.netTonnes });
    }
    return [...m];
  }, [loads]);

  const picked = loads.filter((l) => checked.has(l.waybillNo));
  const pickedIds = picked.map((l) => l.waybillNo);
  const bulkLots = preview ? [...new Map(picked.flatMap((l) => lotsFor(preview, l, choices[l.waybillNo].source)).map((o) => [o.id, o])).values()] : [];
  const bulkFields = [...new Map(bulkLots.filter((o) => picked.some((l) => choices[l.waybillNo].lotId === o.id)).flatMap((o) => o.fields).map((f) => [f.fieldSeasonId, f])).values()];
  /** Salvena pakutakse ainult ladu, kus koorma kultuuri kaalutud vilja on (ja mis pole Kevili ladu ise) */
  const sourceOptions = (rows: GrainLoadRow[]) => {
    const have = new Set(preview ? rows.flatMap((l) => (preview.lots[l.waybillNo] ?? []).flatMap((o) => o.storeIds)) : []);
    return [
      { value: FIELD, label: 'Põllult või kuivatist (kaalumata)' },
      ...stores.filter((w) => w.id !== warehouseId && have.has(w.id)).map((w) => ({ value: w.id, label: w.name, group: 'Oma salvest (juba kaalutud)' }))
    ];
  };
  const lotLabel = (o: GrainLoadLotOption) => `${o.name}${o.closed ? ' (suletud)' : ''}`;

  const submit = async () => {
    setError(null);
    if (!warehouseId) return setError('Vali ladu, kuhu koormad Kevilis jõudsid');
    for (const l of ready) {
      const bad = weighingFieldsError(choices[l.waybillNo].fields);
      if (bad) return setError(`Saateleht ${l.waybillNo}: ${bad}`);
      if (choices[l.waybillNo].source === warehouseId) return setError(`Saateleht ${l.waybillNo}: salv ja Kevili ladu ei saa olla sama`);
    }
    setBusy(true);
    try {
      const r = await api.importGrainLoads(warehouseId, ready.map((l) => {
        const c = choices[l.waybillNo];
        return c.source === FIELD
          ? { ...l, source: 'FIELD' as const, lotId: c.lotId, fromWarehouseId: null, fields: c.fields }
          : { ...l, source: 'STORE' as const, lotId: c.lotId, fromWarehouseId: c.source, fields: [] };
      }));
      setResult(r);
      setPreview(null);
      onImported();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent size={preview && loads.length ? 'full' : 'md'} dismissible={!busy}>
        <DialogHeader icon={<UploadCloud size={20} />} title="Impordi Kevili koormad" description="Kevili sissetulekute Exceli fail, leht „Lõpetatud koormad“. Arvesse läheb puhas kaal." />
        <DialogBody className="[&>*]:shrink-0">
          <Dropzone dragging={dragging} hasFile={!!preview || !!result}
            onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => { e.preventDefault(); setDragging(false); const f = e.dataTransfer.files?.[0]; if (f && !busy) void readFile(f); }}
            onClick={() => { if (!busy) fileRef.current?.click(); }}>
            <input ref={fileRef} type="file" accept=".xlsx,.xls" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void readFile(f); }} />
            {busy ? (
              <div className={dropzoneStateClass}><RefreshCw size={28} className="animate-spin" /><p>{preview ? 'Salvestan koormaid…' : 'Loen faili…'}</p></div>
            ) : result ? (
              <div className={dropzoneStateClass}>
                <Check size={28} />
                <h4>Imporditud: {result.weighings} kaalumist{result.transfers ? ` ja ${result.transfers} laoülekannet` : ''}</h4>
                <span className={fileReuploadHintClass}>Klõpsa siia järgmise faili valimiseks</span>
              </div>
            ) : preview ? (
              <div className={dropzoneStateClass}>
                <FileSpreadsheet size={28} />
                <h4>{loads.length ? `Uusi koormaid: ${loads.length}` : 'Uusi koormaid pole'}{skipped ? `, juba imporditud: ${skipped}` : ''}</h4>
                <span className={fileReuploadHintClass}>Klõpsa siia teise faili valimiseks</span>
              </div>
            ) : (
              <div className={dropzoneStateClass}><UploadCloud size={36} className={dropzoneIconClass} /><h4>Lohista Kevili fail siia</h4><p>või klõpsa faili valimiseks arvutist</p></div>
            )}
          </Dropzone>

          {error && <Alert tone="error" role="alert"><AlertCircle size={18} /><span>{error}</span></Alert>}

          {preview && loads.length > 0 && (
            <>
              <div className="flex flex-wrap items-end justify-between gap-3">
                <Field label="Ladu, kuhu koormad jõudsid *" htmlFor="gl-wh" className="w-64">
                  <Select id="gl-wh" placeholder="– vali –" value={warehouseId} onValueChange={setWarehouseId} options={stores.map((w) => ({ value: w.id, label: w.name }))} />
                </Field>
                <div className="flex flex-col items-end gap-0.5 text-sm">
                  {totals.map(([goods, t]) => (
                    <span key={goods}>{goods}: {t.count} koormat, märg {formatQty(t.wet)} t, <strong>puhas {formatQty(t.net)} t</strong></span>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 rounded-md border border-dashed border-border px-3 py-2 text-sm">
                <span>{picked.length ? `Märgitud ${picked.length} koormale:` : 'Märgi read, et määrata mitmele koormale korraga'}</span>
                {picked.length > 0 && (
                  <>
                    <Select size="sm" className="w-52" aria-label="Määra kust tuli" placeholder="Kust tuli…" value="" onValueChange={(v) => change(pickedIds, { source: v })} options={sourceOptions(picked)} />
                    <Select size="sm" className="w-52" aria-label="Määra saagipartii" placeholder="Saagipartii…" value="" onValueChange={(v) => change(pickedIds, { lotId: v })}
                      options={bulkLots.map((o) => ({ value: o.id, label: lotLabel(o) }))} />
                    <Select size="sm" className="w-52" aria-label="Määra põld" placeholder="Põld…" value="" disabled={!bulkFields.length}
                      onValueChange={(v) => change(pickedIds, { fields: [{ fieldSeasonId: Number(v), bunkers: null }] })}
                      options={bulkFields.map((f) => ({ value: String(f.fieldSeasonId), label: f.label }))} />
                  </>
                )}
              </div>

              <Table scroll="md" bordered dense>
                <TableHeader>
                  <TableRow>
                    <TableHead>
                      <Checkbox aria-label="Märgi kõik" checked={picked.length === loads.length} onCheckedChange={(on) => setChecked(new Set(on ? loads.map((l) => l.waybillNo) : []))} />
                    </TableHead>
                    <TableHead>Kuupäev</TableHead><TableHead>Saateleht</TableHead><TableHead>Kaup</TableHead>
                    <TableHead numeric>Märg, t</TableHead><TableHead numeric>Niiskus, %</TableHead><TableHead numeric>Puhas, t</TableHead>
                    <TableHead>Kust tuli</TableHead><TableHead>Saagipartii</TableHead><TableHead>Põld</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {loads.map((l) => {
                    const c = choices[l.waybillNo];
                    const lots = lotsFor(preview, l, c.source);
                    const lot = lots.find((o) => o.id === c.lotId);
                    const id = l.waybillNo;
                    return (
                      <TableRow key={id} selected={checked.has(id)}>
                        <TableCell>
                          <Checkbox aria-label={`Märgi saateleht ${id}`} checked={checked.has(id)}
                            onCheckedChange={(on) => setChecked((prev) => { const next = new Set(prev); if (on) next.add(id); else next.delete(id); return next; })} />
                        </TableCell>
                        <TableCell>{formatDate(l.date)}</TableCell>
                        <TableCell>{id}{l.vehicleNo && <div className={cellSubClass}>{l.vehicleNo}</div>}</TableCell>
                        <TableCell>{l.goodsDetail ?? l.goods}</TableCell>
                        <TableCell numeric>{formatQty(l.wetTonnes)}</TableCell>
                        <TableCell numeric>{l.moisturePct == null ? '–' : formatQty(l.moisturePct)}</TableCell>
                        <TableCell numeric>{formatQty(l.netTonnes)}</TableCell>
                        <TableCell>
                          <Select size="sm" className="w-44" aria-label="Kust tuli" placeholder="– vali salv –" value={c.source} onValueChange={(v) => change([id], { source: v })} options={sourceOptions([l])} />
                        </TableCell>
                        <TableCell>
                          {lots.length === 0 ? <span className={cellSubClass}>Kultuuril pole koristuskandeid</span> : (
                            <Select size="sm" className="w-48" aria-label="Saagipartii" value={c.lotId} onValueChange={(v) => change([id], { lotId: v })}
                              options={[{ value: '', label: '– jäta välja –' }, ...lots.map((o) => ({ value: o.id, label: lotLabel(o) }))]} />
                          )}
                        </TableCell>
                        <TableCell className="w-72">
                          {c.source === FIELD
                            ? lot && <WeighingFieldsInput value={c.fields} onChange={(fields) => change([id], { fields })} options={lot.fields} />
                            : c.source && <span className={cellSubClass}>laoülekanne, saaki ei suurenda</span>}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </>
          )}
        </DialogBody>
        <DialogFooter>
          {preview && ready.length < loads.length && (
            <span className="mr-auto text-sm text-muted-foreground">{loads.length - ready.length} koormat jääb välja: partii või salv on valimata</span>
          )}
          <Button type="button" variant="ghost" disabled={busy} onClick={onClose}>{result ? 'Sulge' : 'Loobu'}</Button>
          {preview && loads.length > 0 && (
            <Button type="button" variant="primary" disabled={busy || !ready.length} onClick={() => void submit()}><Check size={16} /><span>Impordi {ready.length} koormat</span></Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
