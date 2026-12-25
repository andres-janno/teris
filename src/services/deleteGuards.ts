// Miks põldu, isikut või ladu ei saa kustutada — sama tekst serveri vastuses ja kasutajaliideses.

export interface FieldDeleteCheck {
  entries: { year: number; count: number }[]; // kanded hooaegade kaupa
  lockedYears: number[]; // lukus hooajad, kus põllul on kirje
  plannedWorks: number; // kanneteta tööd (kustuvad koos põlluga)
}

/** Kustutamise takistus või null, kui põllu saab kustutada. */
export function fieldDeleteBlock(check: FieldDeleteCheck): string | null {
  if (check.entries.length) {
    return `Põldu ei saa kustutada: sellel on kandeid (${check.entries.map((e) => `${e.year}: ${e.count}`).join(', ')}). Kustuta enne kanded või jäta põld alles.`;
  }
  if (check.lockedYears.length) {
    return `Põldu ei saa kustutada: sellel on andmeid lukus hooaegades (${check.lockedYears.join(', ')}). Ava enne hooajad või jäta põld alles.`;
  }
  return null;
}

export interface PartyUsage {
  operatorFieldsCount?: number;
  operatorSeasonsCount?: number;
  ownedParcelsCount?: number;
  workEntriesCount?: number;
  plannedWorksCount?: number;
  stockDocumentsCount?: number;
  salesInvoicesCount?: number;
}

const PARTY_USAGE_LABELS: [keyof PartyUsage, string][] = [
  ['operatorFieldsCount', 'põlluga (operaator)'],
  ['operatorSeasonsCount', 'põllu hooaja kirjega (operaator)'],
  ['ownedParcelsCount', 'katastriüksusega (omanik)'],
  ['workEntriesCount', 'põllutöö kandega (teostaja)'],
  ['plannedWorksCount', 'planeeritud tööga (teostaja)'],
  ['stockDocumentsCount', 'laokandega (tarnija)'],
  ['salesInvoicesCount', 'müügiarvega (ostja)']
];

export const partyUsageCount = (u: PartyUsage): number => PARTY_USAGE_LABELS.reduce((n, [k]) => n + (u[k] ?? 0), 0);

/** Kustutamise takistus või null, kui isikut ei kasutata kuskil. */
export function partyDeleteBlock(name: string, u: PartyUsage): string | null {
  const parts = PARTY_USAGE_LABELS.filter(([k]) => u[k]).map(([k, label]) => `• ${u[k]} ${label}`);
  return parts.length ? `Isikut „${name}“ ei saa kustutada, sest ta on seotud:\n\n${parts.join('\n')}` : null;
}

export interface WarehouseUsage {
  docs: number;
  entries: number;
  lots: number;
  invoices: number; // arved, mille või mille rea ladu see on
}

/** Kustutamise takistus või null, kui ladu ei kasutata kuskil. */
export function warehouseDeleteBlock(isDefault: boolean, u: WarehouseUsage): string | null {
  if (isDefault) return 'Põhiladu ei saa kustutada';
  const parts = ([[u.docs, 'laokandes'], [u.entries, 'põllutöö kandes'], [u.lots, 'saagipartiis'], [u.invoices, 'müügiarvel']] as const)
    .filter(([n]) => n).map(([n, label]) => `${n} ${label}`);
  return parts.length ? `Ladu on kasutusel: ${parts.join(', ')}. Märgi see mitteaktiivseks.` : null;
}
