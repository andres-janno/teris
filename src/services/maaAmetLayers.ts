// src/services/maaAmetLayers.ts
import type { BaseMapConfig, BaseMapLayerId, LayerVisibility } from '../types/map';

export const BASE_MAPS: Record<BaseMapLayerId, BaseMapConfig> = {
  'maaamet-pohikaart': {
    id: 'maaamet-pohikaart',
    name: 'Põhikaart',
    category: 'maaamet',
    url: 'https://tiles.maaamet.ee/tm/tms/1.0.0/kaart@GMC/{z}/{x}/{y}.png',
    tms: true,
    attribution: '&copy; <a href="https://www.maaamet.ee" target="_blank" rel="noreferrer">Maa-amet</a>',
    minZoom: 6,
    maxZoom: 19
  },
  'maaamet-foto': {
    id: 'maaamet-foto',
    name: 'Ortofoto',
    category: 'maaamet',
    url: 'https://tiles.maaamet.ee/tm/tms/1.0.0/foto@GMC/{z}/{x}/{y}.jpg',
    tms: true,
    attribution: '&copy; <a href="https://www.maaamet.ee" target="_blank" rel="noreferrer">Maa-amet</a>',
    minZoom: 6,
    maxZoom: 19
  }
};

export const MAAAMET_CADASTRE_WMS = {
  url: 'https://gsavalik.envir.ee/geoserver/kataster/wms',
  layers: 'kataster:ky_kehtiv,kataster:ky_aadress',
  format: 'image/png',
  transparent: true,
  version: '1.1.1',
  maxZoom: 20,
  minZoom: 10,
  attribution: '&copy; <a href="https://geoportaal.maaruum.ee" target="_blank" rel="noreferrer">Maa- ja Ruumiamet (Kataster)</a>'
};

/** Põllupiirangute ja maaparanduse WMS (sama server mis kataster ja serveri arvutus, src/server/restrictions/sources.ts). */
export const RESTRICTION_WMS = {
  url: 'https://gsavalik.envir.ee/geoserver/ows',
  format: 'image/png',
  transparent: true,
  version: '1.1.1',
  minZoom: 12,
  maxZoom: 20,
  /** Poolläbipaistvus rühma kohta: maaparanduse WMS on tumepruun ega tohi alumist kaarti katta */
  opacity: { restrictions: 0.6, drainage: 0.45 } as Record<'restrictions' | 'drainage', number>,
  attribution: '&copy; <a href="https://geoportaal.maaruum.ee" target="_blank" rel="noreferrer">Maa- ja Ruumiamet</a>, Keskkonnaagentuur'
};

const RESTRICTION_LAYERS: Record<'restrictions' | 'drainage', [keyof LayerVisibility, string[]][]> = {
  restrictions: [
    ['restrictionsWater', ['kitsendused:metsakas_kpois_RANNA_VOI_KALDA_VEEKAITSEVOOND', 'kitsendused:metsakas_kpois_VAETISTE_JA_TAIMEKAITSEV_KEELD']],
    ['restrictionsGroundwater', ['maaamet:pv_kaitsmata']],
    ['restrictionsKarst', ['maaamet:geol_hydrogeoloogia_allikadkarstivormid_karstivali']]
  ],
  drainage: [
    ['drainageAreas', ['pta:msr_vork']],
    ['drainageDitches', ['pta:msr_eesvool']]
  ]
};

/** Rühma WMS `layers` parameeter; tühi string = kiht kaardilt maha. */
export function wmsLayersFor(v: LayerVisibility, group: 'restrictions' | 'drainage'): string {
  if (!v[group]) return '';
  return RESTRICTION_LAYERS[group].filter(([k]) => v[k]).flatMap(([, l]) => l).join(',');
}
