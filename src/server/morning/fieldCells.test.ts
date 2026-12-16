import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { runAsTenant } from '../db';
import { createTestTenant, type TestTenant } from '../mcp/testTenant';
import { loadCellGroups, resolveSeasonYear } from './fieldCells';
import { placeTestField } from './morningTestData';

describe('loadCellGroups', () => {
  let t: TestTenant;
  beforeAll(async () => { t = await createTestTenant('cells'); });
  afterAll(async () => { await t?.cleanup(); });
  const run = () => runAsTenant(t.tenantId, () => loadCellGroups(2026), 'morning-test');

  it('põld ilma kujuta ei kuulu ühtegi ruutu, loendatakse vahelejäetuks', async () => {
    expect(await run()).toEqual({ groups: [], skipped: 1, noSeasons: false });
  });
  it('põld kuulub ruutu keskpunkti järgi; rühma nimekiri on põldude nimedega', async () => {
    await placeTestField(t);
    expect(await run()).toEqual({ groups: [{ key: '11.00,21.00', cell: { lat: 11, lon: 21 }, fieldNames: ['Toosi'] }], skipped: 0, noSeasons: false });
  });
  it('uue aasta ilma hooaegadeta kasutab viimast varasemat aastat (1. jaanuar)', async () => {
    const r = await runAsTenant(t.tenantId, () => loadCellGroups(2027), 'morning-test');
    expect(r.noSeasons).toBe(false);
    expect(r.groups.map((g) => g.fieldNames)).toEqual([['Toosi']]);
    expect(await runAsTenant(t.tenantId, () => resolveSeasonYear(2027), 'morning-test')).toBe(2026);
    expect(await runAsTenant(t.tenantId, () => resolveSeasonYear(2026), 'morning-test')).toBe(2026);
  });
  it('ühtegi hooaega pole: noSeasons, mitte „kuju puudub“', async () => {
    const r = await runAsTenant(t.tenantId, () => loadCellGroups(2025), 'morning-test');
    expect(r).toEqual({ groups: [], skipped: 0, noSeasons: true });
  });
});
