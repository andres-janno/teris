// src/components/ArticleStockCard.tsx — materjali laokaart: liikumised kuupäeva järjekorras, jooksev seis, maksumus
import React, { useCallback, useEffect, useState } from 'react';
import { Package, AlertTriangle } from 'lucide-react';
import { formatQty } from '../services/units';
import { api } from '../services/api';
import { startLoad } from '../services/backgroundLoad';
import { formatDate } from '../services/dateFormat';
import { alertDialog } from './ConfirmDialog';
import { warehouseFilterOptions } from './WarehouseOptions';
import { StockDocumentDialog } from './StockDocumentDialog';
import { InventoryDialog } from './InventoryDialog';
import { HarvestLotDialog } from './HarvestLotDialog';
import type { Article } from '../types/fieldWork';
import type { RelatedParty } from '../types/party';
import type { ArticleMovements, PlannedStockUse, StockDocument, StockMovement, Warehouse } from '../types/stock';
import { STOCK_DOC_KIND_LABEL, WRITE_OFF_REASON_LABEL } from '../types/stock';
import { Alert, Badge, Dialog, DialogBody, DialogContent, DialogHeader, Table, TableBody, TableCell, TableEmpty, TableHead, TableHeader, TableRow, FilterClear, FilterSelect } from './ui';
import { dialogActionsBarClass, tableMutedClass, overuseClass, stockQtyClass, cellBadgeLeadClass, hintTextClass } from './ui/variants';

const fmtQty = formatQty;
const fmtRate = (n: number) => n.toLocaleString('et-EE', { minimumFractionDigits: 2, maximumFractionDigits: 3 });
const fmtEur = (n: number) => n.toLocaleString('et-EE', { style: 'currency', currency: 'EUR' });

const LOT_MOVEMENT_LABEL = { WEIGHING: 'Kaalumine', COST: 'Kuivatuskulu', HARVEST: 'Koristus', CLOSE: 'Partii suletud, punkrid tonnideks' } as const;
const describe = (m: StockMovement) => {
  if (m.source === 'FIELD_WORK') return `${m.workTypeName} · ${m.fieldName}`;
  if (m.source === 'HARVEST_LOT') return [LOT_MOVEMENT_LABEL[m.lotMovement!], m.fieldName, m.lotName].filter(Boolean).join(' · ');
  const kind = STOCK_DOC_KIND_LABEL[m.documentKind!];
  if (m.documentKind === 'RECEIPT') return [kind, m.supplierName, m.documentNo].filter(Boolean).join(' · ');
  if (m.documentKind === 'WRITE_OFF') return [kind, m.writeOffReason ? WRITE_OFF_REASON_LABEL[m.writeOffReason] : null, m.documentNo].filter(Boolean).join(' · ');
  if (m.documentKind === 'INVENTORY') return [kind, m.countedQty != null ? `loetud ${fmtQty(m.countedQty)}` : null, m.documentNo].filter(Boolean).join(' · ');
  return [kind, `${m.warehouseName} → ${m.toWarehouseName}`, m.documentNo].filter(Boolean).join(' · ');
};

const plannedWhen = (p: PlannedStockUse) => (p.date ? formatDate(p.date) : p.plannedText ?? String(p.year));
const plannedQtyText = (p: PlannedStockUse) => {
  if (p.planQty === null) return 'norm määramata';
  if (p.quantity === null) return `−${fmtQty(p.planQty)} ${p.planUnit}`; // teisendamatu ühik: plaani ühikus
  return `−${fmtQty(p.quantity)}`;
};

interface Props {
  article: Article;
  warehouseId: string;
  warehouses: Warehouse[];
  articles: Article[];
  canSeeMoney: boolean;
  onClose: () => void;
  onChanged?: () => void;
  onOpenSalesInvoice?: (invoiceId: string) => void; // müügiarvest loodud laokanne avatakse arve kaudu
}

