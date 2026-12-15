import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { RESTRICTION_SOURCES } from './sources';
import { RESTRICTION_KINDS } from '../../types/restrictions';

const props = (n: string) => JSON.parse(readFileSync(new URL(`./__fixtures__/${n}`, import.meta.url), 'utf8')).features[0].properties;
const src = (kind: string) => RESTRICTION_SOURCES.find((s) => s.kind === kind)!;

describe('RESTRICTION_SOURCES', () => {
  it('iga liik täpselt üks kord', () => {
    expect(RESTRICTION_SOURCES.map((s) => s.kind).sort()).toEqual([...RESTRICTION_KINDS].sort());
  });
  it('drenaaž: süsteemi nimi ja kood', () => {
    const i = src('DRAINAGE_AREA').describe(props('msr_vork.json'));
    expect(i.name).toBeTruthy(); expect(i.code).toBeTruthy(); expect(i.note).toBe('reguleeriv võrk');
  });
  it('eesvool: nähtuse seletus', () => {
    expect(src('DITCH').describe(props('msr_eesvool.json')).note).toMatch(/eesvool/);
  });
  it('veekaitsevöönd: laius meetrites', () => {
    expect(src('WATER_PROTECTION').describe(props('veekaitsevoond.json')).widthM).toBeGreaterThan(0);
  });
  it('veekaitsevöönd: tehniline kood ei satu allikasse, nimetus jääb märkuseks', () => {
    const i = src('WATER_PROTECTION').describe(props('veekaitsevoond.json'));
    expect(i.code).toBeNull();
    expect(i.note).toBe('Ranna või kalda veekaitsevöönd');
  });
});
