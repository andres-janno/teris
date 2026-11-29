import { describe, expect, it } from 'vitest';
import { createLimiter } from './concurrencyLimit';

describe('createLimiter', () => {
  it('korraga töötab kuni 2 tööd, kõik lõpetatakse, vead ei peata järjekorda', async () => {
    const run = createLimiter(2);
    let active = 0;
    let maxActive = 0;
    const job = (i: number) => run(async () => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      await new Promise((r) => setTimeout(r, 5));
      active -= 1;
      if (i === 3) throw new Error('viga');
      return i;
    });
    const results = await Promise.allSettled(Array.from({ length: 10 }, (_, i) => job(i)));
    expect(maxActive).toBe(2);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(9);
    expect(results[3].status).toBe('rejected');
  });
});
