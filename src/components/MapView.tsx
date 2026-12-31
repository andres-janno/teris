// src/components/MapView.tsx
import { UNDETERMINED_CROP_COLOR, DEFAULT_VEHICLE_COLOR, LAYER_SWATCH } from '../lib/dataColors';
import React, { useEffect, useRef, useCallback, useState } from 'react';
import L from 'leaflet';
import proj4 from 'proj4';
import type { LayerVisibility, VehicleDisplayFilter } from '../types/map';
import type { FieldCollection, FieldFeature } from '../types/field';
import type { Vehicle } from '../types/vehicle';
import type { CultivationPass } from '../types/telemetry';
import type { PointOfInterest } from '../types/poi';
import type { SoilSample, SoilSampleMetricKey } from '../types/soilSample';
import { getSoilMetricColor, getSoilMetricValue, SOIL_METRIC_CONFIG } from '../types/soilSample';
import { BASE_MAPS, DRAINAGE_PLANS_WMS, drainagePlanLayersFor, MAAAMET_CADASTRE_WMS, resolveDrainagePlansUrl, RESTRICTION_WMS, wmsLayersFor } from '../services/maaAmetLayers';
import { COPYRIGHT_TEXT } from '../copyright';
import { createVehicleIcon, createPoiIcon, isVehicleRecentlyActive } from './MapMarkers';
import { getVisibleElementsBounds, getBoundingBox, getGeometryLabelPoint, getGeometriesLabelPoint } from '../services/geometryEngine';
import { getCropColor } from '../services/cropColors';
import { formatTimeAgo } from '../services/dateFormat';
import { api } from '../services/api';
import { startLoad } from '../services/backgroundLoad';
import { RADAR_RATE_SCALE } from '../services/radarScale';
import { createSatelliteLayer, type ClipField, type SatelliteProductId } from '../services/satelliteLayer';
import { SatellitePanel } from './SatellitePanel';
import { Badge, Button, Card, ProgressBar, cn } from './ui';
import { geometryLatLngs, SOIL_LAB_LABEL } from '../services/soilSampleFields';
import { escapeHtml } from '../lib/escapeHtml';
import type { MapPhotoDto } from '../services/attachmentTypes';
import { clusterPhotos } from '../services/photoClusters';
import { fuelText, rpmText } from '../services/fleet';
import { popupShift } from '../services/popupPan';
import { buildPhotoPopup } from './attachments/mapPhotoPopup';
import { formatDecimal } from '../services/units';

/** Kaardi kohal olevate ujuvpaneelide (hooaeg, kaardikihid, satelliit) kastid ekraanil. */
const floatingPanelBoxes = () =>
  [...document.querySelectorAll('.map-top-left-stack > *, .map-top-right-stack > *')].map((n) => n.getBoundingClientRect());

const NO_VEHICLE_TRACKS: CultivationPass[] = [];
const NO_PHOTOS: MapPhotoDto[] = [];

const CAMERA_SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z"/><circle cx="12" cy="13" r="3"/></svg>';
// Kihi ikoon: kaamera, rühma korral arv nurgas (andmevärv LAYER_SWATCH.photos; Leafleti HTML, Tailwindi klassid skaneeritakse sellest failist)
const photoIcon = (count: number): L.DivIcon => L.divIcon({
  className: 'border-0 bg-transparent',
  iconSize: [36, 36],
  iconAnchor: [18, 18],
  html: `<div class="relative flex size-9 items-center justify-center rounded-full border-2 border-white text-white shadow-md" style="background:${LAYER_SWATCH.photos}">${CAMERA_SVG}${count > 1 ? `<span class="absolute -right-1.5 -top-1.5 min-w-4 rounded-full bg-white px-1 text-center text-2xs font-semibold text-black">${count}</span>` : ''}</div>`
});

// Kihid, mille sisse/välja lülitamisel kaart mahutatakse nähtavatele elementidele
const AUTO_FIT_LAYERS = ['fields', 'cultivation', 'soilSamples', 'vehicles', 'poi', 'photos', 'photosMonitoring', 'photosFleet'] as const;

// Mandri-Eesti ja saared (sajuradari sisselülitamisel kuvatakse kogu Eesti)
const ESTONIA_BOUNDS = L.latLngBounds([57.5, 21.7], [59.75, 28.25]);

const SATELLITE_LOAD_TIMEOUT_MS = 10_000;
// Põllu- ja massiivinumbreid näidatakse alates sellest suurendusest (väiksemal kattuksid need üksteisega)
const FIELD_NUMBER_MIN_ZOOM = 12;

interface MapViewProps {
  visibility: LayerVisibility;
  fields: FieldCollection;
  selectedField: FieldFeature | null;
  onSelectField: (field: FieldFeature | null) => void;
  vehicles: Vehicle[];
  selectedVehicle?: Vehicle | null;
  onSelectVehicle: (vehicle: Vehicle | null) => void;
  cultivationPass: CultivationPass;
  vehicleTracks?: CultivationPass[];
  pois: PointOfInterest[];
  selectedPoi?: PointOfInterest | null;
  onSelectPoi: (poi: PointOfInterest | null) => void;
  isAddPoiMode: boolean;
  onMapClickAddPoi: (coords: [number, number]) => void;
  onCancelAddPoi: () => void;
  focusedTarget: {
    coords: [number, number];
    bounds?: [[number, number], [number, number]];
    zoom?: number
  } | null;
  fitBoundsTrigger?: number;
  selectedCropFilter?: string | null;
  vehicleFilter?: VehicleDisplayFilter;
  soilSamples?: SoilSample[];
  photos?: MapPhotoDto[];
  onOpenPhoto?: (photo: MapPhotoDto) => void;
  // Mullaproovi asukoha joonistamine (punkt või joon)
  soilDraw?: { sampleId: number; label: string; points: [number, number][]; leavesField: boolean; saving?: boolean } | null;
  onSoilDrawClick?: (latLng: [number, number]) => void;
  onSoilDrawUndo?: () => void;
  onSoilDrawFinish?: () => void;
  onSoilDrawCancel?: () => void;
  soilMetric?: SoilSampleMetricKey;
  satelliteProduct: SatelliteProductId;
  onSelectSatelliteProduct: (product: SatelliteProductId) => void;
  satelliteDate: string | null;
  onSelectSatelliteDate: (date: string | null) => void;
  /** Satelliidipildi paneeli koht (kaardikihtide kasti all) */
  satellitePanelHost?: HTMLElement | null;
  /** Huvipunkti hüpikaknast lao laoseisu avamine */
  onOpenWarehouse?: (warehouseId: string) => void;
  /** Põllul parem hiireklõps: kontekstimenüü avamine (ekraani koordinaadid) */
  onFieldContextMenu?: (field: FieldFeature, point: { x: number; y: number }) => void;
  /** Valitud põllu infokast: kuvatakse kaardil põllu juures ja liigub kaardiga kaasa */
  selectedFieldCard?: React.ReactNode;
}

