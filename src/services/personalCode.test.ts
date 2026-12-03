import { describe, it, expect } from 'vitest';
import { isValidPersonalCode, maskPersonalCode } from './personalCode';

describe('isikukood', () => {
  it('Eesti kontrollnumber', () => {
    expect(isValidPersonalCode('37605030299', 'EST')).toBe(true);
    expect(isValidPersonalCode('37605030298', 'EST')).toBe(false);
    expect(isValidPersonalCode('3760503029', 'EST')).toBe(false);
  });
  it('teised riigid: ainult tühjuse ja pikkuse kontroll', () => {
    expect(isValidPersonalCode('010101-123A', 'FIN')).toBe(true);
    expect(isValidPersonalCode('', 'FIN')).toBe(false);
  });
  it('päisesse kõlbmatud märgid (tühik, mitte-ASCII) lükatakse tagasi kõigi riikide puhul', () => {
    expect(isValidPersonalCode('010101 123A', 'FIN')).toBe(false);
    expect(isValidPersonalCode('010101-123Ä', 'FIN')).toBe(false);
    expect(isValidPersonalCode('0101\n01123A', 'LVA')).toBe(false);
  });
  it('maskimine', () => { expect(maskPersonalCode('37605030299')).toBe('3760******9'); });
});
