// src/components/SalesInvoiceDialog.tsx — müügiarve vorm: päis, read, kokkuvõte, manused ja PDF-ist täitmine
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Plus, Trash2, Receipt } from 'lucide-react';
import { api } from '../services/api';
import { todayTallinn } from '../services/dateFormat';
import { formatQty } from '../services/units';
import { invoiceTotals, quantitiesByUnit } from '../services/salesInvoiceRules';
import { alertDialog, confirmDialog } from './ConfirmDialog';
import { warehouseOptions } from './WarehouseOptions';
import { useAttachments } from './attachments/useAttachments';
import { AttachmentsPanel } from './attachments/AttachmentsPanel';
import type { AttachmentsController } from './attachments/useAttachments';
import type { Article } from '../types/fieldWork';
import type { RelatedParty } from '../types/party';
import type { Warehouse } from '../types/stock';
import type { EnrichedProposal, SalesInvoiceDto, SalesInvoiceInput } from '../types/salesInvoice';
import {
  Alert, Button, Dialog, DialogBody, DialogContent, DialogFooter, DialogForm, DialogHeader, Table, TableBody, TableCell, TableEmpty, TableHead, TableHeader, TableRow,
  DateInput, Field, FormGrid, Input, NumberInput, Select, Textarea
} from './ui';
import { stockDocAmountClass, stockDocQtyClass, tableMutedClass } from './ui/variants';

const fmtEur = (n: number) => n.toLocaleString('et-EE', { style: 'currency', currency: 'EUR' });
const round2 = (n: number) => Math.round(n * 100) / 100;
const errorText = (err: unknown, fallback: string) => (err instanceof Error ? err.message : fallback);

interface Row {
  articleId: string; description: string; buyerCode: string | null;
  quantity: number | null; unitPrice: number | null; amount: number | null;
  amountManual: boolean; // kasutaja muutis summat käsitsi: kogus × hind seda enam ei kirjuta üle
  grainLoadId: string | null; warehouseId: string; waybillNo: string | null;
  fifoCost: number | null; margin: number | null; saved: boolean;
}
const emptyRow = (): Row => ({
  articleId: '', description: '', buyerCode: null, quantity: null, unitPrice: null, amount: null, amountManual: false,
  grainLoadId: null, warehouseId: '', waybillNo: null, fifoCost: null, margin: null, saved: false
});
const isBlank = (r: Row) => !r.articleId && r.quantity == null && r.amount == null && !r.description.trim();
const manualAmount = (q: number | null, p: number | null, a: number | null) => a != null && (q == null || p == null || round2(q * p) !== a);

interface Props {
  initial: SalesInvoiceDto | null;   // olemasoleva arve puhul laetakse täisarve serverist
  articles: Article[];
  warehouses: Warehouse[];
  buyers: RelatedParty[];
  onClose: () => void;
  onSaved: () => void;
}

export const SalesInvoiceDialog: React.FC<Props> = ({ initial, ...rest }) => {
  const [full, setFull] = useState<SalesInvoiceDto | null>(null);
  useEffect(() => {
    if (!initial) return;
    let cancelled = false;
    api.getSalesInvoice(initial.id)
      .then((inv) => { if (!cancelled) setFull(inv); })
      .catch((err) => { alertDialog(errorText(err, 'Müügiarve laadimine ebaõnnestus')); rest.onClose(); });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initial?.id]);
  if (initial && !full) {
    return (
      <Dialog open onOpenChange={(open) => { if (!open) rest.onClose(); }}>
        <DialogContent size="sm">
          <DialogHeader icon={<Receipt size={20} />} title="Müügiarve" />
          <DialogBody><p className={tableMutedClass}>Laen…</p></DialogBody>
        </DialogContent>
      </Dialog>
    );
  }
  return <SalesInvoiceForm invoice={full} {...rest} />;
};

