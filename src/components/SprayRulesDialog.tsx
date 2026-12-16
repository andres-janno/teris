// src/components/SprayRulesDialog.tsx — „Pritsimise ilmatingimused“ (ainult administraator): piirid, mille järgi
// hommikuses kokkuvõttes pritsimisaknad arvutatakse. Reeglid kehtivad kogu ettevõttele.
import React, { useEffect, useMemo, useState } from 'react';
import { AlertCircle, Check, CloudSun, RotateCcw } from 'lucide-react';
import { api } from '../services/api';
import { DEFAULT_SPRAY_RULES, SPRAY_RULE_LIMITS, type SprayRules } from '../types/morning';
import { validateSprayRules, toSprayRules, sameRules, saveActionFor, type SprayRulesDraft } from './morning/sprayRulesLogic';
import { formatNumberText } from './ui/NumberInput';
import { Alert, Button, Dialog, DialogBody, DialogContent, DialogFooter, DialogForm, DialogHeader, Field, FormGrid, NumberInput, hintTextClass } from './ui';

interface SprayRulesDialogProps {
  open: boolean;
  onClose: () => void;
  /** Tugivaade: ainult lugemine. */
  readOnly?: boolean;
}

const KEYS = Object.keys(SPRAY_RULE_LIMITS) as (keyof SprayRules)[];
const fmt = (n: number) => formatNumberText(n, 1);
const fmtLimit = (n: number) => fmt(n).replace('-', '−');
const DEFAULTS_TEXT = (() => {
  const d = DEFAULT_SPRAY_RULES;
  return `Vaikimisi: tuul kuni ${fmt(d.maxWindMs)} m/s, puhangud kuni ${fmt(d.maxGustMs)} m/s, temperatuur ${fmt(d.minTempC)}–${fmt(d.maxTempC)} °C, `
    + `õhuniiskus vähemalt ${fmt(d.minHumidityPct)} %, ${d.dryHoursAfter} h sajuta pärast akent, aken vähemalt ${d.minWindowHours} h.`;
})();