export const ArticleStockCard: React.FC<Props> = ({ article, warehouseId: initialWh, warehouses, articles, canSeeMoney, onClose, onChanged, onOpenSalesInvoice }) => {
  const [warehouseId, setWarehouseId] = useState(initialWh);
  const [data, setData] = useState<ArticleMovements | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [suppliers, setSuppliers] = useState<RelatedParty[]>([]);
  const [editingDoc, setEditingDoc] = useState<StockDocument | null>(null);
  const [editingLotId, setEditingLotId] = useState<string | null>(null);

  const reload = useCallback(async () => {
    setError(null);
    try {
      setData(await api.getArticleMovements(article.id, warehouseId || undefined));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Laokaardi laadimine ebaõnnestus');
    }
  }, [article.id, warehouseId]);

  useEffect(() => {
    let alive = true;
    setData(null);
    api.getArticleMovements(article.id, warehouseId || undefined)
      .then((d) => alive && setData(d))
      .catch((e) => alive && setError(e instanceof Error ? e.message : 'Laokaardi laadimine ebaõnnestus'));
    return () => { alive = false; };
  }, [article.id, warehouseId]);

  useEffect(() => {
    if (!canSeeMoney) return;
    return startLoad('tarnijad', () => api.getParties(), (ps) => setSuppliers(ps.filter((p) => p.roles.includes('SUPPLIER'))));
  }, [canSeeMoney]);

  const openDocument = async (id: string) => {
    try {
      const doc = await api.getStockDocument(id);
      // Müügiarvest loodud kannet saab muuta ainult arve kaudu
      if (doc.salesInvoiceId && onOpenSalesInvoice) onOpenSalesInvoice(doc.salesInvoiceId);
      else setEditingDoc(doc);
    } catch (err) {
      alertDialog(err instanceof Error ? err.message : 'Laokande laadimine ebaõnnestus');
    }
  };

  return (
    <>
    <Dialog open onOpenChange={(open) => { if (!open && !editingDoc && !editingLotId) onClose(); }}>
      <DialogContent size="xl">
        <DialogHeader icon={<Package size={20} />} title={`Laokaart: ${article.name}`} />
        <DialogBody>
          <div className={dialogActionsBarClass}>
            <FilterClear active={!!warehouseId} onClear={() => setWarehouseId('')}>
              <FilterSelect ariaLabel="Ladu" value={warehouseId} onChange={setWarehouseId}
                options={[{ value: '', label: 'Kõik laod' }, ...warehouseFilterOptions(warehouses)]} />
            </FilterClear>
          </div>
          {error && <Alert tone="error">{error}</Alert>}
          {data && data.issues.length > 0 && (
            <Alert>
              <AlertTriangle size={14} /> {data.issues.length} kannet on arvestusest väljas, sest nende ühikut ei saa laoühikusse ({data.unit}) teisendada:
              <ul>
                {data.issues.map((i) => <li key={i.entryId}>{formatDate(i.date)} · {i.workTypeName} · {i.fieldName} · {fmtQty(i.quantity)} {i.unit}</li>)}
              </ul>
            </Alert>
          )}
          <Table scroll="md" bordered>
            <TableHeader>
              <TableRow>
                <TableHead>Kuupäev</TableHead>
                <TableHead>Liikumine</TableHead>
                {!warehouseId && <TableHead>Ladu</TableHead>}
                <TableHead numeric title="Töödeldud pindala (ha)">Ha</TableHead>
                <TableHead numeric title="Kogus hektari kohta">Ühikukogus</TableHead>
                <TableHead title="Kande ühik">Ühik</TableHead>
                <TableHead numeric>Muutus ({data?.unit ?? article.unit})</TableHead>
                {warehouseId && <TableHead numeric>Seis</TableHead>}
                {canSeeMoney && <TableHead numeric title={`Ühikuhind (€ / ${data?.unit ?? article.unit})`}>Ühikuhind</TableHead>}
                {canSeeMoney && <TableHead numeric>Maksumus</TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {data && data.movements.length === 0 && data.planned.length === 0 && (
                <TableEmpty colSpan={7 + (canSeeMoney ? 2 : 0)}>Liikumisi pole.</TableEmpty>
              )}
              {/* Plaanitud kulu: lõpetamata tööd, laoseisu ei muuda */}
              {data?.planned.map((p) => (
                <TableRow key={p.ref} tone="muted">
                  <TableCell>{plannedWhen(p)}</TableCell>
                  <TableCell wrap>
                    <Badge tone="info" className={cellBadgeLeadClass} title={p.status === 'IN_PROGRESS' ? 'Pooleli töö: näidatud on veel tegemata osa' : 'Plaanitud töö, laoseisu ei muuda'}>plaan</Badge>
                    {p.workTypeName} · {p.fieldName}
                  </TableCell>
                  {!warehouseId && <TableCell><span className={tableMutedClass} title="Plaanil ladu pole; kanne võtab artikli vaikimisi laost">–</span></TableCell>}
                  <TableCell numeric>{p.areaHa != null ? fmtQty(p.areaHa) : ''}</TableCell>
                  <TableCell numeric>{p.ratePerHa != null ? fmtRate(p.ratePerHa) : ''}</TableCell>
                  <TableCell>{p.planUnit}</TableCell>
                  <TableCell numeric className={p.quantity === null ? tableMutedClass : stockQtyClass({ sign: 'out' })}
                    title={p.quantity === null && p.planQty !== null ? 'Plaani ühikut ei saa laoühikusse teisendada: prognoosi ei arvestata' : undefined}>
                    {plannedQtyText(p)}
                  </TableCell>
                  {warehouseId && <TableCell />}
                  {canSeeMoney && <TableCell />}
                  {canSeeMoney && <TableCell />}
                </TableRow>
              ))}
              {data?.movements.map((m) => {
                const onRowClick = canSeeMoney && m.source === 'DOCUMENT' && m.documentId
                  ? () => void openDocument(m.documentId!)
                  : canSeeMoney && m.source === 'HARVEST_LOT' && m.lotId
                    ? () => setEditingLotId(m.lotId!)
                    : undefined;
                return (
                <TableRow key={m.ref} onClick={onRowClick}>
                  <TableCell>{formatDate(m.date)}</TableCell>
                  <TableCell wrap>
                    {m.awaitsWeighing && <Badge tone="warning" className={cellBadgeLeadClass} title="Sama vili on kaalutud tonnidena juba laos või alles kaalumata: ära liida punkreid tonnidele">ootab kaalumist</Badge>}
                    {describe(m)}
                    {!!m.missingQty && <span className={overuseClass} title="Lähtelaos polnud ülekande kuupäeval nii palju kaupa"> · puudu {fmtQty(m.missingQty)}</span>}
                    {!!m.shortageQty && m.shortageQty > (m.missingQty ?? 0) && (
                      <span className={tableMutedClass} title="Kaup oli lähtelaos olemas, kuid ilma hinnata (nt inventuuriga leitud või kaalutud saak): ülekande maksumus jääb tühjaks">
                        {' · '}hindamata {fmtQty(m.shortageQty - (m.missingQty ?? 0))}
                      </span>
                    )}
                  </TableCell>
                  {!warehouseId && <TableCell wrap>{m.kind === 'TRANSFER' ? `${m.warehouseName} → ${m.toWarehouseName}` : m.warehouseName}</TableCell>}
                  <TableCell numeric>{m.areaHa != null ? fmtQty(m.areaHa) : ''}</TableCell>
                  <TableCell numeric>{m.ratePerHa != null ? fmtRate(m.ratePerHa) : ''}</TableCell>
                  <TableCell>{m.entryUnit ?? data.unit}</TableCell>
                  <TableCell numeric className={stockQtyClass({ sign: m.kind === 'TRANSFER' && !warehouseId ? undefined : m.delta < 0 ? 'out' : m.delta > 0 ? 'in' : undefined })}>
                    {m.kind === 'TRANSFER' && !warehouseId ? fmtQty(m.quantity) : `${m.delta > 0 ? '+' : ''}${fmtQty(m.delta)}`}
                  </TableCell>
                  {warehouseId && <TableCell numeric className={m.balance < 0 ? overuseClass : undefined}>{fmtQty(m.balance)}</TableCell>}
                  {canSeeMoney && (
                    <TableCell numeric>{m.cost != null && m.quantity > 0 ? fmtEur(m.cost / m.quantity) : ''}</TableCell>
                  )}
                  {canSeeMoney && (
                    <TableCell numeric>{m.cost == null ? <span className={tableMutedClass} title="Ootab arvele võtmist">hindamata</span> : fmtEur(m.cost)}</TableCell>
                  )}
                </TableRow>
                );
              })}
            </TableBody>
          </Table>
          {data && data.planned.length > 0 && (() => {
            const plannedTotal = data.planned.reduce((sum, p) => sum + (p.quantity ?? 0), 0);
            const stockNow = data.movements[0]?.balance ?? 0;
            const after = Math.round((stockNow - plannedTotal) * 100) / 100;
            return (
              <span className={hintTextClass}>
                Planeeritud kulu kokku <strong className="num">{fmtQty(plannedTotal)} {data.unit}</strong>
                {' · '}laoseis pärast plaane <strong className={after < 0 ? `${overuseClass} num` : 'num'}>{fmtQty(after)} {data.unit}</strong>
                {data.planned.some((p) => p.quantity === null && p.planQty !== null) && ' (teisendamatu ühikuga plaane ei arvestata)'}
              </span>
            );
          })()}
        </DialogBody>
      </DialogContent>
    </Dialog>

    {editingDoc && editingDoc.kind === 'INVENTORY' && (
      <InventoryDialog
        initial={editingDoc}
        warehouses={warehouses}
        articles={articles}
        onClose={() => setEditingDoc(null)}
        onSaved={() => { setEditingDoc(null); void reload(); onChanged?.(); }}
      />
    )}
    {editingDoc && editingDoc.kind !== 'INVENTORY' && (
      <StockDocumentDialog
        kind={editingDoc.kind}
        initial={editingDoc}
        warehouses={warehouses}
        articles={articles}
        suppliers={suppliers}
        onClose={() => setEditingDoc(null)}
        onSaved={() => { setEditingDoc(null); void reload(); onChanged?.(); }}
      />
    )}
    {editingLotId && (
      <HarvestLotDialog
        lotId={editingLotId}
        defaultYear={new Date().getFullYear()}
        warehouses={warehouses}
        articles={articles}
        onClose={() => setEditingLotId(null)}
        onSaved={(closeDialog) => { if (closeDialog) setEditingLotId(null); void reload(); onChanged?.(); }}
      />
    )}
    </>
  );
};
