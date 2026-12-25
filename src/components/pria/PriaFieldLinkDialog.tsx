// src/components/pria/PriaFieldLinkDialog.tsx — Terise põllu hooaegade sidumine PRIA põldudega (kinnita pakkumine / vali käsitsi / eemalda).
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link2 } from 'lucide-react';
import { api } from '../../services/api';
import { formatQty } from '../../services/units';
import type { PriaFieldLinks } from '../../types/pria';
import { Alert, Badge, Button, Select, Dialog, DialogContent, DialogHeader, DialogBody, DialogFooter, SectionTitle } from '../ui';
import { ShapePreview } from './ShapePreview';

const MODE_LABEL = { AUTO: 'automaatne', CONFIRMED: 'kinnitatud', MANUAL: 'käsitsi' } as const;

export function PriaFieldLinkDialog({ open, year, canEdit, onOpenChange, onChanged }: {
  open: boolean; year: number; canEdit: boolean; onOpenChange: (open: boolean) => void; onChanged: () => void;
}) {
  const [data, setData] = useState<PriaFieldLinks | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [picked, setPicked] = useState<Record<number, string>>({});
  const [changed, setChanged] = useState(false);

  const reqRef = useRef(0); // vana aasta hilinenud vastus ei tohi uue aasta andmeid üle kirjutada
  const load = useCallback(async () => {
    const id = ++reqRef.current;
    try { const d = await api.priaFieldLinks(year); if (id === reqRef.current) { setData(d); setError(null); } }
    catch (e) { if (id === reqRef.current) setError(e instanceof Error ? e.message : 'Põldude sidumine pole saadaval'); }
  }, [year]);
  useEffect(() => {
    if (open) { setData(null); setChanged(false); setPicked({}); void load(); }
    return () => { reqRef.current++; };
  }, [open, load]);

  const priaById = useMemo(() => new Map((data?.priaFields ?? []).map((p) => [p.id, p])), [data]);
  const suggestionBySeason = useMemo(() => {
    const m = new Map<number, NonNullable<typeof data>['suggestions'][number]>();
    for (const s of data?.suggestions ?? []) { const cur = m.get(s.seasonId); if (!cur || s.overlap > cur.overlap) m.set(s.seasonId, s); }
    return m;
  }, [data]);

  const change = async (seasonId: number, priaFieldId: string | null, mode: 'CONFIRMED' | 'MANUAL') => {
    setBusy(true); setError(null);
    try { await api.priaLinkField(seasonId, priaFieldId, mode); setChanged(true); await load(); }
    catch (e) { setError(e instanceof Error ? e.message : 'Põllu sidumine ebaõnnestus'); }
    finally { setBusy(false); }
  };
  const close = () => { onOpenChange(false); if (changed) onChanged(); };

  if (!open) return null;
  const seasons = data?.seasons ?? [];
  const editable = canEdit && data?.locked === false;
  const unlinked = seasons.filter((s) => !s.priaFieldId);
  const toConfirm = unlinked.filter((s) => suggestionBySeason.has(s.seasonId));
  const manual = unlinked.filter((s) => !suggestionBySeason.has(s.seasonId));
  const linked = seasons.filter((s) => s.priaFieldId);
  const takenIds = new Set(linked.map((s) => s.priaFieldId));
  const freePria = (data?.priaFields ?? []).filter((p) => !takenIds.has(p.id));

  return (
    <Dialog open onOpenChange={(o) => { if (!o) close(); }}>
      <DialogContent size="lg">
        <DialogHeader icon={<Link2 size={22} />} title="Seo põllud PRIA põldudega" description="Katkendjoon on PRIA põllu kuju, täidetud kuju on Terise põld." />
        <DialogBody>
          {error && <Alert tone="error"><span>{error}</span></Alert>}
          {!data && !error && <p className="text-sm text-muted-foreground">Laadin…</p>}
          {data && !editable && <Alert><span>{data.locked ? `Hooaeg ${year} on lukus — põldude sidumist ei saa muuta.` : 'Põlde saab PRIA põldudega siduda ainult admin.'}</span></Alert>}
          {data && priaByIdEmpty(data) && <Alert tone="warning"><span>PRIA põlde pole veel toodud: vajuta enne „Too PRIA andmed“.</span></Alert>}

          {toConfirm.length > 0 && (
            <section className="flex flex-col gap-2">
              <SectionTitle>Kinnita pakutud sidumised</SectionTitle>
              {toConfirm.map((s) => {
                const sg = suggestionBySeason.get(s.seasonId)!;
                const p = priaById.get(sg.priaFieldId);
                return (
                  <div key={s.seasonId} className="flex items-center gap-3">
                    <ShapePreview teris={s.geometry} pria={p?.geometry} />
                    <div className="min-w-0 flex-1 text-sm">
                      {s.fieldName}{s.num ? ` (nr ${s.num})` : ''} ↔ PRIA põld {p?.fieldNo ?? '–'}, kattuvus <span className="num">{Math.round(sg.overlap * 100)} %</span>
                    </div>
                    <Button size="sm" variant="primary" disabled={busy || !editable} onClick={() => void change(s.seasonId, sg.priaFieldId, 'CONFIRMED')}>Kinnita</Button>
                  </div>
                );
              })}
            </section>
          )}

          {manual.length > 0 && (
            <section className="flex flex-col gap-2">
              <SectionTitle>Sidumata</SectionTitle>
              {manual.map((s) => (
                <div key={s.seasonId} className="flex items-center gap-3">
                  <ShapePreview teris={s.geometry} pria={picked[s.seasonId] ? priaById.get(picked[s.seasonId])?.geometry : null} />
                  <div className="min-w-0 flex-1 text-sm">{s.fieldName}{s.num ? ` (nr ${s.num})` : ''} · <span className="num">{formatQty(s.areaHa)}</span> ha</div>
                  <Select className="w-64" disabled={!editable} value={picked[s.seasonId] ?? ''} onValueChange={(v) => setPicked((p) => ({ ...p, [s.seasonId]: v }))} placeholder="Vali PRIA põld"
                    options={freePria.map((p) => ({ value: p.id, label: `${p.fieldNo} · ${formatQty(p.areaHa)} ha${p.blockId ? ` · massiiv ${p.blockId}` : ''}` }))} />
                  <Button size="sm" variant="primary" disabled={busy || !editable || !picked[s.seasonId]} onClick={() => void change(s.seasonId, picked[s.seasonId], 'MANUAL')}>Seo</Button>
                </div>
              ))}
            </section>
          )}

          {linked.length > 0 && (
            <section className="flex flex-col gap-2">
              <SectionTitle>Seotud</SectionTitle>
              {linked.map((s) => (
                <div key={s.seasonId} className="flex items-center gap-3 text-sm">
                  <div className="min-w-0 flex-1">{s.fieldName}{s.num ? ` (nr ${s.num})` : ''} ↔ PRIA põld {priaById.get(s.priaFieldId!)?.fieldNo ?? '–'}</div>
                  {s.linkMode && <Badge>{MODE_LABEL[s.linkMode]}</Badge>}
                  <Button size="sm" variant="ghost" disabled={busy || !editable} onClick={() => void change(s.seasonId, null, 'MANUAL')}>Eemalda seos</Button>
                </div>
              ))}
            </section>
          )}
          {data && seasons.length === 0 && <p className="text-sm text-muted-foreground">Sellel aastal pole põllu hooaegu.</p>}
        </DialogBody>
        <DialogFooter><Button type="button" onClick={close}>Sulge</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const priaByIdEmpty = (d: PriaFieldLinks) => d.priaFields.length === 0;
