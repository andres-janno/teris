import { describe, it, expect } from 'vitest';
import { DEFAULT_SPRAY_RULES } from '../../types/morning';
import { validateSprayRules, sameRules, saveActionFor, type SprayRulesDraft } from './sprayRulesLogic';

const draft = (patch: Partial<SprayRulesDraft> = {}): SprayRulesDraft => ({ ...DEFAULT_SPRAY_RULES, ...patch });

describe('validateSprayRules', () => {
  it('vaikeväärtused on korras', () => {
    expect(validateSprayRules(draft())).toEqual({});
  });
  it('tühi väli nõuab arvu', () => {
    expect(validateSprayRules(draft({ maxWindMs: null }))).toEqual({ maxWindMs: 'Tuul kuni: sisesta arv' });
  });
  it('täisarvu väli ei luba murdu', () => {
    expect(validateSprayRules(draft({ dryHoursAfter: 1.5 })).dryHoursAfter).toBe('Sajuta tunde pärast: sisesta täisarv');
  });
  it('piirid on lubatud vahemikus, äärmused sobivad', () => {
    expect(validateSprayRules(draft({ maxWindMs: 31 })).maxWindMs).toBe('Tuul kuni: lubatud 0–30 m/s');
    expect(validateSprayRules(draft({ minTempC: -11 })).minTempC).toBe('Temperatuur vähemalt: lubatud -10–40 °C');
    expect(validateSprayRules(draft({ maxWindMs: 0, maxGustMs: 0, minWindowHours: 1, minHumidityPct: 100 }))).toEqual({});
  });
  it('puhangute piir ei tohi olla väiksem kui tuule piir; võrdne sobib', () => {
    expect(validateSprayRules(draft({ maxWindMs: 8, maxGustMs: 7 })).maxGustMs).toBe('Puhangute piir ei saa olla väiksem kui tuule piir');
    expect(validateSprayRules(draft({ maxWindMs: 7, maxGustMs: 7 }))).toEqual({});
  });
  it('temperatuuri ülempiir peab olema alampiirist suurem; võrdne ei sobi', () => {
    expect(validateSprayRules(draft({ minTempC: 25, maxTempC: 25 })).maxTempC).toBe('Temperatuuri ülempiir peab olema suurem kui alampiir');
    expect(validateSprayRules(draft({ minTempC: 26, maxTempC: 25 })).maxTempC).toBe('Temperatuuri ülempiir peab olema suurem kui alampiir');
  });
  it('võrdluse viga ei varja vahemikuviga ega teki tühja välja korral', () => {
    const e = validateSprayRules(draft({ maxGustMs: null, maxWindMs: 8 }));
    expect(e).toEqual({ maxGustMs: 'Puhangud kuni: sisesta arv' });
  });
});

describe('sameRules / saveActionFor', () => {
  it('sameRules võrdleb kõiki välju; tühi väli ei võrdu', () => {
    expect(sameRules(draft(), DEFAULT_SPRAY_RULES)).toBe(true);
    expect(sameRules(draft({ maxWindMs: 3 }), DEFAULT_SPRAY_RULES)).toBe(false);
    expect(sameRules(draft({ maxWindMs: null }), DEFAULT_SPRAY_RULES)).toBe(false);
  });
  it('vaikeväärtustega mustandi salvestamine on taastamine (isDefault tõene), muidu salvestamine', () => {
    expect(saveActionFor(draft())).toBe('reset');
    expect(saveActionFor(draft({ maxWindMs: 3 }))).toBe('save');
  });
});
