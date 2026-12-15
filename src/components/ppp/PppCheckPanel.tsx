// src/components/ppp/PppCheckPanel.tsx — „Taimekaitse kontroll“: registri nõuete kontrolli tulemus kande- ja plaaniaknas
import { useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { formatDateTimeTallinn } from '../../services/dateFormat';
import { groupPppMessages, pppCounts } from '../../services/pppFormat';
import type { PppCheckRequest } from '../../types/ppp';
import { Alert, Badge, Button, HelpHint, SectionTitle } from '../ui';
import { PppUsesDialog } from './PppUsesDialog';
import { usePppCheck } from './usePppCheck';

type Props = { request: PppCheckRequest | null; compact?: boolean; cropName?: string | null };

export function PppCheckPanel({ request, compact, cropName }: Props) {
  const { loading, error, result, retry } = usePppCheck(request);
  const [uses, setUses] = useState<{ id: string; name: string } | null>(null);
  if (!request) return null; // materjalirida pole seotud registriga → plokki ei näidata
  const shown = error ? null : result;
  const counts = shown ? pppCounts(shown.messages) : null;
  const groups = shown ? groupPppMessages(shown.messages) : [];
  return (
    <section className="grid gap-2 rounded-md border border-border p-3">
      <SectionTitle className="flex items-center gap-1.5"><ShieldCheck className="size-4" /> Taimekaitse kontroll <HelpHint helpKey="works.ppp-check" inline /></SectionTitle>
      {error && <Alert tone="warning">Kontroll ei õnnestunud. <Button type="button" variant="link" size="inline" onClick={retry}>Proovi uuesti</Button></Alert>}
      {loading && !shown && <p className="text-sm text-muted-foreground">Kontrollin…</p>}
      {shown && counts && !counts.errors && !counts.warnings && (
        <p className="text-sm text-success-text" aria-live="polite">Registri nõuded täidetud ({shown.checkedProducts} {shown.checkedProducts === 1 ? 'toode' : 'toodet'})</p>
      )}
      {groups.map((g) => (
        <div key={g.productId ?? 'general'} className="grid gap-1">
          {g.productName && (
            <div className="flex items-center gap-2 text-sm font-medium">
              {g.productName}
              {g.productId && <Button type="button" variant="link" size="inline" onClick={() => setUses({ id: g.productId!, name: g.productName! })}>Kasutusalad</Button>}
            </div>
          )}
          {g.messages.map((m, i) => (
            <div key={i} className="grid gap-0.5 text-sm">
              <div className="flex items-start gap-2">
                <Badge tone={m.severity === 'error' ? 'danger' : 'warning'} variant="soft">{m.severity === 'error' ? 'Rikkumine' : 'Hoiatus'}</Badge>
                <span>{m.message}</span>
              </div>
              {!compact && m.basis && <p className="pl-1 text-xs text-muted-foreground">{m.basis}</p>}
            </div>
          ))}
        </div>
      ))}
      {shown?.registryAsOf && <p className="text-xs text-muted-foreground">Registri seis: {formatDateTimeTallinn(shown.registryAsOf).slice(0, 10)}. Kontroll on abivahend, mitte ametlik otsus.</p>}
      {uses && <PppUsesDialog productId={uses.id} productName={uses.name} crop={cropName} onClose={() => setUses(null)} />}
    </section>
  );
}
