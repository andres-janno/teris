// src/types/fleet.ts
export type VehicleType = 'tractor' | 'combine' | 'sprayer' | 'spreader' | 'truck' | 'atv' | 'loader';
export type VehicleStatus = 'working' | 'moving' | 'idling' | 'stopped' | 'offline';
export type ImplementType = 
  | 'seeder' 
  | 'cultivator' 
  | 'sprayer' 
  | 'header' 
  | 'plow' 
  | 'mower' 
  | 'fertilizer_spreader' 
  | 'disc_harrow'
  | 'trailer'
  | 'roller'
  | 'other';

/**
 * Sõiduki / Masina register
 */
/** Amortisatsioonimeetod: lineaarne (soetusmaksumusest) või degressiivne (jääkväärtusest). */
export type DepreciationMethod = 'linear' | 'declining';

export interface Vehicle {
  id: string;
  name: string;
  manufacturer?: string;          // Tootja
  model: string;
  type: VehicleType;
  category?: string;              // Masina liik (vabatekst)
  powerKw?: number;               // Mootorivõimsus kW
  serviceArticleId?: string | null; // masina tööaja teenus (tühi = vaikimisi teenus)
  hourlyRate?: number | null;       // oma tunnihind € (ainult finantsõigusega)
  fuelArticleId?: string | null;    // vaikimisi kütus
  fuelCapacityL?: number | null;    // paagi maht liitrites
  acquisitionCost?: number;       // Soetusmaksumus (€)
  acquisitionDate?: string;       // Soetamise kuupäev (YYYY-MM-DD)
  depreciationRate?: number;      // Amortisatsioonimäär (% aastas)
  depreciationMethod?: DepreciationMethod;
  registrationPlate?: string;
  serialNumber?: string;          // VIN / seerianumber
  color: string;
  year?: number;
  assignedDeviceId?: string;      // Seotud telemeetriaseadme ID (seoste registrist)
  assignedImplementId?: string;   // Seotud Haakeriista ID
  lastKnownPosition?: [number, number]; // Viimane teadaolev asukoht enne seadme eemaldamist
  lastActiveAt?: string;                // Viimane liikumise / telemeetria aeg
  notes?: string;
  attachmentCount?: number; // manuste arv (ainult lugemiseks)
}

/** Telemeetriaseadmete seoste registri kirje: seade on seotud masina VÕI haakeriistaga. */
export interface DeviceAssignment {
  id: string;
  deviceId: string;
  deviceModel?: string;
  deviceIdentifier?: string;      // IMEI (mobiilne seade) või MAC (Eye sensor)
  deviceConnectivity?: DeviceConnectivity;
  vehicleId?: string;
  vehicleName?: string;
  implementId?: string;
  implementName?: string;
  startedAt: string;
  endedAt?: string;
  notes?: string;
  createdAt?: string;
}

export interface DeviceAssignmentInput {
  deviceId: string;
  vehicleId?: string;
  implementId?: string;
  startedAt: string;
  endedAt: string | null;
  notes?: string;
}

export interface ImplementAssignment {
  id: string;
  vehicleId: string;
  implementId: string;
  vehicleName?: string;
  vehicleType?: string;
  implementName?: string;
  implementCategory?: string;
  startedAt: string;
  endedAt?: string;
  notes?: string;
  createdAt?: string;
}

/**
 * Haakeriistade register
 */
