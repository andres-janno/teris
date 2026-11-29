// src/services/photoTargets.ts — kaardipildi „Näita kaardil“ ja „Ava kirje“ puhas loogika (testitav ilma brauserita).
import type { AttachmentOwnerType, MapPhotoDto } from './attachmentTypes';

/** Pildipanga rühm: masina ja haakeriista pildid on „Tehnika“, ülejäänud (kanne, mullaproov jm) „Seire“. */
export type PhotoGroup = 'monitoring' | 'fleet';
export const photoGroupOf = (t: AttachmentOwnerType): PhotoGroup => (t === 'vehicle' || t === 'implement' ? 'fleet' : 'monitoring');

/** Kaardile jäävad ainult valitud rühmade pildid. */
export function filterMapPhotos<T extends { ownerType: AttachmentOwnerType }>(photos: T[], groups: { monitoring: boolean; fleet: boolean }): T[] {
  return photos.filter((p) => groups[photoGroupOf(p.ownerType)]);
}

/** Pildi võtmise aasta Tallinna ajas; puuduv või vigane aeg → null (siis jääb valitud hooaeg). */
export function yearInTallinn(iso: string | null | undefined): number | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const y = Number(new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Tallinn', year: 'numeric' }).format(d));
  return Number.isFinite(y) ? y : null;
}

export type PhotoOwnerTarget =
  | { kind: 'soilSample'; fieldId: number; sampleId: number }
  | { kind: 'workEntry'; workId: string; year: number }
  | { kind: 'fleet' }
  | { kind: 'missing' };

/** Lahendab, kuhu „Ava kirje“ viib. Kande puhul ei lange kunagi Tehnika vaatele; leidmata → `missing`. */
export function resolvePhotoOwner(
  p: Pick<MapPhotoDto, 'ownerType' | 'ownerId' | 'workId' | 'year'>,
  findSoilSample: (id: number) => { fieldId: number } | null
): PhotoOwnerTarget {
  if (p.ownerType === 'soilSample') {
    const sampleId = Number(p.ownerId);
    const found = findSoilSample(sampleId);
    return found ? { kind: 'soilSample', fieldId: found.fieldId, sampleId } : { kind: 'missing' };
  }
  if (p.ownerType === 'workEntry') {
    return p.workId && p.year ? { kind: 'workEntry', workId: p.workId, year: p.year } : { kind: 'missing' };
  }
  return { kind: 'fleet' };
}
