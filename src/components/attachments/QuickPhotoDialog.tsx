// src/components/attachments/QuickPhotoDialog.tsx — kiirpildistamise dialoog „Kuhu pilt lisada?“:
// Seire (põllu tänane seirekanne) või Tehnika (masin / haakeriist). Eelvalik tuleb pildi asukohast.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, Loader2, ScanSearch, Tractor } from 'lucide-react';
import { api } from '../../services/api';
import type { PreparedUpload } from '../../services/attachmentFiles';
import type { AttachmentOwnerRef } from '../../services/attachmentTypes';
import { MAX_DESCRIPTION_LENGTH } from '../../services/attachmentTypes';
import { formatDateTimeTallinn, todayTallinn } from '../../services/dateFormat';
import {
  distanceToFieldM, distanceToMachineM, fieldAtPoint, formatDistance, sortFieldsByDistance, sortMachinesByDistance,
  type QuickField, type QuickMachine
} from '../../services/quickPhoto';
import type { Implement, Vehicle } from '../../types/fleet';
import { notifyAttachmentsChanged } from '../../lib/attachmentEvents';
import {
  Alert, Button, Dialog, DialogBody, DialogContent, DialogFooter, DialogHeader, Field, ProgressBar, SectionTitle, Select, Textarea, cn
} from '../ui';

/** Valitud sihtkoht; „Salvesta ja pildista veel“ hoiab seda järgmise pildi jaoks. */
export type QuickTarget =
  | { kind: 'monitoring'; fieldSeasonId: number }
  | { kind: 'vehicle'; id: string }
  | { kind: 'implement'; id: string };

type Mode = 'monitoring' | 'machine';

const ROW = 'flex w-full items-center justify-between gap-3 rounded-md border px-3 py-2 text-left text-sm transition-colors';

interface Props {
  photo: PreparedUpload;
  fields: QuickField[];
  initialTarget: QuickTarget | null;
  onClose: () => void;
  /** again: jätka järgmise pildiga samasse kohta */
  onSaved: (target: QuickTarget, again: boolean, label: string) => void;
}

