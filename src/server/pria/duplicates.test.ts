import { describe, it, expect } from 'vitest';
import { findDuplicates, type DuplicateCandidate } from './duplicates';

const e = (id: string, o: Partial<DuplicateCandidate> = {}): DuplicateCandidate => ({
  id, seasonId: 1, priaCode: 'Taimekaitsevahendi kasutamine', date: '2026-05-20', dateTo: null, startTime: null, endTime: null, areaHa: 7.09,
  createdAt: new Date('2026-10-22T19:41:00Z'), inPria: false,
  lines: [{ kind: 'MATERIAL', articleId: 'mcpa', label: 'MCPA', quantity: 7.09, unit: 'l' }, { kind: 'MATERIAL', articleId: 'primus', label: 'Primus', quantity: 567.2, unit: 'ml' }],
  ...o
});

describe('findDuplicates', () => {
  it('samad kanded: varem lisatu jääb, hilisem märgitakse (ridade järjekord ei loe)', () => {
    const a = e('a', { createdAt: new Date('2026-10-22T10:00:00Z') });
    const b = e('b', { lines: [...a.lines].reverse() });
    expect([...findDuplicates([b, a])]).toEqual([['b', { entryId: 'a', createdAt: a.createdAt }]]);
  });
  it('PRIA-s olev jääb alles, ka kui see lisati hiljem; mõlemad PRIA-s → ei märgita', () => {
    expect([...findDuplicates([e('a'), e('b', { inPria: true, createdAt: new Date('2026-11-01') })]).keys()]).toEqual(['a']);
    expect(findDuplicates([e('a', { inPria: true }), e('b', { inPria: true })]).size).toBe(0);
  });
  it('erinev kogus, pindala, põld, tegevus, kuupäev või kellaaeg → pole topelt', () => {
    const base = e('a');
    for (const o of [{ areaHa: 7 }, { seasonId: 2 }, { priaCode: 'Väetamine' }, { date: '2026-05-21' }, { startTime: '14:00' },
      { lines: [{ kind: 'MATERIAL', articleId: 'mcpa', label: 'MCPA', quantity: 7.1, unit: 'l' }] }] as Partial<DuplicateCandidate>[])
      expect(findDuplicates([base, e('b', o)]).size).toBe(0);
  });
  it('kolm samasugust: kaks märgitakse esimese vastu', () => {
    const m = findDuplicates([e('c'), e('a'), e('b')]);
    expect([...m].map(([id, d]) => [id, d.entryId])).toEqual([['b', 'a'], ['c', 'a']]);
  });
});
