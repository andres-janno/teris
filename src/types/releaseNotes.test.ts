import { describe, expect, it } from 'vitest';
import { groupReleaseNoteItems, type ReleaseNoteItem } from './releaseNotes';

const item = (id: string, area: string, category: ReleaseNoteItem['category']): ReleaseNoteItem => ({ id, area, category, text: id });

describe('groupReleaseNoteItems', () => {
  it('rühmitab mooduli ja siis liigi järgi menüü järjekorras', () => {
    const groups = groupReleaseNoteItems([
      item('a', 'AI ühendus', 'FIX'),
      item('b', '', 'FEATURE'),
      item('c', 'Kaart', 'FIX'),
      item('d', 'Zeta', 'FEATURE'),
      item('e', 'AI ühendus', 'FEATURE'),
      item('f', 'Kaart', 'FEATURE'),
      item('g', 'AI ühendus', 'FEATURE')
    ]);
    expect(groups.map((g) => g.label)).toEqual(['Kaart', 'AI ühendus', 'Zeta', 'Muu']);
    expect(groups[1].categories.map((c) => [c.category, c.items.map((i) => i.id)])).toEqual([
      ['FEATURE', ['e', 'g']],
      ['FIX', ['a']]
    ]);
  });
});
