// Klassifikaatori valikud (kasvufaas, sertifikaat, labor); üks päring grupi kohta lehe eluea jooksul.
// Tühi grupp = päringut ei tehta (tagastab tühja loendi).
import { useEffect, useState } from 'react';
import { api } from '../../services/api';
import type { PriaClassifierOption } from '../../types/pria';

const cache = new Map<string, Promise<PriaClassifierOption[]>>();
export function usePriaClassifier(group: string): PriaClassifierOption[] {
  const [items, setItems] = useState<PriaClassifierOption[]>([]);
  useEffect(() => {
    if (!group) { setItems([]); return; }
    let alive = true;
    if (!cache.has(group)) cache.set(group, api.priaClassifier(group).catch(() => { cache.delete(group); return []; }));
    void cache.get(group)!.then((x) => { if (alive) setItems(x); });
    return () => { alive = false; };
  }, [group]);
  return items;
}
