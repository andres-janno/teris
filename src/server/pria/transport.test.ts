import { describe, it, expect } from 'vitest';
import { XRoadTransport } from './transport';
import { PriaUnavailableError, PriaRequestError } from './types';

const cfg = { mode: 'xroad' as const, securityServerUrl: 'https://ss.example/', xroadClient: 'ee-test/COM/12345678/teris', serviceId: 'ee-test/GOV/70000536/toetusteRegister' };
const user = { country: 'EST', personalCode: '38001010000' };

function fakeFetch(status: number, body: unknown, seen: { url?: string; init?: RequestInit } = {}) {
  return (async (url: string, init?: RequestInit) => {
    seen.url = url; seen.init = init;
    return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  }) as unknown as typeof fetch;
}

describe('XRoadTransport', () => {
  it('saadab X-tee päised ja päringuparameetrid', async () => {
    const seen: { url?: string; init?: RequestInit } = {};
    const t = new XRoadTransport(cfg, fakeFetch(200, { success: true, pollud: [] }, seen));
    await t.fields(user, 123, 2026);
    expect(seen.url).toBe('https://ss.example/r1/ee-test/GOV/70000536/toetusteRegister/pollud?klientId=123&aasta=2026');
    const h = new Headers(seen.init!.headers);
    expect(h.get('X-Road-Client')).toBe('ee-test/COM/12345678/teris');
    expect(h.get('X-Road-UserId')).toBe('EE38001010000');
  });

  it('kustutamine kordab andmevahetuseId parameetrit', async () => {
    const seen: { url?: string } = {};
    const t = new XRoadTransport(cfg, fakeFetch(200, { success: true, kustutatudTegevused: ['a', 'b'] }, seen));
    await t.deleteActivities(user, 1, 2026, ['a', 'b']);
    expect(seen.url).toContain('andmevahetuseId=a&andmevahetuseId=b');
  });

  it('VIGA_037 → PriaUnavailableError', async () => {
    const t = new XRoadTransport(cfg, fakeFetch(200, { success: false, veateated: [{ kood: 'VIGA_037', kirjeldus: 'suletud' }] }));
    await expect(t.fields(user, 1, 2026)).rejects.toBeInstanceOf(PriaUnavailableError);
  });

  it('HTTP 503 ja võrguviga → PriaUnavailableError', async () => {
    await expect(new XRoadTransport(cfg, fakeFetch(503, {})).fields(user, 1, 2026)).rejects.toBeInstanceOf(PriaUnavailableError);
    const broken = (async () => { throw new TypeError('fetch failed'); }) as unknown as typeof fetch;
    await expect(new XRoadTransport(cfg, broken).fields(user, 1, 2026)).rejects.toBeInstanceOf(PriaUnavailableError);
  });

  it('pärimine success=false → PriaRequestError PRIA teatega', async () => {
    const t = new XRoadTransport(cfg, fakeFetch(200, { success: false, veateated: [{ kood: 'VIGA_001', kirjeldus: 'Pärijal puuduvad piisavad esindusõigused' }] }));
    await expect(t.fields(user, 1, 2026)).rejects.toThrow(PriaRequestError);
  });

  it('salvestamine tagastab osalise vastuse, ei viska', async () => {
    const body = { success: false, salvestatudTegevused: [], vigasedTegevused: [{ andmevahetuseId: 'x', veateated: [{ kood: 'VIGA_038', kirjeldus: 'puudu' }] }] };
    const r = await new XRoadTransport(cfg, fakeFetch(200, body)).saveActivities(user, 'POST', 1, 2026, []);
    expect(r.vigasedTegevused).toHaveLength(1);
  });
});
