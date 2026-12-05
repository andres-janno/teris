// src/server/pria/connectionTest.ts — admini „Testi ühendust“: kontrollib X-tee seadeid ilma neid salvestamata.
// 1) seadete kuju, 2) turvaserver + PRIA teenuse lubatud meetodid (X-tee metateenus allowedMethods),
// 3) valikuliselt päris PRIA päring (esindatavad) antud isikukoodiga. Isikukoodi ei logita ega tagastata.
import { isXroadMode, settingsProblem, type PriaMode, type PriaSettings } from './settings.ts';
import { XRoadTransport } from './transport.ts';

export type PriaTestStep = { name: string; ok: boolean; detail: string };

const TIMEOUT_MS = 15_000;

const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

function errorText(err: unknown): string {
  const e = err as Error & { cause?: Error & { code?: string } };
  const cause = e.cause?.code || e.cause?.message;
  return cause ? `${e.message} (${cause})` : e.message;
}

export async function testPriaConnection(input: unknown, personalCode: string, fetchImpl: typeof fetch = fetch): Promise<PriaTestStep[]> {
  const b = (input ?? {}) as Record<string, unknown>;
  const s: PriaSettings = { mode: str(b.mode) as PriaMode, securityServerUrl: str(b.securityServerUrl), xroadClient: str(b.xroadClient), serviceId: str(b.serviceId) };
  const steps: PriaTestStep[] = [];

  if (!isXroadMode(s.mode)) return [{ name: 'Seaded', ok: false, detail: 'Ühendust saab testida ainult X-tee režiimides' }];
  const problem = settingsProblem(s);
  if (problem) return [{ name: 'Seaded', ok: false, detail: problem }];
  steps.push({ name: 'Seaded', ok: true, detail: s.mode === 'xroadTest' ? `Testkeskkond (${s.xroadClient.split('/')[0]})` : 'Päris X-tee (EE)' });

  // X-tee REST metateenus: millised PRIA teenuse meetodid on meie kliendile lubatud
  // Metateenus käib alamsüsteemi kohta (4 esimest osa), teenuse ID võib sisaldada ka teenuse koodi
  const subsystem = s.serviceId.split('/').slice(0, 4).join('/');
  const url = `${s.securityServerUrl.replace(/\/+$/, '')}/r1/${subsystem}/allowedMethods`;
  try {
    const res = await fetchImpl(url, { headers: { 'X-Road-Client': s.xroadClient, accept: 'application/json' }, signal: AbortSignal.timeout(TIMEOUT_MS) });
    const data = (await res.json().catch(() => null)) as { service?: { service_code?: string }[]; message?: string; type?: string } | null;
    if (!res.ok) {
      steps.push({ name: 'Turvaserver ja PRIA teenus', ok: false, detail: `HTTP ${res.status}${data?.message ? `: ${data.message}` : data?.type ? `: ${data.type}` : ''}` });
      return steps;
    }
    const codes = (data?.service ?? []).map((x) => x.service_code).filter((c): c is string => !!c);
    steps.push(codes.length
      ? { name: 'Turvaserver ja PRIA teenus', ok: true, detail: `Lubatud meetodid: ${codes.join(', ')}` }
      : { name: 'Turvaserver ja PRIA teenus', ok: false, detail: 'Turvaserver vastas, aga PRIA teenuses pole meie kliendile ühtegi meetodit lubatud' });
  } catch (err) {
    steps.push({ name: 'Turvaserver ja PRIA teenus', ok: false, detail: `Turvaserverisse ei saa ühendust: ${errorText(err)}` });
    return steps;
  }

  const code = personalCode.trim();
  if (!code) return steps;
  if (!/^\d{11}$/.test(code)) { steps.push({ name: 'PRIA päring', ok: false, detail: 'Isikukood peab olema 11 numbrit' }); return steps; }
  try {
    const list = await new XRoadTransport(s, fetchImpl).represented({ country: 'EST', personalCode: code });
    steps.push({ name: 'PRIA päring', ok: true, detail: `PRIA vastas: esindatavaid ${list.length}${list.length ? ` (${list.slice(0, 3).map((r) => r.nimi).join(', ')}${list.length > 3 ? ', …' : ''})` : ''}` });
  } catch (err) {
    steps.push({ name: 'PRIA päring', ok: false, detail: errorText(err) });
  }
  return steps;
}
