// src/components/FieldRestrictionsSection.tsx — hooaja põllupiirangud: liigid, allikad, arvutuse aeg, ümberarvutus.
import React, { useEffect, useState } from 'react';
import { ShieldAlert, RefreshCw } from 'lucide-react';
import { api } from '../services/api';
import { formatQty } from '../services/units';
import { formatDateTimeTallinn } from '../services/dateFormat';
import { sourceText } from '../services/restrictionsFormat';
import { RESTRICTION_LABEL, type SeasonRestrictions } from '../types/restrictions';
import { Button, cn, HelpHint, SectionTitle, Table, TableBody, TableCell, TableHead, TableHeader, TableRow, detailSectionClass, notesTextClass } from './ui';

interface Props { fieldSeasonId: number | undefined; onUpdated?: (r: SeasonRestrictions) => void }

export const FieldRestrictionsSection: React.FC<Props> = ({ fieldSeasonId, onUpdated }) => {
  const [r, setR] = useState<SeasonRestrictions | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setR(null); setError(null);
    if (!fieldSeasonId) return;
    let cancelled = false;
    api.getSeasonRestrictions(fieldSeasonId)
      .then((d) => { if (!cancelled) setR(d.summary); })
      .catch((e) => { if (!cancelled) setError(e.message || 'Piirangud pole saadaval'); });
    return () => { cancelled = true; };
  }, [fieldSeasonId]);
  if (!fieldSeasonId) return null;

  const recompute = async () => {
    setBusy(true); setError(null);
    try { const d = await api.recomputeSeasonRestrictions(fieldSeasonId); setR(d.summary); onUpdated?.(d.summary); }
    catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  };

  return (
    <section className={detailSectionClass}>
      <SectionTitle ruled>
        <ShieldAlert size={14} />
        <span>Piirangud</span>
        <HelpHint helpKey="fields.restrictions" inline />
        <Button type="button" variant="ghost" size="sm" className="ml-auto" disabled={busy} onClick={recompute}>
          <RefreshCw size={12} /><span>{busy ? 'Arvutan…' : 'Arvuta uuesti'}</span>
        </Button>
      </SectionTitle>
      {error && <p className={notesTextClass}>{error}</p>}
      {r && !r.computedAt && !r.error && <p className={notesTextClass}>Arvutamata — tulemus tekib mõne minuti jooksul.</p>}
      {r?.error && (
        <p className={notesTextClass}>
          Viimane arvutus ebaõnnestus ({formatDateTimeTallinn(r.errorAt)}): {r.error}
          {r.computedAt && <> Näidatud on tulemus {formatDateTimeTallinn(r.computedAt)} seisuga.</>}
        </p>
      )}
      {r?.computedAt && (
        r.items.length === 0
          ? <p className={notesTextClass}>Põllul piiranguid ega maaparandust pole.</p>
          : (
            <Table>
              <TableHeader>
                <TableRow><TableHead>Liik</TableHead><TableHead numeric>Ulatus</TableHead><TableHead>Allikas</TableHead></TableRow>
              </TableHeader>
              <TableBody>
                {r.items.map((i) => (
                  <TableRow key={i.kind}>
                    <TableCell>{RESTRICTION_LABEL[i.kind]}</TableCell>
                    <TableCell numeric>{i.kind === 'DITCH' ? `${Math.round(i.lengthM ?? 0)} m` : `${formatQty(i.areaHa)} ha`}</TableCell>
                    <TableCell>{i.sources.map(sourceText).filter(Boolean).join('; ') || '—'}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )
      )}
      {r?.computedAt && (
        <p className={cn(notesTextClass, 'mt-2')}>
          {r.usableAreaHa != null && <>Kasutatav pindala {formatQty(r.usableAreaHa)} ha. </>}
          Arvutatud {formatDateTimeTallinn(r.computedAt)}. Etiketipõhised puhvrid (nt SPe3) pole arvestatud.
        </p>
      )}
    </section>
  );
};
