import { describe, it, expect } from 'vitest';
import { wmsLayersFor } from './maaAmetLayers';

const base = { restrictions: true, restrictionsWater: true, restrictionsGroundwater: false, restrictionsKarst: true, drainage: true, drainageAreas: false, drainageDitches: true } as any;

describe('wmsLayersFor', () => {
  it('ühendab sisse lülitatud alamkihid', () => {
    expect(wmsLayersFor(base, 'restrictions')).toBe('kitsendused:metsakas_kpois_RANNA_VOI_KALDA_VEEKAITSEVOOND,kitsendused:metsakas_kpois_VAETISTE_JA_TAIMEKAITSEV_KEELD,maaamet:geol_hydrogeoloogia_allikadkarstivormid_karstivali');
    expect(wmsLayersFor(base, 'drainage')).toBe('pta:msr_eesvool');
  });
  it('rühm väljas → tühi', () => {
    expect(wmsLayersFor({ ...base, drainage: false }, 'drainage')).toBe('');
  });
});
