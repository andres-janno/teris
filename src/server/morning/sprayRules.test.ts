import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { prisma, runAsTenant } from '../db';
import { createTestTenant, type TestTenant } from '../mcp/testTenant';
import { DEFAULT_SPRAY_RULES } from '../../types/morning';
import { loadSprayRules, parseSprayRules, saveSprayRules, resetSprayRules, isDefaultSprayRules } from './sprayRules';

describe('parseSprayRules', () => {
  it('kehtivad väärtused (komaga tekst pole lubatud, ainult arvud)', () => {
    expect(parseSprayRules({ ...DEFAULT_SPRAY_RULES, maxWindMs: 3.5 })).toEqual({ rules: { ...DEFAULT_SPRAY_RULES, maxWindMs: 3.5 } });
  });
  it('vead: puuduv väli, piirist väljas, täisarv, ristkontroll', () => {
    expect(parseSprayRules({ ...DEFAULT_SPRAY_RULES, maxWindMs: undefined })).toEqual({ error: 'Tuul kuni: sisesta arv' });
    expect(parseSprayRules({ ...DEFAULT_SPRAY_RULES, maxWindMs: 31 })).toEqual({ error: 'Tuul kuni: lubatud 0–30 m/s' });
    expect(parseSprayRules({ ...DEFAULT_SPRAY_RULES, dryHoursAfter: 1.5 })).toEqual({ error: 'Sajuta tunde pärast: sisesta täisarv' });
    expect(parseSprayRules({ ...DEFAULT_SPRAY_RULES, maxGustMs: 3 })).toEqual({ error: 'Puhangute piir ei saa olla väiksem kui tuule piir' });
    expect(parseSprayRules({ ...DEFAULT_SPRAY_RULES, minTempC: 25, maxTempC: 25 })).toEqual({ error: 'Temperatuuri ülempiir peab olema suurem kui alampiir' });
    expect(parseSprayRules(null)).toEqual({ error: 'Vigane päring' });
  });
});

describe('pritsimisreeglid ettevõtte kaupa (live-andmebaas)', () => {
  let a: TestTenant; let b: TestTenant;
  beforeAll(async () => { a = await createTestTenant('sprA'); b = await createTestTenant('sprB'); });
  afterAll(async () => {
    for (const t of [a, b]) await runAsTenant(t.tenantId, async () => { await prisma.sprayWeatherRule.deleteMany({}); }).catch(() => {});
    await a?.cleanup(); await b?.cleanup();
  });
  const as = <T>(t: TestTenant, fn: () => Promise<T>) => runAsTenant(t.tenantId, fn, 'morning-test');

  it('rida puudub → vaikeväärtused; salvestus, uuesti salvestus ja taastamine', async () => {
    expect(await as(a, loadSprayRules)).toEqual(DEFAULT_SPRAY_RULES);
    expect(await as(a, isDefaultSprayRules)).toBe(true);
    await as(a, () => saveSprayRules({ ...DEFAULT_SPRAY_RULES, maxWindMs: 6 }));
    await as(a, () => saveSprayRules({ ...DEFAULT_SPRAY_RULES, maxWindMs: 5 }));
    expect((await as(a, loadSprayRules)).maxWindMs).toBe(5);
    expect(await as(a, isDefaultSprayRules)).toBe(false);
    await as(a, resetSprayRules);
    expect(await as(a, loadSprayRules)).toEqual(DEFAULT_SPRAY_RULES);
  });
  it('salvestatud vaikeväärtused on samuti „vaikimisi“', async () => {
    await as(a, () => saveSprayRules({ ...DEFAULT_SPRAY_RULES }));
    expect(await as(a, isDefaultSprayRules)).toBe(true);
    await as(a, resetSprayRules);
  });
  it('ettevõtted on eraldatud', async () => {
    await as(a, () => saveSprayRules({ ...DEFAULT_SPRAY_RULES, minWindowHours: 4 }));
    expect((await as(b, loadSprayRules)).minWindowHours).toBe(2);
    expect(await as(b, async () => prisma.sprayWeatherRule.count())).toBe(0);
  });
});
