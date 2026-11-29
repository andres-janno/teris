import { describe, expect, it } from 'vitest';
import { ownerLabelOf } from './attachmentLabels';

const empty = { soilSample: null, workEntry: null, vehicle: null, implement: null };
describe('ownerLabelOf', () => {
  it('mullaproov', () => {
    expect(ownerLabelOf({ ...empty, soilSample: { sampleName: 'Proov 1', sampleNumber: 'K1', year: 2025, fieldCode: 'x' } } as never)).toBe('Mullaproov · Proov 1 · 2025');
    expect(ownerLabelOf({ ...empty, soilSample: { sampleName: null, sampleNumber: 'K1', year: 2025, fieldCode: 'x' } } as never)).toBe('Mullaproov · K1 · 2025');
  });
  it('kanne: töö · põld · kuupäev', () => {
    const row = { ...empty, workEntry: { date: new Date('2026-06-12T00:00:00Z'), fieldWorkId: 'w1', fieldWork: { workType: { name: 'Seire', shortName: null }, fieldSeason: { fieldId: 1, num: null, field: { num: '1', name: 'Tauli vastas' } } } } };
    expect(ownerLabelOf(row as never)).toBe('Seire · Tauli vastas · 12.06.2026');
  });
  it('masin ja haakeriist', () => {
    expect(ownerLabelOf({ ...empty, vehicle: { name: 'Valtra T1' } } as never)).toBe('Masin · Valtra T1');
    expect(ownerLabelOf({ ...empty, implement: { name: 'Amazone' } } as never)).toBe('Haakeriist · Amazone');
  });
});
