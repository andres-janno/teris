// src/components/SoilSampleDialog.tsx — ühe mullaproovi kõik näitajad, labori hinnang, proovivõtu kuupäev ja asukoht.
import React, { useState } from 'react';
import { FlaskConical, PenLine, Trash2, AlertCircle } from 'lucide-react';
import type { SoilSample } from '../types/soilSample';
import { SOIL_METRIC_CONFIG, SOIL_METRIC_GROUPS, getSoilMetricLevel, type SoilSampleMetricKey } from '../types/soilSample';
import { SOIL_LAB_LABEL } from '../services/soilSampleFields';
import { api } from '../services/api';
import { OwnerAttachments } from './attachments/OwnerAttachments';
import { Alert, Badge, Button, DateInput, Dialog, DialogBody, DialogContent, DialogFooter, DialogHeader, Field,
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow, soilValueClass } from './ui';

interface Props {
  sample: SoilSample;
  fieldLabel: string;
  onClose: () => void;
  onSaved: (s: SoilSample) => void;
  onStartDraw?: () => void; // puudub, kui põllul pole kuju
}

type ValueKey = Exclude<SoilSampleMetricKey, 'age'>;

const fmt = (n: number | null | undefined) =>
  n === null || n === undefined ? '–' : String(Math.round(n * 100) / 100).replace('.', ',');

// Värvita lisaread (naatrium, lõimis)
const EXTRA_ROWS: { label: string; unit: string; get: (s: SoilSample) => number | null | undefined }[] = [
  { label: 'Naatrium (Na)', unit: 'mg/kg', get: (s) => s.sodium },
  { label: 'Liiv', unit: '%', get: (s) => s.sand },
  { label: 'Tolm', unit: '%', get: (s) => s.silt },
  { label: 'Savi', unit: '%', get: (s) => s.clay }
];

export const SoilSampleDialog: React.FC<Props> = ({ sample, fieldLabel, onClose, onSaved, onStartDraw }) => {
  const [sampledAt, setSampledAt] = useState(sample.sampledAt ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const title = sample.sampleName ?? `Proov ${sample.sampleNumber}`;
  const location = sample.geometry?.type === 'LineString' ? 'joon' : sample.geometry ? 'punkt' : null;

  const save = async (patch: Parameters<typeof api.updateSoilSample>[1]) => {
    setBusy(true); setError(null);
    try { onSaved(await api.updateSoilSample(sample.id, patch)); }
    catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  };

  const metricRow = (key: ValueKey) => {
    const cfg = SOIL_METRIC_CONFIG[key];
    const v = sample[key];
    const rating = sample.labRatings?.[key];
    return (
      <TableRow key={key}>
        <TableCell>{cfg.label}</TableCell>
        <TableCell numeric className={soilValueClass} data-level={getSoilMetricLevel(key, v)}>{fmt(v)}</TableCell>
        <TableCell>{cfg.unit}</TableCell>
        <TableCell>{rating ? `${SOIL_LAB_LABEL[sample.lab]}: ${rating.rating.toLowerCase()}${rating.reference !== null ? ` (võrdlus ${fmt(rating.reference)})` : ''}` : ''}</TableCell>
      </TableRow>
    );
  };

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent size="md" dismissible={!busy}>
        <DialogHeader
          icon={<FlaskConical size={22} />}
          title={[title, fieldLabel].filter(Boolean).join(' · ')}
          description={[SOIL_LAB_LABEL[sample.lab], sample.orderNo ?? sample.sampleNumber, String(sample.year), sample.cropName].filter(Boolean).join(' · ')}
        />
        <DialogBody>
          <Table dense bordered scroll="none">
            <TableHeader>
              <TableRow><TableHead>Näitaja</TableHead><TableHead numeric>Väärtus</TableHead><TableHead>Ühik</TableHead><TableHead>Labori hinnang</TableHead></TableRow>
            </TableHeader>
            <TableBody>
              {SOIL_METRIC_GROUPS.map((g) => (
                <React.Fragment key={g.label}>
                  <TableRow tone="group"><TableCell colSpan={4}>{g.label}</TableCell></TableRow>
                  {g.keys.filter((k): k is ValueKey => k !== 'age').map(metricRow)}
                </React.Fragment>
              ))}
              <TableRow tone="group"><TableCell colSpan={4}>Muu</TableCell></TableRow>
              {EXTRA_ROWS.map((r) => (
                <TableRow key={r.label}><TableCell>{r.label}</TableCell><TableCell numeric>{fmt(r.get(sample))}</TableCell><TableCell>{r.unit}</TableCell><TableCell /></TableRow>
              ))}
              <TableRow><TableCell>Lõimis</TableCell><TableCell colSpan={3}>{sample.textureClass ?? '–'}</TableCell></TableRow>
            </TableBody>
          </Table>

          <Field htmlFor="soil-sampled-at" label="Proovivõtu kuupäev">
            <DateInput id="soil-sampled-at" value={sampledAt} onChange={setSampledAt} disabled={busy} />
          </Field>

          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium text-muted-foreground">Asukoht:</span>
            <Badge>{location ?? 'joonistamata'}</Badge>
            {onStartDraw && (
              <Button size="sm" variant="ghost" onClick={onStartDraw} disabled={busy}>
                <PenLine size={14} /><span>{location ? 'Muuda asukohta' : 'Joonista asukoht'}</span>
              </Button>
            )}
            {location && (
              <Button size="sm" variant="ghost" onClick={() => save({ geometry: null })} disabled={busy}>
                <Trash2 size={14} /><span>Eemalda asukoht</span>
              </Button>
            )}
          </div>

          <OwnerAttachments
            owner={{ type: 'soilSample', id: sample.id }}
            title="Manused (labori PDF, pildid)"
            onCountChange={(n) => onSaved({ ...sample, attachmentCount: n })}
          />

          {error && <Alert tone="error"><AlertCircle size={18} /><span>{error}</span></Alert>}
        </DialogBody>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} disabled={busy}>Sulge</Button>
          <Button variant="primary" disabled={busy || sampledAt === (sample.sampledAt ?? '')}
            onClick={() => save({ sampledAt: sampledAt || null })}>
            Salvesta kuupäev
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
