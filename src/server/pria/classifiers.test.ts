import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { prisma } from '../db';
import { buildClassifierIndex, refreshClassifiersFromPria, CLASSIFIERS_EMPTY_ERROR } from './classifiers';
import { MockPriaTransport } from './mockTransport';

const idx = buildClassifierIndex([
  { group: 'TEGEVUS', code: 'KULVAMINE', name: 'Külvamine/istutamine' },
  { group: 'VAETAMISE_MATERJAL', code: 'KOMPOST', name: 'Kompost, mis ei sisalda sõnnikut' }
]);

describe('ClassifierIndex', () => {
  it('leiab koodi nime, koodi ja kirjapildi erinevuse järgi', () => {
    expect(idx.code('TEGEVUS', 'Külvamine/istutamine')).toBe('KULVAMINE');
    expect(idx.code('TEGEVUS', 'KULVAMINE')).toBe('KULVAMINE');
    expect(idx.code('VAETAMISE_MATERJAL', 'kompost mis ei sisalda sõnnikut')).toBe('KOMPOST');
    expect(idx.code('TEGEVUS', 'Kündmine')).toBeNull();
    expect(idx.code('TEGEVUS', null)).toBeNull();
    expect(idx.name('TEGEVUS', 'KULVAMINE')).toBe('Külvamine/istutamine');
  });
});

describe('refreshClassifiersFromPria', () => {
  const U = { country: 'EST', personalCode: '00000000000' };
  let saved: Awaited<ReturnType<typeof prisma.priaRegistrySync.findUnique>>;
  beforeAll(async () => { saved = await prisma.priaRegistrySync.findUnique({ where: { source: 'CLASSIFIERS' } }); });
  afterAll(async () => {
    await prisma.priaRegistrySync.deleteMany({ where: { source: 'CLASSIFIERS' } });
    if (saved) await prisma.priaRegistrySync.create({ data: saved });
  });

  it('kõik grupid tühjad: viga salvestatakse, õnnestumise aega ei uuendata', async () => {
    await prisma.priaRegistrySync.deleteMany({ where: { source: 'CLASSIFIERS' } });
    await expect(refreshClassifiersFromPria(new MockPriaTransport(), U)).rejects.toThrow(CLASSIFIERS_EMPTY_ERROR);
    const row = await prisma.priaRegistrySync.findUnique({ where: { source: 'CLASSIFIERS' } });
    expect(row?.lastSuccessAt).toBeNull();
    expect(row?.lastError).toBe(CLASSIFIERS_EMPTY_ERROR);
    expect(row?.lastAttemptAt).not.toBeNull();
  });

  it('värske õnnestumine (alla 24 h) jätab päringu vahele', async () => {
    const now = new Date();
    await prisma.priaRegistrySync.deleteMany({ where: { source: 'CLASSIFIERS' } });
    await prisma.priaRegistrySync.create({ data: { source: 'CLASSIFIERS', lastAttemptAt: now, lastSuccessAt: now, rowCount: 5 } });
    const t = new MockPriaTransport();
    t.closed = true; // kui päring tehtaks, viskaks aseaine vea
    expect(await refreshClassifiersFromPria(t, U, now)).toBe(0);
  });
});
