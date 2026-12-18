// src/types/crop.ts

import { DEFAULT_CROP_COLOR } from '../lib/dataColors';

export type CropGroup =
  | 'CEREAL'        // Teravili
  | 'OILSEED'       // Õlikultuur
  | 'LEGUME'        // Kaunvili
  | 'FORAGE_GRASS'  // Söödakultuur / Rohumaa
  | 'FALLOW'        // Kesa
  | 'OTHER';        // Muu

export interface CropVariety {
  id: string;
  cropId: string;
  name: string;                         // Sordinimi (nt 'Skagen', 'Planet', 'Mercedes')
  breeder?: string;                     // Aretaja / esindaja (nt Saaten-Union, KWS, RAGT)
  maturityDays?: string;                // Valmimisaeg / kasvuaeg (nt 'Varajane', 'Keskvalmiv', 'Hilissügisene')
  winterHardiness?: string;             // Talvekindlus (nt 'Väga hea', 'Hea', 'Rahuldav')
  recommendedSeedRateKgHa?: number;     // Soovituslik külvinorm kg/ha (nt 220)
  potentialYieldTonsHa?: number;        // Saagipotentsiaal t/ha (nt 9.5)
  qualityClass?: string;                // Kvaliteediklass (nt 'Toiduvili (E)', 'Toiduvili (I)', 'Söödavili', 'Õlisisaldus >48%')
  priaName?: string | null;             // PRIA nimetuse alus, kui PRIA eristab sorti (nt '"Sangaste" rukis')
  priaVarietyId?: string | null;        // PRIA sordiregistri kirje
  priaVarietyName?: string | null;      // registri kirje nimi (ainult väljundis)
  priaVarietyNo?: string | null;        // registri sordi number (ainult väljundis)
  priaVarietyActive?: boolean | null;   // kas sort on registris alles (ainult väljundis)
  notes?: string;                       // Sordiomadused ja märkused
  isActive?: boolean;
}

/** Saagipartii vilja muutmise eelvaade (server: harvestGrainMerge.ts) */
export interface GrainMergePreview {
  merges: { year: number; target: { id: string; name: string }; merged: { id: string; name: string }[]; newName: string }[];
  closedLeft: string[];
}

export interface Crop {
  id: string;
  name: string;                         // Kultuuri nimi (nt 'Talinisu', 'Suvioder', 'Taliraps')
  harvestGrain?: string | null;         // saagipartii vili (nt 'Oder'); tühi = kultuur ise
  confirmGrainMerge?: boolean;          // salvestusel: kinnitab saagipartiide liitmise
  scientificName?: string;              // Ladinakeelne nimetus (nt 'Triticum aestivum')
  group: CropGroup;                     // Kultuurigrupp
  color: string;                        // Värvikood kaardil (nt '#eab308')
  icon?: string;                        // Ikoon / emoji (nt '🌾', '🌱', '🌼')
  priaCode?: string;                    // PRIA kultuurikood (nt 'TNS', 'SOD', 'TRS')
  defaultSeedRateKgHa?: number;         // Vaikimisi soovituslik külvinorm kg/ha
  defaultYieldTonsHa?: number;          // Baas-saagiootus t/ha
  description?: string;                 // Agrotehniline kirjeldus või märkmed
  isWinterCrop?: boolean;               // Talivili (külv sügisel) — hooaeg algab eelmisel sügisel
  gddBaseC?: number;                    // Temperatuurisumma (GDD) baastemperatuur °C (vaikimisi 5)
  priaName?: string | null;             // PRIA nimetuse alus (nt 'Talinisu', 'Muu põlduba'); tühi = kultuuri nimi
  priaUndersowing?: boolean;            // PRIA eristab allakülvi (nimele lisandub allakülvi variant)
  priaNameWithoutUndersowing?: string | null;    // erandnimi; tühi = alus + " allakülvita"
  priaNameWithUndersowing?: string | null;       // erandnimi; tühi = alus + " allakülviga, v.a liblikõieliste allakülviga"
  priaNameWithLegumeUndersowing?: string | null; // erandnimi; tühi = alus + " liblikõieliste allakülviga"
  pppCropLabels?: string[];             // Käsitsi valitud taimekaitseregistri kultuurid; tühi = automaatne vaste
  varieties: CropVariety[];             // Alamregister antud kultuuri sortidest
  createdAt?: string;
  updatedAt?: string;
}

export const CROP_GROUP_CONFIG: Record<
  CropGroup,
  { label: string; icon: string; color: string; bgColor: string }
> = {
  CEREAL: {
    label: 'Teravili',
    icon: '🌾',
    color: DEFAULT_CROP_COLOR,
    bgColor: 'rgba(234, 179, 8, 0.15)'
  },
  OILSEED: {
    label: 'Õlikultuur',
    icon: '🌼',
    color: '#10b981',
    bgColor: 'rgba(16, 185, 129, 0.15)'
  },
  LEGUME: {
    label: 'Kaunvili',
    icon: '🌱',
    color: '#06b6d4',
    bgColor: 'rgba(6, 182, 212, 0.15)'
  },
  FORAGE_GRASS: {
    label: 'Rohumaa / Sööt',
    icon: '☘️',
    color: '#22c55e',
    bgColor: 'rgba(34, 197, 94, 0.15)'
  },
  FALLOW: {
    label: 'Kesa',
    icon: '🍂',
    color: '#64748b',
    bgColor: 'rgba(100, 116, 139, 0.15)'
  },
  OTHER: {
    label: 'Muu kultuur',
    icon: '🪴',
    color: '#8b5cf6',
    bgColor: 'rgba(139, 92, 246, 0.15)'
  }
};
