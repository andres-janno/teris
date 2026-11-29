// src/components/attachments/mapPhotoPopup.ts — kaardi pildi hüpiku sisu (DOM, tekst `textContent`-iga: omaniku silt on kasutaja andmetest).
import { attachmentUrl, type MapPhotoDto } from '../../services/attachmentTypes';
import { formatDateTimeTallinn } from '../../services/dateFormat';

export function buildPhotoPopup(photos: MapPhotoDto[], onOpen: (p: MapPhotoDto) => void): HTMLElement {
  const root = document.createElement('div');
  root.className = 'flex max-h-72 min-w-44 flex-col gap-3 overflow-y-auto';
  for (const p of photos) {
    const row = document.createElement('div');
    row.className = 'flex flex-col gap-1';
    const img = document.createElement('img');
    img.src = attachmentUrl(p.id, p.hasThumbnail ? 'thumb' : 'file');
    img.alt = p.ownerLabel;
    img.loading = 'lazy';
    img.title = 'Ava pilt';
    img.className = 'max-h-40 w-full cursor-pointer rounded-md object-cover';
    img.addEventListener('click', () => onOpen(p));
    const label = document.createElement('div');
    label.className = 'text-xs font-semibold';
    label.textContent = p.ownerLabel;
    const when = document.createElement('div');
    when.className = 'text-2xs opacity-70';
    when.textContent = formatDateTimeTallinn(p.at);
    row.append(img, label, when);
    root.append(row);
  }
  return root;
}
