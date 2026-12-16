// src/server/pria/connectionTest.ts — admini „Testi ühendust“: kontrollib X-tee seadeid ilma neid salvestamata.
// 1) seadete kuju, 2) turvaserver (X-tee metateenus allowedMethods), 3) kas PRIA teenused on meie kliendile lubatud,
// 4) klassifikaatorite päring (isikukoodita), 5) valikuliselt esindatavad antud isikukoodiga. Isikukoodi ei logita ega tagastata.
import { isXroadMode, priaSubsystem, settingsProblem, type PriaMode, type PriaSettings } from './settings.ts';
import { XRoadTransport } from './transport.ts';
import { PRIA_SERVICES } from './paths.ts';
import { xroadFetch } from './xroadFetch.ts';

export type PriaTestStep = { name: string; ok: boolean; detail: string };

const TIMEOUT_MS = 15_000;

const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

function errorText(err: unknown): string {
  const e = err as Error & { cause?: Error & { code?: string } };
  const cause = e.cause?.code || e.cause?.message;
  return cause ? `${e.message} (${cause})` : e.message;
}

const notAllowed = (code: string) => `Pole meie kliendile lubatud — taotle PRIA-lt ligipääs teenusele ${code}`;

export async function testPriaConnection(input: unknown, personalCode: string, fetchImpl: typeof fetch = xroadFetch): Promise<PriaTestStep[]> {
  const b = (input ?? {}) as Record<string, unknown>;
  const s: PriaSettings = { mode: str(b.mode) as PriaMode, securityServerUrl: str(b.securityServerUrl), xroadClient: str(b.xroadClient), serviceId: str(b.serviceId) };
  const steps: PriaTestStep[] = [];

  if (!isXroadMode(s.mode)) return [{ name: 'Seaded', ok: false, detail: 'Ühendust saab testida ainult X-tee režiimides' }];
  const problem = settingsProblem(s);
  if (problem) return [{ name: 'Seaded', ok: false, detail: problem }];
  steps.push({ name: 'Seaded', ok: true, detail: s.mode === 'xroadTest' ? `Testkeskkond (${s.xroadClient.split('/')[0]})` : 'Päris X-tee (EE)' });

  // X-tee REST metateenus: millised alamsüsteemi teenused on meie kliendile lubatud
  const url = `${s.securityServerUrl.replace(/\/+$/, '')}/r1/${priaSubsystem(s.serviceId)}/allowedMethods`;
  let allowed: Set<string>;
  try {
    const res = await fetchImpl(url, { headers: { 'X-Road-Client': s.xroadClient, accept: 'application/json' }, signal: AbortSignal.timeout(TIMEOUT_MS) });
    const data = (await res.json().catch(() => null)) as { service?: { service_code?: string }[]; message?: string; type?: string } | null;
    if (!res.ok) {
      const hint = /Could not find addresses/i.test(data?.message ?? '') ? ' — sellist PRIA alamsüsteemi selles keskkonnas pole (kontrolli nime ja tähesuurust)' : '';
      steps.push({ name: 'Turvaserver', ok: false, detail: `HTTP ${res.status}${data?.message ? `: ${data.message}` : data?.type ? `: ${data.type}` : ''}${hint}` });
      return steps;
    }
    allowed = new Set((data?.service ?? []).map((x) => x.service_code).filter((c): c is string => !!c));
    steps.push({ name: 'Turvaserver', ok: true, detail: 'Vastas, PRIA alamsüsteem leitud' });
  } catch (err) {
    steps.push({ name: 'Turvaserver', ok: false, detail: `Turvaserverisse ei saa ühendust: ${errorText(err)}` });
    return steps;
  }

  const t = new XRoadTransport(s, fetchImpl);

  // Klassifikaatorid: päris päring ilma isikukoodita
  if (!allowed.has(PRIA_SERVICES.classifiers)) steps.push({ name: 'Klassifikaatorid', ok: false, detail: notAllowed(PRIA_SERVICES.classifiers) });
  else {
    try {
      const items = await t.classifier(null, 'TEGEVUS');
      steps.push(items.length
        ? { name: 'Klassifikaatorid', ok: true, detail: `Lubatud; PRIA tegevusi ${items.length}` }
        : { name: 'Klassifikaatorid', ok: false, detail: 'Lubatud, aga PRIA ei tagastanud ühtegi tegevust' });
    } catch (err) {
      steps.push({ name: 'Klassifikaatorid', ok: false, detail: errorText(err) });
    }
  }

  // Põldude haldamine (põllud, tegevused, esindatavad)
  if (!allowed.has(PRIA_SERVICES.management)) {
    steps.push({ name: 'Põldude haldamine', ok: false, detail: notAllowed(PRIA_SERVICES.management) });
    return steps;
  }
  const code = personalCode.trim();
  if (!code) { steps.push({ name: 'Põldude haldamine', ok: true, detail: 'Lubatud (päringu proovimiseks sisesta isikukood)' }); return steps; }
  if (!/^\d{11}$/.test(code)) { steps.push({ name: 'Põldude haldamine', ok: false, detail: 'Isikukood peab olema 11 numbrit' }); return steps; }
  try {
    const list = await t.represented({ country: 'EST', personalCode: code });
    steps.push({ name: 'Põldude haldamine', ok: true, detail: `PRIA vastas: esindatavaid ${list.length}${list.length ? ` (${list.slice(0, 3).map((r) => r.nimi).join(', ')}${list.length > 3 ? ', …' : ''})` : ''}` });
  } catch (err) {
    steps.push({ name: 'Põldude haldamine', ok: false, detail: errorText(err) });
  }
  return steps;
}
