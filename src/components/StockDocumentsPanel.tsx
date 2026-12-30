// src/components/StockDocumentsPanel.tsx — laokannete register (finantsjuht ja admin)
import React, { useCallback, useEffect, useState } from 'react';
import { PackagePlus, PackageMinus, ArrowRightLeft, ClipboardCheck, Pencil, Trash2 } from 'lucide-react';
import { api } from '../services/api';
import { startLoad } from '../services/backgroundLoad';
import { formatDate } from '../services/dateFormat';
import { confirmDialog, alertDialog } from './ConfirmDialog';
import { warehouseFilterOptions } from './WarehouseOptions';
import { StockDocumentDialog } from './StockDocumentDialog';
import { InventoryDialog } from './InventoryDialog';
import type { Article } from '../types/fieldWork';
import type { RelatedParty } from '../types/party';
import type { StockDocument, StockDocumentFilter, StockDocumentKind, Warehouse } from '../types/stock';
import { STOCK_DOC_KIND_LABEL, WRITE_OFF_REASON_LABEL } from '../types/stock';
import { Badge, Button, Table, TableBody, TableCell, TableEmpty, TableHead, TableHeader, TableRow, DateInput, FilterClear, FilterSelect, SearchInput } from './ui';
import { registerActionsBarClass, registerIoButtonsClass, tableMutedClass, cellBadgeLeadClass } from './ui/variants';

const fmtEur = (n: number) => n.toLocaleString('et-EE', { style: 'currency', currency: 'EUR' });
const errorText = (err: unknown) => (err instanceof Error ? err.message : 'Toiming ebaõnnestus');

interface Props {
  warehouses: Warehouse[];
  articles: Article[];
  onChanged: () => void;
  onOpenSalesInvoice: (invoiceId: string) => void;
}

