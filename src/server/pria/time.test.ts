import { describe, it, expect } from 'vitest';
import { tallinnMs, activityWindow } from './time';

describe('tallinnMs', () => {
  it('suveaeg UTC+3, talveaeg UTC+2', () => {
    expect(new Date(tallinnMs('2026-07-01', 0, 0)).toISOString()).toBe('2026-06-30T21:00:00.000Z');
    expect(new Date(tallinnMs('2026-01-15', 23, 59)).toISOString()).toBe('2026-01-15T21:59:00.000Z');
  });
  it('aken', () => {
    const w = activityWindow(2026);
    expect([w.fromDay, w.toDay]).toEqual(['2025-07-01', '2027-02-09']);
  });
});
