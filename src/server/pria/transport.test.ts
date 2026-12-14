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
    expect(seen.url).toBe('https://ss.example/r1/ee-test/GOV/70000536/toetusteRegister/poldudeHaldamine/pold?klientId=123&aasta=2026');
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
    await expect(t.fields(user, 1, 2026)).rejects.toThrow('PRIA: suletud');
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

  it('4xx veateatega ilma success väljata → PriaRequestError', async () => {
    const t = new XRoadTransport(cfg, fakeFetch(400, { veateated: [{ kood: 'VIGA_007', kirjeldus: 'vigane UUID' }] }));
    await expect(t.fields(user, 1, 2026)).rejects.toBeInstanceOf(PriaRequestError);
    await expect(t.deleteActivities(user, 1, 2026, ['a'])).rejects.toBeInstanceOf(PriaRequestError);
  });

  it('4xx mitte-JSON vastus → PriaRequestError HTTP_<status>', async () => {
    const f = (async () => new Response('<html>', { status: 403 })) as unknown as typeof fetch;
    const err = await new XRoadTransport(cfg, f).fields(user, 1, 2026).catch((e) => e);
    expect(err).toBeInstanceOf(PriaRequestError);
    expect(err.errors[0].kood).toBe('HTTP_403');
  });

  it('tundmatu riigikood ei ole PriaUnavailableError', async () => {
    const err = await new XRoadTransport(cfg, fakeFetch(200, {})).fields({ country: 'XXX', personalCode: '1' }, 1, 2026).catch((e) => e);
    expect(err).toBeInstanceOf(Error);
    expect(err).not.toBeInstanceOf(PriaUnavailableError);
  });

  it('võrguvea põhjus säilib cause väljas', async () => {
    const cause = new TypeError('fetch failed');
    const broken = (async () => { throw cause; }) as unknown as typeof fetch;
    const err = await new XRoadTransport(cfg, broken).fields(user, 1, 2026).catch((e) => e);
    expect(err.cause).toBe(cause);
  });

  it('POST ja PUT saadavad JSON-keha ja content-type päise', async () => {
    for (const method of ['POST', 'PUT'] as const) {
      const seen: { url?: string; init?: RequestInit } = {};
      await new XRoadTransport(cfg, fakeFetch(200, { success: true }, seen)).saveActivities(user, method, 1, 2026, []);
      expect(seen.init!.method).toBe(method);
      expect(new Headers(seen.init!.headers).get('content-type')).toBe('application/json');
      expect(JSON.parse(seen.init!.body as string)).toEqual({ klientId: 1, aasta: 2026, tegevused: [] });
    }
  });
});
