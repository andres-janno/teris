// Uue kirje tunnus luuakse vormi AVAMISEL, mitte salvestamisel. Server salvestab tunnuse järgi (upsert):
// kui salvestuse vastus läheb levi tõttu kaduma, uuendab kordussalvestus sama kirjet ega loo teist.
export type NewRecordPrefix = 'veh' | 'imp' | 'tel' | 'poi' | 'party' | 'crop' | 'var';

export const newRecordId = (prefix: NewRecordPrefix): string => `${prefix}-${Date.now()}`;

/** Lisab kirje nimekirja; sama tunnusega kirje (nt vahepeal serverist laetud) asendatakse. */
export const withSavedRecord = <T extends { id: string }>(list: T[], record: T, position: 'start' | 'end' = 'end'): T[] => {
  if (list.some((x) => x.id === record.id)) return list.map((x) => (x.id === record.id ? record : x));
  return position === 'start' ? [record, ...list] : [...list, record];
};
