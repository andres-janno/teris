// src/services/popupPan.ts — kui palju peab avatud hüpik nihkuma, et jääda kaardi sisse ja ujuvpaneelide alt välja.
export interface Box { left: number; top: number; right: number; bottom: number }

/**
 * Hüpiku vajalik nihe pikslites (x paremale, y alla; 0 = mahub juba).
 * Eelistus: paneelide kõrvale; kui sinna ei mahu (telefon), siis paneeli alla; kui ka sinna ei mahu, lihtsalt kaardi piiresse.
 */
export function popupShift(popup: Box, map: Box, panels: Box[], margin = 12): { x: number; y: number } {
  const width = popup.right - popup.left;
  const height = popup.bottom - popup.top;
  const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(v, hi)); // ruumipuudusel võidab ülemine/vasak serv
  const top = clamp(popup.top, map.top + margin, map.bottom - margin - height);

  // Loevad ainult paneelid, mis on hüpikuga samal kõrgusel
  const beside = panels.filter((p) => p.right > p.left && p.bottom > p.top && p.top < top + height + margin && p.bottom > top - margin);
  const middle = (map.left + map.right) / 2;
  let lo = map.left + margin;
  let hi = map.right - margin;
  for (const p of beside) {
    if ((p.left + p.right) / 2 < middle) lo = Math.max(lo, p.right + margin);
    else hi = Math.min(hi, p.left - margin);
  }
  if (hi - lo >= width) return { x: clamp(popup.left, lo, hi - width) - popup.left, y: top - popup.top };

  const left = clamp(popup.left, map.left + margin, map.right - margin - width);
  const covering = beside.filter((p) => p.left < left + width + margin && p.right > left - margin);
  const below = Math.max(top, ...covering.map((p) => p.bottom + margin));
  return { x: left - popup.left, y: (below + height + margin <= map.bottom ? below : top) - popup.top };
}
