// src/lib/liftColor.ts — kasutaja valitud värv loetavaks tumedal taustal.
import { contrastRatio, over, parseColor, type Rgba } from '../tooling/contrast';

const DARK_SURFACE = parseColor('#0f172a'); // themes.css tume --bg-surface
const MIN_CONTRAST = 4.5;
const toHex = (c: Rgba) => `#${[c.r, c.g, c.b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;

/** Segab värvi valgega nii palju, et see tumedal kaardil paistaks; piisava kontrastiga või tundmatu kujuga värv jääb samaks. */
export function liftForDark(color: string): string {
  let base: Rgba;
  try { base = parseColor(color); } catch { return color; }
  for (let white = 0; white < 1; white += 0.05) {
    const mixed = over({ r: 255, g: 255, b: 255, a: white }, base);
    if (contrastRatio(mixed, DARK_SURFACE) >= MIN_CONTRAST) return white === 0 ? color : toHex(mixed);
  }
  return '#ffffff';
}
