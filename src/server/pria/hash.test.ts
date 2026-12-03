import { describe, it, expect } from 'vitest';
import { activityHash } from './hash';

const p = { poldAndmevahetuseId: 'f', tegevus: 'VAETAMINE', pindala: 10, algus: 1, lopp: 2,
  lisaomadused: { vaetamine: [{ vaetamisviis: 'PINDLAOTAMINE', suurFosforiKogus: false, materjalid: [{ materjal: 'KOMPOST', tooteNimi: 'K', kogus: 1, kogusKokku: 10, yhik: 'TONN_HA', yhikKokku: 'TONN' }] }] } };

describe('activityHash', () => {
  it('võtmete järjekord ei mõjuta', () => {
    expect(activityHash({ lopp: 2, algus: 1, pindala: 10, tegevus: 'VAETAMINE', poldAndmevahetuseId: 'f', lisaomadused: p.lisaomadused })).toBe(activityHash(p));
  });
  it('PRIA lisatud väljad (andmevahetuseId, olek, bilanss, vaetiseLiik) ei mõjuta', () => {
    const fromPria = { ...p, andmevahetuseId: 'x', olek: 'SISESTATUD', aasta: 2026, bilanss: { nBilanss: 1 },
      lisaomadused: { vaetamine: [{ ...p.lisaomadused.vaetamine[0], materjalid: [{ ...p.lisaomadused.vaetamine[0].materjalid[0], vaetiseLiik: 'X', lisamisAeg: 5 }] }] } };
    expect(activityHash(fromPria as any)).toBe(activityHash(p));
  });
  it('sisu muutus muudab', () => {
    expect(activityHash({ ...p, pindala: 9 })).not.toBe(activityHash(p));
  });
});
