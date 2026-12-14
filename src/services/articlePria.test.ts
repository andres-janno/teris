import { describe, it, expect } from 'vitest';
import { articlePriaMatch } from './articlePria';

const a = (systemKind: string | null, o: Record<string, unknown> = {}) => ({ category: { systemKind }, priaRegister: null, priaOffRegister: false, priaRegNo: null, priaRegistryName: null, priaRegistryActive: null, priaVarietySrid: null, ...o }) as any;

describe('articlePriaMatch', () => {
  it('PRIA-väline liik: vastet ei näidata', () => {
    expect(articlePriaMatch(a('FUEL'))).toBeNull();
    expect(articlePriaMatch(a(null))).toBeNull();
  });
  it('väetis ja taimekaitse: registrinumber, eemaldatud kirje, liik ilma registrita, puudu', () => {
    expect(articlePriaMatch(a('FERTILIZER', { priaRegNo: '2447', priaRegistryActive: true }))).toMatchObject({ state: 'linked', label: 'Reg nr 2447' });
    expect(articlePriaMatch(a('FERTILIZER', { priaRegNo: '1', priaRegistryActive: false }))?.state).toBe('inactive');
    expect(articlePriaMatch(a('FERTILIZER', { priaRegister: 'VAETIS_EL' }))?.state).toBe('notNeeded');
    expect(articlePriaMatch(a('FERTILIZER'))?.state).toBe('missing');
    expect(articlePriaMatch(a('FERTILIZER', { priaRegister: 'LUBIVAETIS' }))?.state).toBe('missing');
    expect(articlePriaMatch(a('FERTILIZER', { priaOffRegister: true }))?.state).toBe('missing');
    expect(articlePriaMatch(a('PLANT_PROTECTION', { priaOffRegister: true }))?.state).toBe('notNeeded');
    expect(articlePriaMatch(a('PLANT_PROTECTION', { priaRegister: 'TKV_REGISTRIST' }))?.state).toBe('missing');
  });
  it('seeme: Eesti sordiregister vajab seost, EL/muu register mitte', () => {
    expect(articlePriaMatch(a('SEED', { priaVarietySrid: 1234 }))).toMatchObject({ state: 'linked', label: 'Sort 1234' });
    expect(articlePriaMatch(a('SEED', { priaRegister: 'SORT_EST' }))?.state).toBe('missing');
    expect(articlePriaMatch(a('SEED', { priaRegister: 'SORT_EL' }))?.state).toBe('notNeeded');
    expect(articlePriaMatch(a('SEED'))?.state).toBe('missing');
  });
});
