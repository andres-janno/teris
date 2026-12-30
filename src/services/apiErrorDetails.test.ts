import { describe, it, expect } from 'vitest';
import { errorDetailsOf, errorTextOf } from './apiErrorDetails';

describe('errorDetailsOf', () => {
  it('422 PRIA veateated ({kood, kirjeldus}) → loetavad read', () => {
    expect(errorDetailsOf({ error: 'PRIA lükkas päringu tagasi: x', errors: [{ kood: 'VIGA_039', kirjeldus: 'Märkused on liiga pikad' }, { kirjeldus: 'Ainult tekst' }, 'Sõne'] }))
      .toEqual(['VIGA_039: Märkused on liiga pikad', 'Ainult tekst', 'Sõne']);
  });
  it('puuduv või vigane keha → tühi', () => {
    expect(errorDetailsOf(undefined)).toEqual([]);
    expect(errorDetailsOf({ errors: 'x' })).toEqual([]);
    expect(errorDetailsOf({ errors: [null, {}] })).toEqual([]);
  });
});

describe('errorTextOf', () => {
  it('serveri täpne teade jääb muutmata, ka 5xx korral', () => {
    expect(errorTextOf(400, { error: 'Vigane aasta' }, 'X ebaõnnestus')).toBe('Vigane aasta');
    expect(errorTextOf(502, { error: 'PRIA ei vasta' }, 'X ebaõnnestus')).toBe('PRIA ei vasta');
  });

  it('teateta 4xx vastus → ainult üldteade', () => {
    expect(errorTextOf(404, null, 'X ebaõnnestus')).toBe('X ebaõnnestus');
  });
});
