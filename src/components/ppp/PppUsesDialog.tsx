// src/components/ppp/PppUsesDialog.tsx — toote registrikaart: kõik kasutusalad (kultuur, norm, kordi, vahe, ooteaeg, piirangud)
import { useEffect, useMemo, useState } from 'react';
import { api } from '../../services/api';
import { formatQty } from '../../services/units';
import { formatDate, formatDateTimeTallinn } from '../../services/dateFormat';
import type { PppProductUsesDto } from '../../types/ppp';
import { Alert, Badge, Dialog, DialogContent, DialogHeader, SearchInput, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../ui';

type Props = { productId: string; productName: string; crop?: string | null; onClose: () => void };

export function PppUsesDialog({ productId, productName, crop, onClose }: Props) {
  const [data, setData] = useState<PppProductUsesDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState(crop ?? '');
  useEffect(() => { api.pppUses(productId).then(setData).catch((e: Error) => setError(e.message)); }, [productId]);
  const rows = useMemo(() => (data?.uses ?? []).filter((u) => !q.trim() || u.cropLabel.toLowerCase().includes(q.trim().toLowerCase())), [data, q]);
  const dose = (u: PppProductUsesDto['uses'][number]) => (u.doseMax == null ? '—' : `${u.doseMin != null ? `${formatQty(u.doseMin)}–` : ''}${formatQty(u.doseMax)} ${u.unit}`);
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-5xl">
        <DialogHeader title={`Kasutusalad: ${productName}`} />
        {error && <Alert tone="error">{error}</Alert>}
        {!data && !error && <p className="text-sm text-muted-foreground">Laen…</p>}
        {data && (
          <>
            <p className="text-sm text-muted-foreground">
              Reg nr {data.product.regNo}
              {data.product.activeInRegister ? '' : <> · <Badge tone="danger">Registrist väljas</Badge></>}
              {data.product.authorizationEndsAt && ` · luba kuni ${formatDate(data.product.authorizationEndsAt)}`}
              {data.registryAsOf && ` · registri seis ${formatDateTimeTallinn(data.registryAsOf)}`}
            </p>
            <SearchInput value={q} onChange={setQ} placeholder="Filtreeri kultuuri järgi" aria-label="Filtreeri kultuuri järgi" />
            <div className="max-h-[60vh] overflow-auto">
              <Table>
                <TableHeader><TableRow>
                  <TableHead>Kultuur</TableHead><TableHead>Koht</TableHead><TableHead numeric>Norm</TableHead><TableHead numeric>Kordi</TableHead>
                  <TableHead numeric>Vahe, p</TableHead><TableHead numeric>Ooteaeg, p</TableHead><TableHead>Piirangud</TableHead>
                </TableRow></TableHeader>
                <TableBody>
                  {rows.map((u, i) => (
                    <TableRow key={i}>
                      <TableCell>{u.cropLabel}{u.eppoCode ? ` (${u.eppoCode})` : ''}</TableCell>
                      <TableCell>{u.place}</TableCell>
                      <TableCell numeric>{dose(u)}</TableCell>
                      <TableCell numeric>{u.maxApplications ?? '—'}</TableCell>
                      <TableCell numeric>{u.minIntervalDays ?? '—'}</TableCell>
                      <TableCell numeric>{u.phiDays ?? '—'}</TableCell>
                      <TableCell wrap className="max-w-md text-xs">{u.restrictions || '—'}</TableCell>
                    </TableRow>
                  ))}
                  {!rows.length && <TableRow><TableCell colSpan={7}>Sobivaid kasutusalasid ei leitud</TableCell></TableRow>}
                </TableBody>
              </Table>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
