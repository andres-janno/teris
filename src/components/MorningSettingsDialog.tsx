// src/components/MorningSettingsDialog.tsx — kasutaja hommikuse kokkuvõtte e-kirja seaded (kasutajamenüü „Hommikune kokkuvõte“).
// Aadress on kasutaja konto e-post (ainult lugemiseks). Proovikiri saadetakse alati SALVESTATUD seadetega.
import React, { useEffect, useMemo, useState } from 'react';
import { AlertCircle, Check, Mail, RotateCcw, Send } from 'lucide-react';
import { api } from '../services/api';
import { SUMMARY_TIME_OPTIONS, type MorningSettings, type SummaryTime } from '../types/morning';
import { firstMailDay, firstMailText } from './morning/morningSettingsLogic';
import { Alert, Button, CheckboxField, Dialog, DialogBody, DialogContent, DialogFooter, DialogForm, DialogHeader, Field, Select, hintTextClass } from './ui';

interface MorningSettingsDialogProps {
  open: boolean;
  onClose: () => void;
}

const TIME_OPTIONS = SUMMARY_TIME_OPTIONS.map((t) => ({ value: t, label: t }));

export const MorningSettingsDialog: React.FC<MorningSettingsDialogProps> = ({ open, onClose }) => {
  const [saved, setSaved] = useState<MorningSettings | null>(null);
  const [enabled, setEnabled] = useState(false);
  const [time, setTime] = useState<SummaryTime>('06:00');
  const [weekdaysOnly, setWeekdaysOnly] = useState(true);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [testBusy, setTestBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0); // „Proovi uuesti“ laadib seaded uuesti
  const [testResult, setTestResult] = useState<{ ok: boolean; text: string } | null>(null);

  const apply = (s: MorningSettings) => {
    setSaved(s);
    setEnabled(s.enabled);
    setTime(s.time);
    setWeekdaysOnly(s.weekdaysOnly);
  };

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setError(null);
    setNotice(null);
    setTestResult(null);
    setSaved(null);
    setLoading(true);
    api.getMorningSettings()
      .then((s) => { if (!cancelled) apply(s); })
      .catch((err) => { if (!cancelled) setError(err instanceof Error ? err.message : 'Seadete laadimine ebaõnnestus'); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [open, reloadKey]);

  const hasEmail = !!saved?.email;
  const dirty = !!saved && (enabled !== saved.enabled || time !== saved.time || weekdaysOnly !== saved.weekdaysOnly);
  // Esimese kirja päev on teada ainult sisselülitamisel (seni välja lülitatud); muidu seadet ei muudeta „algusena“
  const firstMail = useMemo(
    () => (enabled && saved && !saved.enabled ? firstMailText(firstMailDay(new Date(), time, weekdaysOnly), time) : null),
    [enabled, saved, time, weekdaysOnly]
  );

  if (!open) return null;

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!saved || !dirty) return;
    setError(null);
    setNotice(null);
    setTestResult(null);
    setBusy(true);
    try {
      apply(await api.saveMorningSettings({ enabled, time, weekdaysOnly }));
      setNotice('Seaded salvestatud.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Seadete salvestamine ebaõnnestus');
    } finally {
      setBusy(false);
    }
  };

  const sendTest = async () => {
    setError(null);
    setNotice(null);
    setTestResult(null);
    setTestBusy(true);
    try {
      const r = await api.sendMorningTestMail();
      setTestResult({ ok: true, text: `Proovikiri saadeti aadressile ${r.to}.` });
    } catch (err) {
      setTestResult({ ok: false, text: err instanceof Error ? err.message : 'Proovikirja saatmine ebaõnnestus' });
    } finally {
      setTestBusy(false);
    }
  };

  const working = busy || testBusy;

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent size="md" dismissible={!working}>
        <DialogHeader
          icon={<Mail size={22} />}
          title="Hommikune kokkuvõte"
          description="Sama kokkuvõte, mis vaates „Täna“, tuleb sulle igal hommikul e-postile."
        />
        <DialogForm onSubmit={save}>
          <DialogBody>
            {error && (
              <Alert tone="error">
                <AlertCircle size={16} className="shrink-0" />
                <span>{error}</span>
              </Alert>
            )}
            {notice && (
              <Alert tone="success">
                <Check size={16} className="shrink-0" />
                <span>{notice}</span>
              </Alert>
            )}
            {loading && <p className={hintTextClass}>Laen seadeid…</p>}
            {!loading && !saved && error && (
              <div>
                <Button type="button" onClick={() => setReloadKey((k) => k + 1)}>
                  <RotateCcw size={14} aria-hidden="true" />
                  <span>Proovi uuesti</span>
                </Button>
              </div>
            )}

            {saved && (
              <>
                <div className="flex flex-col gap-1 text-sm">
                  <span className="text-xs font-medium text-muted-foreground">E-posti aadress</span>
                  {hasEmail ? <span className="break-all text-foreground">{saved.email}</span> : <span className="text-subtle">puudub</span>}
                  {!hasEmail && <p className="text-2xs text-subtle">Lisa kasutajale e-posti aadress</p>}
                </div>

                <CheckboxField
                  label="Saada hommikune kokkuvõte e-postile"
                  checked={enabled}
                  onCheckedChange={setEnabled}
                  disabled={busy || (!hasEmail && !saved.enabled)}
                  hint={hasEmail
                    ? 'Kiri tuleb sinu konto aadressile. Selle saab välja lülitada ka kirjas oleva lingiga.'
                    : saved.enabled ? 'Aadressi pole, seega kirja ei saadeta. Saad selle siin välja lülitada.' : undefined}
                />
                {firstMail && <p className="text-sm text-foreground" role="status">{firstMail}</p>}

                <Field label="Saatmise aeg (Tallinna aeg)" htmlFor="morning-time">
                  <Select
                    id="morning-time"
                    value={time}
                    onValueChange={(v) => setTime(v as SummaryTime)}
                    options={TIME_OPTIONS}
                    disabled={!enabled || busy}
                    className="w-32"
                  />
                </Field>

                <CheckboxField
                  label="Ainult tööpäevadel"
                  checked={weekdaysOnly}
                  onCheckedChange={setWeekdaysOnly}
                  disabled={!enabled || busy}
                  hint="Laupäeval ja pühapäeval kirja ei tule. Esmaspäevases kirjas on ka reede, laupäev ja pühapäev."
                />

                <div className="flex flex-col gap-2 border-t border-border pt-4">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <Button type="button" onClick={() => void sendTest()} disabled={!hasEmail || dirty || working} aria-busy={testBusy}>
                      <Send size={14} aria-hidden="true" />
                      <span>Saada proovikiri</span>
                    </Button>
                  </div>
                  <p className="text-2xs text-subtle">
                    {dirty
                      ? 'Salvesta muudatused enne: proovikiri saadetakse salvestatud seadetega.'
                      : 'Proovikiri saadetakse kohe sinu aadressile, ka siis, kui kirja saatmine on välja lülitatud.'}
                  </p>
                  {testResult && (
                    <Alert tone={testResult.ok ? 'success' : 'error'} role={testResult.ok ? 'status' : 'alert'}>
                      {testResult.ok ? <Check size={16} className="shrink-0" /> : <AlertCircle size={16} className="shrink-0" />}
                      <span>{testResult.text}</span>
                    </Alert>
                  )}
                </div>
              </>
            )}
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose} disabled={working}>Sulge</Button>
            <Button type="submit" variant="primary" disabled={!saved || !dirty || working} aria-busy={busy}>
              <Check size={16} aria-hidden="true" />
              <span>Salvesta</span>
            </Button>
          </DialogFooter>
        </DialogForm>
      </DialogContent>
    </Dialog>
  );
};
