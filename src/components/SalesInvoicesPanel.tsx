// src/components/SalesInvoicesPanel.tsx — müügiarvete register (finantsjuht ja admin)
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Plus, Download, Pencil, Trash2 } from 'lucide-react';
import { api } from '../services/api';
import { trackLoad } from '../services/backgroundLoad';
import { formatDate } from '../services/dateFormat';
import { formatQty } from '../services/units';
import { quantitiesByUnit } from '../services/salesInvoiceRules';
import { confirmDialog, alertDialog } from './ConfirmDialog';
import { SalesInvoiceDialog } from './SalesInvoiceDialog';
import type { Article } from '../types/fieldWork';
import type { RelatedParty } from '../types/party';
import type { Warehouse } from '../types/stock';
import type { SalesInvoiceDto, SalesInvoiceFilter } from '../types/salesInvoice';
import { Button, Table, TableBody, TableCell, TableEmpty, TableFooter, TableHead, TableHeader, TableRow, DateInput, FilterClear, FilterSelect, SearchInput } from './ui';
import { registerActionsBarClass, registerIoButtonsClass } from './ui/variants';

const fmtEur = (n: number) => n.toLocaleString('et-EE', { style: 'currency', currency: 'EUR' });
const errorText = (err: unknown) => (err instanceof Error ? err.message : 'Toiming ebaõnnestus');
const csvCell = (v: string | number) => (typeof v === 'number' ? String(v) : `"${v.replace(/"/g, '""')}"`);

interface Props {
  articles: Article[];
  warehouses: Warehouse[];
  openInvoiceId?: string | null;   // laokandelt avatav arve
  onOpenInvoiceConsumed?: () => void;
  onChanged: () => void;           // laoseis muutus (arve salvestati/kustutati)
}