export interface Implement {
  id: string;
  name: string;
  manufacturer: string;
  model: string;
  type: ImplementType;
  category?: string;              // Haakeriista liik (vabatekst, eraldi masinate liikidest)
  serviceArticleId?: string | null; // haakeriista tööaja teenus (tühi = vaikimisi teenus)
  hourlyRate?: number | null;       // oma tunnihind € (ainult finantsõigusega)
  acquisitionCost?: number;       // Soetusmaksumus (€)
  acquisitionDate?: string;       // Soetamise kuupäev (YYYY-MM-DD)
  depreciationRate?: number;      // Amortisatsioonimäär (% aastas)
  depreciationMethod?: DepreciationMethod;
  workingWidthM: number | null;   // Töölaius meetrites (nt 12m); tühi = määramata
  offsetM?: number;              // Külgnihe
  year?: number;
  registrationPlate?: string;    // registrinumber
  serialNumber?: string;
  assignedVehicleId?: string;    // Millise masina küljes (kui on haagitud)
  assignedDeviceId?: string;     // Külge paigaldatud seade (nt Eye sensor otsikul)
  isActive?: boolean;            // Kas tööasendis (maas)
  notes?: string;
  attachmentCount?: number; // manuste arv (ainult lugemiseks)
}

export type DeviceConnectivity = 'cellular' | 'eye_sensor';

/**
 * Telemeetriaseadmete (GPS-jälgurid ja andurid) register.
 * Kaks sidususe tüüpi: 'cellular' (IMEI + SIM, paigaldatakse masinasse)
 * ja 'eye_sensor' (MAC-aadress, BLE-andur haakeriista küljes).
 */
export interface TelemetryDevice {
  id: string;
  connectivityType: DeviceConnectivity;
  imei?: string;                 // Kohustuslik ainult 'cellular' tüübil
  simNumber?: string;             // Ainult 'cellular' tüübil
  macAddress?: string;            // Kohustuslik ainult 'eye_sensor' tüübil
  model: string;                 // nt FMB640, FMC650 või vabatekst Eye sensori mudel
  firmwareVersion?: string;
  acquisitionDate?: string;       // Soetamise kuupäev (YYYY-MM-DD)
  assignedVehicleId?: string;    // Millisesse masinasse paigaldatud (kui on paigaldatud)
  assignedImplementId?: string;  // Millise haakeriista külge paigaldatud (kui on paigaldatud)
  notes?: string;
  reportsWhenParked?: boolean; // saadab ka seisu ajal → toite ja vaikimise kontroll sõitude vahedes

  // Reaalaja telemeetria
  // Aku näit puudub (undefined), kui seade seda ei saatnud; 0 V on päris näit (toide katkestatud).
  // Eye sensori näit sõltub vahendavast GPS-seadmest: osa saadab pinge, osa protsendi.
  batteryVoltage?: number;       // V
  batteryPercent?: number;       // % — ainult 'eye_sensor'
  eyeTemperatureC?: number;      // °C — ainult 'eye_sensor'
  eyeHumidityPercent?: number;   // % — ainult 'eye_sensor'
  eyeMagnetClosed?: boolean;     // Magnetkontakt suletud — ainult 'eye_sensor'
  fuelLevelPct?: number;         // % (nt 74%); puudub, kui seade kütusetaset ei saada
  fuelConsumptionLh?: number;    // L/h (nt 23.8 L/h)
  engineRpm?: number;            // p/min; puudub, kui seade pöördeid ei saada või näit on vananenud
  engineTempC?: number;          // °C
  engineHours?: number;          // töötunnid
  ignition: boolean;             // Süüde sees
  hydraulicActive: boolean;      // Hüdraulika / rippsüsteem
  satelliteCount: number;        // Satelliite
  hdop: number;                  // Täpsusfaktor
  
  // GPS Asukoht
  position?: [number, number];   // [lat, lng]
  altitude?: number;             // m
  heading: number;               // 0 - 360 kraadi
  speedKmH: number;              // km/h
  status: VehicleStatus;
  lastUpdate: string;            // ISO timestamp
  lastReceivedAt?: string | null; // viimane seadmelt saadud andmepakett (ISO)
}

/**
 * Liitandmetega sõiduk kaardi ja vaadete jaoks (Vehicle + Device Telemetry + Implement)
 */
