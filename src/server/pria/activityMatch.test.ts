import { describe, it, expect } from 'vitest';
import { matchActivities } from './activityMatch';

const F = '11111111-1111-4111-8111-111111111111';
const ms = (d: string) => Date.parse(`${d}T09:00:00Z`);
const part = (over: Record<string, unknown> = {}) => ({ poldAndmevahetuseId: F, tegevus: 'TAIMEKAITSEVAHENDI_KASUTAMINE', pindala: 10, algus: ms('2026-05-02'), lopp: ms('2026-05-02'),
  lisaomadused: { taimekaitsevahendiKasutamine: { materjalid: [{ materjal: 'TKV_REGISTRIST', klfId: '792', tooteNimi: 'Balaya' }] } }, ...over }) as any;
const pria = (id: string, over: Record<string, unknown> = {}) => ({ ...part(over), andmevahetuseId: id });

describe('matchActivities', () => {
  it('sama põld + kood + kuupäev ±2 päeva + sama toode', () => {
    const r = matchActivities([{ entryId: 'e1', partNo: 0, part: part(), date: '2026-05-02' }], [pria('a', { algus: ms('2026-05-04'), lopp: ms('2026-05-04') })]);
    expect(r.matches.map((m) => [m.entryId, m.activity.andmevahetuseId])).toEqual([['e1', 'a']]);
    expect(r.unmatched).toEqual([]);
  });
  it('3 päeva vahet, teine toode või teine põld → ei seo', () => {
    const r = matchActivities([{ entryId: 'e1', partNo: 0, part: part(), date: '2026-05-02' }], [
      pria('a', { algus: ms('2026-05-05'), lopp: ms('2026-05-05') }),
      pria('b', { lisaomadused: { taimekaitsevahendiKasutamine: { materjalid: [{ materjal: 'TKV_REGISTRIST', klfId: '1' }] } } }),
      pria('c', { poldAndmevahetuseId: '22222222-2222-4222-8222-222222222222' })
    ]);
    expect([r.matches.length, r.unmatched.map((u) => u.andmevahetuseId)]).toEqual([0, ['a', 'b', 'c']]);
  });
  it('lähim kuupäev võidab; üks PRIA tegevus ühele kandele', () => {
    const r = matchActivities([
      { entryId: 'e1', partNo: 0, part: part(), date: '2026-05-02' },
      { entryId: 'e2', partNo: 0, part: part({ algus: ms('2026-05-03'), lopp: ms('2026-05-03') }), date: '2026-05-03' }
    ], [pria('a', { algus: ms('2026-05-03'), lopp: ms('2026-05-03') })]);
    expect(r.matches.map((m) => m.entryId)).toEqual(['e2']);
  });
  it('tooteta tegevus (künd) seotakse põllu, koodi ja kuupäeva järgi', () => {
    const k = { poldAndmevahetuseId: F, tegevus: 'KYNDMINE', pindala: 10, algus: ms('2026-04-01'), lopp: ms('2026-04-01') } as any;
    expect(matchActivities([{ entryId: 'e1', partNo: 0, part: k, date: '2026-04-01' }], [{ ...k, andmevahetuseId: 'z' }]).matches).toHaveLength(1);
  });
  it('tootega tegevusel peavad tooted olema mõlemal poolel ja kattuma', () => {
    const noProd = (id: string) => pria(id, { lisaomadused: { taimekaitsevahendiKasutamine: { materjalid: [] } } });
    const withProd = [{ entryId: 'e1', partNo: 0, part: part(), date: '2026-05-02' }];
    expect(matchActivities(withProd, [noProd('a')]).matches).toHaveLength(0); // kandel toode, PRIA-l mitte
    const bare = [{ entryId: 'e1', partNo: 0, part: part({ lisaomadused: undefined }), date: '2026-05-02' }];
    expect(matchActivities(bare, [pria('a')]).matches).toHaveLength(0); // PRIA-l toode, kandel mitte
    expect(matchActivities(bare, [noProd('a')]).matches).toHaveLength(0); // mõlemal puudub: tootega tüübil ikka ei seo
  });
  it('päris PRIA vastuse kuju (ee-dev 2026-12-14): tüübi all üks objekt, PRIA lisaväljadega', () => {
    const real = { aasta: 2026, poldAndmevahetuseId: F, niitAndmevahetuseId: null, andmevahetuseId: 'r', algus: ms('2026-05-02'), lopp: ms('2026-05-02'),
      olek: 'Tehtud', pindala: 0.72, tegevus: 'TAIMEKAITSEVAHENDI_KASUTAMINE', lisamisAeg: 1, muutmisAeg: 1, veateated: [],
      lisaomadused: { taimekaitsevahendiKasutamine: { teostaja: 'X', kasvufaas: null, materjalid: [
        { materjal: 'TKV_REGISTRIST', tooteNimi: 'Balaya', tkvLiik: 'Fungitsiid', toimeained: ['A'], klfId: '792', kogus: 1, yhik: 'LIITER_HA', kogusKokku: 0.72, yhikKokku: 'LIITER' }] } } } as any;
    expect(matchActivities([{ entryId: 'e1', partNo: 0, part: part(), date: '2026-05-02' }], [real]).matches).toHaveLength(1);
  });
  it('takistusega taimekaitsekanne (fallback, tooteta) ei seo PRIA tootega tegevust', () => {
    const fb = { poldAndmevahetuseId: F, tegevus: 'TAIMEKAITSEVAHENDI_KASUTAMINE', pindala: 0, algus: ms('2026-05-02'), lopp: ms('2026-05-02') } as any;
    expect(matchActivities([{ entryId: 'e1', partNo: 0, part: fb, date: '2026-05-02' }], [pria('a')]).matches).toHaveLength(0);
  });
  it('registrinumbrita Terise toode seob PRIA registritootega nime järgi (tõstutundetu)', () => {
    const v = (m: object) => ({ vaetamine: { materjalid: [m] } });
    const fb = (name: string) => [{ entryId: 'e1', partNo: 0, part: part({ tegevus: 'VAETAMINE', lisaomadused: v({ tooteNimi: name }) }), date: '2026-05-02' }];
    const p = pria('a', { tegevus: 'VAETAMINE', lisaomadused: v({ materjal: 'VAETIS_REGISTRIST', klfId: '2447', tooteNimi: 'AN 33,5' }) });
    expect(matchActivities(fb('an  33,5'), [p]).matches).toHaveLength(1);
    expect(matchActivities(fb('Bela Extran AN 33,5'), [p]).matches).toHaveLength(0);
  });
});