export const SalesInvoicesPanel: React.FC<Props> = ({ openInvoiceId, onOpenInvoiceConsumed, onChanged, articles, warehouses }) => {
  const [invoices, setInvoices] = useState<SalesInvoiceDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<SalesInvoiceFilter>({});
  const [searchText, setSearchText] = useState('');
  const [buyers, setBuyers] = useState<RelatedParty[]>([]);
  // avatud arve (null = uus); dialoogi renderdab müügiarve vormi komponent
  const [form, setForm] = useState<{ initial: SalesInvoiceDto | null } | null>(null);

  // otsing läheb serverisse 300 ms viivitusega
  useEffect(() => {
    const t = setTimeout(() => setFilter((f) => ((f.q ?? '') === searchText.trim() ? f : { ...f, q: searchText.trim() })), 300);
    return () => clearTimeout(t);
  }, [searchText]);

  const reload = useCallback(async () => {
    try {
      setInvoices(await api.getSalesInvoices(filter));
    } catch (err) {
      alertDialog(errorText(err));
    } finally {
      setLoading(false);
    }
  }, [filter]);
  useEffect(() => { void reload(); }, [reload]);

  const loadBuyers = useCallback(() => {
    void trackLoad('buyers', 'ostjad', () => api.getParties(), (ps) => setBuyers(ps.filter((p) => p.roles.includes('CUSTOMER'))));
  }, []);
  useEffect(() => { loadBuyers(); }, [loadBuyers]);

  // laokandelt tulnud arve avamine
  useEffect(() => {
    if (!openInvoiceId) return;
    api.getSalesInvoice(openInvoiceId).then((inv) => setForm({ initial: inv })).catch((err) => alertDialog(errorText(err)));
    onOpenInvoiceConsumed?.();
  }, [openInvoiceId, onOpenInvoiceConsumed]);

  const remove = async (inv: SalesInvoiceDto) => {
    if (!(await confirmDialog(`Kas kustutan müügiarve ${inv.invoiceNo}? Arve laokanded kustutatakse ka ja kaup läheb lattu tagasi.`))) return;
    try {
      await api.deleteSalesInvoice(inv.id);
      await reload();
      onChanged();
    } catch (err) {
      alertDialog(errorText(err));
    }
  };

  const totals = useMemo(() => ({
    quantities: quantitiesByUnit(invoices.flatMap((i) => i.quantities.map((q) => ({ unit: q.unit, qty: q.qty })))),
    net: Math.round(invoices.reduce((s, i) => s + i.totalNet, 0) * 100) / 100
  }), [invoices]);

  const exportCsv = () => {
    const headers = ['Arve nr', 'Kuupäev', 'Maksetähtaeg', 'Ostja', 'Müüdud kaubad', 'Kogus', 'Summa KM-ta', 'Lepingu nr', 'Fakt. leping', 'Märkused'];
    const rows = invoices.map((i) => [
      i.invoiceNo, formatDate(i.date), i.dueDate ? formatDate(i.dueDate) : '', i.buyerName, i.articleNames.join(', '),
      i.quantities.map((q) => `${formatQty(q.qty)} ${q.unit}`).join('; '), i.totalNet, i.contractNo ?? '', i.factoringContractNo ?? '', i.notes ?? ''
    ].map(csvCell).join(','));
    const blob = new Blob(['﻿' + [headers.map(csvCell).join(','), ...rows].join('\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'teris_muugiarved.csv';
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <>
      <div className={registerActionsBarClass}>
        <FilterClear active={!!filter.buyerId} onClear={() => setFilter({ ...filter, buyerId: '' })}>
          <FilterSelect ariaLabel="Ostja" value={filter.buyerId ?? ''} onChange={(v) => setFilter({ ...filter, buyerId: v })}
            options={[{ value: '', label: 'Kõik ostjad' }, ...buyers.map((p) => ({ value: p.id, label: p.name }))]} />
        </FilterClear>
        <FilterClear active={!!filter.articleId} onClear={() => setFilter({ ...filter, articleId: '' })}>
          <FilterSelect ariaLabel="Artikkel" value={filter.articleId ?? ''} onChange={(v) => setFilter({ ...filter, articleId: v })}
            options={[{ value: '', label: 'Kõik artiklid' }, ...[...articles].sort((a, b) => a.name.localeCompare(b.name, 'et')).map((a) => ({ value: a.id, label: a.name }))]} />
        </FilterClear>
        <FilterClear active={!!filter.from} onClear={() => setFilter({ ...filter, from: '' })}>
          <DateInput value={filter.from ?? ''} onChange={(v) => setFilter({ ...filter, from: v })} />
        </FilterClear>
        <span>–</span>
        <FilterClear active={!!filter.to} onClear={() => setFilter({ ...filter, to: '' })}>
          <DateInput value={filter.to ?? ''} onChange={(v) => setFilter({ ...filter, to: v })} />
        </FilterClear>
        <SearchInput className="w-64" value={searchText} onChange={setSearchText} placeholder="Otsi arve nr või märkusest…" aria-label="Otsi arve nr või märkusest" />
        <div className={registerIoButtonsClass}>
          <Button size="sm" onClick={exportCsv} title="Ekspordi müügiarved CSV failina"><Download size={14} /><span>Ekspordi CSV</span></Button>
          <Button variant="primary" size="sm" onClick={() => setForm({ initial: null })}><Plus size={14} /><span>Uus müügiarve</span></Button>
        </div>
      </div>

      <Table scroll="fill" bordered className="[&>tfoot>tr>td]:border-t">
        <TableHeader>
          <TableRow>
            <TableHead actions pin="start"><span className="sr-only">Muuda</span></TableHead>
            <TableHead>Arve nr</TableHead>
            <TableHead>Kuupäev</TableHead>
            <TableHead>Maksetähtaeg</TableHead>
            <TableHead>Ostja</TableHead>
            <TableHead>Müüdud kaubad</TableHead>
            <TableHead numeric>Kogus</TableHead>
            <TableHead numeric>Summa KM-ta</TableHead>
            <TableHead>Lepingu nr</TableHead>
            <TableHead>Fakt. leping</TableHead>
            <TableHead>Märkused</TableHead>
            <TableHead actions><span className="sr-only">Kustuta</span></TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {!loading && invoices.length === 0 && <TableEmpty colSpan={12}>Müügiarveid pole.</TableEmpty>}
          {invoices.map((i) => (
            <TableRow key={i.id} onClick={() => setForm({ initial: i })}>
              <TableCell actions pin="start">
                <Button variant="ghost" size="icon-sm" title="Muuda" aria-label="Muuda" onClick={(e) => { e.stopPropagation(); setForm({ initial: i }); }}><Pencil size={14} /></Button>
              </TableCell>
              <TableCell>{i.invoiceNo}</TableCell>
              <TableCell>{formatDate(i.date)}</TableCell>
              <TableCell>{i.dueDate ? formatDate(i.dueDate) : ''}</TableCell>
              <TableCell wrap>{i.buyerName}</TableCell>
              <TableCell wrap>{i.articleNames.join(', ')}</TableCell>
              <TableCell numeric>{i.quantities.map((q) => <div key={q.unit}>{formatQty(q.qty)} {q.unit}</div>)}</TableCell>
              <TableCell numeric>{fmtEur(i.totalNet)}</TableCell>
              <TableCell>{i.contractNo ?? ''}</TableCell>
              <TableCell>{i.factoringContractNo ?? ''}</TableCell>
              <TableCell wrap>{i.notes ?? ''}</TableCell>
              <TableCell actions>
                <Button variant="danger-ghost" size="icon-sm" title="Kustuta" aria-label="Kustuta" onClick={(e) => { e.stopPropagation(); void remove(i); }}><Trash2 size={14} /></Button>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
        {invoices.length > 0 && (
          <TableFooter sticky>
            <TableRow>
              <TableCell actions pin="start" className="z-3!" />
              <TableCell colSpan={5}><strong>Kokku</strong></TableCell>
              <TableCell numeric>
                {totals.quantities.length === 0 ? <strong>–</strong>
                  : totals.quantities.map((t) => <div key={t.unit}><strong>{formatQty(t.qty)} {t.unit}</strong></div>)}
              </TableCell>
              <TableCell numeric><strong>{fmtEur(totals.net)}</strong></TableCell>
              <TableCell colSpan={3} />
              <TableCell actions className="z-3!" />
            </TableRow>
          </TableFooter>
        )}
      </Table>

      {form && (
        <SalesInvoiceDialog
          initial={form.initial}
          articles={articles}
          warehouses={warehouses}
          buyers={buyers}
          onClose={() => setForm(null)}
          onSaved={() => { setForm(null); void reload(); loadBuyers(); onChanged(); }}
        />
      )}
    </>
  );
};
