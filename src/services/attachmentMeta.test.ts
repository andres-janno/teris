import { describe, expect, it } from 'vitest';
import { tallinnDayStartIso, tallinnWallToIso } from './attachmentMeta';

describe('Tallinna aeg', () => {
  it('suvi (UTC+3) ja talv (UTC+2)', () => {
    expect(tallinnWallToIso(2026, 6, 12, 14, 5, 33)).toBe('2026-06-12T11:05:33.000Z');
    expect(tallinnWallToIso(2026, 1, 15, 10, 0, 0)).toBe('2026-01-15T08:00:00.000Z');
  });
  it('päeva algus, ka suveaja üleminekupäeva ümber', () => {
    expect(tallinnDayStartIso('2026-06-12')).toBe('2026-06-11T21:00:00.000Z');
    expect(tallinnDayStartIso('2026-01-15')).toBe('2026-01-14T22:00:00.000Z');
    expect(tallinnDayStartIso('2026-03-28', 1)).toBe('2026-03-28T22:00:00.000Z'); // 29.03 00:00 = veel UTC+2
    expect(tallinnDayStartIso('2026-03-29', 1)).toBe('2026-03-29T21:00:00.000Z'); // 30.03 00:00 = UTC+3
  });
});
