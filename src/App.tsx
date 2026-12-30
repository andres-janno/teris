import { DEFAULT_CROP_COLOR } from './lib/dataColors';
import React, { useState, useEffect, useRef, useMemo, useCallback, lazy, Suspense, startTransition } from 'react';
import confetti from 'canvas-confetti';
import { Header, MAIN_VIEWS, type MainView } from './components/Header';
import { MapView } from './components/MapView';
import { LayerControl } from './components/LayerControl';
import { CultivationControl } from './components/CultivationControl';
import { VehicleTracker } from './components/VehicleTracker';
import { MapYearSelector } from './components/MapYearSelector';
import { PersonalCodeDialog } from './components/pria/PersonalCodeDialog';
import { WorksTabs, type WorksTab } from './components/WorksTabs';
import { ChangePasswordModal } from './components/ChangePasswordModal';
import { AiConnectionModal } from './components/AiConnectionModal';
import { WeatherCredentialModal } from './components/WeatherCredentialModal';

import type { AuthUser } from './types/auth';
import type { LayerVisibility, BaseMapLayerId } from './types/map';
import type { SatelliteProductId } from './services/satelliteLayer';
import { BASE_MAPS } from './services/maaAmetLayers';
import { applyModuleLimits, readStorage, restoreLayerVisibility, restoreSoilMetric, writeStorage, SOIL_METRIC_KEY, VISIBILITY_KEY } from './lib/mapPrefs';
import type { FieldCollection, FieldFeature } from './types/field';
import type { MasterField, FieldYearlyRecord } from './types/fieldRegister';
import { generateFieldCollectionForYear } from './types/fieldRegister';
import type { Vehicle, Implement, TelemetryDevice, EnrichedVehicle } from './types/fleet';
import type { CultivationPass, TelemetryPoint } from './types/telemetry';
import type { PointOfInterest, PoiCategory } from './types/poi';
import type { FarmingSeason } from './types/season';
import type { RelatedParty } from './types/party';
import type { FieldWork, WorkEntry, WorkType, Article } from './types/fieldWork';
import type { Crop } from './types/crop';
import { SOIL_METRIC_CONFIG, type SoilSample, type SoilSampleMetricKey } from './types/soilSample';

import { enrichVehicles } from './services/fleet';
import { hasModule } from './services/license';
import { useGuideRoute, openGuide, closeGuide } from './help/guideRoute';
import { parseGuideRef } from './help/guideLink';
import { useSummaryRoute, openSummary, closeSummary, isSummaryHash } from './help/summaryRoute';
import { linkTarget } from './components/morning/morningFormat';
import type { SummaryLink } from './types/morning';
import { TelemetrySimulator, buildCompletedPass } from './services/telemetrySimulator';
import { getBoundingBox } from './services/geometryEngine';
import { cleanTrack } from './services/trackCleaning';
import { errorTextOf } from './services/apiErrorDetails';
import { fetchOrOffline } from './services/networkError';
import { clearLoadFailure, isLoadFailure, noteLoadFailure, startLoad, trackLoad } from './services/backgroundLoad';
import { withSavedRecord } from './services/newRecordId';
import { api, ApiError, setLicenseErrorHandler, isLicenseError } from './services/api';
import type { MapPhotoDto } from './services/attachmentTypes';
import { filterMapPhotos, photoGroupOf, resolvePhotoOwner, yearInTallinn } from './services/photoTargets';
import { MapPhotoViewer } from './components/attachments/MapPhotoViewer';
import { ATTACHMENTS_CHANGED_EVENT, SHOW_ON_MAP_EVENT, type ShowOnMapDetail } from './lib/attachmentEvents';
import { matchImportedFields } from './services/fieldIdentity';
import { toSoilGeometry, geometryLatLngs } from './services/soilSampleFields';
import { geometryLeavesField, fieldBounds } from './services/soilSampleGeometry';
import type { Polygon, MultiPolygon } from 'geojson';
import { LoadErrorNotice } from './components/LoadErrorNotice';
import { LicenseBanner, SupportBanner } from './components/LicenseBanner';
import { parseEtDate } from './services/dateFormat';
import { DeferredMount } from './components/DeferredMount';
import { alertDialog } from './components/ConfirmDialog';
import { Alert, cn } from './components/ui';
import { belowHeaderHeightClass } from './components/ui/variants';
import { seasonSelectorYears, activeSeasonYear } from './types/season';

function parseLocalDateTime(dateStr: string, timeStr: string): Date | null {
  if (!dateStr) return null;
  let isoDate = dateStr.trim();
  if (/^\d{1,2}\.\d{1,2}\.\d{4}$/.test(isoDate)) {
    const parsed = parseEtDate(isoDate);
    if (parsed) isoDate = parsed;
  }
  const parts = isoDate.split('-');
  if (parts.length !== 3) return null;
  const y = Number(parts[0]);
  const m = Number(parts[1]);
  const d = Number(parts[2]);
  const [hhStr, mmStr] = (timeStr || '00:00').split(':');
  const hh = Number(hhStr) || 0;
  const mm = Number(mmStr) || 0;
  if (isNaN(y) || isNaN(m) || isNaN(d)) return null;
  const date = new Date(y, m - 1, d, hh, mm, 0);
  return isNaN(date.getTime()) ? null : date;
}

// Kaardi ülemised paneelide veerud (vasakul aasta ja kultuurid, paremal kihid ja satelliit). Veerg ise on klõpsudele läbipaistev,
// paneelid on klõpsatavad. Polster (varju ja Leafleti nuppude ruum) on map.css-is, sest 44/56/40px ei ole vahede skaalas.
const MAP_STACK_CLASS = 'pointer-events-none absolute z-900 flex flex-col gap-2.5 overflow-y-auto [&>*]:pointer-events-auto';

// Modaalid ja tööde vaade laaditakse eraldi tükkidena alles vajadusel (nt xlsx/shpjs/jszip ei ole esilehe kimbus).
const FieldMapCard = lazy(() => import('./components/FieldMapCard').then((m) => ({ default: m.FieldMapCard })));
const FieldContextMenu = lazy(() => import('./components/FieldContextMenu').then((m) => ({ default: m.FieldContextMenu })));
const FieldWorkEntryDialog = lazy(() => import('./components/FieldWorkEntryDialog').then((m) => ({ default: m.FieldWorkEntryDialog })));
const FieldEditDialog = lazy(() => import('./components/FieldEditDialog').then((m) => ({ default: m.FieldEditDialog })));
const FieldsTableView = lazy(() => import('./components/FieldsTableView').then((m) => ({ default: m.FieldsTableView })));
const FieldUploadModal = lazy(() => import('./components/FieldUploadModal').then((m) => ({ default: m.FieldUploadModal })));
const SoilSampleUploadModal = lazy(() => import('./components/SoilSampleUploadModal').then((m) => ({ default: m.SoilSampleUploadModal })));
const FieldBookUploadModal = lazy(() => import('./components/FieldBookUploadModal').then((m) => ({ default: m.FieldBookUploadModal })));
const FieldManagerModal = lazy(() => import('./components/FieldManagerModal').then((m) => ({ default: m.FieldManagerModal })));
const PoiManagerModal = lazy(() => import('./components/PoiManagerModal').then((m) => ({ default: m.PoiManagerModal })));
const SeasonManagerModal = lazy(() => import('./components/SeasonManagerModal').then((m) => ({ default: m.SeasonManagerModal })));
const RelatedPartiesModal = lazy(() => import('./components/RelatedPartiesModal').then((m) => ({ default: m.RelatedPartiesModal })));
const WorkRegisterModal = lazy(() => import('./components/WorkRegisterModal').then((m) => ({ default: m.WorkRegisterModal })));
const WeatherView = lazy(() => import('./components/WeatherView').then((m) => ({ default: m.WeatherView })));
const ArticlesView = lazy(() => import('./components/ArticlesView').then((m) => ({ default: m.ArticlesView })));
const MorningSummaryView = lazy(() => import('./components/MorningSummaryView').then((m) => ({ default: m.MorningSummaryView })));
const GuideView = lazy(() => import('./components/GuideView').then((m) => ({ default: m.GuideView })));
const FieldWorkDialog = lazy(() => import('./components/FieldWorkDialog').then((m) => ({ default: m.FieldWorkDialog })));
const FieldWorksBoard = lazy(() => import('./components/FieldWorksBoard').then((m) => ({ default: m.FieldWorksBoard })));
const CropRegisterModal = lazy(() => import('./components/CropRegisterModal').then((m) => ({ default: m.CropRegisterModal })));
const UsersAdminModal = lazy(() => import('./components/UsersAdminModal').then((m) => ({ default: m.UsersAdminModal })));
const ReleaseNotesModal = lazy(() => import('./components/ReleaseNotesModal').then((m) => ({ default: m.ReleaseNotesModal })));

// Kiirusvahemik, mille põhjal loeme haakeriista "tööasendis" olevaks
// (telemetry_tsdb-s puudub otsene hüdraulika/rippriist signaal).
const WORKING_SPEED_MIN_KMH = 0.5;
const WORKING_SPEED_MAX_KMH = 15;

type HistoryPoint = Awaited<ReturnType<typeof api.getTelemetryHistory>>['points'][number];

// GPS-ajalugu harimise läbisõiduks: tööolek kiiruse järgi, seismise müra ja lühikesed töölõigud välja
function historyToPass(history: HistoryPoint[], vehicleId: string, vehicleName: string, workingWidthM: number): CultivationPass {
  const points: TelemetryPoint[] = cleanTrack(history.map((p) => ({
    timestamp: p.timestamp,
    lat: p.lat,
    lng: p.lng,
    altitude: p.altitude,
    speedKmH: p.speedKmH,
    heading: p.heading,
    isWorking: p.speedKmH >= WORKING_SPEED_MIN_KMH && p.speedKmH <= WORKING_SPEED_MAX_KMH,
    workingWidthM
  })));
  return {
    id: `pass-${vehicleId}`,
    vehicleId,
    vehicleName,
    operationType: 'Harimine',
    startTime: points[0].timestamp,
    endTime: points[points.length - 1].timestamp,
    workingWidthM,
    points,
    workedAreaHa: 0,
    distanceKm: 0,
    avgSpeedKmH: points.reduce((sum, p) => sum + p.speedKmH, 0) / points.length
  };
}

// Tühi harimise taasesitus, kui jälgitava seadme GPS-ajalugu puudub.
const EMPTY_CULTIVATION_PASS: CultivationPass = {
  id: '',
  vehicleId: '',
  vehicleName: '',
  operationType: '',
  startTime: '',
  workingWidthM: 12,
  points: [],
  workedAreaHa: 0,
  distanceKm: 0,
  avgSpeedKmH: 0
};

// Varasemad versioonid hoidsid andmebaasi andmeid (sh seotud isikute
// isikuandmeid) brauseri localStorage'is — need kustutatakse.
const LEGACY_DATA_CACHE_KEYS = [
  'agrimap_seasons',
  'agrimap_master_fields',
  'agrimap_vehicles',
  'agrimap_implements',
  'agrimap_devices',
  'agrimap_parties',
  'agrimap_crops_register',
  'agrimap_pois'
];

interface AppProps {
  user: AuthUser;
  onUserChange: (user: AuthUser) => void;
  onLogout: () => void;
}

