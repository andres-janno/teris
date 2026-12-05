import { describe, it, expect } from 'vitest';
import { testPriaConnection } from './connectionTest';
import { settingsProblem } from './settings';

const testCfg = { mode: 'xroadTest' as const, securityServerUrl: 'https://ss.example/', xroadClient: 'ee-test/COM/12345678/teris', serviceId: 'ee-test/GOV/70000536/toetusteRegister' };

function fakeFetch(routes: Record<string, { status: number; body: unknown }>, seen: string[] = []) {
  return (async (url: string) => {
    seen.push(url);
    const key = Object.keys(routes).find((k) => url.includes(k));
    if (!key) throw new TypeError('fetch failed');
    return new Response(JSON.stringify(routes[key].body), { status: routes[key].status, headers: { 'content-type': 'application/json' } });
  }) as unknown as typeof fetch;
}

describe('PRIA seadete keskkond', () => {
  it('testrežiim nõuab ee-test, päris režiim EE instantsi', () => {
    expect(settingsProblem({ ...testCfg, mode: 'xroadTest' })).toBeNull();
    expect(settingsProblem({ ...testCfg, mode: 'xroad' })).toMatch(/EE\//);
    expect(settingsProblem({ ...testCfg, xroadClient: 'ee-dev/COM/12850488/TERIS' })).toBeNull();
    expect(settingsProblem({ ...testCfg, xroadClient: 'EE/COM/12850488/TERIS' })).toMatch(/ee-dev/);
    expect(settingsProblem({ ...testCfg, mode: 'xroad', xroadClient: 'EE/COM/1/teris', serviceId: 'EE/GOV/70000536/toetusteRegister' })).toBeNull();
  });
});

describe('testPriaConnection', () => {
  it('väljas režiimis ei tee päringuid', async () => {
    const seen: string[] = [];
    const steps = await testPriaConnection({ ...testCfg, mode: 'mock' }, '', fakeFetch({}, seen));
    expect(steps).toEqual([expect.objectContaining({ ok: false })]);
    expect(seen).toHaveLength(0);
  });

  it('lubatud meetodid → õnnestub; isikukoodiga küsib ka esindatavad', async () => {
    const seen: string[] = [];
    const steps = await testPriaConnection(testCfg, '38001010000', fakeFetch({
      allowedMethods: { status: 200, body: { service: [{ service_code: 'pollud' }, { service_code: 'tegevus' }] } },
      esindatavad: { status: 200, body: [{ id: 1, nimi: 'Test OÜ' }] }
    }, seen));
    expect(seen[0]).toBe('https://ss.example/r1/ee-test/GOV/70000536/toetusteRegister/allowedMethods');
    expect(steps.map((s) => s.ok)).toEqual([true, true, true]);
    expect(steps[1].detail).toContain('pollud, tegevus');
    expect(steps[2].detail).toContain('Test OÜ');
    expect(JSON.stringify(steps)).not.toContain('38001010000');
  });

  it('teenuse koodiga ID: metateenus küsitakse alamsüsteemilt', async () => {
    const seen: string[] = [];
    await testPriaConnection({ ...testCfg, serviceId: 'ee-test/GOV/70005967/toetusteRegister/poldudeKlassifikaatorid' }, '',
      fakeFetch({ allowedMethods: { status: 200, body: { service: [{ service_code: 'x' }] } } }, seen));
    expect(seen[0]).toBe('https://ss.example/r1/ee-test/GOV/70005967/toetusteRegister/allowedMethods');
  });

  it('võrguviga ja HTTP viga on loetavad, järgmisi samme ei tehta', async () => {
    const down = await testPriaConnection(testCfg, '38001010000', fakeFetch({}));
    expect(down.at(-1)).toMatchObject({ ok: false, detail: expect.stringContaining('ei saa ühendust') });
    expect(down).toHaveLength(2);
    const denied = await testPriaConnection(testCfg, '', fakeFetch({ allowedMethods: { status: 500, body: { type: 'Server.ClientProxy', message: 'Client not registered' } } }));
    expect(denied.at(-1)).toMatchObject({ ok: false, detail: 'HTTP 500: Client not registered' });
  });

  it('tühi meetodite loend → ebaõnnestunud; vigane isikukood → ebaõnnestunud', async () => {
    const none = await testPriaConnection(testCfg, '', fakeFetch({ allowedMethods: { status: 200, body: { service: [] } } }));
    expect(none.at(-1)!.ok).toBe(false);
    const bad = await testPriaConnection(testCfg, '123', fakeFetch({ allowedMethods: { status: 200, body: { service: [{ service_code: 'pollud' }] } } }));
    expect(bad.at(-1)).toMatchObject({ ok: false, detail: 'Isikukood peab olema 11 numbrit' });
  });
});
