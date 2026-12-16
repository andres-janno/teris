export type BaseMapLayerId = 'maaamet-pohikaart' | 'maaamet-foto';

export interface BaseMapConfig {
  id: BaseMapLayerId;
  name: string;
  category: 'maaamet' | 'osm';
  url: string;
  attribution: string;
  maxZoom: number;
  minZoom: number;
  tms?: boolean;
  isWms?: boolean;
  layers?: string;
  subdomains?: string[];
  wmsParams?: Record<string, string | number | boolean>;
}

export interface LayerVisibility {
  baseMap: BaseMapLayerId;
  cadastre: boolean;        // Maa-ameti katastripiirid
  fields: boolean;          // PRIA põllud
  vehicles: boolean;        // Masinapark / tehnika
  cultivation: boolean;     // Põllutööd: masinate rajad ja haritud ala (telemeetria)
  poi: boolean;             // Muud asukohad (kuivati, vesi jne)
  fieldLabels: boolean;     // Põllunumbrid põllu keskel (Põllud → Põllunumbrid)
  blockLabels: boolean;     // Massiivi numbrid massiivi keskel (Põllud → Massiivi numbrid)
  swathTrails: boolean;     // Töötrajektoori joonekesed
  soilSamples: boolean;     // Mullaproovide punktid
  photos: boolean;          // Asukohaga pildid (manused) — Pildipank
  photosMonitoring: boolean; // Pildipank → Seire pildid (kanded, mullaproovid)
  photosFleet: boolean;     // Pildipank → Tehnika pildid (masinad, haakeriistad)
  weatherRadar: boolean;    // Sajuradar (Keskkonnaagentuur, KAIA)
  satellite: boolean;       // Satelliidipilt (Maa- ja Ruumiamet, Satiladu: Sentinel-2)
  restrictions: boolean;            // Piirangud (riigi kihid)
  restrictionsWater: boolean;       // Piirangud → Veekaitsevööndid ja keelualad
  restrictionsGroundwater: boolean; // Piirangud → Kaitsmata põhjavesi
  restrictionsKarst: boolean;       // Piirangud → Karstiväljad
  drainage: boolean;                // Maaparandus
  drainageAreas: boolean;           // Maaparandus → Drenaažiga alad
  drainageDitches: boolean;         // Maaparandus → Kraavid ja eesvoolud
  drainagePlans2004: boolean;       // Maaparandus → Torustik (2004. a digiteeritud teostusjoonised)
  drainagePlans2025: boolean;       // Maaparandus → Torustik (alates 2025. a digiteeritud teostusjoonised)
}

export type VehicleDisplayFilter = 'active' | 'all';

