import { describe, it, expect } from 'vitest';
import { testPriaConnection } from './connectionTest';
import { settingsProblem } from './settings';

const testCfg = { mode: 'xroadTest' as const, securityServerUrl: 'https://ss.example/', xroadClient: 'ee-test/COM/12345678/teris', serviceId: 'ee-test/GOV/70000536/toetusteregister' };
const BOTH = { service: [{ service_code: 'poldudeKlassifikaatorid' }, { service_code: 'poldudeHaldamine' }] };

type Route = { status: number; body: unknown };
function fakeFetch(routes: Record<string, Route>, seen: { url: string; headers: Headers }[] = []) {
  return (async (url: string, init?: RequestInit) => {
    seen.push({ url, headers: new Headers(init?.headers) });
    const key = Object.keys(routes).find((k) => url.includes(k));
    if (!key) throw new TypeError('fetch failed');
    return new Response(JSON.stringify(routes[key].body), { status: routes[key].status, headers: { 'content-type': 'application/json' } });
  }) as unknown as typeof fetch;
}

describe('PRIA seadete keskkond', () => {
  it('testrežiim lubab ee-test ja ee-dev, päris režiim ainult EE', () => {
    expect(settingsProblem(testCfg)).toBeNull();
    expect(settingsProblem({ ...testCfg, mode: 'xroad' })).toMatch(/EE\//);
    expect(settingsProblem({ ...testCfg, xroadClient: 'ee-dev/COM/12850488/TERIS' })).toBeNull();
    expect(settingsProblem({ ...testCfg, xroadClient: 'EE/COM/12850488/TERIS' })).toMatch(/ee-dev/);
    expect(settingsProblem({ ...testCfg, mode: 'xroad', xroadClient: 'EE/COM/1/teris', serviceId: 'EE/GOV/70000536/toetusteregister' })).toBeNull();
  });

  it('alamsüsteem 4 osa, teenuse koodiga 5 osa sobib, muu mitte', () => {
    expect(settingsProblem({ ...testCfg, serviceId: 'ee-test/GOV/70000536/toetusteregister/poldudeHaldamine' })).toBeNull();
    expect(settingsProblem({ ...testCfg, serviceId: 'ee-test/GOV/70000536' })).toMatch(/alamsüsteem/);
  });
});

describe('testPriaConnection', () => {
  it('mitte-X-tee režiimis ei tee päringuid', async () => {
    const seen: { url: string; headers: Headers }[] = [];
    const steps = await testPriaConnection({ ...testCfg, mode: 'mock' }, '', fakeFetch({}, seen));
    expect(steps).toEqual([expect.objectContaining({ ok: false })]);
    expect(seen).toHaveLength(0);
  });

  it('mõlemad teenused lubatud: klassifikaatorid isikukoodita, esindatavad isikukoodiga', async () => {
    const seen: { url: string; headers: Headers }[] = [];
    const steps = await testPriaConnection({ ...testCfg, serviceId: `${testCfg.serviceId}/poldudeKlassifikaatorid` }, '38001010000', fakeFetch({
      allowedMethods: { status: 200, body: BOTH },
      klassifikaator: { status: 200, body: { success: true, klassifikaatorid: [{ kood: 'KUNDMINE', nimetus: 'Kündmine' }] } },
      esindatavad: { status: 200, body: { success: true, esindatavad: [{ id: 1, nimi: 'Test OÜ' }] } }
    }, seen));
    expect(seen.map((x) => x.url)).toEqual([
      'https://ss.example/r1/ee-test/GOV/70000536/toetusteregister/allowedMethods',
      'https://ss.example/r1/ee-test/GOV/70000536/toetusteregister/poldudeKlassifikaatorid/klassifikaator?kood=TEGEVUS',
      'https://ss.example/r1/ee-test/GOV/70000536/toetusteregister/poldudeHaldamine/esindatavad?registrikoodRiik=EST&registrikood=38001010000'
    ]);
    expect(seen[1].headers.get('X-Road-UserId')).toBeNull();
    expect(seen[2].headers.get('X-Road-UserId')).toBe('EE38001010000');
    expect(steps.map((s) => s.ok)).toEqual([true, true, true, true]);
    expect(steps[3].detail).toContain('Test OÜ');
    expect(JSON.stringify(steps)).not.toContain('38001010000');
  });

  it('põldude haldamine lubamata → selge teade, esindatavaid ei küsita', async () => {
    const seen: { url: string; headers: Headers }[] = [];
    const steps = await testPriaConnection(testCfg, '38001010000', fakeFetch({
      allowedMethods: { status: 200, body: { service: [{ service_code: 'poldudeKlassifikaatorid' }] } },
      klassifikaator: { status: 200, body: { success: true, klassifikaatorid: [{ kood: 'KUNDMINE', nimetus: 'Kündmine' }] } }
    }, seen));
    expect(steps.at(-1)).toMatchObject({ name: 'Põldude haldamine', ok: false, detail: expect.stringContaining('poldudeHaldamine') });
    expect(seen.some((x) => x.url.includes('esindatavad'))).toBe(false);
  });

  it('võrguviga ja tundmatu alamsüsteem on loetavad', async () => {
    const down = await testPriaConnection(testCfg, '', fakeFetch({}));
    expect(down.at(-1)).toMatchObject({ ok: false, detail: expect.stringContaining('ei saa ühendust') });
    const unknown = await testPriaConnection(testCfg, '', fakeFetch({ allowedMethods: { status: 500, body: { type: 'Server.ClientProxy', message: 'Could not find addresses for service provider' } } }));
    expect(unknown.at(-1)!.detail).toContain('tähesuurus');
  });

  it('vigane isikukood → ebaõnnestunud', async () => {
    const bad = await testPriaConnection(testCfg, '123', fakeFetch({ allowedMethods: { status: 200, body: BOTH }, klassifikaator: { status: 200, body: { success: true, klassifikaatorid: [{ kood: 'A', nimetus: 'A' }] } } }));
    expect(bad.at(-1)).toMatchObject({ ok: false, detail: 'Isikukood peab olema 11 numbrit' });
  });
});
