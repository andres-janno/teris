// src/components/attachments/QuickPhotoButton.tsx — ülamenüü kaameranupp (ainult puuteseadmel): avab kohe telefoni kaamera,
// pärast pilti küsib dialoog sihtkoha. „Salvesta ja pildista veel“ jätab sihtkoha meelde ja avab kaamera uuesti.
import React, { useCallback, useMemo, useRef, useState } from 'react';
import { Camera, Loader2, X } from 'lucide-react';
import { prepareFile, type PreparedUpload } from '../../services/attachmentFiles';
import { seasonFields } from '../../services/quickPhoto';
import { todayTallinn } from '../../services/dateFormat';
import type { MasterField } from '../../types/field';
import { alertDialog } from '../ConfirmDialog';
import { Button } from '../ui';
import { QuickPhotoDialog, type QuickTarget } from './QuickPhotoDialog';

export const QuickPhotoButton: React.FC<{ fields: MasterField[] }> = ({ fields }) => {
  const inputRef = useRef<HTMLInputElement>(null);
  const [isTouch] = useState(() => {
    try { return window.matchMedia('(pointer: coarse)').matches; } catch { return false; }
  });
  const [preparing, setPreparing] = useState(false);
  const [photo, setPhoto] = useState<{ key: number; upload: PreparedUpload } | null>(null);
  const [sticky, setSticky] = useState<{ target: QuickTarget; label: string } | null>(null);
  const seq = useRef(0);

  // Käimasoleva aasta hooaja põllud (Tallinna aasta, mitte menüüs valitud aasta)
  const quickFields = useMemo(() => seasonFields(fields, Number(todayTallinn().slice(0, 4))), [fields]);

  const openCamera = useCallback(() => inputRef.current?.click(), []);

  const onFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = ''; // sama faili saab uuesti valida
    if (!file) return;
    setPreparing(true);
    try {
      setPhoto({ key: ++seq.current, upload: await prepareFile(file, 'camera') });
    } catch (err) {
      await alertDialog(err instanceof Error ? err.message : 'Pildi töötlemine ebaõnnestus');
    } finally {
      setPreparing(false);
    }
  };

  if (!isTouch) return null;
  return (
    <>
      <input type="file" ref={inputRef} hidden accept="image/*" capture="environment" onChange={(e) => void onFile(e)} />
      <Button size="sm" className="px-2.5" aria-label="Pildista" title="Pildista" disabled={preparing} onClick={openCamera}>
        {preparing ? <Loader2 size={16} className="animate-spin" /> : <Camera size={16} />}
      </Button>
      {photo && (
        <QuickPhotoDialog
          key={photo.key}
          photo={photo.upload}
          fields={quickFields}
          initialTarget={sticky?.target ?? null}
          onClose={() => { setPhoto(null); setSticky(null); }}
          onSaved={(target, again, label) => {
            setPhoto(null);
            setSticky(again ? { target, label } : null);
            // Brauser võib kaamera avamise ilma puutejärgse kasutaja tegevuseta blokeerida: siis jääb alla „Pildista järgmine“ riba
            if (again) openCamera();
          }}
        />
      )}
      {sticky && !photo && !preparing && (
        <div className="fixed inset-x-4 bottom-4 z-1000 flex items-center gap-2 rounded-md border border-border bg-popover p-2 shadow-lg">
          <span className="min-w-0 flex-1 truncate text-sm">{sticky.label}</span>
          <Button size="sm" variant="primary" onClick={openCamera}><Camera size={14} /><span>Pildista järgmine</span></Button>
          <Button size="icon-sm" variant="ghost" aria-label="Lõpeta" title="Lõpeta" onClick={() => setSticky(null)}><X size={14} /></Button>
        </div>
      )}
    </>
  );
};
