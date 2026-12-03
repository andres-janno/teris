import { describe, it, expect } from 'vitest';
import { planEntry, entryStatus, type SyncRow } from './plan';
import { activityHash } from './hash';

const F = '11111111-1111-4111-8111-111111111111', F2 = '22222222-2222-4222-8222-222222222222';
const p = (pindala = 10, field = F) => ({ poldAndmevahetuseId: field, tegevus: 'KYNDMINE', pindala, algus: 1, lopp: 2 });
const row = (over: Partial<SyncRow>): SyncRow => ({ id: 's0', workEntryId: 'e', partNo: 0, exchangeId: 'x0', status: 'SENT', sentHash: activityHash(p()), priaFieldExchangeId: F, lastErrors: null, ...over });
let n = 0;
const newId = () => `new-${++n}`;
const kinds = (ops: { kind: string; exchangeId: string }[]) => ops.map((o) => `${o.kind}:${o.exchangeId}`);

describe('planEntry', () => {
  it('uus → POST uue ID-ga; sama räsi → midagi', () => {
    n = 0;
    expect(kinds(planEntry('e', { parts: [p()] }, false, [], newId))).toEqual(['POST:new-1']);
    expect(planEntry('e', { parts: [p()] }, false, [row({})], newId)).toEqual([]);
  });
  it('muutunud → PUT; viga pärast vastuvõttu → PUT; vastu võtmata viga → POST sama ID-ga', () => {
    expect(kinds(planEntry('e', { parts: [p(9)] }, false, [row({})], newId))).toEqual(['PUT:x0']);
    expect(kinds(planEntry('e', { parts: [p()] }, false, [row({ status: 'ERROR' })], newId))).toEqual(['PUT:x0']);
    expect(kinds(planEntry('e', { parts: [p()] }, false, [row({ status: 'ERROR', sentHash: null })], newId))).toEqual(['POST:x0']);
  });
  it('SENDING → VERIFY (PRIA-st kontroll enne korduskatset)', () => {
    expect(kinds(planEntry('e', { parts: [p()] }, false, [row({ status: 'SENDING', sentHash: null })], newId))).toEqual(['VERIFY:x0']);
  });
  it('põld vahetus → DELETE vana + POST uus', () => {
    n = 0;
    expect(kinds(planEntry('e', { parts: [p(10, F2)] }, false, [row({})], newId))).toEqual(['DELETE:x0', 'POST:new-1']);
  });
  it('osade arv vähenes → üleliigne DELETE; välja jäetud → kõik DELETE', () => {
    const two = [row({}), row({ id: 's1', partNo: 1, exchangeId: 'x1' })];
    expect(kinds(planEntry('e', { parts: [p()] }, false, two, newId))).toEqual(['DELETE:x1']);
    expect(kinds(planEntry('e', { parts: [p()] }, true, two, newId))).toEqual(['DELETE:x0', 'DELETE:x1']);
  });
  it('takistusega kanne → ei midagi (ka saadetud osa jääb PRIA-sse)', () => {
    expect(planEntry('e', { blockers: [{ message: 'x', target: 'ENTRY' }] }, false, [row({})], newId)).toEqual([]);
  });
  it('kustutatud osa tuleb tagasi → POST uue ID-ga', () => {
    n = 0;
    expect(kinds(planEntry('e', { parts: [p()] }, false, [row({ status: 'DELETED', sentHash: null })], newId))).toEqual(['POST:new-1']);
  });
});

describe('entryStatus', () => {
  it('staatused', () => {
    const B = { blockers: [{ message: 'x', target: 'ENTRY' as const }] };
    expect(entryStatus({ parts: [p()] }, false, [])).toBe('READY');
    expect(entryStatus({ parts: [p()] }, false, [row({})])).toBe('SENT');
    expect(entryStatus({ parts: [p(9)] }, false, [row({})])).toBe('CHANGED');
    expect(entryStatus({ parts: [p()] }, false, [row({ status: 'ERROR' })])).toBe('ERROR');
    expect(entryStatus(B, false, [])).toBe('BLOCKED');
    expect(entryStatus({ parts: [p()] }, true, [])).toBe('EXCLUDED');
    expect(entryStatus({ parts: [p()] }, true, [row({})])).toBe('PENDING_DELETE');
    expect(entryStatus({ parts: [p()] }, false, [row({ status: 'SENDING', sentHash: null })])).toBe('CHANGED');
  });
});
