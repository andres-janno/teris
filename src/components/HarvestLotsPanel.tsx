// src/components/HarvestLotsPanel.tsx — saagipartiide register (finantsõigusega)
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Plus, Pencil, Trash2, UploadCloud } from 'lucide-react';
import { api } from '../services/api';
import { formatQty } from '../services/units';
import { confirmDialog, alertDialog } from './ConfirmDialog';
import { HarvestLotDialog } from './HarvestLotDialog';
import { GrainLoadImportDialog } from './GrainLoadImportDialog';
import type { Article } from '../types/fieldWork';
import type { Warehouse } from '../types/stock';
import type { HarvestLotStatus, HarvestLotSummary } from '../types/harvestLot';
import { HARVEST_LOT_STATUS_LABEL } from '../types/harvestLot';
import { Button, Table, TableBody, TableCell, TableEmpty, TableHead, TableHeader, TableRow, FilterClear, FilterSelect } from './ui';
import { registerActionsBarClass, registerIoButtonsClass } from './ui/variants';

const errorText = (err: unknown) => (err instanceof Error ? err.message : 'Toiming ebaõnnestus');

interface Props {
  warehouses: Warehouse[];
  articles: Article[];
  onChanged: () => void;
}

export const HarvestLotsPanel: React.FC<Props> = ({ warehouses, articles, onChanged }) => {
  const [lots, setLots] = useState<HarvestLotSummary[]>([]);
  const [year, setYear] = useState('');
  const [status, setStatus] = useState<HarvestLotStatus | ''>('');
  const [knownYears, setKnownYears] = useState<number[]>([]);
  const [dialog, setDialog] = useState<{ lotId: string | null } | null>(null);
  const [importing, setImporting] = useState(false);

  const reload = useCallback(async () => {
    try {
      const rows = await api.getHarvestLots(year ? Number(year) : undefined);
      setLots(rows);
      setKnownYears((prev) => Array.from(new Set([...prev, ...rows.map((r) => r.seasonYear)])));
    } catch (err) {
      alertDialog(errorText(err));
    }
  }, [year]);

  useEffect(() => { void reload(); }, [reload]);

  const years = useMemo(() => {
    const now = new Date().getFullYear();
    const set = new Set<number>(knownYears);
    for (let y = now; y > now - 6; y--) set.add(y);
    return Array.from(set).sort((a, b) => b - a);
  }, [knownYears]);

  const shown = lots.filter((l) => !status || l.status === status);

  const remove = async (l: HarvestLotSummary) => {
    if (!(await confirmDialog(`Kas kustutan saagipartii "${l.name}"?`))) return;
    try {
      await api.deleteHarvestLot(l.id);
      await reload();
      onChanged();
    } catch (err) {
      alertDialog(errorText(err));
    }
  };

  return (
    <>
      <div className={registerActionsBarClass}>
        <FilterClear active={!!year} onClear={() => setYear('')}>
          <FilterSelect ariaLabel="Hooaeg" value={year} onChange={setYear}
            options={[{ value: '', label: 'Kõik hooajad' }, ...years.map((y) => ({ value: String(y), label: String(y) }))]} />
        </FilterClear>
        <FilterClear active={!!status} onClear={() => setStatus('')}>
          <FilterSelect ariaLabel="Staatus" value={status} onChange={(v) => setStatus(v as HarvestLotStatus | '')}
            options={[{ value: '', label: 'Kõik staatused' }, ...(Object.keys(HARVEST_LOT_STATUS_LABEL) as HarvestLotStatus[]).map((s) => ({ value: s, label: HARVEST_LOT_STATUS_LABEL[s] }))]} />
        </FilterClear>
        <div className={registerIoButtonsClass}>
          <Button size="sm" onClick={() => setImporting(true)}><UploadCloud size={14} /><span>Impordi Kevili koormad</span></Button>
          <Button variant="primary" size="sm" onClick={() => setDialog({ lotId: null })}><Plus size={14} /><span>Uus partii</span></Button>
        </div>
      </div>

      <Table scroll="fill" bordered>
        <TableHeader>
          <TableRow>
            <TableHead actions pin="start"><span className="sr-only">Muuda</span></TableHead>
            <TableHead>Nimi</TableHead>
            <TableHead>Kultuur</TableHead>
            <TableHead>Hooaeg</TableHead>
            <TableHead numeric>Punkreid</TableHead>
            <TableHead numeric>Kaalutud, t</TableHead>
            <TableHead numeric>Punkri kaal, t</TableHead>
            <TableHead>Staatus</TableHead>
            <TableHead numeric>Kandeid</TableHead>
            <TableHead actions><span className="sr-only">Kustuta</span></TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {shown.length === 0 && <TableEmpty colSpan={10}>Saagipartiisid pole.</TableEmpty>}
          {shown.map((l) => (
            <TableRow key={l.id} onClick={() => setDialog({ lotId: l.id })}>
              <TableCell actions pin="start">
                <Button variant="ghost" size="icon-sm" title="Muuda" aria-label="Muuda" onClick={(e) => { e.stopPropagation(); setDialog({ lotId: l.id }); }}><Pencil size={14} /></Button>
              </TableCell>
              <TableCell wrap>{l.name}</TableCell>
              <TableCell>{l.cropName}</TableCell>
              <TableCell>{l.seasonYear}</TableCell>
              <TableCell numeric>{l.bunkers.toLocaleString('et-EE')}</TableCell>
              <TableCell numeric>{formatQty(l.weighedTonnes)}</TableCell>
              <TableCell numeric>{l.bunkerTonnes == null ? '–' : formatQty(l.bunkerTonnes)}</TableCell>
              <TableCell>{HARVEST_LOT_STATUS_LABEL[l.status]}</TableCell>
              <TableCell numeric>{l.entryCount}</TableCell>
              <TableCell actions>
                {l.entryCount === 0 && <Button variant="danger-ghost" size="icon-sm" title="Kustuta" aria-label="Kustuta" onClick={(e) => { e.stopPropagation(); void remove(l); }}><Trash2 size={14} /></Button>}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>

      {importing && <GrainLoadImportDialog warehouses={warehouses} onClose={() => setImporting(false)} onImported={() => { void reload(); onChanged(); }} />}
      {dialog && (
        <HarvestLotDialog
          lotId={dialog.lotId}
          defaultYear={year ? Number(year) : new Date().getFullYear()}
          warehouses={warehouses}
          articles={articles}
          onClose={() => setDialog(null)}
          onSaved={(closeDialog) => { if (closeDialog) setDialog(null); void reload(); onChanged(); }}
        />
      )}
    </>
  );
};
