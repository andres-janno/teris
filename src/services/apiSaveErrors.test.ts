// Registrite salvestusviga peab jõudma kutsujani eestikeelse ApiError'ina (App.tsx näitab seda kasutajale).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, ApiError, isLicenseError } from './api';
import type { Crop } from '../types/crop';
import type { MasterField } from '../types/fieldRegister';
import type { FarmingSeason } from '../types/season';
import type { Implement, Vehicle } from '../types/fleet';
import type { RelatedParty } from '../types/party';

const saves: [string, () => Promise<unknown>, string][] = [
  ['isik', () => api.saveParty({} as RelatedParty), 'Isiku salvestamine ebaõnnestus'],
  ['masin', () => api.saveVehicle({} as Vehicle), 'Masina salvestamine ebaõnnestus'],
  ['haakeriist', () => api.saveImplement({} as Implement), 'Haakeriista salvestamine ebaõnnestus'],
  ['haakeriista sidumine', () => api.assignImplement('i1', 'v1'), 'Haakeriista sidumine ebaõnnestus'],
  ['seadme sidumine', () => api.assignDevice('d1', 'v1'), 'Seadme sidumine ebaõnnestus'],
  ['hooaeg', () => api.saveSeason({} as FarmingSeason), 'Hooaja salvestamine ebaõnnestus'],
  ['kultuur', () => api.saveCrop({} as Crop), 'Kultuuri salvestamine ebaõnnestus'],
  ['asukoht', () => api.savePoi({}), 'Asukoha salvestamine ebaõnnestus'],
  ['põld', () => api.saveMasterField({} as MasterField), 'Põllu salvestamine ebaõnnestus']
];

const respond = (status: number, body: string) => vi.stubGlobal('fetch', vi.fn(async () => new Response(body, { status })));
const errorOf = (save: () => Promise<unknown>) => save().then(() => null, (err: unknown) => err);

afterEach(() => vi.unstubAllGlobals());

describe.each(saves)('salvestusviga: %s', (_name, save, fallback) => {
  it('serveri teade jõuab kutsujani', async () => {
    respond(400, JSON.stringify({ error: 'Hind peab olema 0 või suurem' }));
    const err = await errorOf(save);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).message).toBe('Hind peab olema 0 või suurem');
  });

  it.each([
    ['teateta vastus', 502, '<html>Bad Gateway</html>'],
    ['serveri sisemine viga', 500, JSON.stringify({ error: 'Serveri viga' })]
  ])('%s → teade ütleb, mis salvestamata jäi', async (_case, status, body) => {
    respond(status, body);
    expect((await errorOf(save) as ApiError).message).toBe(`${fallback}. Viga on serveris, proovi mõne aja pärast uuesti.`);
  });

  it('litsentsiviga on äratuntav, et teadet ei näidataks kaks korda', async () => {
    respond(403, JSON.stringify({ error: 'Litsents on aegunud', code: 'LICENSE_READ_ONLY' }));
    expect(isLicenseError(await errorOf(save))).toBe(true);
  });
});
