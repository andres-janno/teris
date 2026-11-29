import { describe, expect, it } from 'vitest';
import { articleSeasonTotals, plannedRemaining } from './articleUsage';

describe('articleSeasonTotals', () => {
  it('summeerib planeeritud (norm x pindala) ja kasutatud materjali kaupa', () => {
    const m = articleSeasonTotals(
      [
        { articleId: 'a', ratePerHa: 200, areaHa: 10.5 },
        { articleId: 'a', ratePerHa: 50, areaHa: 2 },
        { articleId: 'b', ratePerHa: 1.5, areaHa: 3 }
      ],
      [
        { articleId: 'a', quantity: 1000.255 },
        { articleId: 'a', quantity: 500 }
      ]
    );
    expect(m.get('a')).toEqual({ plannedQty: 2200, usedQty: 1500.26, entryCount: 2 });
    expect(m.get('b')).toEqual({ plannedQty: 4.5, usedQty: 0, entryCount: 0 });
  });
  it('null norm annab 0 ja materjalita read jäetakse välja', () => {
    const m = articleSeasonTotals(
      [{ articleId: 'a', ratePerHa: null, areaHa: 5 }, { articleId: null, ratePerHa: 3, areaHa: 5 }],
      [{ articleId: null, quantity: 9 }, { articleId: 'c', quantity: 2 }]
    );
    expect(m.has('a')).toBe(false);
    expect(m.size).toBe(1);
    expect(m.get('c')).toEqual({ plannedQty: 0, usedQty: 2, entryCount: 1 });
  });
});

describe('plannedRemaining', () => {
  const units = (q: number, from: string, to: string) => (from === to ? q : from === 't' && to === 'kg' ? q * 1000 : from === 'kg' && to === 't' ? q / 1000 : null);
  const base = { status: 'PLANNED' as const, ratePerHa: 270, unit: 'kg', areaHa: 23.26, usedOnWork: [] };
  it('plaanis töö: norm × pindala lao ühikus', () => {
    expect(plannedRemaining(base, 'kg', units)).toEqual({ planQty: 6280.2, quantity: 6280.2 });
    expect(plannedRemaining(base, 't', units)).toEqual({ planQty: 6280.2, quantity: 6.28 });
  });
  it('pooleli töö: kasutatud lahutatakse (ka teises ühikus); täis plaan → null', () => {
    expect(plannedRemaining({ ...base, status: 'IN_PROGRESS', ratePerHa: 200, areaHa: 10, usedOnWork: [{ quantity: 500, unit: 'kg' }, { quantity: 0.5, unit: 't' }] }, 'kg', units))
      .toEqual({ planQty: 1000, quantity: 1000 });
    expect(plannedRemaining({ ...base, status: 'IN_PROGRESS', ratePerHa: 200, areaHa: 10, usedOnWork: [{ quantity: 2.5, unit: 't' }] }, 'kg', units)).toBeNull();
  });
  it('lõpetatud töö → null; norm puudub → kogus null; teisendamatu ühik → laokogus null', () => {
    expect(plannedRemaining({ ...base, status: 'DONE' }, 'kg', units)).toBeNull();
    expect(plannedRemaining({ ...base, ratePerHa: null }, 'kg', units)).toEqual({ planQty: null, quantity: null });
    expect(plannedRemaining({ ...base, unit: 'l' }, 'kg', units)).toEqual({ planQty: 6280.2, quantity: null });
  });
});