export const MapView: React.FC<MapViewProps> = ({
  visibility,
  fields,
  selectedField,
  onSelectField,
  vehicles,
  onSelectVehicle,
  cultivationPass,
  vehicleTracks = NO_VEHICLE_TRACKS,
  pois,
  onSelectPoi,
  isAddPoiMode,
  onMapClickAddPoi,
  onCancelAddPoi,
  focusedTarget,
  fitBoundsTrigger,
  selectedCropFilter,
  vehicleFilter = 'active',
  soilSamples = [],
  photos = NO_PHOTOS,
  onOpenPhoto,
  soilDraw = null,
  onSoilDrawClick,
  onSoilDrawUndo,
  onSoilDrawFinish,
  onSoilDrawCancel,
  soilMetric = 'ph',
  satelliteProduct,
  onSelectSatelliteProduct,
  satelliteDate,
  onSelectSatelliteDate,
  satellitePanelHost,
  onOpenWarehouse,
  onFieldContextMenu,
  selectedFieldCard
}) => {
  const mapContainerRef = useRef<HTMLDivElement>(null);
  // Põllu infokasti ankur: klõpsatud koht (muidu põllu keskpunkt) ja selle asukoht ekraanil
  const fieldClickLatLngRef = useRef<L.LatLng | null>(null);
  const fieldCardRef = useRef<HTMLDivElement>(null);
  const [fieldCardPos, setFieldCardPos] = useState<{ left: number; top: number; below: boolean } | null>(null);
  // Kaart on teiste vaadete ajal peidus (display: none, suurus 0×0). Peidetud kaardile Leaflet
  // õiget vaadet arvutada ei saa — mahutamine/fookus jäetakse ootele ja tehakse nähtavaks muutumisel.
  const isMapVisible = () => (mapContainerRef.current?.clientWidth ?? 0) > 0 && (mapContainerRef.current?.clientHeight ?? 0) > 0;
  const pendingFitAllRef = useRef(false);
  const pendingFocusRef = useRef<typeof focusedTarget>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);

  // Layer refs
  const baseMapLayerRef = useRef<L.TileLayer | null>(null);
  const cadastreLayerRef = useRef<L.TileLayer.WMS | null>(null);
  const fieldsLayerGroupRef = useRef<L.GeoJSON | null>(null);
  // Kontekstimenüü käsitleja viitena, et põllukihti ei joonistataks iga renderduse järel uuesti
  const onFieldContextMenuRef = useRef(onFieldContextMenu);
  onFieldContextMenuRef.current = onFieldContextMenu;
  // Joonistamise ajal lisab põllu klikk punkti, mitte ei ava põllu kasti
  const soilDrawSampleId = soilDraw?.sampleId;
  const soilDrawActiveRef = useRef(false);
  soilDrawActiveRef.current = !!soilDraw;
  const onSoilDrawClickRef = useRef(onSoilDrawClick);
  onSoilDrawClickRef.current = onSoilDrawClick;
  const soilDrawLayerRef = useRef<L.LayerGroup | null>(null);
  const fieldNumbersLayerRef = useRef<L.LayerGroup | null>(null);
  const vehiclesLayerGroupRef = useRef<L.LayerGroup | null>(null);
  const cultivationLayerGroupRef = useRef<L.LayerGroup | null>(null);
  const vehicleTracksLayerGroupRef = useRef<L.LayerGroup | null>(null);
  const radarOverlayRef = useRef<L.ImageOverlay | null>(null);
  // Eelmine sajuradari olek: kaart mahutatakse Eestile ainult kasutaja sisselülitamisel, mitte lehe laadimisel
  const prevWeatherRadarRef = useRef(visibility.weatherRadar);
  const [radarFrames, setRadarFrames] = useState<{ time: string; imageUrl: string }[]>([]);
  const [radarFrameIdx, setRadarFrameIdx] = useState(0);
  const [radarError, setRadarError] = useState<string | null>(null);
  const satelliteLayerRef = useRef<L.GridLayer | null>(null);
  // Satelliidipilt ainult põldude piirides (põldudeta plaate ei laadita)
  const [satelliteFieldsOnly, setSatelliteFieldsOnly] = useState(true);
  // Viimati täielikult laaditud satelliidipilt kujul "toode|kuupäev" (animatsioon ootab selle järel)
  const [satelliteLoaded, setSatelliteLoaded] = useState<string | null>(null);
  const satelliteClipFields = React.useMemo<ClipField[]>(
    () => fields.features.flatMap((f) => {
      const polygons = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
      const outer = polygons.flatMap((p) => p[0] ?? []);
      if (!outer.length) return [];
      return [{ bounds: L.latLngBounds(outer.map(([lng, lat]) => L.latLng(lat, lng))), polygons }];
    }),
    [fields]
  );
  // Kaardi eksemplar satelliidipaneelile (kaardivaade pilvevaba otsingu jaoks)
  const [mapInstance, setMapInstance] = useState<L.Map | null>(null);
  const poiLayerGroupRef = useRef<L.LayerGroup | null>(null);
  const soilSampleLayerGroupRef = useRef<L.LayerGroup | null>(null);
  const photoLayerGroupRef = useRef<L.LayerGroup | null>(null);
  const [mapZoom, setMapZoom] = useState(13);

  // Mouse coords indicator
  const coordsDisplayRef = useRef<HTMLDivElement>(null);

  // Kõik mullaproovi punktid massiivi (fieldCode) uusimast proovivõtu aastast -
  // ühel massiivil võib olla mitu punkti (nt 5-10 GPS-koordinaati ruudustiku
  // järgi), mistõttu grupeerime massiivi + uusima aasta järgi, mitte üheks
  // punktiks. Kasutab nii põldude täitevärvi (keskmine) kui proovipunktide kihti.
  const latestByFieldCode = React.useMemo(() => {
    const latestYear = new Map<string, number>();
    for (const s of soilSamples) {
      const y = latestYear.get(s.fieldCode);
      if (y === undefined || s.year > y) latestYear.set(s.fieldCode, s.year);
    }
    const grouped = new Map<string, SoilSample[]>();
    for (const s of soilSamples) {
      if (latestYear.get(s.fieldCode) !== s.year) continue;
      const arr = grouped.get(s.fieldCode);
      if (arr) arr.push(s);
      else grouped.set(s.fieldCode, [s]);
    }
    return grouped;
  }, [soilSamples]);

  const getFieldMetricAverage = React.useCallback(
    (fieldCode: string, metric: SoilSampleMetricKey): number | null => {
      const list = latestByFieldCode.get(fieldCode);
      if (!list || list.length === 0) return null;
      const values = list
        .map((s) => getSoilMetricValue(s, metric))
        .filter((v): v is number => v !== null && v !== undefined && !isNaN(v));
      if (values.length === 0) return null;
      return values.reduce((a, b) => a + b, 0) / values.length;
    },
    [latestByFieldCode]
  );

  // 1. Initialize Map
  useEffect(() => {
    if (!mapContainerRef.current || mapInstanceRef.current) return;

    // Center on fields in Viljandimaa / Tarvastu
    const map = L.map(mapContainerRef.current, {
      center: [58.138, 25.882],
      zoom: 13,
      zoomControl: false,
      attributionControl: true
    });

    map.attributionControl.setPrefix(`${COPYRIGHT_TEXT} | <a href="https://leafletjs.com" target="_blank" rel="noreferrer">Leaflet</a>`);
    L.control.zoom({ position: 'bottomright' }).addTo(map);
    L.control.scale({ imperial: false, metric: true, position: 'bottomleft' }).addTo(map);
    map.on('zoomend', () => setMapZoom(map.getZoom()));
    // Hüpik ei tohi jääda ujuvpaneelide (hooaeg, kaardikihid) alla; Leafleti enda autoPan paneele ei tunne, seega on see hüpikutel väljas
    map.on('popupopen', (e) => {
      const el = e.popup.getElement();
      if (!el) return;
      const { x, y } = popupShift(el.getBoundingClientRect(), map.getContainer().getBoundingClientRect(), floatingPanelBoxes());
      if (x || y) map.panBy([-x, -y]);
    });

    // Mouse coordinates tracker
    map.on('mousemove', (e) => {
      if (coordsDisplayRef.current) {
        const lat = e.latlng.lat.toFixed(5);
        const lng = e.latlng.lng.toFixed(5);

        let lestCoords = '';
        try {
          const [lestX, lestY] = proj4('EPSG:4326', 'EPSG:3301', [e.latlng.lng, e.latlng.lat]);
          lestCoords = ` | L-EST97: X ${Math.round(lestX)} Y ${Math.round(lestY)}`;
        } catch (err) {
          // ignore
        }

        coordsDisplayRef.current.innerText = `WGS84: ${lat}, ${lng}${lestCoords}`;
      }
    });

    // Create layer groups
    vehiclesLayerGroupRef.current = L.layerGroup().addTo(map);
    // Sajuradar põldude kohal, kuid markerite ja hüpikakende all; klikid lähevad läbi
    // Viirutus põldude kohal (overlayPane 400), markerite ja hüpikute all
    const hatchPane = map.createPane('restrictionHatchPane');
    hatchPane.style.zIndex = '420';
    hatchPane.style.pointerEvents = 'none';
    const radarPane = map.createPane('radarPane');
    radarPane.style.zIndex = '450';
    radarPane.style.pointerEvents = 'none';

    // Masinate valmis rajad enne taasesituse kihti, et simuleeritav rada jääks peale
    vehicleTracksLayerGroupRef.current = L.layerGroup().addTo(map);
    cultivationLayerGroupRef.current = L.layerGroup().addTo(map);
    poiLayerGroupRef.current = L.layerGroup().addTo(map);
    soilSampleLayerGroupRef.current = L.layerGroup().addTo(map);
    photoLayerGroupRef.current = L.layerGroup().addTo(map);
    soilDrawLayerRef.current = L.layerGroup().addTo(map);

    // Auto-fit all elements on initial load
    const initialBounds = getVisibleElementsBounds({
      visibility,
      fields,
      vehicles,
      cultivationPass,
      pois
    });

    if (initialBounds && !isMapVisible()) {
      pendingFitAllRef.current = true;
    } else if (initialBounds) {
      map.fitBounds(initialBounds, { padding: [25, 25], maxZoom: 18, animate: false });
      // Also ensure fitBounds after container layout settles
      setTimeout(() => {
        if (mapInstanceRef.current) {
          mapInstanceRef.current.invalidateSize();
          mapInstanceRef.current.fitBounds(initialBounds, { padding: [25, 25], maxZoom: 18, animate: false });
        }
      }, 50);
    }

    mapInstanceRef.current = map;
    setMapInstance(map);

    return () => {
      map.remove();
      mapInstanceRef.current = null;
      setMapInstance(null);
    };
  }, []);

  // Dedicated click listener for adding POI
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) return;

    const handleMapClick = (e: L.LeafletMouseEvent) => {
      if (soilDraw && onSoilDrawClick) {
        onSoilDrawClick([e.latlng.lat, e.latlng.lng]);
        return;
      }
      if (isAddPoiMode) {
        onMapClickAddPoi([e.latlng.lat, e.latlng.lng]);
      }
    };

    map.on('click', handleMapClick);
    return () => {
      map.off('click', handleMapClick);
    };
  }, [isAddPoiMode, onMapClickAddPoi, soilDraw, onSoilDrawClick]);

  // Joonistatava mullaproovi mustand
  useEffect(() => {
    const g = soilDrawLayerRef.current;
    if (!g) return;
    g.clearLayers();
    if (!soilDraw) return;
    if (soilDraw.points.length >= 2) {
      L.polyline(soilDraw.points, { color: '#ffffff', weight: 8, opacity: 0.9 }).addTo(g);
      L.polyline(soilDraw.points, { color: '#2563eb', weight: 4, dashArray: '6 6' }).addTo(g);
    }
    soilDraw.points.forEach((p) => L.circleMarker(p, { radius: 5, weight: 2, color: '#ffffff', fillColor: '#2563eb', fillOpacity: 1 }).addTo(g));
  }, [soilDraw]);

  // 2. Handle Base Map & Cadastre WMS
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) return;

    // Remove old base layer
    if (baseMapLayerRef.current) {
      map.removeLayer(baseMapLayerRef.current);
    }

    const baseConfig = BASE_MAPS[visibility.baseMap] || BASE_MAPS['maaamet-pohikaart'];

    const newBaseLayer = L.tileLayer(baseConfig.url, {
      tms: baseConfig.tms ?? false,
      attribution: baseConfig.attribution,
      maxZoom: baseConfig.maxZoom || 19,
      minZoom: baseConfig.minZoom || 5,
      subdomains: baseConfig.subdomains || []
    });

    newBaseLayer.addTo(map);
    baseMapLayerRef.current = newBaseLayer;

    // Cadastre WMS Layer
    if (visibility.cadastre) {
      if (!cadastreLayerRef.current) {
        cadastreLayerRef.current = L.tileLayer.wms(MAAAMET_CADASTRE_WMS.url, {
          layers: MAAAMET_CADASTRE_WMS.layers,
          format: MAAAMET_CADASTRE_WMS.format,
          transparent: MAAAMET_CADASTRE_WMS.transparent,
          version: MAAAMET_CADASTRE_WMS.version,
          attribution: MAAAMET_CADASTRE_WMS.attribution,
          maxZoom: MAAAMET_CADASTRE_WMS.maxZoom,
          minZoom: MAAAMET_CADASTRE_WMS.minZoom,
          zIndex: 300,
          opacity: 0.95
        });
      }
      if (!map.hasLayer(cadastreLayerRef.current)) {
        cadastreLayerRef.current.addTo(map);
      }
      if (typeof (cadastreLayerRef.current as any).bringToFront === 'function') {
        (cadastreLayerRef.current as any).bringToFront();
      }
    } else {
      if (cadastreLayerRef.current && map.hasLayer(cadastreLayerRef.current)) {
        map.removeLayer(cadastreLayerRef.current);
      }
    }
  }, [visibility.baseMap, visibility.cadastre]);

  // Piirangute ja maaparanduse WMS: üks kiht rühma kohta, alamkihid ühendatakse `layers` parameetrisse
  const restrictionWmsRef = useRef<Record<'restrictions' | 'drainage', L.TileLayer.WMS | null>>({ restrictions: null, drainage: null });
  const restrictionLayers = wmsLayersFor(visibility, 'restrictions');
  const drainageLayers = wmsLayersFor(visibility, 'drainage');
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) return;
    for (const [group, layers] of [['restrictions', restrictionLayers], ['drainage', drainageLayers]] as const) {
      const cur = restrictionWmsRef.current[group];
      if (!layers) { if (cur && map.hasLayer(cur)) map.removeLayer(cur); continue; }
      if (!cur) {
        restrictionWmsRef.current[group] = L.tileLayer.wms(RESTRICTION_WMS.url, { ...RESTRICTION_WMS, layers, zIndex: 290, opacity: RESTRICTION_WMS.opacity[group] }).addTo(map);
      } else {
        cur.setParams({ layers } as L.WMSParams);
        if (!map.hasLayer(cur)) cur.addTo(map);
      }
    }
  }, [restrictionLayers, drainageLayers, visibility.baseMap, mapInstance]);

  // Maaparanduse teostusjoonised (torustik): põldude värvi kohal (overlayPane 400), muidu kataks kultuuri värv torud; klõpsud lähevad läbi
  const drainagePlansRef = useRef<L.TileLayer.WMS | null>(null);
  const drainagePlanLayers = drainagePlanLayersFor(visibility);
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) return;
    const cur = drainagePlansRef.current;
    if (!drainagePlanLayers) { cur?.remove(); return; }
    if (!cur) {
      const pane = map.getPane('drainagePlansPane') ?? map.createPane('drainagePlansPane');
      pane.style.zIndex = '405';
      pane.style.pointerEvents = 'none';
      const layer = L.tileLayer.wms(DRAINAGE_PLANS_WMS.url, { ...DRAINAGE_PLANS_WMS, layers: drainagePlanLayers, pane: 'drainagePlansPane' }).addTo(map);
      drainagePlansRef.current = layer;
      // X-GIS vahetab teenuse aadressi; kehtiv aadress tuleb nende seadistusest
      void resolveDrainagePlansUrl().then((url) => { if (url !== DRAINAGE_PLANS_WMS.url) layer.setUrl(url); });
    } else {
      cur.setParams({ layers: drainagePlanLayers });
      if (!map.hasLayer(cur)) cur.addTo(map);
    }
  }, [drainagePlanLayers, mapInstance]);

  // Valitud põllu hooaja mahaarvatavad alad (veekaitsevöönd, väetamis-/taimekaitsekeeld) viirutatult
  const hatchLayerRef = useRef<L.GeoJSON | null>(null);
  const selectedSeasonId = selectedField?.properties.restrictions?.fieldSeasonId ?? null;
  const selectedComputedAt = selectedField?.properties.restrictions?.computedAt ?? null; // muutub ümberarvutusel → viirutus uuesti
  useEffect(() => {
    const map = mapInstanceRef.current;
    hatchLayerRef.current?.remove();
    hatchLayerRef.current = null;
    if (!map || !selectedSeasonId || !visibility.fields) return;
    const stop = startLoad('põllu piirangualad', () => api.getSeasonRestrictions(selectedSeasonId), (d) => {
      const deducted = d.geometries.filter((g) => g.kind === 'WATER_PROTECTION' || g.kind === 'FERTILIZER_PPP_BAN');
      if (!deducted.length) return;
      hatchLayerRef.current = L.geoJSON({ type: 'FeatureCollection', features: deducted.map((g) => ({ type: 'Feature', geometry: g.geometry, properties: {} })) } as any, {
        interactive: false,
        pane: 'restrictionHatchPane',
        style: { color: '#dc2626', weight: 1, dashArray: '3 3', fillColor: 'url(#restriction-hatch)', fillOpacity: 1 }
      }).addTo(map);
    });
    return () => { stop(); hatchLayerRef.current?.remove(); hatchLayerRef.current = null; };
  }, [selectedSeasonId, selectedComputedAt, visibility.fields, mapInstance]);

  // 3. Render PRIA Fields Layer
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) return;

    if (fieldsLayerGroupRef.current) {
      map.removeLayer(fieldsLayerGroupRef.current);
      fieldsLayerGroupRef.current = null;
    }

    if (!visibility.fields || !fields || !fields.features.length) return;

    const getFillColor = (feature: any): string => {
      if (visibility.soilSamples) {
        const avg = getFieldMetricAverage(feature.properties.fieldCode, soilMetric);
        return avg !== null ? getSoilMetricColor(soilMetric, avg) : UNDETERMINED_CROP_COLOR;
      }
      return feature.properties.cropColor || getCropColor(feature.properties.crop);
    };

    // Satelliidipildi peal näidatakse põlde peaaegu ainult piirjoontena, et pilt jääks nähtavaks
    const fillOpacityFor = (isSelected: boolean, matchesFilter: boolean, hover = false): number => {
      if (visibility.satellite) return hover || isSelected ? 0.15 : 0;
      if (hover) return 0.85;
      return isSelected ? 0.8 : (matchesFilter ? 0.65 : 0.12);
    };

    const geoJsonLayer = L.geoJSON(fields as any, {
      style: (feature: any) => {
        const isSelected = selectedField && selectedField.properties.id === feature.properties.id;
        const matchesFilter = !selectedCropFilter || feature.properties.crop === selectedCropFilter;

        return {
          color: isSelected ? '#ffffff' : (matchesFilter ? '#0f172a' : '#64748b'),
          weight: isSelected ? 3.5 : (matchesFilter ? 2.0 : 1.0),
          opacity: matchesFilter ? 0.95 : 0.35,
          fillColor: getFillColor(feature),
          fillOpacity: fillOpacityFor(!!isSelected, matchesFilter)
        };
      },
      onEachFeature: (feature: any, layer: L.Layer) => {
        const props = feature.properties;
        const cropColor = getFillColor(feature);

        // Hõljumisel põllu andmed (põllunumbrid kuvatakse eraldi kihina)
        layer.bindTooltip(`
          <div class="field-map-label">
            <div style="display: flex; align-items: center; gap: 6px; margin-bottom: 2px;">
              <span style="display: inline-block; width: 8px; height: 8px; border-radius: 50%; background-color: ${cropColor}; box-shadow: 0 0 4px ${cropColor};"></span>
              <strong>${props.name}</strong>
            </div>
            <div class="field-sub-label">${props.num ? `Nr ${props.num} &bull; ` : ''}${props.crop} &bull; ${formatDecimal(props.areaHa ?? 0)} ha</div>
            ${visibility.soilSamples ? (() => {
              const list = latestByFieldCode.get(props.fieldCode);
              const config = SOIL_METRIC_CONFIG[soilMetric];
              const avg = getFieldMetricAverage(props.fieldCode, soilMetric);
              const avgLabel = avg !== null ? `${Math.round(avg * 100) / 100} ${config.unit}` : 'andmed puuduvad';
              const countNote = list && list.length > 1 ? ` (keskmine ${list.length} punktist)` : '';
              return `<div class="field-sub-label">${config.label}: <strong>${avgLabel}</strong>${countNote}</div>`;
            })() : ''}
          </div>
        `, {
          sticky: true,
          direction: 'auto',
          className: 'custom-field-tooltip'
        });

        layer.on({
          click: (e) => {
            L.DomEvent.stopPropagation(e);
            if (soilDrawActiveRef.current) {
              const ll = (e as L.LeafletMouseEvent).latlng;
              if (ll) onSoilDrawClickRef.current?.([ll.lat, ll.lng]);
              return;
            }
            fieldClickLatLngRef.current = (e as L.LeafletMouseEvent).latlng ?? null;
            onSelectField(feature);
          },
          contextmenu: (e: L.LeafletMouseEvent) => {
            if (!onFieldContextMenuRef.current || soilDrawActiveRef.current) return;
            L.DomEvent.stopPropagation(e);
            L.DomEvent.preventDefault(e.originalEvent);
            onFieldContextMenuRef.current(feature, { x: e.originalEvent.clientX, y: e.originalEvent.clientY });
          },
          mouseover: (e) => {
            const l = e.target;
            l.setStyle({ fillOpacity: fillOpacityFor(false, true, true), weight: 3 });
          },
          mouseout: (e) => {
            const l = e.target;
            const isSelected = selectedField && selectedField.properties.id === feature.properties.id;
            const matchesFilter = !selectedCropFilter || feature.properties.crop === selectedCropFilter;
            l.setStyle({
              fillOpacity: fillOpacityFor(!!isSelected, matchesFilter),
              weight: isSelected ? 3.5 : (matchesFilter ? 2.0 : 1.0)
            });
          }
        });
      }
    });

    geoJsonLayer.addTo(map);
    fieldsLayerGroupRef.current = geoJsonLayer;
  }, [fields, visibility.fields, visibility.soilSamples, visibility.satellite, selectedField, selectedCropFilter, latestByFieldCode, getFieldMetricAverage, soilMetric]);

  // 3b. Põllu- ja massiivinumbrid (Põllud → Põllunumbrid / Massiivi numbrid). Väikse suurenduse korral peidus.
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) return;

    if (fieldNumbersLayerRef.current) {
      map.removeLayer(fieldNumbersLayerRef.current);
      fieldNumbersLayerRef.current = null;
    }
    const showFieldNums = visibility.fieldLabels;
    const showBlockNums = visibility.blockLabels;
    if (!visibility.fields || (!showFieldNums && !showBlockNums) || !fields?.features.length) return;

    const group = L.layerGroup();
    const addLabel = (point: [number, number], text: string, className: string) =>
      L.marker(point, {
        icon: L.divIcon({ className, html: `<span>${escapeHtml(text)}</span>`, iconSize: [0, 0] }),
        interactive: false,
        keyboard: false
      }).addTo(group);

    if (showFieldNums) {
      for (const feature of fields.features) {
        const num = feature.properties.num;
        const point = num ? getGeometryLabelPoint(feature.geometry) : null;
        if (point) addLabel(point, String(num), 'field-number-label');
      }
    }

    if (showBlockNums) {
      const byBlock = new Map<string, FieldFeature['geometry'][]>();
      for (const feature of fields.features) {
        const code = feature.properties.fieldCode;
        if (!code) continue;
        const list = byBlock.get(code);
        if (list) list.push(feature.geometry);
        else byBlock.set(code, [feature.geometry]);
      }
      // Kui ka põllunumbrid on sees, nihutatakse massiivi number veidi allapoole, et need ei kattuks
      const className = `field-number-label block-number-label${showFieldNums ? ' with-field-number' : ''}`;
      for (const [code, geometries] of byBlock) {
        const point = getGeometriesLabelPoint(geometries);
        if (point) addLabel(point, code, className);
      }
    }

    group.addTo(map);
    fieldNumbersLayerRef.current = group;

    const container = map.getContainer();
    const syncZoom = () => container.classList.toggle('field-numbers-hidden', map.getZoom() < FIELD_NUMBER_MIN_ZOOM);
    syncZoom();
    map.on('zoomend', syncZoom);
    return () => {
      map.off('zoomend', syncZoom);
      container.classList.remove('field-numbers-hidden');
    };
  }, [fields, visibility.fields, visibility.fieldLabels, visibility.blockLabels]);

  // 4. Render Machinery / Vehicles Layer (Respects vehicleFilter: active vs all)
  const displayedVehicles = React.useMemo(() => {
    if (!visibility.vehicles) return [];
    if (vehicleFilter === 'active') {
      return vehicles.filter((v) => isVehicleRecentlyActive(v, 5));
    }
    return vehicles;
  }, [vehicles, visibility.vehicles, vehicleFilter]);

  useEffect(() => {
    const layerGroup = vehiclesLayerGroupRef.current;
    if (!layerGroup) return;

    layerGroup.clearLayers();
    if (!visibility.vehicles) return;

    displayedVehicles.forEach((vehicle) => {
      if (!vehicle.position) return;
      const isWorking = vehicle.status === 'working';
      const isMoving = vehicle.status === 'moving';
      const activityLabel = formatTimeAgo(vehicle.telemetry?.lastUpdate);

      const icon = createVehicleIcon(vehicle);
      const marker = L.marker(vehicle.position, { icon, zIndexOffset: (isWorking || isMoving) ? 1200 : 900 });

      marker.on('click', (e) => {
        L.DomEvent.stopPropagation(e);
        onSelectVehicle(vehicle);
      });

      marker.bindPopup(`
        <div class="vehicle-popup-content">
          <div class="popup-title-row">
            <h4>${vehicle.name}</h4>
            <span class="status-tag ${vehicle.status}">${isWorking ? 'TÖÖTAB' : (isMoving ? 'LIIKUB' : 'SEISAB')}</span>
          </div>
          <div class="popup-row"><span>Kiirus:</span> <strong>${formatDecimal(vehicle.speedKmH, 1)} km/h</strong></div>
          <div class="popup-row"><span>Viimane liikumine:</span> <strong>${activityLabel}</strong></div>
          <div class="popup-row"><span>Kütusetase:</span> <strong>${fuelText(vehicle.telemetry)}</strong></div>
          <div class="popup-row"><span>Haakeriist:</span> <strong>${vehicle.implement ? `${vehicle.implement.name}` : 'Pole'}</strong></div>
          <div class="popup-row"><span>Mootor:</span> <strong>${rpmText(vehicle.telemetry)}</strong></div>
          ${vehicle.notes ? `<div class="popup-note">📝 ${vehicle.notes}</div>` : ''}
        </div>
      `, { autoPan: false });

      marker.addTo(layerGroup);
    });
  }, [displayedVehicles, visibility.vehicles]);

  // 5. Render Cultivation (Haritud ala & Swaths) Layer
  // Kihid luuakse üks kord ja taasesitusel uuendatakse ainult koordinaate (setLatLngs),
  // et iga simulaatori samm ei looks Leafleti kihte uuesti.
  const swathLayerRef = useRef<L.Polygon | null>(null);
  const trailLayerRef = useRef<L.Polyline | null>(null);

  useEffect(() => {
    const layerGroup = cultivationLayerGroupRef.current;
    if (!layerGroup) return;

    const swath = visibility.cultivation ? cultivationPass.swathPolygon : undefined;
    if (swath) {
      const latLngs = swath.geometry.type === 'Polygon'
        ? L.GeoJSON.coordsToLatLngs(swath.geometry.coordinates, 1)
        : L.GeoJSON.coordsToLatLngs(swath.geometry.coordinates, 2);
      if (!swathLayerRef.current || !layerGroup.hasLayer(swathLayerRef.current)) {
        swathLayerRef.current = L.polygon(latLngs as any, {
          color: '#16a34a',
          weight: 1.5,
          opacity: 0.85,
          fillColor: DEFAULT_VEHICLE_COLOR,
          fillOpacity: 0.55,
          // Taasesitusel koosneb ala kattuvatest osadest; nonzero täidab ülekatted ühtlaselt
          fillRule: 'nonzero'
        }).addTo(layerGroup);
      } else {
        swathLayerRef.current.setLatLngs(latLngs as any);
      }
    } else if (swathLayerRef.current) {
      swathLayerRef.current.remove();
      swathLayerRef.current = null;
    }

    const trail = visibility.cultivation && visibility.swathTrails ? cultivationPass.trailLine : undefined;
    if (trail) {
      const latLngs = L.GeoJSON.coordsToLatLngs(trail.geometry.coordinates, 0);
      if (!trailLayerRef.current || !layerGroup.hasLayer(trailLayerRef.current)) {
        trailLayerRef.current = L.polyline(latLngs as any, {
          color: '#38bdf8',
          weight: 2,
          opacity: 0.7,
          dashArray: '4, 4'
        }).addTo(layerGroup);
      } else {
        trailLayerRef.current.setLatLngs(latLngs as any);
      }
    } else if (trailLayerRef.current) {
      trailLayerRef.current.remove();
      trailLayerRef.current = null;
    }
  }, [cultivationPass, visibility.cultivation, visibility.swathTrails]);

  // 5b. Põllutööd: kõigi masinate valmis rajad korraga (muutuvad harva, joonistatakse uuesti)
  useEffect(() => {
    const layerGroup = vehicleTracksLayerGroupRef.current;
    if (!layerGroup) return;
    layerGroup.clearLayers();
    if (!visibility.cultivation) return;

    vehicleTracks.forEach((track) => {
      if (track.swathPolygon) {
        L.geoJSON(track.swathPolygon as any, {
          style: {
            color: '#16a34a',
            weight: 1.5,
            opacity: 0.85,
            fillColor: DEFAULT_VEHICLE_COLOR,
            fillOpacity: 0.55,
            fillRule: 'nonzero'
          }
        }).bindTooltip(`${track.vehicleName}: ${formatDecimal(track.workedAreaHa)} ha, ${formatDecimal(track.distanceKm)} km`, { sticky: true })
          .addTo(layerGroup);
      }
      if (track.trailLine && visibility.swathTrails) {
        L.geoJSON(track.trailLine as any, {
          style: {
            color: '#38bdf8',
            weight: 2,
            opacity: 0.7,
            dashArray: '4, 4'
          }
        }).addTo(layerGroup);
      }
    });
  }, [vehicleTracks, visibility.cultivation, visibility.swathTrails]);

  // 5c. Sajuradar: viimane koondpilt, uuendatakse iga 5 min tagant (KAIA uus kaader tuleb sama sagedusega)
  useEffect(() => {
    const map = mapInstanceRef.current;
    const wasEnabled = prevWeatherRadarRef.current;
    prevWeatherRadarRef.current = visibility.weatherRadar;
    const fieldFeatures = fitBoundsDataRef.current.fields?.features ?? [];
    const fieldsBbox = fieldFeatures.length
      ? getBoundingBox({ type: 'FeatureCollection', features: fieldFeatures })
      : null;
    if (map && visibility.weatherRadar && !wasEnabled) {
      // Sisselülitamisel: kogu Eesti vaatest 2 suumiastet lähemal (Eesti ümbris kahandatud veerandini),
      // keskpunktiks põldude keskkoht; kui põlde pole, siis Eesti keskkoht.
      const zoom = map.getBoundsZoom(ESTONIA_BOUNDS.pad(-0.375));
      const center = fieldsBbox
        ? L.latLng((fieldsBbox[1] + fieldsBbox[3]) / 2, (fieldsBbox[0] + fieldsBbox[2]) / 2)
        : ESTONIA_BOUNDS.getCenter();
      map.flyTo(center, zoom, { duration: 0.8 });
    } else if (map && !visibility.weatherRadar && wasEnabled && fieldsBbox) {
      // Väljalülitamisel tagasi põldude vaatesse
      map.flyToBounds([[fieldsBbox[1], fieldsBbox[0]], [fieldsBbox[3], fieldsBbox[2]]], { padding: [30, 30], duration: 0.8 });
    }
    if (!map || !visibility.weatherRadar) {
      radarOverlayRef.current?.remove();
      radarOverlayRef.current = null;
      setRadarFrames([]);
      setRadarError(null);
      return;
    }
    let cancelled = false;
    const load = async () => {
      try {
        const radar = await api.getWeatherRadar();
        if (cancelled || !radar.frames.length) return;
        // Kaadrid laaditakse ette, et animatsioon ei vilguks
        await Promise.all(radar.frames.map((f) => new Promise<void>((resolve) => {
          const img = new Image();
          img.onload = img.onerror = () => resolve();
          img.src = f.imageUrl;
        })));
        if (cancelled) return;
        const bounds = L.latLngBounds(radar.bounds);
        const last = radar.frames[radar.frames.length - 1];
        if (radarOverlayRef.current && map.hasLayer(radarOverlayRef.current)) {
          radarOverlayRef.current.setBounds(bounds);
        } else {
          radarOverlayRef.current = L.imageOverlay(last.imageUrl, bounds, {
            pane: 'radarPane',
            interactive: false,
            attribution: 'Sajuradar: <a href="https://www.ilmateenistus.ee" target="_blank" rel="noopener">Keskkonnaagentuur</a>'
          }).addTo(map);
        }
        setRadarFrames(radar.frames);
        setRadarError(null);
      } catch (err) {
        if (!cancelled) setRadarError(err instanceof Error ? err.message : 'Radari andmed pole saadaval');
      }
    };
    load();
    const timer = window.setInterval(load, 5 * 60 * 1000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [visibility.weatherRadar]);

  // 5c2. Satelliidipilt (Satiladu Sentinel-2): kiht vahetatakse toote või kuupäeva muutumisel.
  // Eelmine kiht jääb kaardile, kuni uus on laaditud — kuupäevade läbimängimisel pilt ei vilgu.
  useEffect(() => {
    const map = mapInstanceRef.current;
    const prev = satelliteLayerRef.current;
    satelliteLayerRef.current = null;
    if (!map || !visibility.satellite || !satelliteDate) {
      prev?.remove();
      setSatelliteLoaded(null);
      return;
    }
    const layer = createSatelliteLayer(
      satelliteProduct,
      satelliteDate,
      satelliteFieldsOnly ? satelliteClipFields : undefined
    );
    satelliteLayerRef.current = layer;
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      prev?.remove();
      setSatelliteLoaded(`${satelliteProduct}|${satelliteDate}`);
    };
    layer.once('load', finish);
    // Kui mõni plaat jääb rippuma, ei jää vana pilt ega animatsioon igaveseks ootama
    const timer = window.setTimeout(finish, SATELLITE_LOAD_TIMEOUT_MS);
    layer.addTo(map);
    return () => {
      clearTimeout(timer);
      layer.off('load', finish);
      if (!finished) {
        finished = true;
        prev?.remove();
      }
    };
  }, [visibility.satellite, satelliteProduct, satelliteDate, satelliteFieldsOnly, satelliteClipFields]);

  // 5d. Sajuradari animatsioon: kaadrid järjest, viimane (hetkeseis) püsib kauem
  useEffect(() => {
    if (!radarFrames.length) return;
    const lastIdx = radarFrames.length - 1;
    let idx = 0;
    let timer: number;
    const show = () => {
      radarOverlayRef.current?.setUrl(radarFrames[idx].imageUrl);
      setRadarFrameIdx(idx);
      // 6 h = 72 kaadrit: vahekaadrid kiiresti, et tsükkel jääks ~10 s peale; hetkeseis püsib kauem
      const delay = idx === lastIdx ? 2500 : 110;
      idx = idx === lastIdx ? 0 : idx + 1;
      timer = window.setTimeout(show, delay);
    };
    show();
    return () => clearTimeout(timer);
  }, [radarFrames]);

  // 6. Render POI / Infrastructure Layer
  // Viide hoiab uusimat callback'i, et huvipunktide kiht ei ehituks igal renderdusel uuesti
  const onOpenWarehouseRef = useRef(onOpenWarehouse);
  onOpenWarehouseRef.current = onOpenWarehouse;

  useEffect(() => {
    const layerGroup = poiLayerGroupRef.current;
    if (!layerGroup) return;

    layerGroup.clearLayers();
    if (!visibility.poi) return;

    pois.forEach((poi) => {
      const icon = createPoiIcon(poi);
      const marker = L.marker(poi.position, { icon, zIndexOffset: 500 });

      // Kattuvatest markeritest tõuseb kursori all olev (koos nimesildiga) kõige peale.
      marker.on('mouseover', () => marker.setZIndexOffset(10000));
      marker.on('mouseout', () => marker.setZIndexOffset(500));

      marker.on('click', (e) => {
        L.DomEvent.stopPropagation(e);
        onSelectPoi(poi);
      });

      marker.bindPopup(`
        <div class="poi-popup-content">
          <h4>${poi.name}</h4>
          <p class="poi-desc">${poi.description || ''}</p>
          ${poi.capacity ? `<div class="popup-row"><span>Mahutavus:</span> <strong>${poi.capacity}</strong></div>` : ''}
          ${poi.phone ? `<div class="popup-row"><span>Telefon:</span> <strong>${poi.phone}</strong></div>` : ''}
          ${poi.accessNotes ? `<div class="popup-note">${poi.accessNotes}</div>` : ''}
          ${poi.warehouse ? `<div class="popup-row"><span>Ladu:</span> <strong>${escapeHtml(poi.warehouse.name)}</strong></div><button type="button" class="map-popup-btn poi-warehouse-link">Ava laoseis</button>` : ''}
        </div>
      `, { autoPan: false });

      if (poi.warehouse) {
        const whId = poi.warehouse.id;
        // onclick omistamine (mitte addEventListener): hüpik taaskasutab elementi, nupp töötab korduvalt ka avatud hüpikus
        marker.on('popupopen', (ev) => {
          const linkButton = ev.popup.getElement()?.querySelector<HTMLButtonElement>('.poi-warehouse-link');
          if (linkButton) linkButton.onclick = () => onOpenWarehouseRef.current?.(whId);
        });
      }

      marker.addTo(layerGroup);
    });
  }, [pois, visibility.poi]);

  // 6b. Render Soil Sample Points Layer - kõik punktid massiivi uusimast
  // proovivõtu aastast (üks massiiv võib olla proovitud mitmest GPS-kohast).
  const latestSoilSamples = React.useMemo(
    () => Array.from(latestByFieldCode.values()).flat(),
    [latestByFieldCode]
  );

  useEffect(() => {
    const layerGroup = soilSampleLayerGroupRef.current;
    if (!layerGroup) return;

    layerGroup.clearLayers();
    if (!visibility.soilSamples) return;

    const config = SOIL_METRIC_CONFIG[soilMetric];

    latestSoilSamples.forEach((sample) => {
      if (!sample.geometry) return; // asukohata proov on ainult põllu keskmises
      if (soilDrawSampleId !== undefined && sample.id === soilDrawSampleId) return;
      const latLngs = geometryLatLngs(sample.geometry);
      const value = getSoilMetricValue(sample, soilMetric);
      const color = getSoilMetricColor(soilMetric, value);
      const fieldMatch = fields.features.find((f) => f.properties.fieldCode === sample.fieldCode);
      const fieldName = fieldMatch ? fieldMatch.properties.name : `Põld ${sample.fieldCode}`;

      const siblingCount = (latestByFieldCode.get(sample.fieldCode)?.length || 1) - 1;
      const priorYears = Array.from(new Set(
        soilSamples
          .filter((s) => s.fieldCode === sample.fieldCode && s.year < sample.year)
          .map((s) => s.year)
      )).sort((a, b) => a - b);

      const layer = sample.geometry.type === 'Point'
        ? L.circleMarker(latLngs[0], { radius: 8, weight: 2, color: '#ffffff', fillColor: color, fillOpacity: 0.9 })
        : L.featureGroup([
            L.polyline(latLngs, { color: '#ffffff', weight: 9, opacity: 0.9 }),
            L.polyline(latLngs, { color, weight: 5, opacity: 1 })
          ]);

      layer.bindTooltip(`
        <div class="soil-popup-content">
          <h4>${escapeHtml(fieldName)}</h4>
          <p class="poi-desc">${escapeHtml(sample.sampleName ?? `Proov ${sample.sampleNumber}`)} &bull; ${escapeHtml(SOIL_LAB_LABEL[sample.lab])} ${sample.year}</p>
          <div class="popup-row"><span>${escapeHtml(config.label)}:</span> <strong>${value ?? '-'} ${escapeHtml(config.unit)}</strong></div>
          <div class="popup-row"><span>pH:</span> <strong>${sample.ph ?? '-'}</strong></div>
          <div class="popup-row"><span>P:</span> <strong>${sample.phosphorus ?? '-'} mg/kg</strong></div>
          <div class="popup-row"><span>K:</span> <strong>${sample.potassium ?? '-'} mg/kg</strong></div>
          <div class="popup-row"><span>Ca:</span> <strong>${sample.calcium ?? '-'} mg/kg</strong></div>
          <div class="popup-row"><span>Mg:</span> <strong>${sample.magnesium ?? '-'} mg/kg</strong></div>
          <div class="popup-row"><span>Corg:</span> <strong>${sample.organicCarbon ?? '-'} %</strong></div>
          <div class="popup-row"><span>Lubjatarve:</span> <strong>${sample.limeRequirement ?? '-'} t/ha</strong></div>
          ${siblingCount > 0 ? `<div class="popup-note">Sellel põllul veel ${siblingCount} proovi ${sample.year}. aastal</div>` : ''}
          ${priorYears.length > 0 ? `<div class="popup-note">Varasemad proovivõtu aastad: ${priorYears.join(', ')}</div>` : ''}
        </div>
      `, {
        sticky: true,
        direction: 'top',
        className: 'custom-field-tooltip'
      });

      layer.addTo(layerGroup);
    });
  }, [latestSoilSamples, latestByFieldCode, soilSamples, visibility.soilSamples, soilMetric, fields, soilDrawSampleId]);

  // 6c. Piltide kiht: asukohaga pildid kaamera-ikoonidena, lähestikused rühmitatud (ruudustik ekraanipikslites)
  const onOpenPhotoRef = useRef(onOpenPhoto);
  onOpenPhotoRef.current = onOpenPhoto;
  useEffect(() => {
    const layerGroup = photoLayerGroupRef.current;
    const map = mapInstanceRef.current;
    if (!layerGroup || !map) return;
    layerGroup.clearLayers();
    if (!visibility.photos) return;
    const byId = new Map(photos.map((p) => [p.id, p]));
    for (const cluster of clusterPhotos(photos, mapZoom)) {
      const items = cluster.ids.map((id) => byId.get(id)).filter((p): p is MapPhotoDto => !!p);
      const marker = L.marker([cluster.lat, cluster.lng], { icon: photoIcon(items.length), zIndexOffset: 400 });
      marker.on('click', (e) => {
        L.DomEvent.stopPropagation(e);
        const sameSpot = items.every((p) => p.lat === items[0].lat && p.lng === items[0].lng);
        if (items.length > 1 && !sameSpot && map.getZoom() < map.getMaxZoom()) {
          map.fitBounds(L.latLngBounds(items.map((p) => [p.lat, p.lng] as [number, number])).pad(0.3), { maxZoom: 19 });
          return;
        }
        L.popup({ maxWidth: 280, autoPan: false }).setLatLng(marker.getLatLng()).setContent(buildPhotoPopup(items, (p) => onOpenPhotoRef.current?.(p))).openOn(map);
      });
      marker.addTo(layerGroup);
    }
  }, [photos, visibility.photos, mapZoom]);
  // Hüpik sulgub, kui kiht lülitatakse välja või pildid laetakse uuesti (sisu oleks aegunud)
  useEffect(() => { mapInstanceRef.current?.closePopup(); }, [photos, visibility.photos]);

  // 7. Handle Camera Pan/Zoom Focus
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map || !focusedTarget) return;
    if (!isMapVisible()) {
      pendingFocusRef.current = focusedTarget;
      pendingFitAllRef.current = false; // hilisem fookus on tähtsam kui varasem „mahuta kõik“
      return;
    }
    pendingFocusRef.current = null;
    // Kaart võis just nähtavaks saada (nt põllu avamine registrist) — uuenda suurust enne liikumist
    map.invalidateSize();

    if (focusedTarget.bounds) {
      map.fitBounds(focusedTarget.bounds, {
        padding: [35, 35],
        maxZoom: 18,
        animate: true,
        duration: 0.8
      });
    } else {
      map.flyTo(focusedTarget.coords, focusedTarget.zoom || 16, {
        animate: true,
        duration: 0.8
      });
    }
  }, [focusedTarget]);

  // 8. Fit all visible elements on screen
  // Hoiame andmeid ref-is, et telemeetria / sõidukite asukoha muutused taasesitusel
  // ei käivitaks fitBounds efekti uuesti ega rikuks kasutaja valitud suurendust (zoom).
  const fitBoundsDataRef = useRef({
    visibility,
    fields,
    vehicles: displayedVehicles,
    cultivationPass,
    vehicleTracks,
    soilSamples: latestSoilSamples,
    pois,
    photos
  });

  useEffect(() => {
    fitBoundsDataRef.current = {
      visibility,
      fields,
      vehicles: displayedVehicles,
      cultivationPass,
      vehicleTracks,
      soilSamples: latestSoilSamples,
      pois,
      photos
    };
  }, [visibility, fields, displayedVehicles, cultivationPass, vehicleTracks, latestSoilSamples, pois, photos]);

  const handleFitAllBounds = useCallback(() => {
    const map = mapInstanceRef.current;
    if (!map) return;
    if (!isMapVisible()) {
      pendingFitAllRef.current = true;
      pendingFocusRef.current = null;
      return;
    }
    pendingFitAllRef.current = false;
    map.invalidateSize();

    const bounds = getVisibleElementsBounds(fitBoundsDataRef.current);

    if (bounds) {
      map.fitBounds(bounds, {
        padding: [25, 25],
        maxZoom: 18,
        animate: true,
        duration: 0.8
      });
    }
  }, []);

  // Kaart muutus nähtavaks või muutis suurust: uuenda Leafleti suurust ja tee ootel mahutamine/fookus
  useEffect(() => {
    const el = mapContainerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      const map = mapInstanceRef.current;
      if (!map || !isMapVisible()) return;
      map.invalidateSize();
      const focus = pendingFocusRef.current;
      if (focus) {
        pendingFocusRef.current = null;
        if (focus.bounds) map.fitBounds(focus.bounds, { padding: [35, 35], maxZoom: 18, animate: false });
        else map.setView(focus.coords, focus.zoom || 16, { animate: false });
      } else if (pendingFitAllRef.current) {
        pendingFitAllRef.current = false;
        const bounds = getVisibleElementsBounds(fitBoundsDataRef.current);
        if (bounds) map.fitBounds(bounds, { padding: [25, 25], maxZoom: 18, animate: false });
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const prevFitBoundsTriggerRef = useRef<number>(0);

  useEffect(() => {
    if (fitBoundsTrigger && fitBoundsTrigger > 0 && fitBoundsTrigger !== prevFitBoundsTriggerRef.current) {
      prevFitBoundsTriggerRef.current = fitBoundsTrigger;
      handleFitAllBounds();
    }
  }, [fitBoundsTrigger, handleFitAllBounds]);

  // 9. Automaatne mahutamine kihi sisse/välja lülitamisel (sajuradaril on oma vaade, aluskaart ja
  // katastripiirid ei muuda sisu). Asukoha valimise ajutist kihivahetust ei mahutata.
  const prevAutoFitVisibilityRef = useRef(visibility);
  const prevAddPoiModeRef = useRef(isAddPoiMode);
  // Põllutööde rajad ja pildipanga pildid laaditakse asünkroonselt — mahuta uuesti, kui need saabuvad
  const pendingTracksFitRef = useRef(false);
  const pendingPhotosFitRef = useRef(false);
  const prevAutoFitFocusRef = useRef(focusedTarget);

  useEffect(() => {
    const prev = prevAutoFitVisibilityRef.current;
    const wasPickMode = prevAddPoiModeRef.current;
    const focusChanged = prevAutoFitFocusRef.current !== focusedTarget;
    prevAutoFitVisibilityRef.current = visibility;
    prevAddPoiModeRef.current = isAddPoiMode;
    prevAutoFitFocusRef.current = focusedTarget;
    if (!visibility.cultivation) pendingTracksFitRef.current = false;
    if (!visibility.photos) pendingPhotosFitRef.current = false;
    if (isAddPoiMode || wasPickMode || soilDraw) return;
    const changed = AUTO_FIT_LAYERS.filter((k) => prev[k] !== visibility[k]);
    if (!changed.length) return;
    // Sama hetke fookus (nt „Näita kaardil“ lülitab kihi sisse ja liigub pildini) on tähtsam kui „mahuta kõik“
    if (focusChanged && focusedTarget) return;
    if (changed.includes('cultivation') && visibility.cultivation) pendingTracksFitRef.current = true;
    if (changed.includes('photos') && visibility.photos && !photos.length) pendingPhotosFitRef.current = true;
    handleFitAllBounds();
  }, [visibility, isAddPoiMode, soilDraw, focusedTarget, photos.length, handleFitAllBounds]);

  useEffect(() => {
    if (!pendingTracksFitRef.current || !vehicleTracks.length) return;
    pendingTracksFitRef.current = false;
    handleFitAllBounds();
  }, [vehicleTracks, handleFitAllBounds]);

  useEffect(() => {
    if (!pendingPhotosFitRef.current || !photos.length) return;
    pendingPhotosFitRef.current = false;
    handleFitAllBounds();
  }, [photos, handleFitAllBounds]);

  // Infokast põllu juures: klõpsukoha (või põllu keskpunkti) kohal, liigub kaardi nihutamise ja suumiga kaasa.
  // Kast hoitakse kaardi piires; kui ülal pole ruumi, kuvatakse see punkti all.
  const selectedFieldKey = selectedField ? String(selectedField.properties.id ?? selectedField.id) : null;
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map || !selectedField || !selectedFieldCard) {
      setFieldCardPos(null);
      return;
    }
    let anchor = fieldClickLatLngRef.current;
    // Kaardil klõpsatud põld: kaart nihkub üks kord, et kast ei jääks paneeli alla (registrist avatud põllu toob kaart ise keskele)
    let panPending = !!anchor;
    if (!anchor) {
      try {
        anchor = L.geoJSON(selectedField as any).getBounds().getCenter();
      } catch {
        anchor = null;
      }
    }
    fieldClickLatLngRef.current = null;
    if (!anchor) {
      setFieldCardPos(null);
      return;
    }
    const at = anchor;
    const update = () => {
      const size = map.getSize();
      if (!size.x || !size.y) return;
      const pt = map.latLngToContainerPoint(at);
      const w = fieldCardRef.current?.offsetWidth ?? 300;
      const h = fieldCardRef.current?.offsetHeight ?? 150;
      const gap = 14;
      const margin = 8;
      const below = pt.y - gap - h < margin;
      const left = Math.min(Math.max(pt.x - w / 2, margin), Math.max(margin, size.x - w - margin));
      const rawTop = below ? pt.y + gap : pt.y - gap - h;
      const top = Math.min(Math.max(rawTop, margin), Math.max(margin, size.y - h - margin));
      setFieldCardPos({ left, top, below });
    };
    update();
    // Kasti mõõdud on teada alles pärast joonistust ja võivad sisu laadimisel muutuda
    const observer = new ResizeObserver(() => {
      update();
      const card = fieldCardRef.current;
      if (!panPending || !card?.offsetHeight) return;
      panPending = false;
      const box = map.getContainer().getBoundingClientRect();
      const pt = map.latLngToContainerPoint(at);
      const left = box.left + pt.x - card.offsetWidth / 2;
      const bottom = box.top + pt.y - 14;
      const { x, y } = popupShift({ left, right: left + card.offsetWidth, top: bottom - card.offsetHeight, bottom }, box, floatingPanelBoxes());
      if (x || y) map.panBy([-x, -y]);
    });
    if (fieldCardRef.current) observer.observe(fieldCardRef.current);
    map.on('move zoom resize', update);
    return () => {
      observer.disconnect();
      map.off('move zoom resize', update);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedFieldKey, !!selectedFieldCard, mapInstance]);

  return (
    <div className="relative h-full w-full">
      {selectedField && selectedFieldCard && (
        <div
          ref={fieldCardRef}
          className="absolute z-900 w-75"
          style={fieldCardPos ? { left: fieldCardPos.left, top: fieldCardPos.top } : { visibility: 'hidden', left: 0, top: 0 }}
        >
          {selectedFieldCard}
        </div>
      )}
      <svg width="0" height="0" className="absolute" aria-hidden="true">
        <defs>
          <pattern id="restriction-hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <rect width="6" height="6" fill="rgba(220,38,38,0.12)" />
            <line x1="0" y1="0" x2="0" y2="6" stroke="#dc2626" strokeWidth="2" />
          </pattern>
        </defs>
      </svg>
      <div
        ref={mapContainerRef}
        className={cn('leaflet-map-container h-full w-full', (isAddPoiMode || soilDraw) && 'cursor-crosshair')}
      />

      {/* Hiirekursori koordinaadid; telefonis peidetud (kursorit pole ja riba jääks suuminuppude alla) */}
      <Card ref={coordsDisplayRef} variant="floating" padding="none" className="pointer-events-none max-sm:hidden absolute bottom-6 left-20 z-800 rounded-md px-3 py-1.5 font-mono text-xs leading-natural text-muted-foreground">
        WGS84: 58.13800, 25.88200 | L-EST97: X 532800 Y 6531200
      </Card>

      {/* Sajuradari legend */}
      {visibility.weatherRadar && (
        <Card variant="floating" padding="none" className="pointer-events-none absolute bottom-15 left-20 z-800 rounded-md px-2.5 py-2 text-2xs leading-natural text-muted-foreground">
          <div className="mb-1.5 flex items-baseline gap-2 font-semibold text-foreground">
            Sajuradar
            <span className="font-medium text-muted-foreground">
              {radarError
                ? radarError
                : radarFrames[radarFrameIdx]
                  ? new Date(radarFrames[radarFrameIdx].time).toLocaleTimeString('et-EE', { hour: '2-digit', minute: '2-digit' })
                  : 'laadimine…'}
            </span>
          </div>
          {radarFrames.length > 1 && (
            <div className="mb-1.5" title="Viimase 6 tunni kaadrid 5 min vahega, viimane on hetkeseis">
              <ProgressBar className="h-1 bg-border" value={(radarFrameIdx / (radarFrames.length - 1)) * 100} aria-label="Radari kaader" />
              <div className="mt-0.5 flex justify-between">
                <span>{new Date(radarFrames[0].time).toLocaleTimeString('et-EE', { hour: '2-digit', minute: '2-digit' })}</span>
                <span>{new Date(radarFrames[radarFrames.length - 1].time).toLocaleTimeString('et-EE', { hour: '2-digit', minute: '2-digit' })}</span>
              </div>
            </div>
          )}
          <div className="flex items-end gap-0.5">
            {RADAR_RATE_SCALE.map((s) => (
              <div key={s.min} className="flex min-w-5.5 flex-col items-center gap-0.5">
                <span className="h-2 w-full rounded-sm" style={{ backgroundColor: `rgb(${s.color.join(',')})` }} />
                <span>{s.min}</span>
              </div>
            ))}
            <span className="ml-1">mm/h</span>
          </div>
        </Card>
      )}

      {visibility.satellite && (
        <SatellitePanel
          map={mapInstance}
          fields={fields}
          product={satelliteProduct}
          onSelectProduct={onSelectSatelliteProduct}
          date={satelliteDate}
          onSelectDate={onSelectSatelliteDate}
          fieldsOnly={satelliteFieldsOnly}
          onToggleFieldsOnly={() => setSatelliteFieldsOnly((v) => !v)}
          host={satellitePanelHost}
          loaded={satelliteLoaded === `${satelliteProduct}|${satelliteDate}`}
        />
      )}

      {soilDraw && (
        <Card variant="floating" padding="sm" className="absolute top-4 left-1/2 z-900 flex -translate-x-1/2 flex-wrap items-center gap-3 text-base font-medium leading-natural">
          <span>{soilDraw.label}: klõpsa joone punktid ({soilDraw.points.length})</span>
          {soilDraw.leavesField && <Badge>väljub põllu piiridest</Badge>}
          <Button type="button" size="sm" variant="ghost" onClick={onSoilDrawUndo} disabled={soilDraw.points.length === 0}>Võta tagasi</Button>
          <Button type="button" size="sm" variant="primary" onClick={onSoilDrawFinish} disabled={soilDraw.points.length === 0 || soilDraw.saving}>Valmis</Button>
          <Button type="button" size="sm" onClick={onSoilDrawCancel} disabled={soilDraw.saving} title="Tühista (Esc)">Tühista</Button>
        </Card>
      )}

      {/* Add POI Banner */}
      {isAddPoiMode && (
        <Card variant="floating" padding="sm" className="add-poi-banner absolute top-4 left-1/2 z-900 flex -translate-x-1/2 animate-pulse items-center gap-3 text-base font-medium leading-natural">
          <span>📍 Klõpsa kaardile, et määrata asukoht. Kaardil on ajutiselt näha ainult kiht „Muud asukohad“.</span>
          <Button type="button" size="sm" onClick={onCancelAddPoi} title="Katkesta (Esc)">
            Katkesta
          </Button>
        </Card>
      )}
    </div>
  );
};
