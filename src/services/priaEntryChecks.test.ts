import { describe, it, expect } from 'vitest';
import { priaEntryFormGaps, PRIA_ENTRY_MSG } from './priaEntryChecks';
import { PRIA_ACTIVITY } from './pria';

const base = { areaHa: 5, materialCount: 1, method: 'Paisklaotamine', highPhosphorus: false, phosphorusContent: null, soilSampleYear: null, growthStage: '', seasonYear: 2026 };

describe('priaEntryFormGaps', () => {
  it('väetamine: fosfori vastus ja „Jah“ korral mulla andmed', () => {
    expect(priaEntryFormGaps(PRIA_ACTIVITY.FERTILIZING, base)).toEqual([]);
    expect(priaEntryFormGaps(PRIA_ACTIVITY.FERTILIZING, { ...base, highPhosphorus: null })).toEqual([PRIA_ENTRY_MSG.highPhosphorus]);
    expect(priaEntryFormGaps(PRIA_ACTIVITY.FERTILIZING, { ...base, highPhosphorus: true })).toEqual([PRIA_ENTRY_MSG.soilPhosphorus]);
    expect(priaEntryFormGaps(PRIA_ACTIVITY.FERTILIZING, { ...base, highPhosphorus: true, phosphorusContent: 133, soilSampleYear: 2026 })).toEqual([]);
  });
  it('taimekaitse: kasvufaas alates 2027, materjal kohustuslik', () => {
    expect(priaEntryFormGaps(PRIA_ACTIVITY.PLANT_PROTECTION, base)).toEqual([]);
    expect(priaEntryFormGaps(PRIA_ACTIVITY.PLANT_PROTECTION, { ...base, seasonYear: 2027, materialCount: 0 })).toEqual([PRIA_ENTRY_MSG.noMaterials, PRIA_ENTRY_MSG.growthStage]);
  });
  it('pindala ja labor', () => {
    expect(priaEntryFormGaps(PRIA_ACTIVITY.SOIL_SAMPLING, { ...base, areaHa: 0, method: '' })).toEqual([PRIA_ENTRY_MSG.area, PRIA_ENTRY_MSG.lab]);
  });
});
