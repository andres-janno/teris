import { describe, it, expect } from 'vitest';
import { createRequestGuard } from './requestGuard';

describe('createRequestGuard', () => {
  it('ainult viimane päring on kehtiv', () => {
    const g = createRequestGuard();
    const a = g.next();
    const b = g.next();
    expect(g.isCurrent(a)).toBe(false);
    expect(g.isCurrent(b)).toBe(true);
  });
  it('sulgemine käimasoleva laadimise ajal: uus päring võidab, vana vastus ignoreeritakse', () => {
    const g = createRequestGuard();
    const running = g.next();       // käib laadimine
    const afterClose = g.next();    // töö aken suleti, algab uus laadimine
    expect(g.isCurrent(running)).toBe(false);
    expect(g.isCurrent(afterClose)).toBe(true);
  });
  it('invalidate (vaate sulgemine) muudab käimasoleva päringu kehtetuks', () => {
    const g = createRequestGuard();
    const a = g.next();
    g.invalidate();
    expect(g.isCurrent(a)).toBe(false);
  });
});
