// src/server/pria/settings.ts — PRIA ühenduse platvormi seaded (platform_settings, ainult authDb()).
import { authDb } from '../db.ts';

export type PriaMode = 'off' | 'mock' | 'xroadTest' | 'xroad';
export type PriaSettings = { mode: PriaMode; securityServerUrl: string; xroadClient: string; serviceId: string };

const KEYS = { mode: 'pria.mode', securityServerUrl: 'pria.securityServerUrl', xroadClient: 'pria.xroadClient', serviceId: 'pria.serviceId' } as const;
const MODES: PriaMode[] = ['off', 'mock', 'xroadTest', 'xroad'];

/** X-tee režiim (xroadTest = PRIA ee-test keskkond, xroad = päris PRIA). */
export const isXroadMode = (m: PriaMode): boolean => m === 'xroad' || m === 'xroadTest';

export async function getPriaSettings(): Promise<PriaSettings> {
  const rows = await authDb().platformSetting.findMany({ where: { key: { in: Object.values(KEYS) } } });
  const v = (k: string) => rows.find((r) => r.key === k)?.value ?? '';
  const mode = v(KEYS.mode) as PriaMode;
  return { mode: MODES.includes(mode) ? mode : 'off', securityServerUrl: v(KEYS.securityServerUrl), xroadClient: v(KEYS.xroadClient), serviceId: v(KEYS.serviceId) };
}

export function settingsProblem(s: PriaSettings): string | null {
  if (!isXroadMode(s.mode)) return null;
  if (!/^https?:\/\//.test(s.securityServerUrl)) return 'Turvaserveri URL puudub või on vigane';
  if (s.xroadClient.split('/').length !== 4) return 'X-tee klient peab olema kujul INSTANCE/CLASS/MEMBER/SUBSYSTEM';
  if (![4, 5].includes(s.serviceId.split('/').length)) return 'PRIA alamsüsteem peab olema kujul INSTANCE/CLASS/MEMBER/SUBSYSTEM';
  // ee-test ja päris X-tee (EE) on eraldi keskkonnad: klient ja teenus peavad olema režiimi keskkonnas
  // Testrežiimis sobivad ee-test ja ee-dev, päris režiimis ainult EE (keskkondi ei saa kogemata segi ajada)
  const allowed = s.mode === 'xroadTest' ? ['ee-test', 'ee-dev'] : ['EE'];
  const env = s.mode === 'xroadTest' ? 'testrežiimis algama „ee-test/“ või „ee-dev/“' : 'päris X-tees algama „EE/“';
  if (!allowed.includes(s.xroadClient.split('/')[0])) return `X-tee klient peab ${env}`;
  if (!allowed.includes(s.serviceId.split('/')[0])) return `PRIA alamsüsteem peab ${env}`;
  return null;
}

/** PRIA alamsüsteem (INSTANCE/CLASS/MEMBER/SUBSYSTEM); kui sisestati ka teenuse kood, jäetakse see kõrvale. */
export const priaSubsystem = (serviceId: string): string => serviceId.split('/').slice(0, 4).join('/');

export async function savePriaSettings(s: PriaSettings, updatedBy: string): Promise<void> {
  if (!MODES.includes(s.mode)) throw Object.assign(new Error('Tundmatu režiim'), { status: 400 });
  const problem = settingsProblem(s);
  if (problem) throw Object.assign(new Error(problem), { status: 400 });
  await authDb().$transaction(Object.entries(KEYS).map(([field, key]) => authDb().platformSetting.upsert({
    where: { key }, update: { value: s[field as keyof PriaSettings], updatedBy }, create: { key, value: s[field as keyof PriaSettings], updatedBy }
  })));
}