export const StockDocumentsPanel: React.FC<Props> = ({ warehouses, articles, onChanged, onOpenSalesInvoice }) => {
  const [docs, setDocs] = useState<StockDocument[]>([]);
  const [filter, setFilter] = useState<StockDocumentFilter>({});
  const [notesQuery, setNotesQuery] = useState('');
  const [suppliers, setSuppliers] = useState<RelatedParty[]>([]);
  const [form, setForm] = useState<{ kind: StockDocumentKind; initial: StockDocument | null } | null>(null);
  const canTransfer = warehouses.filter((w) => w.isActive).length >= 2;

  const reload = useCallback(async () => {
    try {
      setDocs(await api.getStockDocuments(filter));
    } catch (err) {
      alertDialog(errorText(err));
    }
  }, [filter]);

  useEffect(() => { void reload(); }, [reload]);
  useEffect(() => {
    return startLoad('tarnijad', () => api.getParties(), (ps) => setSuppliers(ps.filter((p) => p.roles.includes('SUPPLIER'))));
  }, []);

  const remove = async (d: StockDocument) => {
    if (!(await confirmDialog(`Kas kustutan laokande (${STOCK_DOC_KIND_LABEL[d.kind]}, ${formatDate(d.date)})?`))) return;
    try {
      await api.deleteStockDocument(d.id);
      await reload();
      onChanged();
    } catch (err) {
      alertDialog(errorText(err));
    }
  };

  // märkuse otsing tehakse laaditud kannetel (iga klahvivajutus ei käi serveris)
  const q = notesQuery.trim().toLocaleLowerCase('et');
  const shown = q ? docs.filter((d) => (d.notes ?? '').toLocaleLowerCase('et').includes(q)) : docs;

  // müügiarvest loodud kannet muudetakse ainult arve kaudu
  const edit = (d: StockDocument) => (d.salesInvoiceId ? onOpenSalesInvoice(d.salesInvoiceId) : setForm({ kind: d.kind, initial: d }));

  const party = (d: StockDocument) =>
    d.kind === 'RECEIPT' ? d.supplierName ?? '' : d.kind === 'WRITE_OFF' && d.writeOffReason ? WRITE_OFF_REASON_LABEL[d.writeOffReason] : '';

  return (
    <>
      <div className={registerActionsBarClass}>
        <FilterClear active={!!filter.kind} onClear={() => setFilter({ ...filter, kind: '' })}>
          <FilterSelect ariaLabel="Liik" value={filter.kind ?? ''} onChange={(v) => setFilter({ ...filter, kind: v as StockDocumentKind | '' })}
            options={[{ value: '', label: 'Kõik liigid' }, ...(Object.keys(STOCK_DOC_KIND_LABEL) as StockDocumentKind[]).map((k) => ({ value: k, label: STOCK_DOC_KIND_LABEL[k] }))]} />
        </FilterClear>
        <FilterClear active={!!filter.warehouseId} onClear={() => setFilter({ ...filter, warehouseId: '' })}>
          <FilterSelect ariaLabel="Ladu" value={filter.warehouseId ?? ''} onChange={(v) => setFilter({ ...filter, warehouseId: v })}
            options={[{ value: '', label: 'Kõik laod' }, ...warehouseFilterOptions(warehouses)]} />
        </FilterClear>
        <FilterClear active={!!filter.supplierId} onClear={() => setFilter({ ...filter, supplierId: '' })}>
          <FilterSelect ariaLabel="Tarnija" value={filter.supplierId ?? ''} onChange={(v) => setFilter({ ...filter, supplierId: v })}
            options={[{ value: '', label: 'Kõik tarnijad' }, ...suppliers.map((p) => ({ value: p.id, label: p.name }))]} />
        </FilterClear>
        <FilterClear active={!!filter.from} onClear={() => setFilter({ ...filter, from: '' })}>
          <DateInput value={filter.from ?? ''} onChange={(v) => setFilter({ ...filter, from: v })} />
        </FilterClear>
        <span>–</span>
        <FilterClear active={!!filter.to} onClear={() => setFilter({ ...filter, to: '' })}>
          <DateInput value={filter.to ?? ''} onChange={(v) => setFilter({ ...filter, to: v })} />
        </FilterClear>
        <SearchInput className="w-56" value={notesQuery} onChange={setNotesQuery} placeholder="Otsi märkusest…" aria-label="Otsi märkusest" />
        <div className={registerIoButtonsClass}>
          <Button variant="primary" size="sm" onClick={() => setForm({ kind: 'RECEIPT', initial: null })}><PackagePlus size={14} /><span>Arvele võtmine</span></Button>
          <Button size="sm" onClick={() => setForm({ kind: 'WRITE_OFF', initial: null })}><PackageMinus size={14} /><span>Mahakandmine</span></Button>
          <Button size="sm" onClick={() => setForm({ kind: 'TRANSFER', initial: null })} disabled={!canTransfer} title={canTransfer ? undefined : 'Ülekandeks on vaja vähemalt kahte aktiivset ladu'}><ArrowRightLeft size={14} /><span>Ülekanne</span></Button>
          <Button size="sm" onClick={() => setForm({ kind: 'INVENTORY', initial: null })}><ClipboardCheck size={14} /><span>Inventuur</span></Button>
        </div>
      </div>

      <Table scroll="fill" bordered>
        <TableHeader>
          <TableRow>
            <TableHead actions pin="start"><span className="sr-only">Muuda</span></TableHead>
            <TableHead>Kuupäev</TableHead>
            <TableHead>Liik</TableHead>
            <TableHead>Dokument</TableHead>
            <TableHead>Osapool</TableHead>
            <TableHead numeric>Ridu</TableHead>
            <TableHead numeric>Summa</TableHead>
            <TableHead>Ladu</TableHead>
            <TableHead>Märkus</TableHead>
            <TableHead actions><span className="sr-only">Kustuta</span></TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {shown.length === 0 && <TableEmpty colSpan={10}>Laokandeid pole.</TableEmpty>}
          {shown.map((d) => (
            <TableRow key={d.id} onClick={() => edit(d)}>
              <TableCell actions pin="start">
                <Button variant="ghost" size="icon-sm" title={d.salesInvoiceId ? 'Muuda müügiarve kaudu' : 'Muuda'} aria-label="Muuda" onClick={(e) => { e.stopPropagation(); edit(d); }}><Pencil size={14} /></Button>
              </TableCell>
              <TableCell>{formatDate(d.date)}</TableCell>
              <TableCell>{STOCK_DOC_KIND_LABEL[d.kind]}</TableCell>
              <TableCell>{d.documentNo ?? (d.salesInvoiceNo ? `Müügiarve ${d.salesInvoiceNo}` : '')}</TableCell>
              <TableCell wrap>{party(d)}</TableCell>
              <TableCell numeric>{d.lines.length}</TableCell>
              <TableCell numeric>
                {d.hasShortage && <Badge tone="warning" className={cellBadgeLeadClass} title="Osa ülekantud kogusest polnud lähtelaos hinnaga: maksumus jääb tühjaks">hindamata</Badge>}
                {fmtEur(d.total)}{d.hasUnpriced && <span className={tableMutedClass} title="Osa ridu on hindamata"> *</span>}
              </TableCell>
              <TableCell wrap>{d.kind === 'TRANSFER' ? `${d.warehouseName} → ${d.toWarehouseName}` : d.warehouseName}</TableCell>
              <TableCell wrap>{d.notes ?? ''}</TableCell>
              <TableCell actions>
                {!d.salesInvoiceId && <Button variant="danger-ghost" size="icon-sm" title="Kustuta" aria-label="Kustuta" onClick={(e) => { e.stopPropagation(); void remove(d); }}><Trash2 size={14} /></Button>}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>

      {form && form.kind === 'INVENTORY' && (
        <InventoryDialog
          initial={form.initial}
          warehouses={warehouses}
          articles={articles}
          onClose={() => setForm(null)}
          onSaved={() => { setForm(null); void reload(); onChanged(); }}
        />
      )}
      {form && form.kind !== 'INVENTORY' && (
        <StockDocumentDialog
          kind={form.kind}
          initial={form.initial}
          warehouses={warehouses}
          articles={articles}
          suppliers={suppliers}
          onClose={() => setForm(null)}
          onSaved={() => { setForm(null); void reload(); onChanged(); }}
        />
      )}
    </>
  );
};
