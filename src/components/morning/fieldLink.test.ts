import { describe, it, expect, vi } from 'vitest';
import { openFieldFromRow } from './fieldLink';

describe('openFieldFromRow', () => {
  it('avab põllu lingiga ja peatab rea klõpsu (töö ei avane)', () => {
    const stop = vi.fn();
    const navigate = vi.fn();
    openFieldFromRow({ stopPropagation: stop }, 12, navigate);
    expect(stop).toHaveBeenCalledOnce();
    expect(navigate).toHaveBeenCalledExactlyOnceWith({ kind: 'field', fieldId: 12 });
  });
});