export const SprayRulesDialog: React.FC<SprayRulesDialogProps> = ({ open, onClose, readOnly = false }) => {
  const [saved, setSaved] = useState<SprayRules | null>(null);
  const [isDefault, setIsDefault] = useState(true);
  const [draft, setDraft] = useState<SprayRulesDraft | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [showErrors, setShowErrors] = useState(false);
  const [restoredInForm, setRestoredInForm] = useState(false); // „Taasta vaikimisi“ on vormis, serveris veel mitte

  const load = async (isCancelled: () => boolean = () => false) => {
    setLoading(true);
    try {
      const r = await api.getSprayRules();
      if (isCancelled()) return;
      setSaved(r.rules);
      setIsDefault(r.isDefault);
      setDraft({ ...r.rules });
    } catch (err) {
      if (!isCancelled()) setError(err instanceof Error ? err.message : 'Pritsimisreeglite laadimine ebaõnnestus');
    } finally {
      if (!isCancelled()) setLoading(false);
    }
  };

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setError(null);
    setNotice(null);
    setShowErrors(false);
    setRestoredInForm(false);
    setSaved(null);
    setDraft(null);
    void load(() => cancelled);
    return () => { cancelled = true; };
  }, [open]);

  const errors = useMemo(() => (draft ? validateSprayRules(draft) : {}), [draft]);
  const hasErrors = Object.keys(errors).length > 0;
  const dirty = !!draft && !!saved && !sameRules(draft, saved);

  if (!open) return null;

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft || readOnly) return;
    setNotice(null);
    setError(null);
    if (hasErrors) { setShowErrors(true); return; }
    setBusy(true);
    try {
      const rules = toSprayRules(draft);
      // Vaikeväärtustega mustand = serveri taastamine, nii jääb seis sama mis „Taasta vaikimisi“ puhul (isDefault tõene)
      const toDefault = saveActionFor(draft) === 'reset';
      if (toDefault) await api.resetSprayRules(); else await api.saveSprayRules(rules);
      // Seis rakendatakse kohe kohapeal: serveri vastus oli edukas, seega teade ja vorm on mõlemad tõesed ka siis, kui uuesti laadimine ebaõnnestuks
      setSaved(rules);
      setIsDefault(toDefault);
      setDraft({ ...rules });
      setRestoredInForm(false);
      setNotice(toDefault ? 'Reeglid taastati vaikeväärtustele.' : 'Reeglid salvestatud. Uued piirid kehtivad järgmisest kokkuvõttest.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Pritsimisreeglite salvestamine ebaõnnestus');
    } finally {
      setBusy(false);
    }
  };

  // Ainult vorm: serveris muutub midagi alles „Salvesta“ peale, „Tühista“ jätab kõik nagu oli
  const restoreInForm = () => {
    setNotice(null);
    setError(null);
    setShowErrors(false);
    setDraft({ ...DEFAULT_SPRAY_RULES });
    setRestoredInForm(true);
  };

  const setField = (k: keyof SprayRules, v: number | null) => { setRestoredInForm(false); setDraft((d) => (d ? { ...d, [k]: v } : d)); };

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent size="md" dismissible={!busy}>
        <DialogHeader
          icon={<CloudSun size={22} />}
          title="Pritsimise ilmatingimused"
          description="Nende piiride järgi arvutatakse hommikuses kokkuvõttes pritsimisaknad. Piiril olev väärtus sobib."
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
              <Alert tone="success" role="status">
                <Check size={16} className="shrink-0" />
                <span>{notice}</span>
              </Alert>
            )}
            {loading && !draft && <p className={hintTextClass}>Laen reegleid…</p>}

            {draft && (
              <>
                <FormGrid stackNarrow>
                  {KEYS.map((k) => {
                    const lim = SPRAY_RULE_LIMITS[k];
                    const err = showErrors ? errors[k] : undefined;
                    return (
                      <Field
                        key={k}
                        label={lim.label}
                        htmlFor={`spray-${k}`}
                        error={err}
                        hint={`Lubatud ${fmtLimit(lim.min)} kuni ${fmtLimit(lim.max)} ${lim.unit}`}
                      >
                        <NumberInput
                          id={`spray-${k}`}
                          className="num"
                          value={draft[k]}
                          onChange={(v) => setField(k, v)}
                          decimals={lim.integer ? 0 : 1}
                          integer={lim.integer}
                          min={lim.min}
                          max={lim.max}
                          end={lim.unit}
                          disabled={busy || readOnly}
                          aria-invalid={err ? true : undefined}
                        />
                      </Field>
                    );
                  })}
                </FormGrid>
                {showErrors && hasErrors && <p className="text-2xs text-destructive" role="alert">Paranda märgitud väljad.</p>}
                <p className="text-2xs text-subtle">{DEFAULTS_TEXT}</p>
                {restoredInForm && <p className="text-2xs text-subtle" role="status">Vaikeväärtused on vormis. Need hakkavad kehtima alles pärast „Salvesta“; „Tühista“ jätab praegused reeglid.</p>}
                {!isDefault && <p className="text-2xs text-subtle">Praegu kehtivad ettevõtte oma reeglid, mis erinevad vaikeväärtustest.</p>}
              </>
            )}
          </DialogBody>
          <DialogFooter>
            {!readOnly && (
              <Button type="button" variant="ghost" className="mr-auto" onClick={restoreInForm} disabled={busy || !draft || sameRules(draft, DEFAULT_SPRAY_RULES)}>
                <RotateCcw size={14} aria-hidden="true" />
                <span>Taasta vaikimisi</span>
              </Button>
            )}
            <Button type="button" variant="ghost" onClick={onClose} disabled={busy}>{readOnly ? 'Sulge' : 'Tühista'}</Button>
            {!readOnly && (
              <Button type="submit" variant="primary" disabled={!draft || !dirty || busy || (showErrors && hasErrors)} aria-busy={busy}>
                <Check size={16} aria-hidden="true" />
                <span>Salvesta</span>
              </Button>
            )}
          </DialogFooter>
        </DialogForm>
      </DialogContent>
    </Dialog>
  );
};
