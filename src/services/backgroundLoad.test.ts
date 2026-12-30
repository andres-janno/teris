import { afterEach, describe, expect, it, vi } from 'vitest';
import { clearLoadFailures, getLoadFailures, isLoadFailure, retryLoadFailures, startLoad, trackLoad } from './backgroundLoad';

const err = (status?: number) => Object.assign(new Error('x'), status === undefined ? {} : { status });
const labels = () => getLoadFailures().map((f) => f.label);
const flush = () => new Promise((r) => setTimeout(r, 0));

afterEach(() => { clearLoadFailures(); vi.restoreAllMocks(); });
const quiet = () => vi.spyOn(console, 'error').mockImplementation(() => undefined);

describe('isLoadFailure', () => {
  it('ühenduse ja serveri viga jah, 4xx ja katkestatud päring ei', () => {
    expect([err(), err(0), err(500), err(503)].map(isLoadFailure)).toEqual([true, true, true, true]);
    expect([err(403), err(404), new DOMException('a', 'AbortError')].map(isLoadFailure)).toEqual([false, false, false]);
  });
});

describe('trackLoad', () => {
  it('viga jääb nimekirja ja uuesti proovimine rakendab andmed', async () => {
    quiet();
    const load = vi.fn<() => Promise<number>>().mockRejectedValueOnce(err(503)).mockResolvedValue(7);
    const apply = vi.fn();
    expect(await trackLoad('fields', 'põllud', load, apply)).toBeNull();
    expect(labels()).toEqual(['põllud']);
    await retryLoadFailures();
    expect(apply).toHaveBeenCalledExactlyOnceWith(7);
    expect(labels()).toEqual([]);
  });

  it('sama võtmega viga ei kordu', async () => {
    quiet();
    const load = () => Promise.reject(err(500));
    await trackLoad('fields', 'põllud', load, () => undefined);
    await trackLoad('fields', 'põllud', load, () => undefined);
    expect(labels()).toEqual(['põllud']);
  });
});

describe('startLoad', () => {
  it('vaate sulgemine eemaldab vea', async () => {
    quiet();
    const onFail = vi.fn();
    const stop = startLoad('laod', () => Promise.reject(err(500)), () => undefined, onFail);
    await flush();
    expect(labels()).toEqual(['laod']);
    expect(onFail).toHaveBeenCalledOnce();
    stop();
    expect(labels()).toEqual([]);
  });

  it('pärast sulgemist saabunud vastust ega viga ei arvestata', async () => {
    const apply = vi.fn();
    startLoad('laod', () => Promise.resolve(1), apply)();
    startLoad('laod', () => Promise.reject(err(500)), apply)();
    await flush();
    expect(apply).not.toHaveBeenCalled();
    expect(labels()).toEqual([]);
  });
});
