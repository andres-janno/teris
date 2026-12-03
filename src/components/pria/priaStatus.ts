// src/components/pria/priaStatus.ts — PRIA koondvaate staatuste sildid, filter ja saatmise kinnituse loendurid.
import type { PriaEntryStatus, PriaOverviewRow } from '../../types/pria';
import type { BadgeTone } from '../ui';

export const PRIA_STATUS_META: Record<PriaEntryStatus, { label: string; tone: BadgeTone }> = {
  READY: { label: 'Valmis saatma', tone: 'info' },
  CHANGED: { label: 'Muutunud', tone: 'warning' },
  SENT: { label: 'Saadetud', tone: 'success' },
  ERROR: { label: 'Viga', tone: 'danger' },
  BLOCKED: { label: 'Puudub andmeid', tone: 'neutral' },
  PENDING_DELETE: { label: 'Kustutamisel', tone: 'warning' },
  EXCLUDED: { label: 'Välja jäetud', tone: 'neutral' }
};
/** Saadetavad staatused (märkeruut aktiivne). */
export const SENDABLE: ReadonlySet<PriaEntryStatus> = new Set(['READY', 'CHANGED', 'ERROR', 'PENDING_DELETE']);

export type RowFilter = { status: PriaEntryStatus | ''; field: string; work: string };
export const filterRows = (rows: PriaOverviewRow[], f: RowFilter) =>
  rows.filter((r) => (!f.status || r.status === f.status) && (!f.field || r.fieldName === f.field) && (!f.work || r.workName === f.work));

/** Ligikaudne (osade tasemel täpne arv selgub serveris): uus = READY osad; ERROR loetakse ülekirjutuseks. */
export function sendCounts(rows: PriaOverviewRow[], selected: Set<string>) {
  let add = 0, update = 0, remove = 0;
  for (const r of rows) {
    if (!selected.has(r.key) || !SENDABLE.has(r.status)) continue;
    if (r.status === 'READY') add += r.parts;
    else if (r.status === 'PENDING_DELETE') remove += 1;
    else update += Math.max(1, r.parts);
  }
  return { add, update, remove, total: add + update + remove };
}

/** Valitud read, mis on praegu nähtavad (filter) ja saadetavad: ainult need lähevad saatmisele ja loendurisse. */
export const selectedVisible = (rows: PriaOverviewRow[], f: RowFilter, selected: Set<string>) =>
  filterRows(rows, f).filter((r) => selected.has(r.key) && SENDABLE.has(r.status));

/** Filtri muutudes jäta valikusse ainult nähtavad read (peidetud valik ei jää märkamatult alles). */
export const pruneSelection = (rows: PriaOverviewRow[], f: RowFilter, selected: Set<string>) =>
  new Set(selectedVisible(rows, f, selected).map((r) => r.key));
