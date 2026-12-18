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

/**
 * Maaparanduse teostusjoonised (torustik) pildina: läbipaistva taustaga mustad jooned, sinine värv tuleb CSS-ist (map.css).
 * X-GIS maaparanduse rakenduse WMS. Teenuse lühiaadress (service/<id>) vahetub X-GIS-i uuendustega, seepärast loeb
 * resolveDrainagePlansUrl kehtiva aadressi X-GIS-i seadistusest (kiht msr_teostusjoonis); siinne url on varuvariant.
 * X-GIS-i menüü kasutab ainult raamide kihte (…_info), sama teenus annab ka joonised.
 */
export const DRAINAGE_PLANS_WMS = {
  url: 'https://xgis.maaamet.ee/xgis2/service/1kb0p0d',
  format: 'image/png',
  transparent: true,
  version: '1.1.1',
  minZoom: 15, // kaugemalt sulavad jooned kokku
  maxZoom: 20,
  className: 'drainage-plans-layer',
  attribution: '&copy; <a href="https://geoportaal.maaruum.ee" target="_blank" rel="noreferrer">Maa- ja Ruumiamet</a>'
};

const XGIS_ORIGIN = 'https://xgis.maaamet.ee';
const XGIS_DRAINAGE_CONFIG_URL = `${XGIS_ORIGIN}/xgis2/config/app/maaparandus`;

/** Leiab X-GIS-i rakenduse seadistusest teostusjooniste WMS-i aadressi; null, kui seadistus on teistsugune. */
export function drainagePlansUrlFromConfig(config: unknown): string | null {
  const href = (config as { _fatLayer?: Record<string, { map?: { WMS?: { href?: unknown } } }> } | null)
    ?._fatLayer?.msr_teostusjoonis?.map?.WMS?.href;
  if (typeof href !== 'string' || !/^\/xgis2\/service\/[a-z0-9]+/i.test(href)) return null;
  return XGIS_ORIGIN + href.replace(/\?.*$/, '');
}

let drainagePlansUrlPromise: Promise<string> | null = null;

/** Kehtiv teostusjooniste WMS-i aadress (üks päring lehe kohta); vea korral varuaadress. */
export function resolveDrainagePlansUrl(): Promise<string> {
  drainagePlansUrlPromise ??= fetch(XGIS_DRAINAGE_CONFIG_URL)
    .then((r) => (r.ok ? r.json() : null))
    .then((c) => drainagePlansUrlFromConfig(c) ?? DRAINAGE_PLANS_WMS.url)
    .catch(() => DRAINAGE_PLANS_WMS.url);
  return drainagePlansUrlPromise;
}

/** Teostusjooniste WMS `layers` parameeter; tühi string = kiht kaardilt maha. */
export function drainagePlanLayersFor(v: LayerVisibility): string {
  if (!v.drainage) return '';
  return [
    v.drainagePlans2004 && 'maaparandusysteemi_teostusjoonis',
    v.drainagePlans2025 && 'maaparandusysteemi_teostusjoonis_25'
  ].filter(Boolean).join(',');
}