export const QuickPhotoDialog: React.FC<Props> = ({ photo, fields, initialTarget, onClose, onSaved }) => {
  const location = photo.location;
  const detectedField = useMemo(() => fieldAtPoint(fields, location), [fields, location]);
  const sortedFields = useMemo(() => sortFieldsByDistance(fields, location), [fields, location]);

  const [mode, setMode] = useState<Mode>(initialTarget ? (initialTarget.kind === 'monitoring' ? 'monitoring' : 'machine') : detectedField ? 'monitoring' : 'machine');
  const [fieldSeasonId, setFieldSeasonId] = useState<number | null>(
    initialTarget?.kind === 'monitoring' ? initialTarget.fieldSeasonId : detectedField?.fieldSeasonId ?? null
  );
  const [machine, setMachine] = useState<{ kind: 'vehicle' | 'implement'; id: string } | null>(
    initialTarget && initialTarget.kind !== 'monitoring' ? { kind: initialTarget.kind, id: initialTarget.id } : null
  );
  const [description, setDescription] = useState('');
  const [fleet, setFleet] = useState<{ vehicles: Vehicle[]; implements: Implement[] } | null>(null);
  const [fleetError, setFleetError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  // Pärast õnnestunud üleslaadimist ei laadi kordus faili uuesti (muidu tekiks duplikaat)
  const uploadedId = useRef<string | null>(null);
  const entryIdRef = useRef<string | null>(null);
  const descriptionSaved = useRef(false);
  const [locked, setLocked] = useState(false); // ref-i peegel renderduseks: pärast üleslaadimist sihtkohta enam ei muuda
  const [descLocked, setDescLocked] = useState(false);

  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  useEffect(() => {
    const url = URL.createObjectURL(photo.thumb ?? photo.file);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [photo]);

  useEffect(() => {
    let cancelled = false;
    // Ilma reaalaja telemeetriata (kiire); masina salvestatud viimane asukoht on vastuses ikka olemas
    api.getFleet({ telemetry: false })
      .then((f) => { if (!cancelled) setFleet({ vehicles: f.vehicles, implements: f.implements }); })
      .catch((e) => { if (!cancelled) setFleetError(e instanceof Error ? e.message : 'Tehnika laadimine ebaõnnestus'); });
    return () => { cancelled = true; };
  }, []);

  const vehicles = useMemo(() => {
    const list: (QuickMachine & { v: Vehicle })[] = (fleet?.vehicles ?? []).map((v) => ({ id: v.id, name: v.name, position: v.lastKnownPosition ?? null, v }));
    return sortMachinesByDistance(list, location);
  }, [fleet, location]);
  const implementsSorted = useMemo(() => {
    // Haakeriistal oma asukohta pole: haagitud haakeriist võtab masina asukoha
    const posOf = new Map((fleet?.vehicles ?? []).map((v) => [v.id, v.lastKnownPosition ?? null]));
    const list: (QuickMachine & { i: Implement })[] = (fleet?.implements ?? []).map((i) => ({
      id: i.id, name: i.name, position: i.assignedVehicleId ? posOf.get(i.assignedVehicleId) ?? null : null, i
    }));
    return sortMachinesByDistance(list, location);
  }, [fleet, location]);

  const fieldOptions = sortedFields.map((f) => {
    const d = location ? distanceToFieldM(f, location) : Infinity;
    const base = f.num ? `${f.num} ${f.name}` : f.name;
    return { value: String(f.fieldSeasonId), label: d > 0 && Number.isFinite(d) ? `${base} · ${formatDistance(d)}` : base };
  });

  const target: QuickTarget | null = mode === 'monitoring'
    ? (fieldSeasonId !== null ? { kind: 'monitoring', fieldSeasonId } : null)
    : machine ? { kind: machine.kind, id: machine.id } : null;

  // Sihtkoha nimi järgmise pildi vihjeks
  const targetLabel = (t: QuickTarget): string => {
    if (t.kind === 'monitoring') return `Seire · ${fields.find((f) => f.fieldSeasonId === t.fieldSeasonId)?.name ?? 'põld'}`;
    const name = t.kind === 'vehicle' ? fleet?.vehicles.find((v) => v.id === t.id)?.name : fleet?.implements.find((i) => i.id === t.id)?.name;
    return `Tehnika · ${name ?? ''}`.trim();
  };

  const save = async (again: boolean) => {
    if (!target || busy) return;
    setBusy(true);
    setError(null);
    setProgress(0);
    try {
      if (!uploadedId.current) {
        let owner: AttachmentOwnerRef;
        if (target.kind === 'monitoring') {
          // Kanne luuakse ainult korra: kordus kasutab sama id-d ja põldu enam muuta ei saa
          if (!entryIdRef.current) {
            entryIdRef.current = (await api.quickMonitoringEntry(target.fieldSeasonId, todayTallinn())).entryId;
            setLocked(true);
          }
          owner = { type: 'workEntry', id: entryIdRef.current };
        } else {
          owner = { type: target.kind, id: target.id };
        }
        uploadedId.current = (await api.uploadAttachment(owner, photo, setProgress)).id;
        setLocked(true);
        notifyAttachmentsChanged();
      }
      const text = description.trim();
      if (text && !descriptionSaved.current) {
        await api.updateAttachment(uploadedId.current, { description: text });
        descriptionSaved.current = true;
        setDescLocked(true);
      }
      onSaved(target, again, targetLabel(target));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Salvestamine ebaõnnestus');
    } finally {
      setBusy(false);
    }
  };

  const hasFields = fields.length > 0;
  const noLocationNote = !location
    ? 'Pildil pole asukohta: valik tuleb teha käsitsi.'
    : mode === 'monitoring' && !detectedField && fieldSeasonId === null ? 'Pilt ei jää ühegi põllu sisse: vali põld loendist (lähimad eespool).' : null;

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !busy) onClose(); }}>
      <DialogContent size="md" dismissible={!busy}>
        <DialogHeader title="Kuhu pilt lisada?" showClose={!busy} />
        <DialogBody>
          <div className="flex items-start gap-3">
            {previewUrl
              ? <img src={previewUrl} alt="Tehtud pilt" className="size-24 shrink-0 rounded-md border border-border object-cover" />
              : <div className="size-24 shrink-0 rounded-md border border-border bg-muted" />}
            <div className="flex min-w-0 flex-1 flex-col gap-1.5">
              <span className="text-xs text-muted-foreground">
                Tehtud: <span className="tabular-nums text-foreground">{formatDateTimeTallinn(photo.takenAt)}</span>
              </span>
              <Textarea
                aria-label="Kirjeldus"
                placeholder="Kirjeldus (valikuline)"
                rows={2}
                maxLength={MAX_DESCRIPTION_LENGTH}
                value={description}
                disabled={busy || descLocked}
                onChange={(e) => setDescription(e.target.value)}
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <Button
              type="button"
              aria-pressed={mode === 'monitoring'}
              className="h-16 flex-col gap-1 text-base"
              disabled={busy || locked}
              onClick={() => setMode('monitoring')}
            >
              <ScanSearch size={20} />
              <span>Seire</span>
            </Button>
            <Button
              type="button"
              aria-pressed={mode === 'machine'}
              className="h-16 flex-col gap-1 text-base"
              disabled={busy || locked}
              onClick={() => setMode('machine')}
            >
              <Tractor size={20} />
              <span>Tehnika</span>
            </Button>
          </div>

          {noLocationNote && <p className="text-xs text-muted-foreground">{noLocationNote}</p>}

          {mode === 'monitoring' && (
            hasFields ? (
              <Field label="Põld" hint={detectedField && detectedField.fieldSeasonId === fieldSeasonId ? 'Valitud pildi asukoha järgi' : undefined}>
                <Select
                  aria-label="Põld"
                  value={fieldSeasonId === null ? '' : String(fieldSeasonId)}
                  onValueChange={(v) => setFieldSeasonId(v ? Number(v) : null)}
                  options={fieldOptions}
                  placeholder="Vali põld…"
                  disabled={busy || locked}
                />
              </Field>
            ) : <Alert tone="warning">Sel hooajal pole põlde.</Alert>
          )}

          {mode === 'machine' && (
            <div className="flex flex-col gap-3">
              {fleetError && <Alert tone="error">{fleetError}</Alert>}
              {!fleet && !fleetError && <div className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 size={16} className="animate-spin" />Laadin tehnikat…</div>}
              {fleet && vehicles.length === 0 && implementsSorted.length === 0 && <p className="text-sm text-muted-foreground">Tehnikat pole registris.</p>}
              {vehicles.length > 0 && (
                <MachineList
                  title="Masinad"
                  items={vehicles.map((m) => ({ id: m.id, name: m.name, d: location ? distanceToMachineM(m, location) : Infinity }))}
                  selected={machine?.kind === 'vehicle' ? machine.id : null}
                  disabled={busy || locked}
                  onSelect={(id) => setMachine({ kind: 'vehicle', id })}
                />
              )}
              {implementsSorted.length > 0 && (
                <MachineList
                  title="Haakeriistad"
                  items={implementsSorted.map((m) => ({ id: m.id, name: m.name, d: location ? distanceToMachineM(m, location) : Infinity }))}
                  selected={machine?.kind === 'implement' ? machine.id : null}
                  disabled={busy || locked}
                  onSelect={(id) => setMachine({ kind: 'implement', id })}
                />
              )}
            </div>
          )}

          {busy && (
            <div className="flex flex-col gap-1">
              <ProgressBar value={progress * 100} aria-label="Üleslaadimine" />
              <span className="text-2xs text-muted-foreground">Laen üles…</span>
            </div>
          )}
          {error && (
            <Alert tone="error" role="alert">
              <AlertCircle size={16} className="shrink-0" />
              <span>{error}. Vajuta uuesti „Salvesta“.</span>
            </Alert>
          )}
        </DialogBody>
        <DialogFooter className="flex-wrap">
          <Button type="button" variant="ghost" disabled={busy} onClick={onClose}>Loobu</Button>
          <Button type="button" disabled={!target || busy} onClick={() => void save(true)}>Salvesta ja pildista veel</Button>
          <Button type="button" variant="primary" disabled={!target || busy} onClick={() => void save(false)}>
            {busy ? <Loader2 size={14} className="animate-spin" /> : null}
            <span>Salvesta</span>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

const MachineList: React.FC<{
  title: string;
  items: { id: string; name: string; d: number }[];
  selected: string | null;
  disabled: boolean;
  onSelect: (id: string) => void;
}> = ({ title, items, selected, disabled, onSelect }) => (
  <div className="flex flex-col gap-1.5">
    <SectionTitle>{title}</SectionTitle>
    <div className="flex max-h-52 flex-col gap-1 overflow-y-auto">
      {items.map((m) => (
        <button
          key={m.id}
          type="button"
          disabled={disabled}
          aria-pressed={selected === m.id}
          onClick={() => onSelect(m.id)}
          className={cn(ROW, 'disabled:opacity-60', selected === m.id ? 'border-primary bg-primary/15 text-success-text' : 'border-border bg-secondary hover:bg-secondary-hover')}
        >
          <span className="min-w-0 truncate">{m.name}</span>
          {Number.isFinite(m.d) && <span className="num shrink-0 text-xs tabular-nums text-muted-foreground">{formatDistance(m.d)}</span>}
        </button>
      ))}
    </div>
  </div>
);
