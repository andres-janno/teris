import { afterEach, describe, expect, it, vi } from 'vitest';
import { api } from './api';
import { fetchOrOffline } from './networkError';

const NETWORK_TEXT = 'Internetiühendus katkes või server ei vasta. Kontrolli ühendust ja proovi uuesti.';
const offline = () => vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch'); }));
const messageOf = (p: Promise<unknown>) => p.then(() => null, (e: unknown) => (e as Error).message);

afterEach(() => vi.unstubAllGlobals());

describe('ühenduse katkemine', () => {
  // Üks päring igast veateate liigist: apiErrorOf, errorMessage, jsonOrThrow ja laadimine
  it.each([
    ['salvestamine', () => api.saveMasterField({} as never), 'Põllu salvestamine ebaõnnestus'],
    ['kustutamine', () => api.deleteCrop('c1'), 'Kultuuri kustutamine ebaõnnestus'],
    ['mullaproov', () => api.updateSoilSample(1, {}), 'Mullaproovi salvestamine ebaõnnestus'],
    ['laadimine', () => api.getFleet(), 'Tehnika laadimine ebaõnnestus']
  ])('%s: teade ütleb, mis ebaõnnestus ja miks', async (_name, call, what) => {
    offline();
    expect(await messageOf(call())).toBe(`${what}. ${NETWORK_TEXT}`);
  });

  it('katkestatud päring jääb AbortError-iks', async () => {
    const abort = new DOMException('aborted', 'AbortError');
    vi.stubGlobal('fetch', vi.fn(async () => { throw abort; }));
    expect(await fetchOrOffline('/api/x').catch((e: unknown) => e)).toBe(abort);
  });
});
