// src/components/SoilSampleUploadModal.tsx
import React, { useState, useRef } from 'react';
import {
  UploadCloud,
  FileArchive,
  Check,
  AlertCircle,
  RefreshCw
} from 'lucide-react';
import type { SoilSample } from '../types/soilSample';
import { parseSoilSampleShapefileZip } from '../services/soilSampleParser';
import { parseYaraSoilCsv } from '../services/soilSampleCsvParser';
import {
  Alert, Badge, Button, Card, Dialog, DialogContent, DialogHeader, DialogBody, DialogFooter, Dropzone,
  dropzoneIconClass, dropzoneStateClass, fileReuploadHintClass, previewBoxClass, previewCropClass, previewFieldRowClass, previewFieldsScrollClass, previewHeaderClass, previewValueClass,
  uploadFormatListClass,
} from './ui';

interface SoilSampleUploadModalProps {
  isOpen: boolean;
  onClose: () => void;
  /** Viskab vea, kui import ebaõnnestub — aken jääb lahti ja näitab teadet. */
  onSamplesImported: (samples: SoilSample[]) => Promise<void>;
  /** Põllu number → „nr nimi“ */
  fieldNamesByCode: Map<string, string>;
}

export const SoilSampleUploadModal: React.FC<SoilSampleUploadModalProps> = ({
  isOpen,
  onClose,
  onSamplesImported,
  fieldNamesByCode
}) => {
  const [isDragging, setIsDragging] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [parsedPreview, setParsedPreview] = useState<SoilSample[] | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  if (!isOpen) return null;

  const handleFileProcess = async (file: File) => {
    setError(null);
    setIsProcessing(true);
    try {
      const name = file.name.toLowerCase();
      let samples: SoilSample[];
      if (name.endsWith('.zip')) samples = await parseSoilSampleShapefileZip(await file.arrayBuffer());
      else if (name.endsWith('.csv')) samples = parseYaraSoilCsv(await file.text());
      else throw new Error('Vali PMK proovipunktide .ZIP või Yara/Kevili analüüsi .CSV fail.');
      if (samples.length === 0) throw new Error('Failist ei leitud mullaproove.');

      setParsedPreview(samples);
    } catch (err: any) {
      console.error('Soil sample file parsing error:', err);
      setError(err.message || 'Viga faili töötlemisel.');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = () => {
    setIsDragging(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      handleFileProcess(e.dataTransfer.files[0]);
    }
  };

  const handleFileInput = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      handleFileProcess(e.target.files[0]);
    }
  };

  const handleConfirmImport = async () => {
    if (!parsedPreview) return;
    setError(null);
    setIsProcessing(true);
    try {
      await onSamplesImported(parsedPreview);
      onClose();
    } catch (err: any) {
      setError(err.message || 'Mullaproovide import ebaõnnestus');
    } finally {
      setIsProcessing(false);
    }
  };

  const distinctFields = parsedPreview ? new Set(parsedPreview.map((s) => s.fieldCode)).size : 0;
  const missingCodes = parsedPreview
    ? [...new Set(parsedPreview.map((s) => s.fieldCode))].filter((c) => !fieldNamesByCode.has(c))
    : [];

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent size="md" dismissible={!isProcessing}>
        <DialogHeader
          icon={<UploadCloud size={24} />}
          title="Impordi mullaproovid"
          description="PMK proovipunktide .ZIP (Shapefile, WGS84) või Yara/Kevili analüüsi .CSV"
        />
        <DialogBody>
          <Dropzone
            dragging={isDragging}
            hasFile={!!parsedPreview}
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
            onClick={() => fileInputRef.current?.click()}
          >
            <input
              type="file"
              ref={fileInputRef}
              accept=".zip,.csv"
              hidden
              onChange={handleFileInput}
            />

            {isProcessing ? (
              <div className={dropzoneStateClass}>
                <RefreshCw size={36} className="animate-spin" />
                <p>Loen faili…</p>
              </div>
            ) : parsedPreview ? (
              <div className={dropzoneStateClass}>
                <FileArchive size={36} />
                <h4>Loetud {parsedPreview.length} mullaproovi</h4>
                <p>{distinctFields} põllu numbrit</p>
                <span className={fileReuploadHintClass}>Klõpsa siia uue faili valimiseks</span>
              </div>
            ) : (
              <div className={dropzoneStateClass}>
                <UploadCloud size={44} className={dropzoneIconClass} />
                <h4>Lohista mullaproovide .ZIP või .CSV fail siia</h4>
                <p>või klõpsa faili valimiseks arvutist</p>
                <div className={uploadFormatListClass}>
                  <Badge>.ZIP (PMK)</Badge>
                  <Badge>.CSV (Yara)</Badge>
                </div>
              </div>
            )}
          </Dropzone>

          {error && (
            <Alert tone="error">
              <AlertCircle size={18} />
              <span>{error}</span>
            </Alert>
          )}

          {missingCodes.length > 0 && (
            <Alert tone="warning">
              <AlertCircle size={18} />
              <span>Terises pole põlde numbritega {missingCodes.join(', ')} — need proovid imporditakse, aga põllu aknas neid ei näe enne, kui põld on olemas.</span>
            </Alert>
          )}

          {parsedPreview && (
            <Card variant="tile" padding="sm" className={previewBoxClass}>
              <div className={previewHeaderClass}>
                <strong>Leitud proovid ({parsedPreview.length})</strong>
              </div>

              <div className={previewFieldsScrollClass}>
                {parsedPreview.slice(0, 10).map((s, idx) => (
                  <div key={idx} className={previewFieldRowClass}>
                    <div>
                      <strong>{fieldNamesByCode.get(s.fieldCode) ?? `Põld ${s.fieldCode}`}</strong>
                      <span className={previewCropClass}>{s.sampleName ? `${s.sampleName} · ${s.sampleNumber}` : `Proov ${s.sampleNumber}`} ({s.year})</span>
                    </div>
                    <div className={previewValueClass}>pH {s.ph ?? '-'}{!s.geometry && <Badge>asukoht joonistamata</Badge>}</div>
                  </div>
                ))}
                {parsedPreview.length > 10 && (
                  <div>
                    ...ja veel {parsedPreview.length - 10} proovi
                  </div>
                )}
              </div>
            </Card>
          )}
        </DialogBody>

        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Loobu</Button>
          {parsedPreview && (
            <Button variant="primary" onClick={handleConfirmImport} disabled={isProcessing}>
              <Check size={16} />
              <span>Lisa {parsedPreview.length} mullaproovi</span>
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
