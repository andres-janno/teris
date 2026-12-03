import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { authDb } from '../db';
import { MockPriaTransport } from './mockTransport';
import { getPriaAccess, clearPriaAccess } from './access';

const T = `test-tenant-priaaccess-${process.pid}`;
const user = { id: `u-${process.pid}`, tenantId: T, personalCode: '37605030299', personalCodeCountry: 'EST', displayName: 'Jaan', username: 'jaan' };
const rep = (over = {}) => ({ id: 77, nimi: 'Talu OÜ', registrikood: '12345678', isikukood: null, onVaatamiseOigus: true, onSisestamiseOigus: true, onEsitamineOigus: false, onTaielikVolitus: false, ...over });
let m: MockPriaTransport;

beforeAll(async () => { await authDb().tenant.create({ data: { id: T, name: 'Talu OÜ', registryCode: '12345678' } }); });
afterAll(async () => { await authDb().tenant.delete({ where: { id: T } }); });
beforeEach(async () => { clearPriaAccess(); m = new MockPriaTransport(); await authDb().tenant.update({ where: { id: T }, data: { priaClientId: null } }); });

describe('getPriaAccess', () => {
  it('seadistamata ja isikukoodita', async () => {
    expect((await getPriaAccess(user, null)).state).toBe('NOT_CONFIGURED');
    expect((await getPriaAccess({ ...user, personalCode: null }, m)).state).toBe('NO_PERSONAL_CODE');
  });
  it('registrikoodi vaste salvestab kliendi; sisestamise õigus → OK', async () => {
    m.representedList = [rep()];
    const a = await getPriaAccess(user, m);
    expect(a).toMatchObject({ state: 'OK', clientId: 77, rights: 'sisestamise õigus' });
    expect((await authDb().tenant.findUniqueOrThrow({ where: { id: T } })).priaClientId).toBe(77n);
  });
  it('ainult vaatamine → VIEW_ONLY; vasteta → NO_CLIENT koos loendiga', async () => {
    m.representedList = [rep({ onSisestamiseOigus: false })];
    expect((await getPriaAccess(user, m)).state).toBe('VIEW_ONLY');
    clearPriaAccess();
    await authDb().tenant.update({ where: { id: T }, data: { priaClientId: null } }); // esimene vaste salvestas kliendi
    m.representedList = [rep({ registrikood: '99999999' })];
    expect(await getPriaAccess(user, m)).toMatchObject({ state: 'NO_CLIENT', clients: [{ id: 77, name: 'Talu OÜ', registryCode: '99999999' }] });
  });
  it('tulemus on vahemälus 1 h', async () => {
    m.representedList = [rep()];
    await getPriaAccess(user, m, 0);
    m.representedList = [];
    expect((await getPriaAccess(user, m, 3_599_000)).state).toBe('OK');
    expect((await getPriaAccess(user, m, 3_601_000)).state).not.toBe('OK');
  });
  it('PRIA kinni → UNAVAILABLE, ei jää vahemällu', async () => {
    m.closed = true;
    expect((await getPriaAccess(user, m)).state).toBe('UNAVAILABLE');
    m.closed = false; m.representedList = [rep()];
    expect((await getPriaAccess(user, m)).state).toBe('OK');
  });
});
