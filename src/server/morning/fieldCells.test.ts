import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { runAsTenant } from '../db';
import { createTestTenant, type TestTenant } from '../mcp/testTenant';
import { loadCellGroups } from './fieldCells';
import { placeTestField } from './morningTestData';

describe('loadCellGroups', () => {
  let t: TestTenant;
  beforeAll(async () => { t = await createTestTenant('cells'); });
  afterAll(async () => { await t?.cleanup(); });
  const run = () => runAsTenant(t.tenantId, () => loadCellGroups(2026), 'morning-test');

  it('põld ilma kujuta ei kuulu ühtegi ruutu, loendatakse vahelejäetuks', async () => {
    expect(await run()).toEqual({ groups: [], skipped: 1 });
  });
  it('põld kuulub ruutu keskpunkti järgi; rühma nimekiri on põldude nimedega', async () => {
    await placeTestField(t);
    expect(await run()).toEqual({ groups: [{ key: '11.00,21.00', cell: { lat: 11, lon: 21 }, fieldNames: ['Toosi'] }], skipped: 0 });
  });
});
