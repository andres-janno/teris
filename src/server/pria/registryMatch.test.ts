import { describe, it, expect } from 'vitest';
import { matchByName } from './registryMatch';

describe('matchByName', () => {
  const reg = [{ id: 'r1', name: 'Roundup Flex', regNo: '0412' }, { id: 'r2', name: 'Roundup Powermax', regNo: '0500' }, { id: 'r3', name: 'Balaya', regNo: '792' }];
  it('täpne nimi → EXACT; nimi algab registri nimega → LIKELY; mitmetähenduslik → puudub', () => {
    expect(matchByName('BALAYA', reg)).toEqual({ id: 'r3', name: 'Balaya', regNo: '792', confidence: 'EXACT' });
    expect(matchByName('Balaya 5L', reg)).toMatchObject({ id: 'r3', confidence: 'LIKELY' });
    expect(matchByName('Roundup', reg)).toBeNull();
  });
});
