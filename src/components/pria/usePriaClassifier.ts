// Klassifikaatori valikud (kasvufaas, sertifikaat, labor); üks päring grupi kohta lehe eluea jooksul.
// Tühi grupp = päringut ei tehta (tagastab tühja loendi).
import { useEffect, useState } from 'react';
import { api } from '../../services/api';
import { startLoad } from '../../services/backgroundLoad';
import type { PriaClassifierOption } from '../../types/pria';

const cache = new Map<string, Promise<PriaClassifierOption[]>>();
export function usePriaClassifier(group: string): PriaClassifierOption[] {
  const [items, setItems] = useState<PriaClassifierOption[]>([]);
  useEffect(() => {
    if (!group) { setItems([]); return; }
    return startLoad('PRIA valikud', () => {
      const cached = cache.get(group);
      if (cached) return cached;
      const request = api.priaClassifier(group).catch((err: unknown) => { cache.delete(group); throw err; });
      cache.set(group, request);
      return request;
    }, setItems);
  }, [group]);
  return items;
}

/** Rippmenüü valikud: väärtus = PRIA kood, silt = PRIA nimi. Senine väärtus, mida nimekirjas pole (nt vana tekst), jääb valikuks. */
export function priaOptions(items: PriaClassifierOption[], current: string | null | undefined, empty = '– vali –'): { value: string; label: string }[] {
  const base = items.map((i) => ({ value: i.code, label: i.name }));
  return [{ value: '', label: empty }, ...base, ...(current && !base.some((o) => o.value === current) ? [{ value: current, label: current }] : [])];
}

/** PRIA koodi nimi grupi nimekirjast (tundmatu väärtus muutmata). */
export const priaLabel = (items: PriaClassifierOption[], value: string | null | undefined): string =>
  (value ? items.find((i) => i.code === value)?.name ?? value : '');

/** Töö/kande viisi (väetamisviis või labor, PRIA kood) nimi kuvamiseks. */
export function usePriaMethodLabel(): (value: string | null | undefined) => string {
  const methods = usePriaClassifier('VAETAMISVIIS');
  const labs = usePriaClassifier('LABOR');
  return (value) => priaLabel([...methods, ...labs], value);
}