const SalesInvoiceForm: React.FC<Omit<Props, 'initial'> & { invoice: SalesInvoiceDto | null }> = ({ invoice, articles, warehouses, buyers, onClose, onSaved }) => {
  const defaultWh = warehouses.find((w) => w.isDefault)?.id ?? '';
  const [invoiceNo, setInvoiceNo] = useState(invoice?.invoiceNo ?? '');
  const [date, setDateRaw] = useState(invoice?.date ?? todayTallinn());
  const [dueDate, setDueDate] = useState(invoice?.dueDate ?? '');
  const [buyerId, setBuyerId] = useState(invoice?.buyerId ?? '');
  const [warehouseId, setWarehouseRaw] = useState(invoice?.warehouseId ?? defaultWh);
  const [contractNo, setContractNo] = useState(invoice?.contractNo ?? '');
  const [factoringContractNo, setFactoringContractNo] = useState(invoice?.factoringContractNo ?? '');
  const [vatRate, setVatRateRaw] = useState<number | null>(invoice?.vatRate ?? 24);
  const [creditOfId, setCreditOfId] = useState(invoice?.creditOfId ?? '');
  const [notes, setNotes] = useState(invoice?.notes ?? '');
  const [rows, setRows] = useState<Row[]>(() =>
    invoice?.lines.map((l) => ({
      articleId: l.articleId, description: l.description ?? '', buyerCode: l.buyerCode, quantity: l.quantity, unitPrice: l.unitPrice, amount: l.amount,
      amountManual: manualAmount(l.quantity, l.unitPrice, l.amount), grainLoadId: l.grainLoadId, warehouseId: l.warehouseId ?? '',
      waybillNo: l.waybillNo, fifoCost: l.fifoCost, margin: l.margin, saved: true
    })) ?? [emptyRow()]
  );
  const [busy, setBusy] = useState(false);
  const [pdfTotalNet, setPdfTotalNet] = useState<number | null>(null);
  const [pdfNotice, setPdfNotice] = useState<string | null>(null);
  const [creditOptions, setCreditOptions] = useState<{ value: string; label: string }[]>([]);
  // päiseväljad, mida kasutaja on ise muutnud: PDF neid ei kirjuta üle (eeltäidetud vaikeväärtused ei lähe arvesse)
  const touched = useRef(new Set<string>(invoice ? ['invoiceNo', 'date', 'warehouseId', 'vatRate'] : []));
  const setDate = (v: string) => { touched.current.add('date'); setDateRaw(v); };
  const setWarehouseId = (v: string) => { touched.current.add('warehouseId'); setWarehouseRaw(v); };
  const setVatRate = (v: number | null) => { touched.current.add('vatRate'); setVatRateRaw(v); };

  // Manused: olemasoleval arvel laetakse kohe üles; uuel ootavad kuni salvestamiseni (flushTo)
  const attachments = useAttachments(invoice ? { type: 'salesInvoice', id: invoice.id } : null);

  const activeWarehouses = warehouses.filter((w) => w.isActive || w.id === warehouseId || rows.some((r) => r.warehouseId === w.id));
  const articleOptions = useMemo(
    () => articles.filter((a) => a.isActive || rows.some((r) => r.articleId === a.id)).sort((a, b) => a.name.localeCompare(b.name, 'et')),
    [articles, rows]
  );
  const buyerOptions = useMemo(() => {
    const list = buyers.map((p) => ({ value: p.id, label: p.name }));
    if (buyerId && !list.some((o) => o.value === buyerId)) list.push({ value: buyerId, label: invoice?.buyerName ?? buyerId });
    return list;
  }, [buyers, buyerId, invoice?.buyerName]);

  // Kreeditarve algne arve: sama ostja teised arved
  useEffect(() => {
    if (!buyerId) { setCreditOptions([]); return; }
    let cancelled = false;
    api.getSalesInvoices({ buyerId })
      .then((list) => {
        if (cancelled) return;
        const opts = list.filter((i) => i.id !== invoice?.id).map((i) => ({ value: i.id, label: i.invoiceNo }));
        if (creditOfId && !opts.some((o) => o.value === creditOfId)) opts.push({ value: creditOfId, label: invoice?.creditOfNo ?? creditOfId });
        setCreditOptions(opts);
      })
      .catch(() => { if (!cancelled) setCreditOptions([]); });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [buyerId, invoice?.id]);

  const totals = invoiceTotals(rows.map((r) => ({ amount: r.amount ?? 0 })), vatRate ?? 24);
  const quantities = quantitiesByUnit(rows.map((r) => ({ unit: articles.find((a) => a.id === r.articleId)?.unit ?? '', qty: r.quantity })).filter((x) => x.unit));
  const pdfMismatch = pdfTotalNet != null && Math.abs(totals.net - pdfTotalNet) > 0.01;

  const setRow = (i: number, patch: Partial<Row>) => setRows((prev) => prev.map((r, j) => {
    if (j !== i) return r;
    const next = { ...r, ...patch };
    // Salvestatud omahind ja kate kehtivad vana rea kohta: muutes kogust, summat, artiklit või ladu peidetakse need kuni salvestamiseni
    if ('quantity' in patch || 'amount' in patch || 'articleId' in patch || 'warehouseId' in patch) next.saved = false;
    if (('quantity' in patch || 'unitPrice' in patch) && !('amount' in patch) && (!next.amountManual || next.amount == null) && next.quantity != null && next.unitPrice != null) {
      next.amount = round2(next.quantity * next.unitPrice);
      next.amountManual = false;
    }
    return next;
  }));

  // viimased oleku väärtused: PDF-i lugemine on asünkroonne, sulundis olev render oleks aegunud
  const latest = useRef({ rows, invoiceNo, dueDate, buyerId, contractNo, factoringContractNo });
  latest.current = { rows, invoiceNo, dueDate, buyerId, contractNo, factoringContractNo };

  const applyProposal = async (p: EnrichedProposal) => {
    // Esmalt rea asendamise küsimus: loobumisel ei muudeta midagi
    if (latest.current.rows.some((r) => !isBlank(r))
      && !(await confirmDialog('Vormil on juba read. Kas asendan need PDF-i ridadega?'))) return;
    const cur = latest.current; // pärast ootamist uuesti
    const fill = <T,>(key: string, value: T | null | undefined, current: string, set: (v: T) => void) => {
      if (value == null || (typeof value === 'string' && value === '')) return;
      if (touched.current.has(key) || current !== '') return;
      set(value);
    };
    if (!touched.current.has('invoiceNo') && !cur.invoiceNo.trim()) setInvoiceNo(p.invoiceNo);
    if (!touched.current.has('date') && p.date) setDateRaw(p.date);
    fill('dueDate', p.dueDate, cur.dueDate, setDueDate);
    fill('buyerId', p.buyerId, cur.buyerId, setBuyerId);
    if (!touched.current.has('warehouseId') && p.warehouseId) setWarehouseRaw(p.warehouseId);
    fill('contractNo', p.contractNo, cur.contractNo, setContractNo);
    fill('factoringContractNo', p.factoringContractNo, cur.factoringContractNo, setFactoringContractNo);
    if (!touched.current.has('vatRate')) setVatRateRaw(p.vatRate);

    setRows(p.lines.length === 0 ? [emptyRow()] : p.lines.map((l) => ({
      articleId: l.articleId ?? '', description: l.description, buyerCode: l.buyerCode, quantity: l.quantity, unitPrice: l.unitPrice, amount: l.amount,
      amountManual: manualAmount(l.quantity, l.unitPrice, l.amount), grainLoadId: l.grainLoadId, warehouseId: l.warehouseId ?? '',
      waybillNo: l.waybillNo, fifoCost: null, margin: null, saved: false
    })));
    setPdfTotalNet(p.totalNet);
  };

  const handlePdf = async (file: File) => {
    try {
      const res = await api.parseSalesInvoicePdf(file);
      if (res.ok) {
        setPdfNotice(null);
        await applyProposal(res.proposal);
      } else {
        setPdfNotice(res.reason === 'NO_TEXT' ? 'PDF-is pole teksti (skannitud?), täida väljad käsitsi' : 'Arve vormi ei tundnud, täida väljad käsitsi');
      }
    } catch (err) {
      setPdfNotice(errorText(err, 'PDF-i lugemine ebaõnnestus'));
    }
  };

  // PDF läheb manusena tavapäraselt järjekorda ja lisaks loetakse sellest vormi andmed
  const controller: AttachmentsController = {
    ...attachments,
    addFiles: (files, source) => {
      attachments.addFiles(files, source);
      for (const f of files) if (f.type === 'application/pdf') void handlePdf(f);
    }
  };

  const requestClose = async () => {
    if (busy) return;
    if (attachments.hasUnsent && !(await confirmDialog(
      'Valitud failid pole veel üles laaditud ja lähevad sulgemisel kaotsi. Kas sulgeda?',
      { confirmLabel: 'Sulge ilma failideta', danger: true }
    ))) return;
    onClose();
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const input: SalesInvoiceInput = {
        invoiceNo: invoiceNo.trim(), date, dueDate: dueDate || null, buyerId, warehouseId,
        contractNo: contractNo.trim() || null, factoringContractNo: factoringContractNo.trim() || null,
        vatRate: vatRate ?? 24, creditOfId: creditOfId || null, notes: notes.trim() || null,
        lines: rows.filter((r) => !isBlank(r)).map((r) => ({
          articleId: r.articleId, description: r.description.trim() || null, buyerCode: r.buyerCode,
          quantity: r.quantity, unitPrice: r.unitPrice, amount: r.amount as number, // tühi summa lükatakse serveris tagasi
          grainLoadId: r.grainLoadId, warehouseId: r.warehouseId || null
        }))
      };
      const saved = await api.saveSalesInvoice(input, invoice?.id);
      // Arve on salvestatud: manuste viga ei tohi näida salvestamise veana ega lubada duplikaadi loomist
      try {
        const { failed } = await attachments.flushTo({ type: 'salesInvoice', id: saved.id });
        if (failed > 0) await alertDialog(`Arve on salvestatud, aga ${failed} faili jäi üles laadimata. Ava arve uuesti ja lisa need käsitsi.`);
      } catch {
        await alertDialog('Arve on salvestatud, aga failide üleslaadimine ebaõnnestus. Ava arve uuesti ja lisa failid käsitsi.');
      }
      onSaved();
    } catch (err) {
      alertDialog(errorText(err, 'Müügiarve salvestamine ebaõnnestus'));
    } finally {
      setBusy(false);
    }
  };

  const addRowRef = useRef<HTMLButtonElement>(null);
  const tabToAddRow = (i: number) => (e: React.KeyboardEvent) => {
    if (e.key !== 'Tab' || e.shiftKey || i !== rows.length - 1) return;
    e.preventDefault();
    addRowRef.current?.focus();
  };
  const showCost = !!invoice;

  return (
    <Dialog open onOpenChange={(open) => { if (!open) void requestClose(); }}>
      <DialogContent size="xl" dismissible={!busy}>
        <DialogForm onSubmit={save}>
          <DialogHeader icon={<Receipt size={20} />} title={invoice ? `Müügiarve ${invoice.invoiceNo}` : 'Uus müügiarve'} />
          <DialogBody>
            {pdfNotice && <Alert tone="warning" className="mb-3">{pdfNotice}</Alert>}
            <FormGrid cols={3}>
              <Field label="Arve nr *" htmlFor="si-no">
                <Input id="si-no" required value={invoiceNo} onChange={(e) => { touched.current.add('invoiceNo'); setInvoiceNo(e.target.value); }} />
              </Field>
              <Field label="Kuupäev *" htmlFor="si-date">
                <DateInput id="si-date" required value={date} onChange={setDate} />
              </Field>
              <Field label="Maksetähtaeg" htmlFor="si-due">
                <DateInput id="si-due" value={dueDate} onChange={(v) => { touched.current.add('dueDate'); setDueDate(v); }} />
              </Field>
              <Field label="Ostja *" htmlFor="si-buyer">
                <Select id="si-buyer" required placeholder="– vali –" value={buyerId}
                  onValueChange={(v) => { touched.current.add('buyerId'); setBuyerId(v); if (v !== buyerId) setCreditOfId(''); }} options={buyerOptions} />
              </Field>
              <Field label="Ladu *" htmlFor="si-wh">
                <Select id="si-wh" required placeholder="– vali –" value={warehouseId} onValueChange={setWarehouseId} options={warehouseOptions(activeWarehouses)} />
              </Field>
              <Field label="KM %" htmlFor="si-vat">
                <NumberInput id="si-vat" min={0} max={100} className="num" value={vatRate} onChange={setVatRate} />
              </Field>
              <Field label="Lepingu nr" htmlFor="si-contract">
                <Input id="si-contract" value={contractNo} onChange={(e) => { touched.current.add('contractNo'); setContractNo(e.target.value); }} />
              </Field>
              <Field label="Fakt. leping" htmlFor="si-factoring">
                <Input id="si-factoring" value={factoringContractNo} onChange={(e) => { touched.current.add('factoringContractNo'); setFactoringContractNo(e.target.value); }} />
              </Field>
              <Field label="Kreeditarve algne arve" htmlFor="si-credit">
                <Select id="si-credit" disabled={!buyerId} value={creditOfId} onValueChange={setCreditOfId}
                  options={[{ value: '', label: '– pole kreeditarve –' }, ...creditOptions]} />
              </Field>
              <Field span="full" label="Märkus" htmlFor="si-notes">
                <Textarea id="si-notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
              </Field>
            </FormGrid>

            <Table scroll="none" className="mt-3">
              <TableHeader>
                <TableRow>
                  <TableHead>Artikkel *</TableHead>
                  <TableHead>Kirjeldus</TableHead>
                  <TableHead>Koorem</TableHead>
                  <TableHead>Ladu</TableHead>
                  <TableHead numeric>Kogus</TableHead>
                  <TableHead numeric>Hind</TableHead>
                  <TableHead numeric>Summa</TableHead>
                  {showCost && <TableHead numeric>Omahind</TableHead>}
                  {showCost && <TableHead numeric>Kate</TableHead>}
                  <TableHead actions><span className="sr-only">Tegevused</span></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.length === 0 && <TableEmpty colSpan={showCost ? 10 : 8}>Ridu pole.</TableEmpty>}
                {rows.map((r, i) => {
                  const art = articles.find((a) => a.id === r.articleId);
                  return (
                    <TableRow key={i}>
                      <TableCell>
                        <Select size="sm" aria-label="Artikkel" className="min-w-44" placeholder="– vali –" value={r.articleId}
                          aria-invalid={!r.articleId && !isBlank(r) ? true : undefined}
                          onValueChange={(v) => setRow(i, { articleId: v })}
                          options={[{ value: '', label: '– vali –' }, ...articleOptions.map((a) => ({ value: a.id, label: a.name }))]} />
                      </TableCell>
                      <TableCell>
                        <Input size="sm" aria-label="Kirjeldus" className="min-w-40 w-full" value={r.description} onChange={(e) => setRow(i, { description: e.target.value })} />
                      </TableCell>
                      <TableCell>{r.waybillNo ?? ''}</TableCell>
                      <TableCell>
                        <Select size="sm" aria-label="Ladu" className="min-w-32" value={r.warehouseId} onValueChange={(v) => setRow(i, { warehouseId: v })}
                          options={[{ value: '', label: 'Arve ladu' }, ...warehouseOptions(activeWarehouses)]} />
                      </TableCell>
                      <TableCell numeric>
                        <NumberInput size="sm" className={`num ${stockDocQtyClass}`} aria-label="Kogus" decimals={3} end={art?.unit ?? ''} value={r.quantity} onChange={(n) => setRow(i, { quantity: n })} />
                      </TableCell>
                      <TableCell numeric>
                        <NumberInput size="sm" className={`num ${stockDocAmountClass}`} aria-label="Hind" decimals={4} value={r.unitPrice} onChange={(n) => setRow(i, { unitPrice: n })} />
                      </TableCell>
                      <TableCell numeric>
                        <span onKeyDown={showCost ? undefined : tabToAddRow(i)}>
                          <NumberInput size="sm" className={`num ${stockDocAmountClass}`} aria-label="Summa" decimals={2} value={r.amount} onChange={(n) => setRow(i, { amount: n, amountManual: true })} />
                        </span>
                      </TableCell>
                      {showCost && (
                        <TableCell numeric>
                          {!r.saved || r.quantity == null ? '–' : r.fifoCost == null ? <span className={tableMutedClass}>hindamata</span> : fmtEur(r.fifoCost)}
                        </TableCell>
                      )}
                      {showCost && (
                        <TableCell numeric>
                          {!r.saved || r.quantity == null ? '–' : r.margin == null ? <span className={tableMutedClass}>hindamata</span> : fmtEur(r.margin)}
                        </TableCell>
                      )}
                      <TableCell actions>
                        <Button type="button" tabIndex={-1} variant="danger-ghost" size="icon-sm" title="Eemalda rida" aria-label="Eemalda rida"
                          onClick={() => setRows(rows.length > 1 ? rows.filter((_, j) => j !== i) : [emptyRow()])}>
                          <Trash2 size={14} />
                        </Button>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
            <div className="mt-2 flex items-center justify-between gap-3">
              <Button type="button" ref={addRowRef} size="sm" onClick={() => setRows([...rows, emptyRow()])}>
                <Plus size={14} /><span>Lisa rida</span>
              </Button>
              <div className="flex flex-col items-end gap-0.5 text-sm">
                <span>Summa ilma käibemaksuta: <strong className="num">{fmtEur(totals.net)}</strong></span>
                <span>Käibemaks: <strong className="num">{fmtEur(totals.vat)}</strong></span>
                <span>Summa käibemaksuga: <strong className="num">{fmtEur(totals.gross)}</strong></span>
                {quantities.length > 0 && (
                  <span>Kogused: <strong className="num">{quantities.map((q) => `${formatQty(q.qty)} ${q.unit}`).join('; ')}</strong></span>
                )}
              </div>
            </div>
            {pdfMismatch && pdfTotalNet != null && (
              <Alert tone="error" className="mt-3">Ridade summa ({fmtEur(totals.net)}) erineb PDF-i summast ({fmtEur(pdfTotalNet)})</Alert>
            )}

            <div className="mt-3">
              <AttachmentsPanel controller={controller} title="Manused (PDF-ist täidab süsteem vormi ise)" />
            </div>
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => void requestClose()}>Loobu</Button>
            <Button type="submit" variant="primary" disabled={busy}>Salvesta</Button>
          </DialogFooter>
        </DialogForm>
      </DialogContent>
    </Dialog>
  );
};
