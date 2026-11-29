// src/lib/attachmentEvents.ts — väikesed brauserisündmused, et sügavalt dialoogides olev manuste kood saaks rakendusega rääkida.
import type { AttachmentOwnerType } from '../services/attachmentTypes';
export const ATTACHMENTS_CHANGED_EVENT = 'teris:attachments-changed';
export const SHOW_ON_MAP_EVENT = 'teris:show-photo-on-map';
export interface ShowOnMapDetail { lat: number; lng: number; takenAt?: string | null; ownerType?: AttachmentOwnerType } // takenAt: hooaeg; ownerType: Pildipanga rühm // takenAt: pildi aasta järgi vahetatakse hooaeg

/** Manus lisati või kustutati (kaardikiht laeb pildid uuesti). */
export const notifyAttachmentsChanged = (): void => { window.dispatchEvent(new Event(ATTACHMENTS_CHANGED_EVENT)); };
/** Palub rakendusel avada kaart selles punktis. */
export const requestShowOnMap = (d: ShowOnMapDetail): void => { window.dispatchEvent(new CustomEvent<ShowOnMapDetail>(SHOW_ON_MAP_EVENT, { detail: d })); };
