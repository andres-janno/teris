import { describe, it, expect } from 'vitest';
import { buildClassifierIndex } from './classifiers';
import { CLASSIFIER_SEED } from './classifierSeed';
import { normalizeArticlePria, normalizeLinePria, priaMethodCode } from './normalize';

const cls = buildClassifierIndex(Object.entries(CLASSIFIER_SEED).flatMap(([group, items]) => items.map((i) => ({ group, ...i }))));

describe('PRIA valikud salvestatakse koodina', () => {
  it('artikkel: PRIA nimi või kood → kood; tundmatu jääb', () => {
    expect(normalizeArticlePria(cls, { priaRegister: 'Registriväetised', priaSpec: 'Oma toodetud seeme (OTS)' })).toEqual({ priaRegister: 'VAETIS_REGISTRIST', priaSpec: 'OTS' });
    expect(normalizeArticlePria(cls, { priaRegister: 'LUBIVAETIS', priaSpec: 'C2' })).toEqual({ priaRegister: 'LUBIVAETIS', priaSpec: 'C2' });
    expect(normalizeArticlePria(cls, { priaRegister: ' Midagi muud ', priaSpec: null })).toEqual({ priaRegister: 'Midagi muud', priaSpec: null });
  });

  it('read liigi järgi: koristus, seire, materjal; muud read puutumata', () => {
    expect(normalizeLinePria(cls, { kind: 'HARVEST', priaKind: 'Põhk (kõik kultuurid)', priaSpec: 'Põhikultuur', priaRegister: null }))
      .toMatchObject({ priaKind: 'POHK', priaSpec: 'POHIKULTUUR' });
    expect(normalizeLinePria(cls, { kind: 'OBSERVATION', priaRegister: 'Umbrohud' })).toMatchObject({ priaRegister: 'UMBROHUD' });
    expect(normalizeLinePria(cls, { kind: 'MATERIAL', priaRegister: 'Märgaja/kleepaine', priaKind: 'Herbitsiid', priaSpec: 'Neutraliseerimise võime: 52' }))
      .toEqual({ kind: 'MATERIAL', priaRegister: 'MARGAJA', priaKind: 'Herbitsiid', priaSpec: 'Neutraliseerimise võime: 52' });
    const fuel = { kind: 'FUEL', priaRegister: 'Umbrohud' };
    expect(normalizeLinePria(cls, fuel)).toBe(fuel);
  });

  it('viis: väetamisviis ja labor koodiks, vaba tekst jääb', () => {
    expect(priaMethodCode(cls, 'Paisklaotamine')).toBe('PAISKLAOTAMINE');
    expect(priaMethodCode(cls, 'EMÜ')).toBe('EMU');
    expect(priaMethodCode(cls, 'Kultivaatoriga')).toBe('Kultivaatoriga');
    expect(priaMethodCode(cls, '')).toBeNull();
  });
});
