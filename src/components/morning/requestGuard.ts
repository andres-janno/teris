// src/components/morning/requestGuard.ts — „ainult viimane päring kehtib“: hilinenud vastus ei kirjuta uuemat üle.
export interface RequestGuard {
  /** Alustab uue päringu; varasemad muutuvad kehtetuks. */
  next(): number;
  isCurrent(id: number): boolean;
  /** Teeb käimasoleva päringu kehtetuks (vaate sulgemine). */
  invalidate(): void;
}

export function createRequestGuard(): RequestGuard {
  let current = 0;
  return {
    next: () => ++current,
    isCurrent: (id) => id === current,
    invalidate: () => { current++; }
  };
}
