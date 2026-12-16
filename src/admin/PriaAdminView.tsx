// PRIA ühenduse seaded ja avaandmete registrite (taimekaitsevahendid, väetised, sordid, klassifikaatorid) laadimise olek.
import { Alert, Button, Card, Field, FormGrid, Input, RadioField, RadioGroup, Table, TableBody, TableCell, TableEmpty, TableHead, TableHeader, TableRow } from '../components/ui';
import { useCallback, useEffect, useState } from 'react';
import { platformApi, type PriaAdminStatus, type PriaTestStep } from './platformApi.ts';
import { formatTallinn } from './format.ts';
import { adminActionsClass, adminCardClass, adminH2Class, adminHintClass, adminMutedClass } from './adminUi.ts';

type Settings = PriaAdminStatus['settings'];

const SOURCE_NAMES: Record<string, string> = {
  PLANT_PROTECTION: 'Taimekaitsevahendid',
  FERTILIZER: 'Väetised',
  VARIETY: 'Sordid',
  CLASSIFIERS: 'Klassifikaatorid (X-tee)'
};

export function PriaAdminView() {
  const [data, setData] = useState<PriaAdminStatus | null>(null);
  const [form, setForm] = useState<Settings | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [testCode, setTestCode] = useState('');
  const [testSteps, setTestSteps] = useState<PriaTestStep[] | null>(null);
  const [testing, setTesting] = useState(false);

  const load = useCallback(async (resetForm: boolean) => {
    try {
      const d = await platformApi.getPriaAdmin();
      setData(d);
      if (resetForm) setForm(d.settings);
      setError('');
    } catch (err) {
      setError((err as Error).message);
    }
  }, []);

  useEffect(() => {
    void load(true);
  }, [load]);

  const save = async () => {
    if (!form) return;
    setBusy(true);
    setNotice('');
    try {
      await platformApi.savePriaAdminSettings(form);
      setNotice('Seaded salvestatud');
      setError('');
      await load(true);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  // Testib vormil olevaid (ka salvestamata) seadeid
  const testConnection = async () => {
    if (!form) return;
    setTesting(true);
    setTestSteps(null);
    try {
      setTestSteps((await platformApi.testPriaConnection(form, testCode)).steps);
      setError('');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setTesting(false);
    }
  };

  const reload = async () => {
    setBusy(true);
    setNotice('');
    try {
      await platformApi.reloadPriaRegistries();
      setNotice('Laadimine käivitatud, olek uueneb mõne sekundi pärast');
      setError('');
      setTimeout(() => void load(false), 5000);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const set = (patch: Partial<Settings>) => {
    setForm((f) => (f ? { ...f, ...patch } : f));
    setTestSteps(null);
  };
  const isXroad = form?.mode === 'xroad' || form?.mode === 'xroadTest';

  return (
    <>
      {error && <Alert tone="error">{error}</Alert>}
      {notice && <Alert>{notice}</Alert>}
      <Card className={adminCardClass}>
        <h2 className={adminH2Class}>PRIA ühendus</h2>
        {!form && !error && <div className={adminMutedClass}>Laadin…</div>}
        {form && (
          <FormGrid>
            <Field label="Režiim" span="full">
              <RadioGroup value={form.mode} onValueChange={(v) => set({ mode: v as Settings['mode'] })}>
                <RadioField value="off" label="Väljas" />
                <RadioField value="mock" label="Aseaine (demo)" />
                <RadioField value="xroadTest" label="X-tee test (ee-test)" />
                <RadioField value="xroad" label="X-tee" />
              </RadioGroup>
            </Field>
            <Field label="Turvaserveri URL" htmlFor="pria-url">
              <Input id="pria-url" value={form.securityServerUrl} onChange={(e) => set({ securityServerUrl: e.target.value })} maxLength={500} />
            </Field>
            <Field label="X-tee klient (INSTANCE/CLASS/MEMBER/SUBSYSTEM)" htmlFor="pria-client">
              <Input id="pria-client" value={form.xroadClient} onChange={(e) => set({ xroadClient: e.target.value })} maxLength={200} />
            </Field>
            <Field label="PRIA alamsüsteem (INSTANCE/CLASS/MEMBER/SUBSYSTEM)" htmlFor="pria-service">
              <Input id="pria-service" value={form.serviceId} onChange={(e) => set({ serviceId: e.target.value })} maxLength={200} />
            </Field>
            <Field label="Isikukood testiks (valikuline)" htmlFor="pria-test-code">
              <Input id="pria-test-code" value={testCode} onChange={(e) => { setTestCode(e.target.value.replace(/\D/g, '')); setTestSteps(null); }} maxLength={11} inputMode="numeric" autoComplete="off" />
            </Field>
            <div className={`${adminActionsClass} col-span-full`}>
              <Button variant="primary" disabled={busy} onClick={() => void save()}>
                Salvesta
              </Button>
              <Button disabled={!isXroad || testing} onClick={() => void testConnection()}>
                {testing ? 'Testin…' : 'Testi ühendust'}
              </Button>
            </div>
          </FormGrid>
        )}
        {/* Iga samm oma toonis: õnnestunud roheline, ebaõnnestunud punane (kasutaja otsus 2026-12-16) */}
        {testSteps && (
          <div className="mt-3 flex flex-col gap-1.5">
            {testSteps.map((st) => (
              <Alert key={st.name} tone={st.ok ? 'success' : 'error'}>
                <span>{st.ok ? '✓' : '✗'} <strong>{st.name}:</strong> {st.detail}</span>
              </Alert>
            ))}
          </div>
        )}
        <p className={adminHintClass}>
          „X-tee test“ kasutab PRIA test- või arenduskeskkonda: klient ja alamsüsteem algavad „ee-test/“ või „ee-dev/“. „X-tee“ on päris PRIA (EE). PRIA alamsüsteem on nt „ee-dev/GOV/70005967/toetusteregister“ (tähesuurus loeb); Teris kasutab selle all teenuseid poldudeHaldamine ja poldudeKlassifikaatorid. Ühenduse test kasutab vormil olevaid väärtusi ka enne salvestamist; isikukoodiga tehakse lisaks üks päris PRIA päring (esindatavad).
        </p>
      </Card>
      <Card className={adminCardClass}>
        <h2 className={adminH2Class}>PRIA registrid</h2>
        {data && (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Allikas</TableHead>
                <TableHead>Viimati õnnestus</TableHead>
                <TableHead numeric>Ridu</TableHead>
                <TableHead numeric>Lugemata välju</TableHead>
                <TableHead>Viga</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.registries.map((r) => (
                <TableRow key={r.source} tone={r.lastError ? 'warning' : undefined}>
                  <TableCell>{SOURCE_NAMES[r.source] ?? r.source}</TableCell>
                  <TableCell>{r.lastSuccessAt ? formatTallinn(r.lastSuccessAt) : '–'}</TableCell>
                  <TableCell numeric>{r.rowCount}</TableCell>
                  <TableCell numeric>{r.source === 'PLANT_PROTECTION' ? r.unreadFields : '—'}</TableCell>
                  <TableCell title={r.lastError ?? ''}>{r.lastError ? r.lastError.slice(0, 80) : ''}</TableCell>
                </TableRow>
              ))}
              {data.registries.length === 0 && <TableEmpty colSpan={5}>Registreid pole veel laaditud</TableEmpty>}
            </TableBody>
          </Table>
        )}
        <div className="mt-3">
          <Button size="sm" disabled={busy || !!data?.running} onClick={() => void reload()}>
            Uuenda kohe
          </Button>
        </div>
        <p className={adminHintClass}>
          Registrid laetakse igal ööl Tallinna aja järgi kella 4 ja 7 vahel (kontroll kord tunnis, iga allikas kuni kord ~20 tunni jooksul). Klassifikaadid uuendatakse X-tee kaudu, kui PRIA ühendus on sisse lülitatud.
        </p>
      </Card>
    </>
  );
}
