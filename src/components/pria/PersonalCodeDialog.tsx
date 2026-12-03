// src/components/pria/PersonalCodeDialog.tsx — kasutaja PRIA isikukood (saatja X-tee päises). Täiskoodi klient tagasi ei saa.
import { useEffect, useState } from 'react';
import { IdCard, Check } from 'lucide-react';
import { api } from '../../services/api';
import { isValidPersonalCode } from '../../services/personalCode';
import { Alert, Button, Field, Input, Select, Dialog, DialogContent, DialogForm, DialogHeader, DialogBody, DialogFooter } from '../ui';

const COUNTRIES = [
  { value: 'EST', label: 'Eesti' },
  { value: 'FIN', label: 'Soome' },
  { value: 'LVA', label: 'Läti' },
  { value: 'LTU', label: 'Leedu' }
];

export function PersonalCodeDialog({ open, onOpenChange, masked, country: initialCountry, onSaved }: {
  open: boolean; onOpenChange: (open: boolean) => void;
  /** Salvestatud kood maskituna (null = pole). */
  masked: string | null; country: string;
  onSaved: (personalCodeMasked: string | null, country: string) => void;
}) {
  const [country, setCountry] = useState(initialCountry || 'EST');
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Avamisel alustame salvestatud riigist (komponent jääb püsti ka suletuna)
  useEffect(() => { if (open) setCountry(initialCountry || 'EST'); }, [open, initialCountry]);

  if (!open) return null;

  const close = () => { setCode(''); setError(null); onOpenChange(false); };
  const save = async (value: string | null) => {
    setError(null);
    if (value !== null && !isValidPersonalCode(value, country)) return setError('Isikukood on vigane: lubatud on ainult tähed (A-Z), numbrid ja märgid + - *, ilma tühikuta');
    setBusy(true);
    try {
      const r = await api.priaSetPersonalCode(value, country);
      onSaved(r.personalCodeMasked, country);
      close();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Isikukoodi salvestamine ebaõnnestus');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => { if (!o && !busy) close(); }}>
      <DialogContent size="sm" dismissible={!busy}>
        <DialogForm onSubmit={(e) => { e.preventDefault(); void save(code.trim()); }}>
          <DialogHeader icon={<IdCard size={22} />} title="PRIA isikukood" description="Isikukoodiga saadad Terisest andmeid PRIA e-põlluraamatusse. Seda ei näe teised kasutajad." />
          <DialogBody>
            {error && <Alert tone="error"><span>{error}</span></Alert>}
            {masked && (
              <div className="flex items-center justify-between gap-2 text-sm">
                <span>Salvestatud: <span className="num">{masked}</span></span>
                <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => void save(null)}>Eemalda</Button>
              </div>
            )}
            <Field label="Riik" htmlFor="pria-country">
              <Select id="pria-country" value={country} onValueChange={setCountry} options={COUNTRIES} />
            </Field>
            <Field label="Isikukood" htmlFor="pria-code">
              <Input id="pria-code" inputMode="numeric" autoComplete="off" value={code} onChange={(e) => setCode(e.target.value)} />
            </Field>
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={close} disabled={busy}>Loobu</Button>
            <Button type="submit" variant="primary" disabled={busy || !code.trim()}>
              <Check size={16} />
              <span>Salvesta</span>
            </Button>
          </DialogFooter>
        </DialogForm>
      </DialogContent>
    </Dialog>
  );
}