export interface EnrichedVehicle extends Vehicle {
  status: VehicleStatus;
  position?: [number, number];
  heading: number;
  speedKmH: number;
  altitude?: number;
  telemetry: {
    deviceId: string;
    batteryVoltage?: number;
    fuelLevelPct?: number;
    fuelConsumptionLh?: number;
    engineRpm?: number;
    engineTempC?: number;
    engineHours?: number;
    ignition: boolean;
    hydraulicActive: boolean;
    satelliteCount: number;
    hdop: number;
    lastUpdate: string;
  };
  implement?: {
    id: string;
    name: string;
    type: ImplementType;
    workingWidthM: number;
    offsetM?: number;
    isActive: boolean;
  };
}

// Sõitude register (taustaimport telemeetriast)
export interface TripPlaceRef { id: string; kind: 'FIELD' | 'POI'; label: string }
export interface TripStopInfo { lat: number; lng: number; place: TripPlaceRef | null; near?: TripPlaceRef & { distanceM: number } }
export interface Trip {
  id: string;
  deviceId: string;
  deviceLabel: string;
  vehicleId: string | null;
  vehicleName: string | null;
  implementId: string | null;
  implementName: string | null;
  widthM: number | null; // töölaius (m): käsitsi määratud või haakeriista vaikimisi laius
  manualImplement: boolean; // true = haakeriist/laius on sellel sõidul käsitsi määratud
  startedAt: string;
  endedAt: string;
  status: 'ACTIVE' | 'CLOSED';
  start: TripStopInfo;
  end: TripStopInfo;
  visits: { place: TripPlaceRef; arrive: string; leave: string }[];
  distanceKm: number;
  movingMinutes: number;
  idleMinutes: number;
  pauseCount: number;
  pauseMinutes: number;
  maxSpeedKmh: number | null;
  avgSpeedKmh: number | null;
  fuelLiters: number | null;
  fuelLevelStartPct: number | null;
  fuelLevelEndPct: number | null;
  engineHoursStart: number | null;
  engineHoursEnd: number | null;
  pointCount: number;
  areaHa: number | null; // põldude ha summa; tühi = haakeriista laius puudub
  notes: string | null;
  deletedAt: string | null; // kustutatud kui müra
  fields: TripField[];
  gapBefore: TripGap | null; // jälgimata töö märgid eelmise sõidu ja selle sõidu vahel
}
export interface TripFieldEntry { id: string; fieldWorkId: string; workTypeName: string; date: string }
// Sõidu osa ühel põllul (hooajal)
export interface TripField {
  fieldSeasonId: number;
  year: number;
  label: string;
  arriveAt: string;
  leaveAt: string;
  activeMinutes: number;
  areaHa: number | null;
  implementName: string | null;
  widthM: number | null;
  fuelFieldL: number | null;
  fuelSharedL: number | null;
  entries: TripFieldEntry[];
}
// Sõitude vahe: jälgimata töö märgid (null = ei saanud arvutada); kontrolli märge
export interface TripGap {
  id: string;
  startedAt: string;
  endedAt: string;
  powerLostMinutes: number | null;
  silentMinutes: number | null;
  fuelDropPct: number | null;
  jumpM: number | null;
  engineHoursGrowth: number | null;
  reviewedAt: string | null;
  reviewedBy: string | null;
  reviewNote: string | null;
}

export interface TripImportStatus {
  lastRunAt: string | null;
  devices: { deviceId: string; deviceLabel: string; lastError: string | null; lastErrorAt: string | null }[];
}
export interface TripFilter { from: string; to: string; vehicleId?: string; implementId?: string; status?: 'ACTIVE' | 'CLOSED'; unknownPlace?: boolean; unlinkedOnly?: boolean; deleted?: boolean; gaps?: 'all' | 'unreviewed' }

/** Sõidu rada kaardil: peenike joon + põllulõigud haakeriista laiusega. */
export type TripSwath = { fieldSeasonId: number; widthM: number; lines: [number, number][][] };
export type TripTrack = { points: [number, number][]; swaths: TripSwath[] };
