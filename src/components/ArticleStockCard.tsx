// src/components/ArticleStockCard.tsx — materjali laokaart: liikumised kuupäeva järjekorras, jooksev seis, maksumus
import React, { useEffect, useState } from 'react';
import { Package, AlertTriangle } from 'lucide-react';
import { formatQty } from '../services/units';
import { api } from '../services/api';
import { formatDate } from '../services/dateFormat';
import { warehouseFilterOptions } from './WarehouseOptions';
import { OwnerAttachments } from './attachments/OwnerAttachments';
import { LinkedAttachments } from './attachments/LinkedAttachments';
import type { LinkedAttachmentDto } from '../services/attachmentTypes';
import type { Article } from '../types/fieldWork';
import type { ArticleMovements, PlannedStockUse, StockMovement, Warehouse } from '../types/stock';
import { STOCK_DOC_KIND_LABEL, WRITE_OFF_REASON_LABEL } from '../types/stock';
import { Alert, Badge, Dialog, DialogBody, DialogContent, DialogHeader, Table, TableBody, TableCell, TableEmpty, TableHead, TableHeader, TableRow, FilterClear, FilterSelect } from './ui';
import { dialogActionsBarClass, tableMutedClass, overuseClass, stockQtyClass, cellBadgeLeadClass, hintTextClass } from './ui/variants';

const fmtQty = formatQty;
const fmtEur = (n: number) => n.toLocaleString('et-EE', { style: 'currency', currency: 'EUR' });

const describe = (m: StockMovement) => {
  if (m.source === 'FIELD_WORK') return `${m.workTypeName} · ${m.fieldName}`;
  if (m.source === 'HARVEST_LOT') return `${m.lotMovement === 'WEIGHING' ? 'Kaalumine' : 'Kuivatuskulu'} · ${m.lotName}`;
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
  canSeeMoney: boolean;
  onClose: () => void;
}

export const ArticleStockCard: React.FC<Props> = ({ article, warehouseId: initialWh, warehouses, canSeeMoney, onClose }) => {
  const [warehouseId, setWarehouseId] = useState(initialWh);
  const [data, setData] = useState<ArticleMovements | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [docAttachments, setDocAttachments] = useState<LinkedAttachmentDto[] | null>(null);

  // Laokannete dokumendid (tarne saatelehed, analüüsid) näeb ainult finantsjuht ja admin
  useEffect(() => {
    if (!canSeeMoney) return;
    let alive = true;
    api.listArticleDocumentAttachments(article.id)
      .then((rows) => alive && setDocAttachments(rows))
      .catch((e) => alive && setError(e instanceof Error ? e.message : 'Laokannete manuste laadimine ebaõnnestus'));
    return () => { alive = false; };
  }, [article.id, canSeeMoney]);

  useEffect(() => {
    let alive = true;
    setData(null);
    api.getArticleMovements(article.id, warehouseId || undefined)
      .then((d) => alive && setData(d))
      .catch((e) => alive && setError(e instanceof Error ? e.message : 'Laokaardi laadimine ebaõnnestus'));
    return () => { alive = false; };
  }, [article.id, warehouseId]);

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent size="lg">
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
                <TableHead numeric>Muutus ({data?.unit ?? article.unit})</TableHead>
                {warehouseId && <TableHead numeric>Seis</TableHead>}
                {canSeeMoney && <TableHead numeric>Maksumus</TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {data && data.movements.length === 0 && data.planned.length === 0 && (
                <TableEmpty colSpan={4 + (canSeeMoney ? 1 : 0)}>Liikumisi pole.</TableEmpty>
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
                  <TableCell numeric className={p.quantity === null ? tableMutedClass : stockQtyClass({ sign: 'out' })}
                    title={p.quantity === null && p.planQty !== null ? 'Plaani ühikut ei saa laoühikusse teisendada: prognoosi ei arvestata' : undefined}>
                    {plannedQtyText(p)}
                  </TableCell>
                  {warehouseId && <TableCell />}
                  {canSeeMoney && <TableCell />}
                </TableRow>
              ))}
              {data?.movements.map((m) => (
                <TableRow key={m.ref}>
                  <TableCell>{formatDate(m.date)}</TableCell>
                  <TableCell wrap>
                    {describe(m)}
                    {!!m.shortageQty && <span className={overuseClass}> · puudu {fmtQty(m.shortageQty)}</span>}
                  </TableCell>
                  {!warehouseId && <TableCell wrap>{m.kind === 'TRANSFER' ? `${m.warehouseName} → ${m.toWarehouseName}` : m.warehouseName}</TableCell>}
                  <TableCell numeric className={stockQtyClass({ sign: m.kind === 'TRANSFER' && !warehouseId ? undefined : m.delta < 0 ? 'out' : m.delta > 0 ? 'in' : undefined })}>
                    {m.kind === 'TRANSFER' && !warehouseId ? fmtQty(m.quantity) : `${m.delta > 0 ? '+' : ''}${fmtQty(m.delta)}`}
                  </TableCell>
                  {warehouseId && <TableCell numeric className={m.balance < 0 ? overuseClass : undefined}>{fmtQty(m.balance)}</TableCell>}
                  {canSeeMoney && (
                    <TableCell numeric>{m.cost == null ? <span className={tableMutedClass} title="Ootab arvele võtmist">hindamata</span> : fmtEur(m.cost)}</TableCell>
                  )}
                </TableRow>
              ))}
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
          <OwnerAttachments owner={{ type: 'article', id: article.id }} title="Artikli dokumendid ja pildid" />
          {canSeeMoney && docAttachments && (
            <LinkedAttachments items={docAttachments} title="Laokannete dokumendid" onChange={setDocAttachments} />
          )}
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
};
