import { describe, it, expect } from 'vitest';
import { drainagePlanLayersFor, drainagePlansUrlFromConfig, wmsLayersFor } from './maaAmetLayers';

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

describe('drainagePlanLayersFor', () => {
  it('valitud jooniste kihid', () => {
    expect(drainagePlanLayersFor(base)).toBe('');
    expect(drainagePlanLayersFor({ ...base, drainagePlans2004: true })).toBe('maaparandusysteemi_teostusjoonis');
    expect(drainagePlanLayersFor({ ...base, drainagePlans2004: true, drainagePlans2025: true })).toBe('maaparandusysteemi_teostusjoonis,maaparandusysteemi_teostusjoonis_25');
  });
  it('Maaparandus väljas → tühi', () => {
    expect(drainagePlanLayersFor({ ...base, drainage: false, drainagePlans2004: true })).toBe('');
  });
});

describe('drainagePlansUrlFromConfig', () => {
  it('võtab X-GIS-i seadistusest teostusjooniste teenuse aadressi', () => {
    const config = { _fatLayer: { msr_teostusjoonis: { map: { WMS: { href: '/xgis2/service/1kb0p0d?', layers: ['x'] } } } } };
    expect(drainagePlansUrlFromConfig(config)).toBe('https://xgis.maaamet.ee/xgis2/service/1kb0p0d');
  });
  it('tundmatu kuju korral null', () => {
    expect(drainagePlansUrlFromConfig(null)).toBeNull();
    expect(drainagePlansUrlFromConfig({ _fatLayer: { msr_teostusjoonis: { map: { WMS: { href: 'https://evil.example/x' } } } } })).toBeNull();
  });
});
