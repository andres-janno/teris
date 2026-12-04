// src/components/pria/PriaArticleMatchDialog.tsx — artiklite ja sortide sidumine PRIA registritega nime järgi (ainult admin).
import { useEffect, useState } from 'react';
import { Link2 } from 'lucide-react';
import { api } from '../../services/api';
import type { PriaRegistryMatch } from '../../types/pria';
import { Alert, Badge, Button, Checkbox, Dialog, DialogBody, DialogContent, DialogFooter, DialogHeader, EmptyState, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../ui';

const KIND_LABEL = { PLANT_PROTECTION: 'taimekaitsevahend', FERTILIZER: 'väetis', VARIETY: 'sort' } as const;
const keyOf = (m: PriaRegistryMatch) => `${m.kind}:${m.targetId}`;

export function PriaArticleMatchDialog({ onClose, onApplied }: { onClose: () => void; onApplied: () => void }) {
  const [matches, setMatches] = useState<PriaRegistryMatch[] | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);

  const load = () => api.priaRegistryMatches()
    .then((r) => { setMatches(r); setPicked(new Set()); setError(null); })
    .catch((e) => { setMatches([]); setError(e instanceof Error ? e.message : 'Registrivasted pole saadaval'); });
  useEffect(() => { void load(); }, []);

  const apply = async (list: PriaRegistryMatch[]) => {
    if (list.length === 0) return;
    setBusy(true); setError(null);
    try {
      const { updated } = await api.priaApplyRegistryMatches(list.map((m) => ({ kind: m.kind, targetId: m.targetId, registryId: m.registryId })));
      setResult((n) => (n ?? 0) + updated);
      onApplied();
      await load();
    } catch (e) { setError(e instanceof Error ? e.message : 'Registrivastete salvestamine ebaõnnestus'); }
    finally { setBusy(false); }
  };

  const list = matches ?? [];
  const exact = list.filter((m) => m.confidence === 'EXACT');
  const toggle = (m: PriaRegistryMatch, on: boolean) => setPicked((p) => { const n = new Set(p); if (on) n.add(keyOf(m)); else n.delete(keyOf(m)); return n; });

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent size="lg" dismissible={!busy}>
        <DialogHeader icon={<Link2 size={22} />} title="Seo PRIA registritega" description="Vasted pakutakse nime järgi: kontrolli enne kinnitamist, eriti „tõenäoliste“ puhul." />
        <DialogBody>
          {error && <Alert tone="error"><span>{error}</span></Alert>}
          {result !== null && <Alert tone="success"><span>Seotud <span className="num">{result}</span></span></Alert>}
          {matches === null && <p className="text-sm text-muted-foreground">Laadin…</p>}
          {matches !== null && list.length === 0 && !error && (
            <EmptyState title="Vasteid pole — kõik artiklid on seotud või registri nimed ei klapi" />
          )}
          {list.length > 0 && (
            <Table dense>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-8" />
                  <TableHead>Artikkel / sort</TableHead>
                  <TableHead>Registri kirje</TableHead>
                  <TableHead numeric>Nr</TableHead>
                  <TableHead>Kindlus</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {list.map((m) => (
                  <TableRow key={keyOf(m)}>
                    <TableCell><Checkbox aria-label={`Vali ${m.targetName}`} checked={picked.has(keyOf(m))} onCheckedChange={(c) => toggle(m, c)} /></TableCell>
                    <TableCell wrap>{m.targetName} <span className="text-2xs text-subtle">({KIND_LABEL[m.kind]})</span></TableCell>
                    <TableCell wrap>{m.registryName}</TableCell>
                    <TableCell numeric>{m.regNo}</TableCell>
                    <TableCell>{m.confidence === 'EXACT' ? <Badge tone="success">kindel</Badge> : <Badge tone="warning">tõenäoline</Badge>}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </DialogBody>
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={onClose}>Sulge</Button>
          <Button type="button" disabled={busy || exact.length === 0} onClick={() => void apply(exact)}>Kinnita kõik kindlad ({exact.length})</Button>
          <Button type="button" variant="primary" disabled={busy || picked.size === 0} onClick={() => void apply(list.filter((m) => picked.has(keyOf(m))))}>Kinnita valitud ({picked.size})</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
