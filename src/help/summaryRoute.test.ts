import { describe, it, expect } from 'vitest';
import { isSummaryHash } from './summaryRoute';

describe('summaryRoute', () => {
  it('#summary avab kokkuvõtte, muud hashid mitte', () => {
    expect(isSummaryHash('#summary')).toBe(true);
    expect(isSummaryHash('summary')).toBe(true);
    expect(isSummaryHash(' #summary ')).toBe(true);
    expect(isSummaryHash('')).toBe(false);
    expect(isSummaryHash('#summary2')).toBe(false);
    expect(isSummaryHash('#guide.fields')).toBe(false);
    expect(isSummaryHash('#releases')).toBe(false);
  });
});
