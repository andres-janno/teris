// src/services/quickMonitoring.ts — kiirpildistamise „Seire“ kande leidmise või loomise otsus.
// Sõltuvusteta: kasutavad nii server kui testid.

export interface MonitoringWork {
  id: string;
  status: string; // PLANNED | IN_PROGRESS | DONE
  entries: { id: string; date: string }[]; // date: YYYY-MM-DD
}

export type MonitoringDecision =
  | { kind: 'useEntry'; entryId: string } // tänane kanne olemas
  | { kind: 'addEntry'; workId: string } // lõpetamata Seire töö olemas, lisa sellele tänane kanne
  | { kind: 'createWork' }; // lõpetamata Seire tööd pole: loo töö ja kanne

/**
 * Hooaja Seire tööd (soovitavalt kuvajärjekorras) → mida teha. Lõpetatud tööd ei avata kunagi uuesti.
 */
export function decideMonitoring(works: MonitoringWork[], today: string): MonitoringDecision {
  const open = works.filter((w) => w.status !== 'DONE');
  for (const w of open) {
    const entry = w.entries.find((e) => e.date === today);
    if (entry) return { kind: 'useEntry', entryId: entry.id };
  }
  if (open.length > 0) return { kind: 'addEntry', workId: open[0].id };
  return { kind: 'createWork' };
}
