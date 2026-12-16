// src/components/morning/fieldLink.ts — põllunime klõps kokkuvõtte reas: avab põllu, rea enda klõps (töö) ei käivitu.
import type { SummaryLink } from '../../types/morning';

export function openFieldFromRow(e: { stopPropagation(): void }, fieldId: number, navigate: (l: SummaryLink) => void): void {
  e.stopPropagation();
  navigate({ kind: 'field', fieldId });
}
