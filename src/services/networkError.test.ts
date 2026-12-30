import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchOrNetworkError, NetworkError, networkErrorText } from './networkError';

afterEach(() => vi.unstubAllGlobals());

describe('fetchOrNetworkError', () => {
  it('ühenduse viga → eestikeelne NetworkError', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch'); }));
    const err = await fetchOrNetworkError('/api/x').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(NetworkError);
    expect(networkErrorText(err, 'Masina salvestamine ebaõnnestus'))
      .toBe('Masina salvestamine ebaõnnestus. Internetiühendus katkes või server ei vasta. Kontrolli ühendust ja proovi uuesti.');
  });

  it('katkestatud päring jääb AbortError-iks', async () => {
    const abort = new DOMException('aborted', 'AbortError');
    vi.stubGlobal('fetch', vi.fn(async () => { throw abort; }));
    expect(await fetchOrNetworkError('/api/x').catch((e: unknown) => e)).toBe(abort);
  });

  it('muu viga ei ole ühenduse viga', () => {
    expect(networkErrorText(new Error('x'), 'Y ebaõnnestus')).toBeNull();
  });
});