export const App: React.FC<AppProps> = ({ user, onUserChange, onLogout }) => {
  // Database connection status
  const [dbConnected, setDbConnected] = useState<boolean>(false);
  // Käivituse andmed (sh masinapargi register) on laetud — alles siis tohib asukohti taustal laadida,
  // et hiljem saabuv register ei kirjutaks värskeid asukohti üle
  const [startupLoaded, setStartupLoaded] = useState(false);
  const [dbError, setDbError] = useState<boolean>(false);

  useEffect(() => {
    try {
      LEGACY_DATA_CACHE_KEYS.forEach((key) => localStorage.removeItem(key));
    } catch {
      // localStorage pole saadaval (nt privaatrežiim) — pole midagi kustutada
    }
  }, []);

  // Kihtide nähtavus. Vaikimisi on sees ainult Põllud (kaart mahutatakse neile); brauseri mälust taastatakse
  // kõik kihtide lülitid ja aluskaardi valik (restoreLayerVisibility). Satelliidi kuupäeva ei salvestata.
  const DEFAULT_VISIBILITY: LayerVisibility = {
    baseMap: 'maaamet-pohikaart',
    cadastre: false,
    fields: true,
    vehicles: false,
    cultivation: false,
    poi: false,
    fieldLabels: false,
    blockLabels: false,
    swathTrails: true,
    soilSamples: false,
    photos: false,
    photosMonitoring: true,
    photosFleet: false,
    weatherRadar: false,
    satellite: false,
    restrictions: false,
    restrictionsWater: true,
    restrictionsGroundwater: true,
    restrictionsKarst: true,
    drainage: false,
    drainageAreas: true,
    drainageDitches: true,
    drainagePlans2004: false,
    drainagePlans2025: false
  };
  const [rawVisibility, setVisibility] = useState<LayerVisibility>(() =>
    restoreLayerVisibility(readStorage(VISIBILITY_KEY), DEFAULT_VISIBILITY, Object.keys(BASE_MAPS))
  );

  // Asukoha valimisel kaardilt on näha ainult kiht „Muud asukohad“; eelmine kihtide valik
  // hoitakse siin ja taastatakse, kui valik on tehtud või katkestatud.
  const visibilityBeforePickRef = useRef<LayerVisibility | null>(null);

  useEffect(() => {
    if (visibilityBeforePickRef.current) return; // ajutist valikut ei salvestata
    writeStorage(VISIBILITY_KEY, JSON.stringify(rawVisibility));
  }, [rawVisibility]);

  // Litsentsita moodulite kihid on kaardil ja mujal alati väljas (kasutaja valik jääb salvestatud kujul alles)
  const modules = useMemo(() => ({
    telemetry: hasModule(user, 'TELEMETRY'),
    satellite: hasModule(user, 'SATELLITE'),
    weather: hasModule(user, 'WEATHER')
  }), [user]);
  const visibility = useMemo<LayerVisibility>(() => applyModuleLimits(rawVisibility, modules), [rawVisibility, modules]);

  // Masinapargi kuvamise filter: 'active' (ainult töötavad < 5 min) või 'all' (kõik masinad)

  // Active Farming Season / Year
  const [selectedYear, setSelectedYear] = useState<number>(2026);

  // 0. Hooaegade register (elutsükkel: ettevalmistus, külv, koristus, suletud/lukus)
  const [seasons, setSeasons] = useState<FarmingSeason[]>([]);


  // 1. Põldude ja külvikorra master-register (andmebaasist)
  const [masterFields, setMasterFields] = useState<MasterField[]>([]);
  const refreshMasterFields = useCallback(() => trackLoad('fields', 'põllud', api.getMasterFields, setMasterFields), []);

  // Hooaja valik: vaikimisi hooaeg −4 … +3, ainult hooaegade tabelis olevad aastad
  const availableYears = React.useMemo(() => seasonSelectorYears(seasons), [seasons]);

  // Serveri litsentsikeeld: üks teade korraga, mitte iga päringu kohta
  const licenseAlertOpenRef = useRef(false);
  useEffect(() => {
    setLicenseErrorHandler((message) => {
      if (licenseAlertOpenRef.current) return;
      licenseAlertOpenRef.current = true;
      alertDialog(message).finally(() => { licenseAlertOpenRef.current = false; });
    });
    return () => setLicenseErrorHandler(null);
  }, []);

  // Operaatori (harija) filter — kui valitud, näidatakse kaardil,
  // päisestatistikas, põldude ja kultuuride registris ainult nende
  // operaatoritega põlde. Tühi = kõik. Viimane valik jäetakse meelde kasutaja kaupa (selles brauseris).
  const operatorFilterKey = `agrimap_operator_filter_${user.id}`;
  const [operatorFilter, setOperatorFilter] = useState<string[]>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(operatorFilterKey) || '[]');
      return Array.isArray(saved) ? saved.filter((id): id is string => typeof id === 'string') : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(operatorFilterKey, JSON.stringify(operatorFilter));
    } catch {
      // brauseri salvestus pole saadaval — valik kehtib ainult selle seansi ajal
    }
  }, [operatorFilterKey, operatorFilter]);

  const operatorMasterFields = React.useMemo(
    () =>
      operatorFilter.length
        ? masterFields.filter((f) => {
            // Operaator valitud aasta hooajalt (maad võib eri aastatel harida eri ettevõte)
            const op = f.history.find((h) => h.year === selectedYear)?.operatorId ?? f.operatorId;
            return !!op && operatorFilter.includes(op);
          })
        : masterFields,
    [masterFields, operatorFilter, selectedYear]
  );

  // Derive FieldCollection for the active year (with that year's specific area and crop)
  const fields: FieldCollection = React.useMemo(
    () => generateFieldCollectionForYear(operatorMasterFields, selectedYear),
    [operatorMasterFields, selectedYear]
  );

  const [selectedFieldId, setSelectedFieldId] = useState<string | null>(null);
  const [selectedCropFilter, setSelectedCropFilter] = useState<string | null>(null);

  // Derive active selectedField dynamically for the active year
  const selectedField = React.useMemo(() => {
    if (!selectedFieldId) return null;
    return fields.features.find((f) => String(f.properties.id) === selectedFieldId || String(f.id) === selectedFieldId) || null;
  }, [fields, selectedFieldId]);

  
  // 1. Sõidukite register
  const [rawVehicles, setRawVehicles] = useState<Vehicle[]>([]);

  // 2. Haakeriistade register
  const [implementsList, setImplementsList] = useState<Implement[]>([]);

  // 3. Telemeetriaseadmete register
  const [devices, setDevices] = useState<TelemetryDevice[]>([]);

  // Simulaatoris aktiivne sõiduki ID (kui on sisse lülitatud)
  const [simulatedVehicleId, setSimulatedVehicleId] = useState<string | null>(null);

  // Põllutööde kiht: kõigi GPS-ajalooga masinate valmis rajad ja kasutaja peidetud rajad
  const [vehicleTracks, setVehicleTracks] = useState<CultivationPass[]>([]);
  const [isLoadingVehicleTracks, setIsLoadingVehicleTracks] = useState(false);
  const [hiddenTrackVehicleIds, setHiddenTrackVehicleIds] = useState<Set<string>>(() => new Set());

  // Simulaatori dünaamiline hetkeolek (asukoht, kiirus, olek)
  const [simulatedVehicleState, setSimulatedVehicleState] = useState<{
    vehicleId: string;
    position: [number, number];
    heading: number;
    speedKmH: number;
    isWorking: boolean;
  } | null>(null);

  // Liitandmetega sõidukid kaardile ja vaadetesse
  const vehicles: EnrichedVehicle[] = useMemo(() => {
    return enrichVehicles(rawVehicles, implementsList, devices).map((v) => {
      if (simulatedVehicleState && simulatedVehicleState.vehicleId === v.id) {
        return {
          ...v,
          position: simulatedVehicleState.position,
          heading: simulatedVehicleState.heading,
          speedKmH: simulatedVehicleState.speedKmH,
          status: (simulatedVehicleState.isWorking ? 'working' : (simulatedVehicleState.speedKmH > 0 ? 'moving' : 'stopped')) as any,
          telemetry: {
            ...v.telemetry,
            lastUpdate: new Date().toISOString()
          }
        };
      }
      return v;
    });
  }, [rawVehicles, implementsList, devices, simulatedVehicleState]);

  const handleToggleVehicleSimulator = (vehicleId: string) => {
    if (simulatedVehicleId === vehicleId) {
      setSimulatedVehicleId(null);
      return;
    }
    setSimulatedVehicleId(vehicleId);
    setVisibility((v) => ({ ...v, cultivation: true }));
  };

  const handleToggleTrackVisibility = (vehicleId: string) => {
    setHiddenTrackVehicleIds((prev) => {
      const next = new Set(prev);
      if (next.has(vehicleId)) next.delete(vehicleId);
      else next.add(vehicleId);
      return next;
    });
  };

  const [selectedVehicle, setSelectedVehicle] = useState<EnrichedVehicle | null>(null);

  const [cultivationPass, setCultivationPass] = useState<CultivationPass>(EMPTY_CULTIVATION_PASS);
  const [pois, setPois] = useState<PointOfInterest[]>([]);
  const [selectedPoi, setSelectedPoi] = useState<PointOfInterest | null>(null);

  // Mullaproovid (soil samples)
  const [soilSamples, setSoilSamples] = useState<SoilSample[]>([]);
  const [soilMetric, setSoilMetric] = useState<SoilSampleMetricKey>(() =>
    restoreSoilMetric(readStorage(SOIL_METRIC_KEY), Object.keys(SOIL_METRIC_CONFIG), 'ph')
  );
  useEffect(() => { writeStorage(SOIL_METRIC_KEY, soilMetric); }, [soilMetric]);
  // Satelliidipilt (Satiladu): toode ja kuupäev; kuupäeva järgi arvutatakse ka põllu aknas NDVI
  const [satelliteProduct, setSatelliteProduct] = useState<SatelliteProductId>('rgb');
  const [satelliteDate, setSatelliteDate] = useState<string | null>(null);
  const [satellitePanelHost, setSatellitePanelHost] = useState<HTMLDivElement | null>(null);

  // Laadi andmed otse PostgreSQL teris_db andmebaasist
  useEffect(() => {
    let isMounted = true;
    api.getStatus()
      .then(async (status) => {
        if (!isMounted) return;
        if (status.status === 'connected') {
          setDbConnected(true);

          // Esimesel katsel rakendatakse kõik andmed koos (allpool); kordusel rakendab iga laadimine oma andmed ise
          const first = <T,>(key: string, label: string, load: () => Promise<T>, applyOnRetry: (data: T) => void) => {
            let retry = false;
            return trackLoad(key, label, load, (data) => { if (retry) applyOnRetry(data); }).finally(() => { retry = true; });
          };
          const [dbFields, dbSeasons, dbFleet, dbPois, dbParties, dbCrops, dbSoilSamples] = await Promise.all([
            first('fields', 'põllud', api.getMasterFields, setMasterFields),
            first('seasons', 'hooajad', api.getSeasons, (s) => { setSeasons(s); if (s.length) setSelectedYear(activeSeasonYear(s)); }),
            // Käivitusel ainult register (kiire); seadmete asukohad laetakse kaardivaates taustal
            first('fleet', 'tehnika', () => api.getFleet({ telemetry: false }), (f) => { setRawVehicles(f.vehicles); setImplementsList(f.implements); setDevices(f.devices); }),
            first('pois', 'asukohad', api.getPois, setPois),
            first('parties', 'isikud', api.getParties, setParties),
            first('crops', 'kultuurid', api.getCrops, setCrops),
            first('soil-samples', 'mullaproovid', api.getSoilSamples, setSoilSamples)
          ]);

          if (!isMounted) return;
          if (dbFields && dbFields.length > 0) setMasterFields(dbFields);
          if (dbSeasons && dbSeasons.length > 0) {
            setSeasons(dbSeasons);
            setSelectedYear(activeSeasonYear(dbSeasons));
          }
          if (dbFleet) {
            if (dbFleet.vehicles?.length) setRawVehicles(dbFleet.vehicles);
            if (dbFleet.implements?.length) setImplementsList(dbFleet.implements);
            if (dbFleet.devices?.length) setDevices(dbFleet.devices);
          }
          setStartupLoaded(true);
          if (dbPois && dbPois.length > 0) setPois(dbPois);
          if (dbParties && dbParties.length > 0) setParties(dbParties);
          if (dbCrops && dbCrops.length > 0) setCrops(dbCrops);
          if (dbSoilSamples) setSoilSamples(dbSoilSamples);
          // Kaart loodi enne andmete saabumist — mahuta laaditud põllud ekraanile.
          setFitBoundsTrigger((prev) => prev + 1);
        } else {
          setDbError(true);
        }
      })
      .catch((err) => {
        console.warn('teris_db API pole saadaval:', err);
        setDbError(true);
      });

    return () => {
      isMounted = false;
    };
  }, []);

  // Modals state
  const [isUploadOpen, setIsUploadOpen] = useState(false);
  const [isSoilUploadOpen, setIsSoilUploadOpen] = useState(false);
  const [isFieldBookUploadOpen, setIsFieldBookUploadOpen] = useState(false);
  
  // POI adding/picking mode
  const [isAddPoiMode, setIsAddPoiMode] = useState(false);
  const [newPoiCoords, setNewPoiCoords] = useState<[number, number] | null>(null);
  const [poiDraft, setPoiDraft] = useState<{
    id?: string;
    newId?: string; // uue asukoha tunnus, et kaardilt valimine seda ei vahetaks
    name: string;
    category: PoiCategory;
    position: [number, number];
    description?: string;
    capacity?: string;
    contactPerson?: string;
    phone?: string;
    accessNotes?: string;
    radiusM?: number;
  } | null>(null);

  // 6. Seotud isikute register (maaomanikud, rentnikud, masinajuhid, partnerid)
  const [parties, setParties] = useState<RelatedParty[]>([]);

  // Meeldejäetud valikust eemaldatakse operaatorid, keda registris enam pole.
  useEffect(() => {
    if (parties.length === 0) return;
    setOperatorFilter((prev) => {
      const next = prev.filter((id) => parties.some((p) => p.id === id));
      return next.length === prev.length ? prev : next;
    });
  }, [parties]);
  const [isPartiesModalOpen, setIsPartiesModalOpen] = useState(false);
  const [isChangePasswordOpen, setIsChangePasswordOpen] = useState(false);
  const [isAiConnectionOpen, setIsAiConnectionOpen] = useState(false);
  const [isWeatherCredentialOpen, setIsWeatherCredentialOpen] = useState(false);
  const [isUsersAdminOpen, setIsUsersAdminOpen] = useState(false);
  const [isReleaseNotesOpen, setIsReleaseNotesOpen] = useState(false);
  const [releaseNotesData, setReleaseNotesData] = useState<{
    releases: import('./types/releaseNotes').ClientReleaseNote[];
    hasUnread: boolean;
    receiveReleaseNotes: boolean;
    loading: boolean;
  }>({ releases: [], hasUnread: false, receiveReleaseNotes: true, loading: false });

  const loadReleaseNotes = useCallback(async () => {
    setReleaseNotesData((prev) => ({ ...prev, loading: true }));
    try {
      const res = await fetch('/api/release-notes', { credentials: 'same-origin' });
      if (!res.ok) return;
      const data = (await res.json()) as import('./types/releaseNotes').ClientReleaseNotesPayload;
      setReleaseNotesData({
        releases: data.releases ?? [],
        hasUnread: !!data.hasUnread,
        receiveReleaseNotes: data.receiveReleaseNotes ?? true,
        loading: false
      });
    } catch {
      setReleaseNotesData((prev) => ({ ...prev, loading: false }));
    }
  }, []);

  const handleOpenReleaseNotes = useCallback(() => {
    setIsReleaseNotesOpen(true);
    void loadReleaseNotes();
    if (releaseNotesData.hasUnread && !user.supportView) {
      setReleaseNotesData((prev) => ({ ...prev, hasUnread: false }));
      fetch('/api/release-notes/seen', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: '{}'
      }).catch(() => undefined);
    }
  }, [loadReleaseNotes, releaseNotesData.hasUnread, user.supportView]);

  const handleToggleReleaseNotesEmail = useCallback(async (next: boolean) => {
    const res = await fetchOrOffline('/api/release-notes/preferences', {
      method: 'PATCH',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ receiveReleaseNotes: next })
    });
    if (!res.ok) {
      throw new Error(errorTextOf(res.status, await res.json().catch(() => ({})), 'Eelistuse salvestamine ebaõnnestus'));
    }
    setReleaseNotesData((prev) => ({ ...prev, receiveReleaseNotes: next }));
  }, []);

  useEffect(() => {
    void loadReleaseNotes();
    if (window.location.hash === '#releases') {
      setIsReleaseNotesOpen(true);
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
    }
    const onHash = () => {
      if (window.location.hash === '#releases') {
        handleOpenReleaseNotes();
        window.history.replaceState(null, '', window.location.pathname + window.location.search);
      }
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Olekut muudetakse alles siis, kui see tagastab true. Viga näidatakse kasutajale; tundmatu vea (pole ApiError)
  // tekst võib olla inglise keeles, selle asemel näidatakse fallback'i.
  const saveOnServer = async (request: () => Promise<unknown>, fallback: string): Promise<boolean> => {
    try {
      await request();
      return true;
    } catch (err) {
      if (!isLicenseError(err)) void alertDialog(err instanceof ApiError ? err.message : fallback);
      return false;
    }
  };

  const handleSaveParty = async (partyToSave: RelatedParty): Promise<boolean> => {
    if (!(await saveOnServer(() => api.saveParty(partyToSave), 'Isiku salvestamine ebaõnnestus'))) return false;
    setParties((prev) => {
      const idx = prev.findIndex((p) => p.id === partyToSave.id);
      if (idx >= 0) {
        const copy = [...prev];
        copy[idx] = partyToSave;
        return copy;
      }
      return [partyToSave, ...prev];
    });
    return true;
  };

  // Kustutamine kinnitatakse serveris (looja või admin); ekraanilt eemaldatakse alles pärast õnnestumist
  const deleteOnServer = async (request: () => Promise<unknown>, onDeleted: () => void) => {
    try {
      await request();
      onDeleted();
    } catch (err) {
      if (!isLicenseError(err)) alertDialog(err instanceof Error ? err.message : 'Kustutamine ebaõnnestus');
    }
  };

  const handleDeleteParty = (partyId: string) =>
    deleteOnServer(() => api.deleteParty(partyId), () => setParties((prev) => prev.filter((p) => p.id !== partyId)));

  // Crops & Varieties Register state
  const [crops, setCrops] = useState<Crop[]>([]);
  const [isCropsModalOpen, setIsCropsModalOpen] = useState(false);
  const [isWorkRegisterOpen, setIsWorkRegisterOpen] = useState(false);

  // Põhivaade (ülamenüü valik): jäetakse meelde kasutaja kaupa (selles brauseris), et lehe
  // värskendamine avaks sama vaate. Logo klõps lähtestab valiku kaardile.
  const [articlesWarehouseId, setArticlesWarehouseId] = useState<string | null>(null);
  const clearArticlesWarehouse = React.useCallback(() => setArticlesWarehouseId(null), []);
  const mainViewKey = `agrimap_main_view_${user.id}`;
  const readSavedView = (): MainView => {
    try {
      const saved = localStorage.getItem(mainViewKey);
      if (saved === 'weather' && !hasModule(user, 'WEATHER')) return 'map'; // moodulita vaade jätaks lehe tühjaks
      return saved && (MAIN_VIEWS as readonly string[]).includes(saved) ? (saved as MainView) : 'map';
    } catch {
      return 'map';
    }
  };
  // Juhend (#guide.fields#import) ja hommikune kokkuvõte (#summary, e-kirja link) avanevad URL-i hash'iga; need ei salvestu
  // localStorage'isse, sulgemisel (hash kaob, tagasi-nupp) minnakse tagasi eelmisesse vaatesse. Hash kehtib ka esmasel laadimisel.
  const guideRoute = useGuideRoute();
  const summaryRoute = useSummaryRoute();
  const [initialView] = useState<MainView>(readSavedView);
  const viewBeforeGuideRef = useRef<MainView>(initialView);
  const [mainView, setMainView] = useState<MainView>(() => (parseGuideRef(window.location.hash) ? 'guide' : isSummaryHash(window.location.hash) ? 'summary' : initialView));
  useEffect(() => {
    const overlay: MainView | null = guideRoute ? 'guide' : summaryRoute ? 'summary' : null;
    setMainView((v) => {
      if (overlay) {
        if (v !== 'guide' && v !== 'summary') viewBeforeGuideRef.current = v;
        return overlay;
      }
      return v === 'guide' || v === 'summary' ? viewBeforeGuideRef.current : v;
    });
  }, [guideRoute, summaryRoute]);
  const guideHasModule = React.useCallback((m: Parameters<typeof hasModule>[1]) => hasModule(user, m), [user]);
  const changeMainView = (view: MainView) => {
    if (guideRoute) closeGuide(); // peamenüü valik sulgeb juhendi
    if (summaryRoute) closeSummary(); // ... ja hommikuse kokkuvõtte
    setMainView(view);
    if (view !== 'works') setWorksSearch(null); // ootel otsing ei kehti pärast vaate vahetust
    try {
      if (view !== 'guide' && view !== 'summary') localStorage.setItem(mainViewKey, view);
    } catch {
      // brauseri salvestus pole saadaval — valik kehtib ainult selle seansi ajal
    }
    // Leaflet peab peidetud konteineri suuruse uuesti arvutama
    if (view === 'map') setTimeout(() => window.dispatchEvent(new Event('resize')), 0);
  };

  // Kaardi huvipunkti lao link: avab laoarvestuse vaate lao filtriga
  const openWarehouse = (warehouseId: string) => {
    setArticlesWarehouseId(warehouseId);
    changeMainView('stock');
  };

  // Töö aken vaatest sõltumatult (PRIA vaheleht, Tehnika → Sõidud): avaneb samas vaates, vaadet ei vahetata
  const [workDialog, setWorkDialog] = useState<{ id: string; year: number } | null>(null);
  const [priaReloadKey, setPriaReloadKey] = useState(0); // töö muutus PRIA vaatest avatud aknas → koondvaade värskeks
  const [worksTab, setWorksTab] = useState<WorksTab>('board');
  const [personalCodeOpen, setPersonalCodeOpen] = useState(false);
  // Kaardi põllukastist avatud põllutööde vaate otsing
  const [worksSearch, setWorksSearch] = useState<string | null>(null);
  const clearWorksSearch = React.useCallback(() => setWorksSearch(null), []);
  // Kokkuvõtte vaade laeb ennast uuesti, kui töö või põllu aken sulgub või salvestab
  const [summaryRefreshKey, setSummaryRefreshKey] = useState(0);
  const bumpSummary = React.useCallback(() => setSummaryRefreshKey((k) => k + 1), []);
  const openFieldWork = (fieldWorkId: string, year: number) => setWorkDialog({ id: fieldWorkId, year });
  // Kokkuvõtte rea klõps: töö ja põllu aken avanevad kokkuvõtte peal, tehnika ja ladu vahetavad vaadet
  const openSummaryLink = (link: SummaryLink) => {
    const t = linkTarget(link);
    if (t.kind === 'work') openFieldWork(t.workId, t.year);
    else if (t.kind === 'field') {
      // Põld, mida põldude nimekirjas pole (nt arhiveeritud või teisest hooajast), ei tohi jääda vaikselt avamata
      if (masterFields.some((f) => String(f.id) === String(t.fieldId))) setEditFieldId(t.fieldId);
      else void alertDialog('Seda põldu ei leitud põldude nimekirjast.');
    } else if (t.kind === 'view') changeMainView(t.view);
    else openWarehouse(t.warehouseId);
  };

  const handleSaveCrop = async (cropToSave: Crop, failText = 'Kultuuri salvestamine ebaõnnestus'): Promise<boolean> => {
    if (!(await saveOnServer(() => api.saveCrop(cropToSave, failText), failText))) return false;
    const { confirmGrainMerge: _confirm, ...stored } = cropToSave; // kinnitus ainult selle salvestuse jaoks
    setCrops((prev) => {
      const idx = prev.findIndex((c) => c.id === stored.id);
      if (idx >= 0) {
        const copy = [...prev];
        copy[idx] = stored;
        return copy;
      }
      return [...prev, stored];
    });
    return true;
  };

  const handleDeleteCrop = (cropId: string) =>
    deleteOnServer(() => api.deleteCrop(cropId), () => setCrops((prev) => prev.filter((c) => c.id !== cropId)));

  // Theme state: light by default
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    const saved = localStorage.getItem('agrimap_theme');
    return (saved as 'light' | 'dark') || 'light';
  });

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('agrimap_theme', theme);
  }, [theme]);

  const handleToggleTheme = () => {
    setTheme((prev) => (prev === 'light' ? 'dark' : 'light'));
  };

  // Map camera focus & fit all
  const [focusedTarget, setFocusedTarget] = useState<{ 
    coords: [number, number]; 
    bounds?: [[number, number], [number, number]]; 
    zoom?: number 
  } | null>(null);
  const [fitBoundsTrigger, setFitBoundsTrigger] = useState<number>(0);

  const handleFitAll = () => {
    setFitBoundsTrigger((prev) => prev + 1);
  };

  // Telemetry Simulator
  const [isPlaying, setIsPlaying] = useState(false);
  const [playbackSpeed, setPlaybackSpeed] = useState(2);
  // Uus simulaator (nt raja uuesti laadimisel) võtab üle kasutaja valitud kiiruse
  const playbackSpeedRef = useRef(playbackSpeed);
  playbackSpeedRef.current = playbackSpeed;
  const [progressPct, setProgressPct] = useState(75);
  const [workingWidthM, setWorkingWidthM] = useState(12);
  const [selectedStartTime, setSelectedStartTime] = useState<string>('');
  const [telemetryHours, setTelemetryHours] = useState<number>(2);
  const [simTimeMode, setSimTimeMode] = useState<'rolling' | 'custom'>('rolling');
  // Suurendamisel loetakse taasesituse rada uuesti ("Viimased tunnid" aken lõpeb siis uuesti praegusel hetkel)
  const [simReloadKey, setSimReloadKey] = useState(0);
  const [simCustomDate, setSimCustomDate] = useState<string>(() => {
    const d = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  });
  const [simCustomTime, setSimCustomTime] = useState<string>(() => {
    const d = new Date();
    const hh = Math.max(0, d.getHours() - 2);
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${pad(hh)}:00`;
  });
  const [simDurationHours, setSimDurationHours] = useState<number>(2);
  // Taasesituse raja laadimine ja laaditud punktide arv (taasesituse seisust sõltumata)
  const [isLoadingSimTrack, setIsLoadingSimTrack] = useState(false);
  const [simTrackPointCount, setSimTrackPointCount] = useState(0);
  const [detectedImplement, setDetectedImplement] = useState<{ id: string; name: string; workingWidthM: number; type?: string } | null>(null);

  const simulatorRef = useRef<TelemetrySimulator | null>(null);

  // Demoraja genereerimine juhuks, kui masinal puudub reaalne GPS-seade (nt Demotraktor)
  const createDemoCultivationPass = (vehicleId: string, vehicleName: string, widthM: number): CultivationPass => {
    const baseLat = 58.1376;
    const baseLng = 25.8805;
    const points: TelemetryPoint[] = [];
    const now = Date.now();
    let time = now - 3600 * 1000;

    const rows = 6;
    const rowLen = 14;
    for (let r = 0; r < rows; r++) {
      const latOffset = r * 0.00035;
      const isForward = r % 2 === 0;
      const heading = isForward ? 45 : 225;

      for (let i = 0; i < rowLen; i++) {
        const step = isForward ? i : (rowLen - 1 - i);
        const lat = baseLat + latOffset + (step * 0.00015);
        const lng = baseLng + (step * 0.00028);
        time += 4000;
        points.push({
          timestamp: new Date(time).toISOString(),
          lat,
          lng,
          altitude: 68,
          speedKmH: 7.8 + (i % 3) * 0.4,
          heading,
          isWorking: true,
          workingWidthM: widthM
        });
      }
    }

    // Harimisala ja vahemaa arvutab TelemetrySimulator taasesituse käigus järk-järgult
    return {
      id: `demo-pass-${vehicleId}`,
      vehicleId,
      vehicleName,
      operationType: 'Harimine (Demo)',
      startTime: points[0].timestamp,
      endTime: points[points.length - 1].timestamp,
      workingWidthM: widthM,
      points,
      workedAreaHa: 0,
      distanceKm: 0,
      avgSpeedKmH: 8.0
    };
  };

  // Harimise taasesitus jälgib kasutaja poolt sisse lülitatud masinat
  const trackedTarget = useMemo(() => {
    if (!simulatedVehicleId) return null;
    const v = rawVehicles.find((veh) => veh.id === simulatedVehicleId);
    if (!v) return null;
    const device = devices.find((d) => d.id === v.assignedDeviceId || d.assignedVehicleId === v.id);
    return {
      vehicleId: v.id,
      vehicleName: v.name,
      imei: (device?.connectivityType === 'cellular' && device.imei) ? device.imei : null,
      device
    };
  }, [simulatedVehicleId, rawVehicles, devices]);

  const activeSimVehicle = useMemo(() => {
    if (!simulatedVehicleId) return null;
    return rawVehicles.find((veh) => veh.id === simulatedVehicleId) ?? null;
  }, [simulatedVehicleId, rawVehicles]);

  const handleJumpToLastActive = () => {
    const lastActive = activeSimVehicle?.lastActiveAt || trackedTarget?.device?.lastUpdate;
    if (!lastActive) return;
    const d = new Date(lastActive);
    if (isNaN(d.getTime())) return;
    // Aken: 2 h enne viimast sõitu kuni 1 h pärast, algus ümardatud alla 5 minutile (minutivalik on 5 min sammuga)
    const start = new Date(d.getTime() - 2 * 3600 * 1000);
    start.setMinutes(Math.floor(start.getMinutes() / 5) * 5, 0, 0);
    const pad = (n: number) => String(n).padStart(2, '0');
    setSimCustomDate(`${start.getFullYear()}-${pad(start.getMonth() + 1)}-${pad(start.getDate())}`);
    setSimCustomTime(`${pad(start.getHours())}:${pad(start.getMinutes())}`);
    setSimDurationHours(3);
    setSimTimeMode('custom');
  };

  // Laeb valitud masina GPS-ajaloo (või demoraja) ja taasesitab seda
  useEffect(() => {
    if (!trackedTarget) {
      if (simulatorRef.current) {
        simulatorRef.current.destroy();
        simulatorRef.current = null;
      }
      setSimulatedVehicleState(null);
      setCultivationPass(EMPTY_CULTIVATION_PASS);
      setIsPlaying(false);
      setProgressPct(0);
      setDetectedImplement(null);
      setSimTrackPointCount(0);
      setIsLoadingSimTrack(false);
      return;
    }

    let isMounted = true;
    let sim: TelemetrySimulator | null = null;
    const currentImei = trackedTarget.imei;
    const currentVehicleId = trackedTarget.vehicleId;
    const currentVehicleName = trackedTarget.vehicleName;

    const attachSimulator = (pass: CultivationPass) => {
      if (!isMounted) return;
      sim = new TelemetrySimulator(pass);
      simulatorRef.current = sim;
      sim.setPlaybackSpeed(playbackSpeedRef.current);

      sim.setOnUpdate((updatedPass, activePos, heading, speed, isWorking) => {
        const progress = sim!.getProgress();
        // Taasesituse uuendused on madala prioriteediga, et kasutaja klikid
        // (nt kaardikihtide lülitamine) ei jääks simulaatori sammude järjekorda ootama.
        startTransition(() => {
          setCultivationPass(updatedPass);
          setProgressPct(progress);

          // Uuenda simuleeritud masina reaalaja andmeid kaardil
          setSimulatedVehicleState({
            vehicleId: currentVehicleId,
            position: activePos,
            heading,
            speedKmH: speed,
            isWorking
          });
        });
      });

      setSimTrackPointCount(pass.points.length);
      setIsLoadingSimTrack(false);
      if (pass.points.length < 2) {
        // Andmeid pole: paneel peab nägema tühja läbisõitu, mitte eelmise masina/vahemiku oma
        setCultivationPass(pass);
        setSimulatedVehicleState(null);
        return;
      }
      if (selectedStartTime) {
        // Kui kasutaja on määranud kohandatud alguskellaaja, rakenda see
        sim.setPlaybackStartTime(selectedStartTime);
        setProgressPct(sim.getProgress());
      } else {
        // Näita kohe taasesituse algseisu (rada, pindala, vahemaa), mitte alles pärast Play vajutust
        sim.emitCurrentState();
      }
    };

    // Tuleta haakeriist masina küljest esmalt (vaikimisi laiuseks)
    const attachedToVeh = implementsList.find(
      (i) => i.id === activeSimVehicle?.assignedImplementId || i.assignedVehicleId === currentVehicleId
    );
    const attachedWidth = attachedToVeh?.workingWidthM ?? 0; // määramata töölaius = 0 (kasutatakse vaikimisi laiust)
    if (attachedToVeh && attachedWidth > 0) {
      setWorkingWidthM(attachedWidth);
      setDetectedImplement({
        id: attachedToVeh.id,
        name: attachedToVeh.name,
        workingWidthM: attachedWidth,
        type: attachedToVeh.type
      });
    }

    setIsLoadingSimTrack(true);
    let queryParams: { imei?: string; vehicleId?: string; hours?: number; from?: string; to?: string };
    if (simTimeMode === 'custom') {
      const localStart = parseLocalDateTime(simCustomDate, simCustomTime);
      if (!localStart) {
        setIsLoadingSimTrack(false);
        return;
      }
      const localEnd = new Date(localStart.getTime() + simDurationHours * 3600 * 1000);
      queryParams = {
        imei: currentImei ?? undefined,
        vehicleId: currentVehicleId,
        from: localStart.toISOString(),
        to: localEnd.toISOString()
      };
    } else {
      queryParams = {
        imei: currentImei ?? undefined,
        vehicleId: currentVehicleId,
        hours: telemetryHours
      };
    }

    api.getTelemetryHistory(queryParams)
      .then((res) => {
        if (!isMounted) return;
        clearLoadFailure('sim-track');
        let effectiveWidth = workingWidthM;
        if (res.implement && res.implement.workingWidthM > 0) {
          effectiveWidth = res.implement.workingWidthM;
          setWorkingWidthM(effectiveWidth);
          setDetectedImplement(res.implement);
        } else if (attachedToVeh && attachedWidth > 0) {
          effectiveWidth = attachedWidth;
          setWorkingWidthM(effectiveWidth);
          setDetectedImplement({
            id: attachedToVeh.id,
            name: attachedToVeh.name,
            workingWidthM: attachedWidth,
            type: attachedToVeh.type
          });
        }

        if (res.points.length >= 2) {
          attachSimulator(historyToPass(res.points, currentVehicleId, currentVehicleName, effectiveWidth));
          return;
        }

        // Kui ajalugu oli tühi
        if (!currentImei) {
          attachSimulator(createDemoCultivationPass(currentVehicleId, currentVehicleName, effectiveWidth));
        } else {
          attachSimulator({
            id: `pass-${currentVehicleId}`,
            vehicleId: currentVehicleId,
            vehicleName: currentVehicleName,
            operationType: 'Harimine',
            startTime: '',
            endTime: '',
            workingWidthM: effectiveWidth,
            points: [],
            workedAreaHa: 0,
            distanceKm: 0,
            avgSpeedKmH: 0
          });
        }
      })
      .catch((err) => {
        if (!isMounted) return;
        noteLoadFailure('sim-track', 'masina sõidurada', err, () => setSimReloadKey((k) => k + 1));
        if (!currentImei) {
          attachSimulator(createDemoCultivationPass(currentVehicleId, currentVehicleName, workingWidthM));
        } else {
          attachSimulator({
            id: `pass-${currentVehicleId}`,
            vehicleId: currentVehicleId,
            vehicleName: currentVehicleName,
            operationType: 'Harimine',
            startTime: '',
            endTime: '',
            workingWidthM,
            points: [],
            workedAreaHa: 0,
            distanceKm: 0,
            avgSpeedKmH: 0
          });
        }
      });

    return () => {
      isMounted = false;
      clearLoadFailure('sim-track');
      sim?.destroy();
      simulatorRef.current = null;
    };
  }, [
    trackedTarget,
    activeSimVehicle,
    implementsList,
    simTimeMode,
    telemetryHours,
    simCustomDate,
    simCustomTime,
    simDurationHours,
    workingWidthM,
    simReloadKey
  ]);

  // Põllutööde kiht: laeb kõigi masinate GPS-ajaloo ja arvutab valmis rajad.
  // Demorada siia ei lähe — ilma päris andmeteta masinal rada ei kuvata.
  const [tracksReloadKey, setTracksReloadKey] = useState(0);
  const vehicleIdsKey = rawVehicles.map((v) => `${v.id}:${v.name}`).join('|');
  useEffect(() => {
    if (!visibility.cultivation) {
      setVehicleTracks([]);
      setIsLoadingVehicleTracks(false);
      return;
    }
    let isMounted = true;
    const timers: number[] = [];
    const targets = rawVehicles.map((v) => ({ id: v.id, name: v.name }));
    setIsLoadingVehicleTracks(true);

    let failure: unknown = null; // osa masinate radu võib puududa: ülejäänud näidatakse ikka
    Promise.all(targets.map((t) =>
      api.getTelemetryHistory({ vehicleId: t.id, hours: Math.max(telemetryHours, 48) })
        .then((res) => (res.points.length >= 2 ? { ...t, points: res.points } : null))
        .catch((err) => { if (isLoadFailure(err)) failure = err; return null; })
    )).then((results) => {
      if (!isMounted) return;
      if (failure) noteLoadFailure('tracks', 'masinate sõidurajad', failure, () => setTracksReloadKey((k) => k + 1));
      const loaded = results.filter((r): r is NonNullable<typeof r> => r !== null);
      const built: CultivationPass[] = [];
      // Iga masina rada arvutatakse eraldi taskis, et brauser jõuaks vahepeal sisendit töödelda
      const buildNext = (i: number) => {
        if (!isMounted) return;
        if (i >= loaded.length) {
          startTransition(() => {
            setVehicleTracks(built);
            setIsLoadingVehicleTracks(false);
          });
          return;
        }
        const r = loaded[i];
        built.push(buildCompletedPass(historyToPass(r.points, r.id, r.name, workingWidthM)));
        timers.push(window.setTimeout(() => buildNext(i + 1), 0));
      };
      buildNext(0);
    });

    return () => {
      isMounted = false;
      clearLoadFailure('tracks');
      timers.forEach((t) => clearTimeout(t));
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visibility.cultivation, vehicleIdsKey, telemetryHours, workingWidthM, tracksReloadKey]);

  // Kaardil kuvatavad rajad: kasutaja peidetud ja parasjagu simuleeritav masin välja
  const visibleVehicleTracks = useMemo(
    () => vehicleTracks.filter((t) => !hiddenTrackVehicleIds.has(t.vehicleId) && t.vehicleId !== simulatedVehicleId),
    [vehicleTracks, hiddenTrackVehicleIds, simulatedVehicleId]
  );
  const trackVehicleIds = useMemo(() => new Set(vehicleTracks.map((t) => t.vehicleId)), [vehicleTracks]);

  // Seadmete reaalajas asukohad ja staatus (tsdb): käivitusel neid ei laeta, vaid alles siis,
  // kui kaart või masinapargi vaade on avatud ja masinate kiht nähtav — üks kord seansis
  // (masinate kihi sisselülitamine värskendab uuesti).
  const devicePositionsLoadedRef = useRef(false);
  const refreshDevicePositions = () => {
    devicePositionsLoadedRef.current = true;
    void trackLoad('positions', 'masinate asukohad', () => api.getFleet(), (fleet) => {
      devicePositionsLoadedRef.current = true;
      if (fleet?.devices?.length) setDevices(fleet.devices);
    }).then((fleet) => { if (!fleet) devicePositionsLoadedRef.current = false; });
  };
  useEffect(() => {
    if (!startupLoaded || devicePositionsLoadedRef.current || !modules.telemetry) return;
    if ((mainView === 'map' && visibility.vehicles) || mainView === 'fleet') refreshDevicePositions();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startupLoaded, mainView, visibility.vehicles, modules.telemetry]);

  // Layer toggling
  const handleToggleLayer = (key: keyof LayerVisibility) => {
    // Masinapargi sisselülitamisel loetakse seadmete viimased asukohad serverist uuesti
    if (key === 'vehicles' && !visibility.vehicles) refreshDevicePositions();
    setVisibility((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleSelectBaseMap = (id: BaseMapLayerId) => {
    setVisibility((prev) => ({ ...prev, baseMap: id }));
  };

  // Playback control actions
  const handleTogglePlay = () => {
    if (!simulatorRef.current) return;
    simulatorRef.current.togglePlay();
    setIsPlaying(simulatorRef.current.getIsPlaying());
  };

  const handleReset = () => {
    if (simTimeMode === 'rolling') {
      setIsPlaying(false);
      setSimReloadKey((k) => k + 1);
      return;
    }
    if (!simulatorRef.current) return;
    simulatorRef.current.reset();
    setIsPlaying(false);
    setProgressPct(simulatorRef.current.getProgress());
  };

  const handleStartTimeChange = (timeStr: string) => {
    setSelectedStartTime(timeStr);
    if (!simulatorRef.current) return;
    simulatorRef.current.setPlaybackStartTime(timeStr);
    setProgressPct(simulatorRef.current.getProgress());
  };

  const handleSeek = (pct: number) => {
    if (!simulatorRef.current) return;
    simulatorRef.current.setProgress(pct);
    setProgressPct(pct);
  };

  const handleSpeedChange = (speed: number) => {
    if (!simulatorRef.current) return;
    simulatorRef.current.setPlaybackSpeed(speed);
    setPlaybackSpeed(speed);
  };

  // Field selection & focus
  const handleSelectField = (field: FieldFeature | null) => {
    setSelectedFieldId(field ? String(field.properties.id || field.id) : null);
  };

  const handleFocusField = (field: FieldFeature) => {
    const bbox = getBoundingBox(field);
    const centerLat = (bbox[1] + bbox[3]) / 2;
    const centerLng = (bbox[0] + bbox[2]) / 2;
    setFocusedTarget({ 
      coords: [centerLat, centerLng], 
      bounds: [[bbox[1], bbox[0]], [bbox[3], bbox[2]]],
      zoom: 17 
    });
  };

  const handleCloseFieldDetails = React.useCallback(() => setSelectedFieldId(null), []);

  // Kaardi põllukastist avatud põllu muutmise dialoog (ui/Dialog: Esc sulgeb ainult pealmise akna)
  const [editFieldId, setEditFieldId] = useState<number | null>(null);
  const editFieldMaster = React.useMemo(
    () => (editFieldId === null ? null : masterFields.find((f) => String(f.id) === String(editFieldId)) ?? null),
    [masterFields, editFieldId]
  );
  // Põllu aken avatakse pärast joonistamist uuesti samal proovil
  const [reopenSoilSampleId, setReopenSoilSampleId] = useState<number | null>(null);
  const closeEditField = React.useCallback(() => { setEditFieldId(null); setReopenSoilSampleId(null); setSummaryRefreshKey((k) => k + 1); }, []);
  // Kaardi kontekstimenüüst avatud kande dialoog
  const [entryDialog, setEntryDialog] = useState<{ fieldLabel: string; fieldAreaHa: number; work: FieldWork; entry: WorkEntry | null } | null>(null);
  const [workRefs, setWorkRefs] = useState<{ workTypes: WorkType[]; articles: Article[] } | null>(null);
  const workRefsLoading = useRef(false);
  const ensureWorkRefs = React.useCallback(() => {
    if (workRefs || workRefsLoading.current) return;
    workRefsLoading.current = true;
    Promise.all([api.getWorkTypes(), api.getArticles()])
      .then(([workTypes, articles]) => setWorkRefs({ workTypes, articles }))
      .catch((err) => {
        setEntryDialog(null);
        if (!isLicenseError(err)) void alertDialog(err instanceof Error ? err.message : 'Tööliikide laadimine ebaõnnestus');
      })
      .finally(() => { workRefsLoading.current = false; });
  }, [workRefs]);
  const openEntryDialog = React.useCallback((ctx: NonNullable<typeof entryDialog>) => { ensureWorkRefs(); setEntryDialog(ctx); }, [ensureWorkRefs]);
  const closeEntryDialog = React.useCallback(() => setEntryDialog(null), []);
  // Kaardil põllu kontekstimenüü (parem hiireklõps)
  const [fieldMenu, setFieldMenu] = useState<{ field: FieldFeature; point: { x: number; y: number } } | null>(null);
  const openFieldMenu = React.useCallback((field: FieldFeature, point: { x: number; y: number }) => setFieldMenu({ field, point }), []);
  const closeFieldMenu = React.useCallback(() => setFieldMenu(null), []);
  const workDialogWorkers = React.useMemo(
    () => parties.filter((p) => p.roles.includes('DRIVER')).map((p) => ({ id: p.id, name: p.name })),
    [parties]
  );
  // Vehicle focus
  const handleFocusVehicle = (vehicle: EnrichedVehicle) => {
    setSelectedVehicle(vehicle);
    if (vehicle.position) {
      setFocusedTarget({ coords: vehicle.position, zoom: 16 });
    }
  };

  // Reassignment handlers (Swapping devices and implements between machines)
  // A device attaches to at most one target at a time: either a vehicle
  // (cellular trackers) or an implement (eye sensors on attachments).
  const handleAssignDevice = async (deviceId: string, vehicleId?: string, implementId?: string): Promise<boolean> => {
    if (!(await saveOnServer(() => api.assignDevice(deviceId, vehicleId, implementId), 'Seadme sidumine ebaõnnestus'))) return false;
    setDevices((prevDevs) => {
      return prevDevs.map((d) => {
        if (d.id === deviceId) {
          return { ...d, assignedVehicleId: vehicleId, assignedImplementId: implementId };
        }
        // If this other device was assigned to the target vehicle/implement, unassign it
        if (vehicleId && d.assignedVehicleId === vehicleId) {
          return { ...d, assignedVehicleId: undefined };
        }
        if (implementId && d.assignedImplementId === implementId) {
          return { ...d, assignedImplementId: undefined };
        }
        return d;
      });
    });

    setRawVehicles((prevVehs) => {
      return prevVehs.map((v) => {
        if (v.id === vehicleId) {
          return { ...v, assignedDeviceId: deviceId };
        }
        if (v.assignedDeviceId === deviceId) {
          const dev = devices.find((d) => d.id === deviceId);
          return {
            ...v,
            assignedDeviceId: undefined,
            lastKnownPosition: dev?.position ?? v.lastKnownPosition
          };
        }
        return v;
      });
    });

    setImplementsList((prevImps) => {
      return prevImps.map((imp) => {
        if (imp.id === implementId) {
          return { ...imp, assignedDeviceId: deviceId };
        }
        if (imp.assignedDeviceId === deviceId) {
          return { ...imp, assignedDeviceId: undefined };
        }
        return imp;
      });
    });

    return true;
  };

  // Haakimise ja seadmete seoste registrid on seoste ainus tõeallikas: pärast registri otsest
  // muutmist loetakse masinate, haakeriistade ja seadmete seosed serverist uuesti.
  const refreshLinks = () => {
    void trackLoad('links', 'masinate ja seadmete seosed', () => api.getFleet(), (fleet) => {
      if (!fleet) return;
      const vehById = new Map(fleet.vehicles?.map((v) => [v.id, v]));
      const impById = new Map(fleet.implements?.map((i) => [i.id, i]));
      const devById = new Map(fleet.devices?.map((d) => [d.id, d]));
      setRawVehicles((prev) => prev.map((v) => ({
        ...v,
        assignedImplementId: vehById.get(v.id)?.assignedImplementId,
        assignedDeviceId: vehById.get(v.id)?.assignedDeviceId
      })));
      setImplementsList((prev) => prev.map((i) => ({
        ...i,
        assignedVehicleId: impById.get(i.id)?.assignedVehicleId,
        assignedDeviceId: impById.get(i.id)?.assignedDeviceId
      })));
      setDevices((prev) => prev.map((d) => ({
        ...d,
        assignedVehicleId: devById.get(d.id)?.assignedVehicleId,
        assignedImplementId: devById.get(d.id)?.assignedImplementId
      })));
    });
  };

  const handleAssignImplement = async (implementId: string, vehicleId?: string): Promise<boolean> => {
    if (!(await saveOnServer(() => api.assignImplement(implementId, vehicleId), 'Haakeriista sidumine ebaõnnestus'))) return false;
    setImplementsList((prevImps) => {
      return prevImps.map((imp) => {
        if (imp.id === implementId) {
          return { ...imp, assignedVehicleId: vehicleId };
        }
        if (vehicleId && imp.assignedVehicleId === vehicleId) {
          return { ...imp, assignedVehicleId: undefined };
        }
        return imp;
      });
    });

    setRawVehicles((prevVehs) => {
      return prevVehs.map((v) => {
        if (v.id === vehicleId) {
          return { ...v, assignedImplementId: implementId };
        }
        if (v.assignedImplementId === implementId) {
          return { ...v, assignedImplementId: undefined };
        }
        return v;
      });
    });

    return true;
  };

  // CRUD handlers
  const handleAddVehicle = async (v: Vehicle): Promise<boolean> => {
    if (!(await saveOnServer(() => api.saveVehicle(v), 'Masina salvestamine ebaõnnestus'))) return false;
    setRawVehicles((prev) => withSavedRecord(prev, v));
    return true;
  };

  const handleUpdateVehicle = async (id: string, updates: Omit<Vehicle, 'id'>): Promise<boolean> => {
    if (!(await saveOnServer(() => api.saveVehicle({ ...updates, id }), 'Masina salvestamine ebaõnnestus'))) return false;
    setRawVehicles((prev) => prev.map((v) => (v.id === id ? { ...v, ...updates } : v)));
    return true;
  };

  const handleDeleteVehicle = (id: string) =>
    deleteOnServer(() => api.deleteVehicle(id), () => {
      setRawVehicles((prev) => prev.filter((v) => v.id !== id));
      setDevices((prev) => prev.map((d) => d.assignedVehicleId === id ? { ...d, assignedVehicleId: undefined } : d));
      setImplementsList((prev) => prev.map((i) => i.assignedVehicleId === id ? { ...i, assignedVehicleId: undefined } : i));
      setSelectedVehicle((cur) => (cur && cur.id === id ? null : cur));
    });

  const handleAddImplement = async (imp: Implement): Promise<boolean> => {
    if (!(await saveOnServer(() => api.saveImplement(imp), 'Haakeriista salvestamine ebaõnnestus'))) return false;
    setImplementsList((prev) => withSavedRecord(prev, imp));
    return true;
  };

  const handleUpdateImplement = async (id: string, updates: Omit<Implement, 'id'>): Promise<boolean> => {
    if (!(await saveOnServer(() => api.saveImplement({ ...updates, id }), 'Haakeriista salvestamine ebaõnnestus'))) return false;
    setImplementsList((prev) => prev.map((i) => (i.id === id ? { ...i, ...updates } : i)));
    return true;
  };

  const handleDeleteImplement = (id: string) =>
    deleteOnServer(() => api.deleteImplement(id), () => {
      setImplementsList((prev) => prev.filter((i) => i.id !== id));
      setRawVehicles((prev) => prev.map((v) => v.assignedImplementId === id ? { ...v, assignedImplementId: undefined } : v));
      setDevices((prev) => prev.map((d) => d.assignedImplementId === id ? { ...d, assignedImplementId: undefined } : d));
    });

  // Seade salvestatakse enne serveris; viga (IMEI/MAC 400, hõivatud seade 409) näidatakse kasutajale ja vorm jääb avatuks.
  const handleAddDevice = async (newDev: Omit<TelemetryDevice, 'position' | 'heading' | 'speedKmH' | 'status' | 'lastUpdate'>): Promise<boolean> => {
    const dev: TelemetryDevice = {
      ...newDev,
      position: [58.1402, 25.8030],
      heading: 0,
      speedKmH: 0,
      status: 'offline',
      lastUpdate: new Date().toISOString()
    };
    if (!(await saveOnServer(() => api.saveDevice(dev), 'Seadme salvestamine ebaõnnestus'))) return false;
    setDevices((prev) => withSavedRecord(prev, dev));
    return true;
  };

  const handleUpdateDevice = async (id: string, updates: Omit<TelemetryDevice, 'id' | 'position' | 'heading' | 'speedKmH' | 'status' | 'lastUpdate'>): Promise<boolean> => {
    const current = devices.find((d) => d.id === id);
    if (current && !(await saveOnServer(() => api.saveDevice({ ...current, ...updates }), 'Seadme salvestamine ebaõnnestus'))) return false;
    setDevices((prev) => prev.map((d) => (d.id === id ? { ...d, ...updates } : d)));
    return true;
  };

  const handleDeleteDevice = (id: string) =>
    deleteOnServer(() => api.deleteDevice(id), () => {
      setDevices((prev) => prev.filter((d) => d.id !== id));
      setRawVehicles((prev) => prev.map((v) => v.assignedDeviceId === id ? { ...v, assignedDeviceId: undefined } : v));
      setImplementsList((prev) => prev.map((i) => i.assignedDeviceId === id ? { ...i, assignedDeviceId: undefined } : i));
    });

  // POI actions
  const handleAddPoi = async (newPoiData: Omit<PointOfInterest, 'createdAt'>): Promise<boolean> => {
    const newPoi: PointOfInterest = {
      ...newPoiData,
      createdAt: new Date().toISOString().split('T')[0]
    };
    if (!(await saveOnServer(() => api.savePoi(newPoi), 'Asukoha salvestamine ebaõnnestus'))) return false;
    setPois((prev) => withSavedRecord(prev, newPoi, 'start'));
    setIsAddPoiMode(false);
    setNewPoiCoords(null);
    setPoiDraft(null);
    setVisibility((prev) => ({ ...prev, poi: true }));
    setFocusedTarget({ coords: newPoi.position, zoom: 15 });
    return true;
  };

  const handleUpdatePoi = async (id: string, updatedData: Partial<PointOfInterest>): Promise<boolean> => {
    if (!(await saveOnServer(() => api.savePoi({ id, ...updatedData }), 'Asukoha salvestamine ebaõnnestus'))) return false;
    setPois((prev) => {
      const updatedList = prev.map((p) => (p.id === id ? { ...p, ...updatedData } : p));
      return updatedList;
    });
    setPoiDraft(null);
    setIsAddPoiMode(false);
    setVisibility((prev) => ({ ...prev, poi: true }));
    if (updatedData.position) {
      setFocusedTarget({ coords: updatedData.position as [number, number], zoom: 15 });
    }
    return true;
  };

  const handleDeletePoi = (id: string) =>
    deleteOnServer(() => api.deletePoi(id), () => {
      setPois((prev) => prev.filter((p) => p.id !== id));
      setSelectedPoi((cur) => (cur && cur.id === id ? null : cur));
    });

  const handleFocusPoi = (poi: PointOfInterest) => {
    setSelectedPoi(poi);
    setVisibility((prev) => ({ ...prev, poi: true }));
    setFocusedTarget({ coords: poi.position, zoom: 16 });
  };

  const handleStartPickLocation = (currentDraft: {
    id?: string;
    newId?: string; // uue asukoha tunnus, et kaardilt valimine seda ei vahetaks
    name: string;
    category: PoiCategory;
    position: [number, number];
    description?: string;
    capacity?: string;
    contactPerson?: string;
    phone?: string;
    accessNotes?: string;
    radiusM?: number;
  }) => {
    setPoiDraft(currentDraft);
    // Taristu leht katab kaardi: asukoha valimiseks tuleb kaart nähtavaks teha.
    changeMainView('map');
    if (!visibilityBeforePickRef.current) {
      visibilityBeforePickRef.current = rawVisibility;
      setVisibility((prev) => ({
        ...prev,
        cadastre: false,
        fields: false,
        vehicles: false,
        cultivation: false,
        fieldLabels: false,
        blockLabels: false,
        swathTrails: false,
        soilSamples: false,
        photos: false,
        weatherRadar: false,
        satellite: false,
        restrictions: false,
        drainage: false,
        poi: true
      }));
    }
    setIsAddPoiMode(true);
  };

  // Asukoha valimise lõpp (tehtud või katkestatud): taasta teemakihid, aluskaart jääb praeguseks.
  useEffect(() => {
    if (isAddPoiMode || !visibilityBeforePickRef.current) return;
    const saved = visibilityBeforePickRef.current;
    visibilityBeforePickRef.current = null;
    setVisibility((prev) => ({ ...saved, baseMap: prev.baseMap }));
  }, [isAddPoiMode]);

  const handleCancelPickLocation = () => {
    setIsAddPoiMode(false);
    if (poiDraft) {
      changeMainView('infrastructure');
    }
  };

  useEffect(() => {
    if (!isAddPoiMode) return;
    const onKeyDown = (e: KeyboardEvent) => {
      // Rippmenüü loend (portaal) sulgub Esc-iga ise; ei tohi katkestada asukoha valikut
      if (e.key === 'Escape' && !(e.target as Element | null)?.closest?.('[data-radix-popper-content-wrapper], [role="listbox"]')) handleCancelPickLocation();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  });

  const handleMapClickAddPoi = (coords: [number, number]) => {
    if (poiDraft) {
      setPoiDraft({
        ...poiDraft,
        position: coords
      });
    } else {
      setNewPoiCoords(coords);
    }
    changeMainView('infrastructure');
    setIsAddPoiMode(false);
  };

  // Field Register Handlers
  // Laeb põllud serverist uuesti (serveri tõde pärast salvestust või viga).
  const reloadMasterFields = () =>
    refreshMasterFields();

  // Serverisse saadetakse põllu andmed + AINULT muudetud aasta kirje; teisi aastaid ei puututa.
  const handleUpdateMasterField = async (
    fieldId: number | string,
    fieldData: Partial<MasterField>,
    seasonData?: FieldYearlyRecord
  ): Promise<boolean> => {
    const field = masterFields.find((f) => f.id === fieldId || String(f.id) === String(fieldId));
    if (!field) {
      void alertDialog('Seda põldu ei leitud põldude nimekirjast.');
      return false;
    }
    const existing = seasonData ? field.history.find((h) => h.year === seasonData.year) : undefined;
    const mergedSeason = seasonData ? { ...existing, ...seasonData } : undefined;
    const payload: MasterField = { ...field, ...fieldData, history: mergedSeason ? [mergedSeason] : [] };
    if (!(await saveOnServer(() => api.saveMasterField(payload), 'Põllu salvestamine ebaõnnestus'))) return false;
    // Muudatus lisatakse praegusele olekule (päringu ajal võis see muutuda); seejärel laetakse serveri seis
    setMasterFields((prev) => prev.map((f) => {
      if (String(f.id) !== String(field.id)) return f;
      const history = !mergedSeason
        ? f.history
        : f.history.some((h) => h.year === mergedSeason.year)
          ? f.history.map((h) => (h.year === mergedSeason.year ? mergedSeason : h))
          : [mergedSeason, ...f.history];
      return { ...f, ...fieldData, history };
    }));
    void reloadMasterFields();
    return true;
  };

  // Uus hooaeg: server loob puuduvad aasta kirjed (operaatori filtri korral ainult filtrisse jäävatele põldudele).
  const handleAddNewSeasonToAll = async (newYear: number) => {
    const fieldIds = operatorFilter.length
      ? operatorMasterFields.map((f) => Number(f.id)).filter((n) => Number.isInteger(n))
      : undefined;
    try {
      await api.copyFieldSeasons(newYear, fieldIds);
    } catch (err) {
      if (!isLicenseError(err)) alertDialog(err instanceof Error ? err.message : 'Uue hooaja põldude loomine ebaõnnestus');
    }
    await reloadMasterFields();
    setSelectedYear(newYear);
  };

  const handleDeleteMasterField = (fieldId: number | string) =>
    deleteOnServer(() => api.deleteMasterField(fieldId), () => {
      setMasterFields((prev) => prev.filter((f) => f.id !== fieldId && String(f.id) !== String(fieldId)));
      setSelectedFieldId((cur) => (cur === String(fieldId) ? null : cur));
    });

  // Season Management Handlers
  // Import võib luua puuduva hooaja; sulgemise aja ja sulgeja paneb server — laeme hooajad uuesti.
  const refreshSeasons = () =>
    trackLoad('seasons', 'hooajad', api.getSeasons, setSeasons);

  const saveSeasonAndRefresh = async (season: FarmingSeason): Promise<boolean> => {
    if (!(await saveOnServer(() => api.saveSeason(season), 'Hooaja salvestamine ebaõnnestus'))) return false;
    setSeasons((prev) => prev.map((s) => (s.year === season.year ? season : s)));
    void refreshSeasons();
    return true;
  };

  const handleUpdateSeason = (updated: FarmingSeason) => saveSeasonAndRefresh(updated);

  const handleCloseSeason = (year: number) => {
    const s = seasons.find((x) => x.year === year);
    if (s) void saveSeasonAndRefresh({ ...s, isLocked: true });
  };

  const handleReopenSeason = (year: number) => {
    const s = seasons.find((x) => x.year === year);
    if (s) void saveSeasonAndRefresh({ ...s, isLocked: false, closedAt: null, closedBy: null });
  };

  const handleCreateSeason = async (newSeason: FarmingSeason): Promise<boolean> => {
    if (!(await saveOnServer(() => api.saveSeason(newSeason), 'Hooaja salvestamine ebaõnnestus'))) return false;
    setSeasons((prev) => {
      const filtered = prev.filter((s) => s.year !== newSeason.year);
      return [newSeason, ...filtered].sort((a, b) => b.year - a.year);
    });
    void refreshSeasons();
    // Põllud kopeeritakse ainult pärast õnnestunud salvestust: kopeerimine looks puuduva hooaja serveris ise
    void handleAddNewSeasonToAll(newSeason.year);
    return true;
  };

  // Kultuuri värv peab olema läbiv üle aastate — kasutame alati Kultuuride
  // Registri värvi (kui kultuur sinna sobitub), mitte shpParser'i enda
  // registrist lahutatud, PRIA teksti põhjal ära arvatud värvi. Sobitus
  // sama loogikaga, mis CropRegisterModal'is (nimi teksti seest/algusest).
  const resolveCropColor = (cropText: string | undefined, fallback?: string): string => {
    if (cropText) {
      const cropName = cropText.toLowerCase().trim();
      const match = crops.find((c) => {
        const name = c.name.toLowerCase();
        return name === cropName || cropName.includes(name) || name.startsWith(cropName);
      });
      if (match) return match.color;
    }
    return fallback || DEFAULT_CROP_COLOR;
  };

  // PRIA SHP import
  const handleFieldsImported = async (importedCollection: FieldCollection, replace: boolean, importOperatorId?: string, importYear: number = selectedYear) => {
    // Lukus aastasse ei impordita (server kontrollib samuti)
    if (seasons.find((x) => x.year === importYear)?.isLocked) {
      void alertDialog(`Hooaeg ${importYear} on lukus — põlde ei saa importida.`);
      return;
    }
    const existingMaxId = Math.max(0, ...masterFields.map((f) => Number(f.id) || 0));
    let nextId = existingMaxId + 1;

    // Vaste: sama massiiv + kuju kattub (number ja operaator muutuvad aastati) — src/services/fieldIdentity.ts
    const matches = matchImportedFields(
      masterFields,
      importedCollection.features.map((f) => ({ fieldCode: String(f.properties.fieldCode ?? ''), geometry: f.geometry })),
      importYear
    );
    const newMasterFields: MasterField[] = importedCollection.features.map((feature, idx) => {
      const p = feature.properties;
      const area = p.areaHa || 5.0;
      const num = p.num ? String(p.num) : String(idx + 1);
      const fieldCode = p.fieldCode ? String(p.fieldCode) : `61044${1000 + existingMaxId + idx + 1}`;

      // Olemasoleva põllu põhiregister (nimi, mullastik, kataster, märkused) säilib — import
      // värskendab ainult selle aasta kuju, kultuuri, numbrit ja operaatorit.
      const existing = matches[idx];

      const id = existing ? existing.id : nextId++;
      const name = existing?.name || p.name || `Põld ${num}`;
      const cadastralCode = existing?.cadastralCode || p.cadastralCode || undefined;
      const soilType = existing?.soilType || p.rawProperties?.soilType || undefined;
      // Drenaaži PRIA fail ei sisalda: uuel põllul jääb see määramata (varem vaikimisi true).
      const drainageSystem = existing ? existing.drainageSystem : (p.rawProperties?.drainageSystem ?? false);
      const notes = existing?.notes || p.notes || '';
      const operatorId = importOperatorId || existing?.history.find((h) => h.year === importYear)?.operatorId || existing?.operatorId;
      const otherYearsHistory = existing?.history.filter((h) => h.year !== importYear) || [];

      return {
        id,
        num,
        name,
        fieldCode,
        cadastralCode,
        soilType,
        drainageSystem,
        operatorId,
        notes,
        geometry: feature.geometry,
        history: [
          {
            year: importYear,
            num,
            operatorId: operatorId ?? null,
            areaHa: area,
            crop: p.crop || 'Määramata',
            // PRIA sulgudes täpsustus ("vähemalt 80% ristikut…") on osa kultuuri
            // nimest, mitte sort — sorti PRIA fail ei sisalda.
            cropVariety: existing?.history.find((h) => h.year === importYear)?.cropVariety,
            cropColor: resolveCropColor(p.crop, p.cropColor),
            targetYieldTonsHa: 7.5,
            workedAreaHa: p.workedAreaHa || 0,
            workProgress: p.workProgress || 0,
            status: p.status || 'not_started',
            notes: p.notes
          },
          ...otherYearsHistory
        ]
      };
    });

    // Serverisse saadame ainult imporditud (valitud) aasta kirje —
    // teisi aastaid backend ei puuduta, kuna upsert käib history massiivis
    // toodud aastate kaupa. Kohalikku kuvatavat seisu muudame alles pärast
    // kinnitust, et ebaõnnestunud/korduvad katsed ei jätaks duplikaate.
    const importedYearOnly = newMasterFields.map((f) => ({ ...f, history: f.history.slice(0, 1) }));
    let replaceMessage: string | null = null;
    try {
      const { replaced } = await api.importMasterFields({ year: importYear, fields: importedYearOnly, replace, operatorId: importOperatorId });
      if (replaced) {
        const label = (r: { num: string; name: string }) => `${r.num ? `${r.num} ` : ''}${r.name}`;
        replaceMessage = `Imporditi ${newMasterFields.length} põldu hooaega ${importYear}.\n\n`
          + `Eemaldati ${replaced.removed.length} põllu ${importYear}. aasta kirje.`
          + (replaced.skipped.length
            ? `\n${replaced.skipped.length} põldu jäeti alles, sest neil on töid: ${replaced.skipped.map((r) => `${label(r)} (${r.works})`).join(', ')}.`
            : '');
      }
    } catch (err) {
      console.error('Error saving imported fields to DB:', err);
      if (!isLicenseError(err)) void alertDialog(err instanceof Error ? err.message : 'Põldude import ebaõnnestus');
      return;
    }

    // Uued põllud said andmebaasist oma ID ja asendamine eemaldas kirjeid — alati serveri seis.
    await reloadMasterFields();
    if (replaceMessage) void alertDialog(replaceMessage);

    void refreshSeasons();
    setIsUploadOpen(false);
    setSelectedYear(importYear);

    if (importedCollection.features.length > 0) {
      const firstField = importedCollection.features[0];
      handleFocusField(firstField);
      confetti({
        particleCount: 80,
        spread: 60,
        origin: { y: 0.2 }
      });
    }
  };

  // Mullaproovide import (PMK SHP ZIP / Yara CSV)
  const handleSoilSampleUpdated = React.useCallback((s: SoilSample) =>
    setSoilSamples((prev) => prev.map((x) => (x.id === s.id ? s : x))), []);

  // Mullaproovi asukoha joonistamine kaardil (punkt või joon)
  const [soilDraw, setSoilDraw] = useState<{
    sample: SoilSample; fieldId: number | string; field: Polygon | MultiPolygon; points: [number, number][]; saving: boolean
  } | null>(null);

  const handleStartSoilDraw = (sample: SoilSample, fieldId: number | string, field: Polygon | MultiPolygon) => {
    setEditFieldId(null);
    setReopenSoilSampleId(null);
    changeMainView('map');
    setVisibility((prev) => ({ ...prev, fields: true, soilSamples: true }));
    const bounds = fieldBounds(field);
    setFocusedTarget({ coords: [(bounds[0][0] + bounds[1][0]) / 2, (bounds[0][1] + bounds[1][1]) / 2], bounds });
    setSoilDraw({ sample, fieldId, field, points: sample.geometry ? geometryLatLngs(sample.geometry) : [], saving: false });
  };

  const endSoilDraw = (reopen: boolean) => {
    const d = soilDraw;
    setSoilDraw(null);
    if (d && reopen) { setEditFieldId(Number(d.fieldId)); setReopenSoilSampleId(d.sample.id); }
  };

  const handleSoilDrawFinish = async () => {
    if (!soilDraw || soilDraw.points.length === 0 || soilDraw.saving) return;
    setSoilDraw({ ...soilDraw, saving: true });
    try {
      const saved = await api.updateSoilSample(soilDraw.sample.id, { geometry: toSoilGeometry(soilDraw.points) });
      handleSoilSampleUpdated(saved);
      endSoilDraw(true);
    } catch (err) {
      console.error('Mullaproovi asukoha salvestamine ebaõnnestus:', err);
      setSoilDraw((d) => (d ? { ...d, saving: false } : d));
      alertDialog(`Mullaproovi asukoha salvestamine ebaõnnestus: ${err instanceof Error ? err.message : 'tundmatu viga'}`);
    }
  };

  // Esc tühistab joonistamise (proovi aken avaneb tagasi, asukoht jääb vanaks)
  useEffect(() => {
    if (!soilDraw) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !soilDraw.saving) endSoilDraw(true);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  });

  const handleSoilSamplesImported = async (samples: SoilSample[]) => {
    // Viga lendab modaalini, mis jääb lahti ja näitab teadet
    await api.importSoilSamples(samples);

    // Server säilitas joonistatud asukohad ja kuupäevad — laadi värske loend
    await trackLoad('soil-samples', 'mullaproovid', api.getSoilSamples, setSoilSamples);

    void refreshSeasons();
    setVisibility((prev) => ({ ...prev, soilSamples: true }));
    setIsSoilUploadOpen(false);
  };

  // Kaardi pildikiht: asukohaga pildid valitud hooaja aastast; laetakse uuesti, kui manuseid lisati/kustutati
  const [mapPhotos, setMapPhotos] = useState<MapPhotoDto[]>([]);
  const [photosVersion, setPhotosVersion] = useState(0);
  const [photoViewer, setPhotoViewer] = useState<MapPhotoDto | null>(null);
  useEffect(() => {
    if (!visibility.photos) { setMapPhotos([]); return; }
    return startLoad('kaardi pildid', () => api.getMapPhotos(`${selectedYear}-01-01`, `${selectedYear}-12-31`), setMapPhotos);
  }, [visibility.photos, selectedYear, photosVersion]);
  // Pildipanga alamvalikud: seire (kanded, mullaproovid) ja tehnika (masinad, haakeriistad)
  const visibleMapPhotos = useMemo(
    () => filterMapPhotos(mapPhotos, { monitoring: visibility.photosMonitoring, fleet: visibility.photosFleet }),
    [mapPhotos, visibility.photosMonitoring, visibility.photosFleet]
  );

  // „Näita kaardil“ vaatajast: sulge dialoogid ja fookusta punkt (peavaate vahetus sulgeb ka kande/masina aknad)
  const changeMainViewRef = useRef(changeMainView);
  changeMainViewRef.current = changeMainView;
  const closeEditFieldRef = useRef(closeEditField);
  closeEditFieldRef.current = closeEditField;
  useEffect(() => {
    const onChanged = () => setPhotosVersion((v) => v + 1);
    const onShow = (e: Event) => {
      const d = (e as CustomEvent<ShowOnMapDetail>).detail;
      closeEditFieldRef.current();
      changeMainViewRef.current('map');
      const photoYear = yearInTallinn(d.takenAt);
      if (photoYear) setSelectedYear(photoYear); // kiht laeb ainult valitud aasta pilte
      // Pildi rühm lülitatakse sisse, muidu poleks pilti kaardil näha
      const group = d.ownerType ? photoGroupOf(d.ownerType) : null;
      setVisibility((prev) => ({
        ...prev,
        photos: true,
        ...(group === 'fleet' ? { photosFleet: true } : group === 'monitoring' ? { photosMonitoring: true } : {})
      }));
      setFocusedTarget({ coords: [d.lat, d.lng], zoom: 18 });
    };
    window.addEventListener(ATTACHMENTS_CHANGED_EVENT, onChanged);
    window.addEventListener(SHOW_ON_MAP_EVENT, onShow);
    return () => {
      window.removeEventListener(ATTACHMENTS_CHANGED_EVENT, onChanged);
      window.removeEventListener(SHOW_ON_MAP_EVENT, onShow);
    };
  }, []);

  // Vaatajast „Ava kirje“: mullaproov → põllu aken selle prooviga, kanne → Põllutööd selle tööga, masin/haakeriist → Tehnika
  const openPhotoOwner = (p: MapPhotoDto) => {
    const target = resolvePhotoOwner(p, (id) => {
      const sample = soilSamples.find((s) => s.id === id);
      const field = sample && masterFields.find((f) => f.fieldCode === sample.fieldCode);
      return field ? { fieldId: Number(field.id) } : null;
    });
    if (target.kind === 'missing') {
      void alertDialog('Kirjet ei leitud valitud hooajast.'); // vaataja jääb lahti
      return;
    }
    setPhotoViewer(null);
    if (target.kind === 'soilSample') { setEditFieldId(target.fieldId); setReopenSoilSampleId(target.sampleId); }
    else if (target.kind === 'workEntry') openFieldWork(target.workId, target.year);
    else changeMainView('fleet');
  };

  const soilFieldNames = React.useMemo(
    () => new Map(masterFields.map((f) => [f.fieldCode, [f.num, f.name].filter(Boolean).join(' ')])),
    [masterFields]
  );

  // Total area for map year selector
  const totalAreaHa = fields.features.reduce((sum, f) => sum + (f.properties.areaHa || 0), 0);

  // Kest: w-full (mitte 100vw), sest 100vw sisaldab kerimisriba laiust ja lükkab parema serva aknast välja.
  return (
    <div className="relative flex h-screen w-full flex-col overflow-hidden bg-background">
      <SupportBanner user={user} onLogout={onLogout} />
      <LicenseBanner user={user} />
      <LoadErrorNotice />
      {/* Top Header */}
      <Header 
        masterFields={masterFields}
        parties={parties}
        operatorFilter={operatorFilter}
        onOperatorFilterChange={setOperatorFilter}
        mainView={mainView}
        onChangeMainView={changeMainView}
        theme={theme}
        onToggleTheme={handleToggleTheme}
        dbConnected={dbConnected}
        currentUser={user}
        onChangePassword={() => setIsChangePasswordOpen(true)}
        onOpenAiConnection={() => setIsAiConnectionOpen(true)}
        onOpenPersonalCode={user.priaEnabled ? () => setPersonalCodeOpen(true) : undefined}
        onOpenUsers={user.isAdmin ? () => setIsUsersAdminOpen(true) : undefined}
        onOpenWeatherCredential={user.isAdmin && hasModule(user, 'WEATHER') ? () => setIsWeatherCredentialOpen(true) : undefined}
        onLogout={onLogout}
        showWeather={hasModule(user, 'WEATHER')}
        onOpenGuide={() => openGuide()}
        guideOpen={mainView === 'guide'}
        onOpenSummary={openSummary}
        summaryOpen={mainView === 'summary'}
        onOpenReleaseNotes={handleOpenReleaseNotes}
        hasUnreadReleaseNotes={releaseNotesData.hasUnread}
      />

      {mainView === 'seasons' && (
        <Suspense fallback={null}>
          <SeasonManagerModal
            isOpen={true}
            seasons={seasons}
            masterFields={masterFields}
            selectedYear={selectedYear}
            onUpdateSeason={handleUpdateSeason}
            onCloseSeason={handleCloseSeason}
            onReopenSeason={handleReopenSeason}
            onCreateSeason={handleCreateSeason}
          />
        </Suspense>
      )}

      {mainView === 'fields' && (
        <Suspense fallback={null}>
          <FieldsTableView
            masterFields={operatorMasterFields}
            selectedYear={selectedYear}
            onSelectYear={setSelectedYear}
            seasons={seasons}
            baseMap={visibility.baseMap}
            onUpdateField={handleUpdateMasterField}
            onDeleteField={handleDeleteMasterField}
            onEditField={(id) => setEditFieldId(Number(id))}
            onOpenUpload={user.isAdmin ? () => setIsUploadOpen(true) : undefined}
            onOpenSoilUpload={user.isAdmin ? () => setIsSoilUploadOpen(true) : undefined}
            onOpenFieldBookUpload={user.isAdmin ? () => setIsFieldBookUploadOpen(true) : undefined}
            parties={parties}
            onOpenParties={() => setIsPartiesModalOpen(true)}
            crops={crops}
            onOpenCrops={() => setIsCropsModalOpen(true)}
            soilSamples={soilSamples}
            weatherEnabled={hasModule(user, 'WEATHER')}
            onSoilSampleUpdated={handleSoilSampleUpdated}
            onStartSoilDraw={handleStartSoilDraw}
            onRestrictionsUpdated={refreshMasterFields}
          />
        </Suspense>
      )}

      {mainView === 'rotation' && (
        <Suspense fallback={null}>
          <FieldManagerModal
            isOpen={true}
            masterFields={operatorMasterFields}
            selectedYear={selectedYear}
            onSelectYear={setSelectedYear}
            baseMap={visibility.baseMap}
            onUpdateField={handleUpdateMasterField}
            onEditField={(id) => setEditFieldId(Number(id))}
            seasons={seasons}
            onOpenSeasonManager={() => changeMainView('seasons')}
            crops={crops}
          />
        </Suspense>
      )}

      {mainView === 'crops' && (
        <Suspense fallback={null}>
          <CropRegisterModal
            isOpen={true}
            isFullPage={true}
            onClose={() => changeMainView('map')}
            crops={crops}
            onSaveCrop={handleSaveCrop}
            onDeleteCrop={handleDeleteCrop}
            masterFields={operatorMasterFields}
            selectedYear={selectedYear}
            seasons={seasons}
            onSelectYear={setSelectedYear}
          />
        </Suspense>
      )}

      {mainView === 'works' && (
        <Suspense fallback={null}>
          <WorksTabs
            year={selectedYear}
            availableYears={availableYears}
            onSelectYear={setSelectedYear}
            user={user}
            onUserChange={onUserChange}
            tab={worksTab}
            onTabChange={setWorksTab}
            onOpenWork={(id) => setWorkDialog({ id, year: selectedYear })}
            priaReloadKey={priaReloadKey}
            board={
              <FieldWorksBoard
                year={selectedYear}
                onSelectYear={setSelectedYear}
                availableYears={availableYears}
                seasons={seasons}
                masterFields={operatorMasterFields}
                crops={crops}
                parties={parties}
                vehicles={rawVehicles.map((v) => ({ id: v.id, name: v.name }))}
                implementsList={implementsList.map((i) => ({ id: i.id, name: i.name }))}
                onOpenWorkRegister={() => setIsWorkRegisterOpen(true)}
                onEditField={(id) => setEditFieldId(Number(id))}
                canManageFinance={user.isAdmin || user.isFinanceManager}
                telemetryEnabled={modules.telemetry}
                initialSearch={worksSearch}
                onInitialSearchConsumed={clearWorksSearch}
              />
            }
          />
        </Suspense>
      )}

      {mainView === 'fleet' && (
        <VehicleTracker
          canManageFinance={user.isAdmin || user.isFinanceManager}
          isAdmin={user.isAdmin}
          isOpen={true}
          vehicles={rawVehicles}
          implementsList={implementsList}
          devices={devices}
          enrichedVehicles={vehicles}
          selectedVehicle={selectedVehicle}
          onSelectVehicle={setSelectedVehicle}
          onFocusVehicle={handleFocusVehicle}
          onAssignDevice={handleAssignDevice}
          onAssignImplement={handleAssignImplement}
          onRegisterChanged={refreshLinks}
          onAddVehicle={handleAddVehicle}
          onUpdateVehicle={handleUpdateVehicle}
          onDeleteVehicle={handleDeleteVehicle}
          onAddImplement={handleAddImplement}
          onUpdateImplement={handleUpdateImplement}
          onDeleteImplement={handleDeleteImplement}
          onAddDevice={handleAddDevice}
          onUpdateDevice={handleUpdateDevice}
          onDeleteDevice={handleDeleteDevice}
          telemetryEnabled={modules.telemetry}
          onOpenFieldWork={openFieldWork}
        />
      )}

      {mainView === 'infrastructure' && (
        <Suspense fallback={null}>
          <PoiManagerModal
            isOpen={true}
            onClose={() => changeMainView('map')}
            pois={pois}
            onAddPoi={handleAddPoi}
            onUpdatePoi={handleUpdatePoi}
            onDeletePoi={handleDeletePoi}
            onFocusPoi={(poi) => {
              handleFocusPoi(poi);
              changeMainView('map');
            }}
            onStartPickLocation={(draft) => {
              handleStartPickLocation(draft);
            }}
            initialDraft={poiDraft}
            initialCoords={newPoiCoords}
          />
        </Suspense>
      )}

      {mainView === 'parties' && (
        <Suspense fallback={null}>
          <RelatedPartiesModal
            canManageFinance={user.isAdmin || user.isFinanceManager}
            isOpen={true}
            isFullPage={true}
            onClose={() => changeMainView('map')}
            parties={parties}
            onSaveParty={handleSaveParty}
            onDeleteParty={handleDeleteParty}
            masterFields={masterFields}
            vehicles={vehicles}
            selectedYear={selectedYear}
          />
        </Suspense>
      )}

      {mainView === 'stock' && (
        <Suspense fallback={null}>
          <ArticlesView
            selectedYear={selectedYear}
            onSelectYear={setSelectedYear}
            seasons={seasons}
            canManageFinance={user.isAdmin || user.isFinanceManager}
            isAdmin={user.isAdmin}
            initialWarehouseId={articlesWarehouseId}
            onInitialWarehouseConsumed={clearArticlesWarehouse}
          />
        </Suspense>
      )}

      {mainView === 'summary' && (
        <Suspense fallback={null}>
          <MorningSummaryView onNavigate={openSummaryLink} refreshKey={summaryRefreshKey} />
        </Suspense>
      )}

      {mainView === 'guide' && guideRoute && (
        <Suspense fallback={null}>
          <GuideView route={guideRoute} hasModule={guideHasModule} />
        </Suspense>
      )}

      {mainView === 'weather' && hasModule(user, 'WEATHER') && (
        <Suspense fallback={null}>
          <WeatherView />
        </Suspense>
      )}

      {/* Main Map View (peidetud, mitte eemaldatud, et kaardi seis säiliks) */}
      <div className={cn('relative w-full flex-1', belowHeaderHeightClass)} style={mainView !== 'map' ? { display: 'none' } : undefined}>
        {dbError && (
          <Alert tone="error" role="alert" className="absolute top-3 left-1/2 z-1500 max-w-[min(640px,calc(100%-32px))] -translate-x-1/2 bg-card bg-linear-to-b from-destructive/12 to-destructive/12 shadow-dialog">
            Andmebaasiga ei saa ühendust — andmeid ei kuvata. Värskenda lehte või proovi hiljem uuesti.
          </Alert>
        )}
        <MapView
          selectedFieldCard={selectedField ? (
            <Suspense fallback={null}>
            <FieldMapCard
              field={selectedField}
              onClose={handleCloseFieldDetails}
              onOpenWorks={(f) => {
                setSelectedYear(f.properties.year ?? selectedYear);
                setWorksSearch(f.properties.name);
                setSelectedFieldId(null);
                changeMainView('works');
              }}
              onEditField={setEditFieldId}
              ndviDate={visibility.satellite ? satelliteDate : null}
            />
          </Suspense>
          ) : null}
          onOpenWarehouse={openWarehouse}
          onFieldContextMenu={openFieldMenu}
          visibility={visibility}
          fields={fields}
          selectedField={selectedField}
          onSelectField={handleSelectField}
          vehicles={vehicles}
          selectedVehicle={selectedVehicle}
          onSelectVehicle={setSelectedVehicle}
          cultivationPass={cultivationPass}
          vehicleTracks={visibleVehicleTracks}
          pois={pois}
          selectedPoi={selectedPoi}
          onSelectPoi={setSelectedPoi}
          soilDraw={soilDraw ? {
            sampleId: soilDraw.sample.id,
            label: soilDraw.sample.sampleName ?? `Proov ${soilDraw.sample.sampleNumber}`,
            points: soilDraw.points,
            leavesField: soilDraw.points.length > 0 && geometryLeavesField(toSoilGeometry(soilDraw.points)!, soilDraw.field),
            saving: soilDraw.saving
          } : null}
          onSoilDrawClick={(p) => setSoilDraw((d) => (d && !d.saving ? { ...d, points: [...d.points, p] } : d))}
          onSoilDrawUndo={() => setSoilDraw((d) => (d && !d.saving ? { ...d, points: d.points.slice(0, -1) } : d))}
          onSoilDrawFinish={handleSoilDrawFinish}
          onSoilDrawCancel={() => endSoilDraw(true)}
          isAddPoiMode={isAddPoiMode}
          onMapClickAddPoi={handleMapClickAddPoi}
          onCancelAddPoi={handleCancelPickLocation}
          focusedTarget={focusedTarget}
          fitBoundsTrigger={fitBoundsTrigger}
          selectedCropFilter={selectedCropFilter}
          vehicleFilter="all"
          soilSamples={soilSamples}
          photos={visibleMapPhotos}
          onOpenPhoto={setPhotoViewer}
          soilMetric={soilMetric}
          satelliteProduct={satelliteProduct}
          onSelectSatelliteProduct={setSatelliteProduct}
          satelliteDate={satelliteDate}
          onSelectSatelliteDate={setSatelliteDate}
          satellitePanelHost={satellitePanelHost}
        />

        {/* Top-Left Stack: Season / Year Switcher (with integrated Crop Legend) and Field Details below it */}
        <div className={cn(MAP_STACK_CLASS, 'map-top-left-stack top-0 left-0 max-h-[calc(100vh-8px)] w-94 items-start [&>*]:static!')}>
          <MapYearSelector 
            selectedYear={selectedYear}
            onSelectYear={setSelectedYear}
            availableYears={availableYears}
            fields={fields}
            totalAreaHa={totalAreaHa}
            selectedCropFilter={selectedCropFilter}
            onSelectCropFilter={setSelectedCropFilter}
            seasons={seasons}
          />

        </div>

        {/* Paremal üleval: kaardikihid ja nende all satelliidipildi paneel (MapView portaal) */}
        <div className={cn(MAP_STACK_CLASS, 'map-top-right-stack top-0 right-0 max-h-full w-89 max-w-[calc(100vw-8px)] items-end [&>:empty]:hidden')}>
          <LayerControl
            visibility={visibility}
            onToggleLayer={handleToggleLayer}
            onSelectBaseMap={handleSelectBaseMap}
            onFitAll={handleFitAll}
            soilSampleCount={soilSamples.length}
            photoCount={visibleMapPhotos.length}
            soilFieldCount={new Set(soilSamples.map((s) => s.fieldCode)).size}
            soilMetric={soilMetric}
            onSelectSoilMetric={setSoilMetric}
            vehicles={vehicles}
            simulatedVehicleId={simulatedVehicleId}
            onToggleVehicleSimulator={handleToggleVehicleSimulator}
            trackVehicleIds={trackVehicleIds}
            isLoadingVehicleTracks={isLoadingVehicleTracks}
            hiddenTrackVehicleIds={hiddenTrackVehicleIds}
            onToggleTrackVisibility={handleToggleTrackVisibility}
            modules={modules}
          />
          <div ref={setSatellitePanelHost} className="w-full" />
        </div>

        {/* Bottom Floating Telemetry & Cultivation Scrubber Panel */}
        {modules.telemetry && visibility.cultivation && simulatedVehicleId && (
          <CultivationControl 
            pass={cultivationPass}
            isPlaying={isPlaying}
            onTogglePlay={handleTogglePlay}
            onReset={handleReset}
            progressPct={progressPct}
            onSeek={handleSeek}
            playbackSpeed={playbackSpeed}
            onSpeedChange={handleSpeedChange}
            workingWidthM={workingWidthM}
            selectedStartTime={selectedStartTime}
            onStartTimeChange={handleStartTimeChange}
            telemetryHours={telemetryHours}
            onHoursChange={setTelemetryHours}
            loadedPointCount={simTrackPointCount}
            isLoading={isLoadingSimTrack}
            simTimeMode={simTimeMode}
            onSimTimeModeChange={setSimTimeMode}
            customDate={simCustomDate}
            onCustomDateChange={setSimCustomDate}
            customTime={simCustomTime}
            onCustomTimeChange={setSimCustomTime}
            durationHours={simDurationHours}
            onDurationHoursChange={setSimDurationHours}
            currentImplement={detectedImplement}
            lastActiveAt={activeSimVehicle?.lastActiveAt || trackedTarget?.device?.lastUpdate}
            onJumpToLastActive={handleJumpToLastActive}
          />
        )}
      </div>

      {/* Modals */}
      {/* Põllu muutmine kaardi põllukastist ("Muuda põldu") */}
      {editFieldMaster && (
        <Suspense fallback={null}>
          <FieldEditDialog
            field={editFieldMaster}
            selectedYear={selectedYear}
            seasons={seasons}
            parties={parties}
            onOpenParties={() => setIsPartiesModalOpen(true)}
            crops={crops}
            onOpenCrops={() => setIsCropsModalOpen(true)}
            onUpdateField={handleUpdateMasterField}
            onClose={closeEditField}
            soilSamples={soilSamples}
            weatherEnabled={hasModule(user, 'WEATHER')}
            onSoilSampleUpdated={handleSoilSampleUpdated}
            onStartSoilDraw={handleStartSoilDraw}
            initialSoilSampleId={reopenSoilSampleId}
            onRestrictionsUpdated={refreshMasterFields}
          />
        </Suspense>
      )}

      {fieldMenu && (
        <Suspense fallback={null}>
          <FieldContextMenu
            key={`${fieldMenu.field.properties.id}-${fieldMenu.point.x}-${fieldMenu.point.y}`}
            field={fieldMenu.field}
            point={fieldMenu.point}
            masterField={masterFields.find((f) => String(f.id) === String(fieldMenu.field.properties.id)) ?? null}
            seasons={seasons}
            onAddEntry={openEntryDialog}
            onClose={closeFieldMenu}
          />
        </Suspense>
      )}

      {/* Kande lisamine kaardi kontekstimenüüst */}
      {entryDialog && workRefs && (
        <Suspense fallback={null}>
          <FieldWorkEntryDialog
            work={entryDialog.work}
            entry={entryDialog.entry}
            fieldLabel={entryDialog.fieldLabel}
            fieldAreaHa={entryDialog.fieldAreaHa}
            workers={workDialogWorkers}
            vehicles={rawVehicles.map((v) => ({ id: v.id, name: v.name }))}
            implementsList={implementsList.map((i) => ({ id: i.id, name: i.name }))}
            articles={workRefs.articles}
            telemetryEnabled={modules.telemetry}
            canManageFinance={user.isAdmin || user.isFinanceManager}
            onArticlesChanged={() => { void trackLoad('articles', 'artiklid', () => api.getArticles(), (articles) => setWorkRefs((r) => (r ? { ...r, articles } : r))); }}
            onClose={closeEntryDialog}
            onSaved={() => {
              setEntryDialog(null);
            }}
          />
        </Suspense>
      )}

      {/* Töö aken PRIA vahelehelt ja sõidu aknast: avaneb samas vaates */}
      {workDialog && (
        <Suspense fallback={null}>
          <FieldWorkDialog
            key={workDialog.id}
            workId={workDialog.id}
            year={workDialog.year}
            seasons={seasons}
            masterFields={masterFields}
            crops={crops}
            parties={parties}
            vehicles={rawVehicles.map((v) => ({ id: v.id, name: v.name }))}
            implementsList={implementsList.map((i) => ({ id: i.id, name: i.name }))}
            canManageFinance={user.isAdmin || user.isFinanceManager}
            telemetryEnabled={modules.telemetry}
            onClose={() => { setWorkDialog(null); bumpSummary(); }}
            onChanged={() => { setPriaReloadKey((k) => k + 1); bumpSummary(); }}
          />
        </Suspense>
      )}

      <DeferredMount when={isUploadOpen}>
        <FieldUploadModal
          isOpen={isUploadOpen}
          onClose={() => setIsUploadOpen(false)}
          onFieldsImported={handleFieldsImported}
          masterFields={masterFields}
          seasons={seasons}
          parties={parties}
          availableYears={availableYears}
          defaultYear={selectedYear}
        />
      </DeferredMount>

      {photoViewer && (
        <MapPhotoViewer photo={photoViewer} onClose={() => { setPhotoViewer(null); setPhotosVersion((v) => v + 1); }} onOpenOwner={() => openPhotoOwner(photoViewer)} />
      )}

      <DeferredMount when={isSoilUploadOpen}>
        <SoilSampleUploadModal
          isOpen={isSoilUploadOpen}
          onClose={() => setIsSoilUploadOpen(false)}
          onSamplesImported={handleSoilSamplesImported}
          fieldNamesByCode={soilFieldNames}
        />
      </DeferredMount>

      <DeferredMount when={isFieldBookUploadOpen}>
        <FieldBookUploadModal
          isOpen={isFieldBookUploadOpen}
          onClose={() => setIsFieldBookUploadOpen(false)}
          onImported={() => {
            void refreshMasterFields();
            void refreshSeasons();
            void trackLoad('parties', 'isikud', api.getParties, setParties);
          }}
          masterFields={masterFields}
          parties={parties}
          seasons={seasons}
        />
      </DeferredMount>

      <DeferredMount when={isPartiesModalOpen}>
        <RelatedPartiesModal
          canManageFinance={user.isAdmin || user.isFinanceManager}
          isOpen={isPartiesModalOpen}
          onClose={() => setIsPartiesModalOpen(false)}
          parties={parties}
          onSaveParty={handleSaveParty}
          onDeleteParty={handleDeleteParty}
          masterFields={masterFields}
          vehicles={vehicles}
          selectedYear={selectedYear}
        />
      </DeferredMount>

      <DeferredMount when={isWorkRegisterOpen}>
        <WorkRegisterModal isOpen={isWorkRegisterOpen} onClose={() => setIsWorkRegisterOpen(false)} />
      </DeferredMount>

      <DeferredMount when={isCropsModalOpen}>
        <CropRegisterModal
          isOpen={isCropsModalOpen}
          onClose={() => setIsCropsModalOpen(false)}
          crops={crops}
          onSaveCrop={handleSaveCrop}
          onDeleteCrop={handleDeleteCrop}
          masterFields={operatorMasterFields}
          selectedYear={selectedYear}
        />
      </DeferredMount>

      <PersonalCodeDialog open={personalCodeOpen} onOpenChange={setPersonalCodeOpen} masked={user.personalCodeMasked} country={user.personalCodeCountry}
        onSaved={(personalCodeMasked, personalCodeCountry) => onUserChange({ ...user, personalCodeMasked, personalCodeCountry })} />
      <ChangePasswordModal isOpen={isChangePasswordOpen} onClose={() => setIsChangePasswordOpen(false)} />
      <AiConnectionModal isOpen={isAiConnectionOpen} onClose={() => setIsAiConnectionOpen(false)} />
      <WeatherCredentialModal isOpen={isWeatherCredentialOpen} onClose={() => setIsWeatherCredentialOpen(false)} readOnly={!!user.supportView} />
      <DeferredMount when={isUsersAdminOpen}>
        <UsersAdminModal isOpen={isUsersAdminOpen} onClose={() => setIsUsersAdminOpen(false)} currentUserId={user.id} readOnly={!!user.supportView} />
      </DeferredMount>
      <DeferredMount when={isReleaseNotesOpen}>
        <ReleaseNotesModal
          isOpen={isReleaseNotesOpen}
          onClose={() => setIsReleaseNotesOpen(false)}
          releases={releaseNotesData.releases}
          loading={releaseNotesData.loading}
          receiveReleaseNotes={releaseNotesData.receiveReleaseNotes}
          readOnly={!!user.supportView}
          onToggleEmailPreference={handleToggleReleaseNotesEmail}
        />
      </DeferredMount>
    </div>
  );
};
