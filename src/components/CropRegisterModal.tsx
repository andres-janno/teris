// src/components/CropRegisterModal.tsx
import { DEFAULT_CROP_COLOR } from '../lib/dataColors';
import React, { useState, useMemo, useEffect, useRef } from 'react';
import { newRecordId } from '../services/newRecordId';
import { api } from '../services/api';
import { startLoad } from '../services/backgroundLoad';
import type { PppCropLabelsDto } from '../types/ppp';
import { PppCropLabelsSelect } from './ppp/PppCropLabelsSelect';
import {
  Sprout,
  Plus,
  Pencil,
  Trash2,
  Tag,
  Sparkles,
  Download
} from 'lucide-react';
import type { Crop, CropVariety, CropGroup } from '../types/crop';
import { grainOf, sameGrain } from '../services/harvestGrain';
import { PriaRegistrySelect, type PriaRegistryValue } from './pria/PriaRegistrySelect';
import { CROP_GROUP_CONFIG } from '../types/crop';
import type { MasterField } from '../types/fieldRegister';
import type { FarmingSeason } from '../types/season';
import { pickCropColor } from '../services/cropColors';
import { alertDialog, confirmDialog } from './ConfirmDialog';
import { seasonSelectorYears } from '../types/season';
import { UNDERSOWING_LABELS, defaultPriaVariantName, type Undersowing } from '../services/priaCropName';
import { Button, Dialog, DialogContent, DialogHeader, DialogForm, DialogBody, DialogFooter, Table, TableHeader, TableBody, TableRow, TableHead, TableCell, Badge, NumberInput, SearchInput, CheckboxField, Field, FieldRow, FormGrid, Input, Select, SectionTitle, PageHeader, cn } from './ui';
import { cellSubStackedClass, tableNameClass, tableTitleLineClass, tableSubTagsClass, tableMutedClass, boardViewClass, boardMainClass, boardBodyClass, boardContentClass, boardFooterClass, registerHeaderControlsClass, registerActionsBarClass, registerIoButtonsClass, searchFieldClass, yearSelectorGroupClass, dialogHeaderControlsClass, dialogActionsBarClass } from './ui/variants';
import { SeasonPicker } from './SeasonPicker';
import { downloadCsv } from '../lib/csv';
import { formatDecimal } from '../services/units';

interface CropRegisterModalProps {
  isOpen: boolean;
  onClose: () => void;
  crops: Crop[];
  onSaveCrop: (crop: Crop, failText?: string) => Promise<boolean>; // false: viga on kuvatud, vorm jääb avatuks
  onDeleteCrop: (cropId: string) => void;
  masterFields?: MasterField[];
  selectedYear?: number;
  // Avatud teise akna (nt põllu muutmise) pealt — kuvatakse kõige peal.
  isFullPage?: boolean;
  // Hooaja valik nagu Põldude registris (ilma selleta näidatakse ainult valitud aasta andmeid)
  seasons?: FarmingSeason[];
  onSelectYear?: (year: number) => void;
}

// Vaate veerud: kolm põhigruppi eraldi, ülejäänud grupid veerus „Muud“
const cropBlocks: { key: string; label: string; icon: string; groups: CropGroup[] }[] = [
  { key: 'cereal', label: 'Teraviljad', icon: '🌾', groups: ['CEREAL'] },
  { key: 'oilseed', label: 'Õlikultuurid', icon: '🌼', groups: ['OILSEED'] },
  { key: 'legume', label: 'Kaunviljad', icon: '🌱', groups: ['LEGUME'] },
  { key: 'other', label: 'Muud', icon: '🪴', groups: ['OTHER', 'FORAGE_GRASS', 'FALLOW'] }
];

// Neli veergu täidavad akna ülejäänud kõrguse (iga veeru tabel kerib eraldi); kitsamal kui 1400px 2/1 veergu ja leht kerib tervikuna
const CROP_GROUPS = 'grid min-h-0 flex-1 grid-cols-[repeat(3,minmax(0,1fr))_minmax(0,1.1fr)] grid-rows-[minmax(0,1fr)] gap-3 max-[1881px]:flex-none max-[1881px]:grid-cols-2 max-[1881px]:grid-rows-none max-[1881px]:items-start max-[961px]:grid-cols-1';

// Kitsal ekraanil (kuni 1000 px) ei mahu külvinorm ja saagiootus omaette veergudesse: need on siis väikese reana nime all
const WIDE_ONLY = 'max-[1001px]:hidden';
const ratesText = (seedRateKgHa?: number | null, yieldTonsHa?: number | null) =>
  [
    seedRateKgHa ? `${formatDecimal(seedRateKgHa, 2, 0)} kg/ha` : '',
    yieldTonsHa ? `${formatDecimal(yieldTonsHa, 2, 0)} t/ha` : ''
  ].filter(Boolean).join(' · ');
const RatesLine: React.FC<{ seedRateKgHa?: number | null; yieldTonsHa?: number | null }> = ({ seedRateKgHa, yieldTonsHa }) => {
  const text = ratesText(seedRateKgHa, yieldTonsHa);
  return text ? <div className={cn(cellSubStackedClass, 'tabular-nums min-[1001px]:hidden')} title="Külvinorm ja saagiootus">{text}</div> : null;
};
// Kultuuri/sordi andmeridade nimelahtri alamosa: kultuuri värvitriip tuleb lahtri --crop-color-ist (crop-bar), polster vasakul
const CROP_ROW_CELLS = '[&>td]:py-0.5 [&>td]:text-xs';
// Kultuuri ja sortide vahel joont pole (kultuuri rida, kui sorte on, ja iga sordi rida peale viimase)
const NO_ROW_LINE = '[&>td]:border-b-transparent';
// Kultuuri dialoogi (kultuur ja sort) sinine ülaäär
const CROP_DIALOG = 'border-t-4 border-t-info';

export const CropRegisterModal: React.FC<CropRegisterModalProps> = ({
  isOpen,
  onClose,
  crops,
  onSaveCrop,
  onDeleteCrop,
  masterFields = [],
  selectedYear = 2026,
  isFullPage = false,
  seasons = [],
  onSelectYear
}) => {
  const [searchQuery, setSearchQuery] = useState('');

  // Crop Editing State
  const [isEditingCrop, setIsEditingCrop] = useState(false);
  const [editCropId, setEditCropId] = useState<string | null>(null);
  const newIdRef = useRef(''); // uue kultuuri või sordi tunnus: kordussalvestus uuendab sama kirjet
  const [editCropName, setEditCropName] = useState('');
  const [editCropScientific, setEditCropScientific] = useState('');
  const [editCropGroup, setEditCropGroup] = useState<CropGroup>('CEREAL');
  const [editCropColor, setEditCropColor] = useState(DEFAULT_CROP_COLOR);
  const [editCropIcon, setEditCropIcon] = useState('🌾');
  const [editCropPriaCode, setEditCropPriaCode] = useState('');
  const [editCropSeedRate, setEditCropSeedRate] = useState<number | ''>('');
  const [editCropYield, setEditCropYield] = useState<number | ''>('');
  const [editCropDescription, setEditCropDescription] = useState('');
  const [editCropIsWinter, setEditCropIsWinter] = useState(false);
  const [editCropGddBase, setEditCropGddBase] = useState<number | undefined>(5);
  const [editCropGrain, setEditCropGrain] = useState(''); // saagipartii vili; tühi = kultuur ise
  // Juba kasutatud viljad (kultuur, mille vili erineb nimest), et sama vilja ei kirjutataks eri kujul
  const grainOptions = useMemo(() => {
    const out: string[] = [];
    for (const c of crops) if (c.harvestGrain?.trim() && !out.some((g) => sameGrain(g, grainOf(c)))) out.push(grainOf(c));
    return out.sort((a, b) => a.localeCompare(b, 'et'));
  }, [crops]);
  // PRIA nimetuse reegel; erandnimed tühjad = vaikimisi alus + allakülvi järelliide
  const [editCropPria, setEditCropPria] = useState({ name: '', undersowing: false, NONE: '', OTHER: '', LEGUME: '' });
  const [editPppLabels, setEditPppLabels] = useState<string[]>([]);
  const [pppRef, setPppRef] = useState<PppCropLabelsDto>({ auto: [], all: [] });
  // registri kultuuride soovitused (viivitusega); viga = tühi nimekiri
  useEffect(() => {
    if (!isEditingCrop) { setPppRef({ auto: [], all: [] }); return; }
    if (!editCropName.trim()) return;
    let stop = () => {};
    const t = setTimeout(() => {
      stop = startLoad('taimekaitse kultuurinimed',
        () => api.pppCropLabels({ name: editCropName, priaName: editCropPria.name || null, group: editCropGroup, winter: editCropIsWinter }),
        (r) => setPppRef((prev) => ({ auto: r.auto, all: prev.all.length ? prev.all : r.all })),
        () => setPppRef({ auto: [], all: [] }));
    }, 400);
    return () => { clearTimeout(t); stop(); };
  }, [isEditingCrop, editCropName, editCropPria.name, editCropGroup, editCropIsWinter]);
  // Uuele kultuurile värv automaatselt (talivili külm, suvivili soe toon); kasutaja võib üle kirjutada.
  const [editCropAutoColor, setEditCropAutoColor] = useState(false);

  // Variety Editing State
  const [isEditingVariety, setIsEditingVariety] = useState(false);
  const [busy, setBusy] = useState(false); // kultuuri või sordi salvestus käib
  const [varietyTargetCropId, setVarietyTargetCropId] = useState<string | null>(null);
  const [editVarietyId, setEditVarietyId] = useState<string | null>(null);
  const [editVarietyName, setEditVarietyName] = useState('');
  const [editVarietyBreeder, setEditVarietyBreeder] = useState('');
  const [editVarietyMaturity, setEditVarietyMaturity] = useState('');
  const [editVarietyWinterHardiness, setEditVarietyWinterHardiness] = useState('');
  const [editVarietySeedRate, setEditVarietySeedRate] = useState<number | ''>('');
  const [editVarietyPotentialYield, setEditVarietyPotentialYield] = useState<number | ''>('');
  const [editVarietyQualityClass, setEditVarietyQualityClass] = useState('');
  const [editVarietyPriaName, setEditVarietyPriaName] = useState('');
  const [editVarietyRegistry, setEditVarietyRegistry] = useState<PriaRegistryValue | null>(null);
  const [editVarietyNotes, setEditVarietyNotes] = useState('');

  // Calculate field acreage per crop for active season.
  // Ainult põllud, millel on TÄPSELT valitud aasta kirje (vt sama
  // muster FieldManagerModal/generateFieldCollectionForYear'is) —
  // muidu paisutaks mõne teise aasta kultuur/pindala vale aasta kokkuvõtet.
  const cropAcreageMap = useMemo(() => {
    const map: Record<string, number> = {};
    masterFields.forEach((field) => {
      const yearRec = field.history.find((h) => h.year === selectedYear);
      if (yearRec && yearRec.crop) {
        const cropName = yearRec.crop.toLowerCase().trim();
        // Sobita registri kultuuriga nime algusest, lõpust VÕI seest —
        // PRIA tekstid on tihti kujul "Muu põlduba" või "Punane ristik
        // (vähemalt 80%...)", mis ei ALGA baaskultuuri nimega, aga
        // sisaldavad seda.
        const match = crops.find(
          (c) => {
            const name = c.name.toLowerCase();
            return name === cropName || cropName.includes(name) || name.startsWith(cropName);
          }
        );
        const key = match ? match.id : cropName;
        map[key] = (map[key] || 0) + (yearRec.areaHa || 0);
        // Sordi pind: võti kultuuri id + sordinimi väiketähtedega
        if (match && yearRec.cropVariety) {
          const vKey = `${match.id}|${yearRec.cropVariety.toLowerCase().trim()}`;
          map[vKey] = (map[vKey] || 0) + (yearRec.areaHa || 0);
        }
      }
    });
    return map;
  }, [masterFields, crops, selectedYear]);

  // Overall Statistics
  const stats = useMemo(() => ({
    totalCrops: crops.length,
    totalVarieties: crops.reduce((sum, c) => sum + (c.varieties?.length || 0), 0)
  }), [crops]);

  // Hooaegade valik: sama reegel nagu Põldude registris
  const availableYearsList = useMemo(() => seasonSelectorYears(seasons), [seasons]);

  const handleExportCsv = () => {
    const headers = ['ID', 'Kultuur', 'Ladinakeelne nimi', 'Grupp', 'PRIA kood', 'Talivili', 'Külvinorm (kg/ha)', 'Saagiootus (t/ha)', `Külvipind ${selectedYear} (ha)`, 'Sordid'];
    downloadCsv(`teris_kultuuride_register_${selectedYear}.csv`, headers, [...crops].sort((a, b) => a.name.localeCompare(b.name, 'et')).map((c) => [
      c.id, c.name, c.scientificName, CROP_GROUP_CONFIG[c.group]?.label || c.group, c.priaCode, c.isWinterCrop ? 'jah' : 'ei',
      c.defaultSeedRateKgHa, c.defaultYieldTonsHa, Math.round((cropAcreageMap[c.id] || 0) * 100) / 100,
      (c.varieties || []).map((v) => v.name).join('; ')
    ]));
  };

  // Filtered crops list
  const filteredCrops = useMemo(() => {
    return crops.filter((crop) => {
      const q = searchQuery.toLowerCase();
      const matchesSearch =
        crop.name.toLowerCase().includes(q) ||
        (crop.scientificName && crop.scientificName.toLowerCase().includes(q)) ||
        (crop.priaCode && crop.priaCode.toLowerCase().includes(q)) ||
        (crop.description && crop.description.toLowerCase().includes(q)) ||
        crop.varieties.some(
          (v) =>
            v.name.toLowerCase().includes(q) ||
            (v.breeder && v.breeder.toLowerCase().includes(q)) ||
            (v.qualityClass && v.qualityClass.toLowerCase().includes(q))
        );

      return matchesSearch;
    });
  }, [crops, searchQuery]);

  // Kuvatud kultuuride pind kokku (sama summa, mis veergude päistes)
  const filteredHectares = useMemo(
    () => filteredCrops.reduce((sum, c) => sum + (cropAcreageMap[c.id] || 0), 0),
    [filteredCrops, cropAcreageMap]
  );

  // Handlers for Crop Form
  const startCreateCrop = (group: CropGroup = 'CEREAL') => {
    setEditCropId(null);
    newIdRef.current = newRecordId('crop');
    setEditCropName('');
    setEditCropScientific('');
    setEditCropGroup(group);
    setEditCropColor(pickCropColor(false, crops.map((c) => c.color)));
    setEditCropAutoColor(true);
    setEditCropIcon('🌾');
    setEditCropPriaCode('');
    setEditCropSeedRate('');
    setEditCropYield('');
    setEditCropDescription('');
    setEditCropIsWinter(false);
    setEditCropGddBase(5);
    setEditCropGrain('');
    setEditCropPria({ name: '', undersowing: group === 'CEREAL' || group === 'OILSEED', NONE: '', OTHER: '', LEGUME: '' });
    setEditPppLabels([]);
    setIsEditingCrop(true);
    setIsEditingVariety(false);
  };

  const startEditCrop = (crop: Crop) => {
    setEditCropId(crop.id);
    setEditCropName(crop.name);
    setEditCropScientific(crop.scientificName || '');
    setEditCropGroup(crop.group);
    setEditCropColor(crop.color);
    setEditCropAutoColor(false);
    setEditCropIcon(crop.icon || '🌾');
    setEditCropPriaCode(crop.priaCode || '');
    setEditCropSeedRate(crop.defaultSeedRateKgHa ?? '');
    setEditCropYield(crop.defaultYieldTonsHa ?? '');
    setEditCropDescription(crop.description || '');
    setEditCropIsWinter(crop.isWinterCrop === true);
    setEditCropGddBase(crop.gddBaseC ?? 5);
    setEditCropGrain(crop.harvestGrain ?? '');
    setEditCropPria({
      name: crop.priaName || '',
      undersowing: crop.priaUndersowing === true,
      NONE: crop.priaNameWithoutUndersowing || '',
      OTHER: crop.priaNameWithUndersowing || '',
      LEGUME: crop.priaNameWithLegumeUndersowing || ''
    });
    setEditPppLabels(crop.pppCropLabels ?? []);
    setIsEditingCrop(true);
    setIsEditingVariety(false);
  };

  const handleSaveCropForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editCropName.trim() || busy) return;
    // Saagipartii vili muutus olemasoleval kultuuril: enne kinnitus, kui lahtised partiid liidetakse
    const grain = editCropGrain.trim() || null;
    const before = crops.find((c) => c.id === editCropId);
    let confirmGrainMerge = false;
    if (before && grain !== (before.harvestGrain ?? null)) {
      try {
        const p = await api.previewCropGrain(before.id, grain);
        const removed = !grain && !!before.harvestGrain;
        const lines = [
          ...(p.merges.length ? ['Liidetakse saagipartiid:', ...p.merges.map((m) => `${m.year}: ${[m.target.name, ...m.merged.map((x) => x.name)].join(' + ')} → ${m.newName}`), '', 'Koristuskanded, kaalumised ja kulud tõstetakse ühte partiisse.'] : []),
          ...(p.closedLeft.length ? ['', `Suletud partiid jäävad eraldi: ${p.closedLeft.join(', ')}`] : []),
          ...(removed ? ['', `Kultuuri „${before.name}“ senised kanded jäävad vilja „${before.harvestGrain}“ partiisse; uued kanded lähevad kultuuri enda partiisse.`] : [])
        ];
        if (lines.length && !(await confirmDialog(lines.join('\n')))) return;
        confirmGrainMerge = p.merges.length > 0;
      } catch (err) {
        return void alertDialog(err instanceof Error ? err.message : 'Saagipartiide eelvaade ebaõnnestus');
      }
    }

    const existingCrop = crops.find((c) => c.id === editCropId);
    const updatedCrop: Crop = {
      id: editCropId || newIdRef.current,
      name: editCropName.trim(),
      scientificName: editCropScientific.trim() || undefined,
      group: editCropGroup,
      color: editCropColor,
      icon: editCropIcon.trim() || '🌾',
      priaCode: editCropPriaCode.trim() || undefined,
      defaultSeedRateKgHa: editCropSeedRate !== '' ? Number(editCropSeedRate) : undefined,
      defaultYieldTonsHa: editCropYield !== '' ? Number(editCropYield) : undefined,
      description: editCropDescription.trim() || undefined,
      isWinterCrop: editCropIsWinter,
      gddBaseC: editCropGddBase ?? 5,
      harvestGrain: grain,
      ...(confirmGrainMerge ? { confirmGrainMerge: true } : {}),
      pppCropLabels: editPppLabels,
      priaName: editCropPria.name.trim() || null,
      priaUndersowing: editCropPria.undersowing,
      priaNameWithoutUndersowing: (editCropPria.undersowing && editCropPria.NONE.trim()) || null,
      priaNameWithUndersowing: (editCropPria.undersowing && editCropPria.OTHER.trim()) || null,
      priaNameWithLegumeUndersowing: (editCropPria.undersowing && editCropPria.LEGUME.trim()) || null,
      varieties: existingCrop ? existingCrop.varieties : [],
      updatedAt: new Date().toISOString()
    };

    setBusy(true);
    const saved = await onSaveCrop(updatedCrop);
    setBusy(false);
    if (saved) setIsEditingCrop(false);
  };

  // Handlers for Variety Form
  const startCreateVariety = (crop: Crop) => {
    setVarietyTargetCropId(crop.id);
    setEditVarietyId(null);
    newIdRef.current = newRecordId('var');
    setEditVarietyName('');
    setEditVarietyBreeder('');
    setEditVarietyMaturity('');
    setEditVarietyWinterHardiness('');
    setEditVarietySeedRate(crop.defaultSeedRateKgHa ?? '');
    setEditVarietyPotentialYield(crop.defaultYieldTonsHa ?? '');
    setEditVarietyQualityClass('');
    setEditVarietyPriaName('');
    setEditVarietyRegistry(null);
    setEditVarietyNotes('');
    setIsEditingVariety(true);
    setIsEditingCrop(false);
  };

  const startEditVariety = (crop: Crop, variety: CropVariety) => {
    setVarietyTargetCropId(crop.id);
    setEditVarietyId(variety.id);
    setEditVarietyName(variety.name);
    setEditVarietyBreeder(variety.breeder || '');
    setEditVarietyMaturity(variety.maturityDays || '');
    setEditVarietyWinterHardiness(variety.winterHardiness || '');
    setEditVarietySeedRate(variety.recommendedSeedRateKgHa ?? '');
    setEditVarietyPotentialYield(variety.potentialYieldTonsHa ?? '');
    setEditVarietyQualityClass(variety.qualityClass || '');
    setEditVarietyPriaName(variety.priaName || '');
    setEditVarietyRegistry(variety.priaVarietyId ? { id: variety.priaVarietyId, name: variety.priaVarietyName ?? 'tundmatu registrikirje', regNo: variety.priaVarietyNo ?? '', active: variety.priaVarietyActive ?? undefined } : null);
    setEditVarietyNotes(variety.notes || '');
    setIsEditingVariety(true);
    setIsEditingCrop(false);
  };

  const handleSaveVarietyForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!varietyTargetCropId || !editVarietyName.trim() || busy) return;

    const crop = crops.find((c) => c.id === varietyTargetCropId);
    if (!crop) return;

    const newVariety: CropVariety = {
      id: editVarietyId || newIdRef.current,
      cropId: varietyTargetCropId,
      name: editVarietyName.trim(),
      breeder: editVarietyBreeder.trim() || undefined,
      maturityDays: editVarietyMaturity.trim() || undefined,
      winterHardiness: editVarietyWinterHardiness.trim() || undefined,
      recommendedSeedRateKgHa: editVarietySeedRate !== '' ? Number(editVarietySeedRate) : undefined,
      potentialYieldTonsHa: editVarietyPotentialYield !== '' ? Number(editVarietyPotentialYield) : undefined,
      qualityClass: editVarietyQualityClass.trim() || undefined,
      priaName: editVarietyPriaName.trim() || null,
      priaVarietyId: editVarietyRegistry?.id ?? null,
      notes: editVarietyNotes.trim() || undefined,
      isActive: true
    };

    let updatedVarieties: CropVariety[];
    if (editVarietyId) {
      updatedVarieties = crop.varieties.map((v) => (v.id === editVarietyId ? newVariety : v));
    } else {
      updatedVarieties = [...crop.varieties, newVariety];
    }

    setBusy(true);
    const saved = await onSaveCrop({
      ...crop,
      varieties: updatedVarieties,
      updatedAt: new Date().toISOString()
    }, 'Sordi salvestamine ebaõnnestus');
    setBusy(false);
    if (saved) setIsEditingVariety(false);
  };

  const handleDeleteVariety = async (crop: Crop, varietyId: string, varietyName: string) => {
    if (await confirmDialog(`Kas soovid kindlasti eemaldada sordi "${varietyName}" kultuurilt "${crop.name}"?`)) {
      const updatedVarieties = crop.varieties.filter((v) => v.id !== varietyId);
      await onSaveCrop({
        ...crop,
        varieties: updatedVarieties,
        updatedAt: new Date().toISOString()
      }, 'Sordi eemaldamine ebaõnnestus');
    }
  };

  if (!isOpen && !isFullPage) return null;

  const targetCropForVariety = crops.find((c) => c.id === varietyTargetCropId);

  const bodyContent = (
    <>
      {/* Quick Stats Bar */}
          <div className={isFullPage ? registerHeaderControlsClass : dialogHeaderControlsClass}>
            <div className={yearSelectorGroupClass}>
              {onSelectYear && (
                <>
                  <SeasonPicker years={availableYearsList} value={selectedYear} onChange={onSelectYear} seasons={seasons} />
                </>
              )}
              <div className={registerIoButtonsClass}>
                <Button
                  size="sm"
                  onClick={handleExportCsv}
                  title="Ekspordi kultuuride register CSV failina"
                >
                  <Download size={14} />
                  <span>CSV Eksport</span>
                </Button>
                <Button variant="primary" size="sm" onClick={() => startCreateCrop()}>
                  <Plus size={14} />
                  <span>Lisa uus kultuur</span>
                </Button>
              </div>
            </div>
          </div>

          {/* Otsing */}
          <div className={isFullPage ? registerActionsBarClass : dialogActionsBarClass}>
            <SearchInput className={isFullPage ? searchFieldClass : undefined} value={searchQuery} onChange={setSearchQuery} placeholder="Otsi kultuuri, sorti, aretajat või PRIA koodi..." aria-label="Otsi kultuuri, sorti, aretajat või PRIA koodi..." />
            <span className="text-lg leading-natural text-foreground" title={`${selectedYear}. a külvipind kokku (kuvatud kultuurid)`}>
              Kokku: <strong>{formatDecimal(filteredHectares)} ha</strong>
            </span>
          </div>

          {/* 1. Kultuuri lisamine/muutmine eraldi aknas registri peal */}
          {isEditingCrop && (
            <Dialog open onOpenChange={(open) => { if (!open) setIsEditingCrop(false); }}>
            <DialogContent size="lg" className={CROP_DIALOG} dismissible={!busy}>
            <DialogForm onSubmit={handleSaveCropForm}>
              <DialogHeader
                icon={<Pencil size={20} />}
                title={editCropId ? `Muuda kultuuri: ${editCropName}` : 'Lisa uus kultuur'}
              />

              <DialogBody>

              <SectionTitle ruled>
                <Sprout size={14} />
                <span>1. Kultuuri põhiandmed</span>
              </SectionTitle>
              <FormGrid>
                <Field label="Kultuuri nimetus *" htmlFor="crop-name">
                  <Input
                    id="crop-name"
                    type="text"
                    required
                    placeholder="nt Talinisu, Suvioder, Taliraps"
                    value={editCropName}
                    onChange={(e) => setEditCropName(e.target.value)}
                  />
                </Field>

                <Field label="Ladinakeelne nimi (botaaniline)" htmlFor="crop-scientific">
                  <Input
                    id="crop-scientific"
                    type="text"
                    placeholder="nt Triticum aestivum"
                    value={editCropScientific}
                    onChange={(e) => setEditCropScientific(e.target.value)}
                  />
                </Field>

                <Field label="Kultuurigrupp *" htmlFor="crop-group">
                  <Select
                    id="crop-group"
                    value={editCropGroup}
                    onValueChange={(v) => setEditCropGroup(v as CropGroup)}
                    options={Object.entries(CROP_GROUP_CONFIG).map(([grp, cfg]) => ({ value: grp, label: `${cfg.icon} ${cfg.label}` }))}
                  />
                </Field>

                <Field>
                  <CheckboxField
                    checked={editCropIsWinter}
                    onCheckedChange={(checked) => {
                      setEditCropIsWinter(checked);
                      if (editCropAutoColor) setEditCropColor(pickCropColor(checked, crops.map((c) => c.color)));
                    }}
                    label="Talivili (külvatakse sügisel)"
                  />
                </Field>

                <Field label="Saagipartii vili" htmlFor="crop-grain" hint="Sama viljaga kultuurid on hooajal ühes saagipartiis (nt talioder ja suvioder → Oder). Tühi = kultuur ise.">
                  <Input id="crop-grain" list="crop-grains" placeholder={editCropName.trim() || 'nt Oder'} value={editCropGrain} onChange={(e) => setEditCropGrain(e.target.value)} />
                  <datalist id="crop-grains">{grainOptions.map((g) => <option key={g} value={g} />)}</datalist>
                </Field>

                <Field label="GDD baastemperatuur (°C)" htmlFor="crop-gdd" hint="Temperatuurisumma arvutatakse päeva keskmisest miinus see väärtus. Teravili ja raps 5, mais 10.">
                  <NumberInput id="crop-gdd" value={editCropGddBase} onChange={(v) => setEditCropGddBase(v ?? undefined)} min={0} max={15} />
                </Field>

                <Field label="Värv kaardil ja ikoon" htmlFor="crop-color">
                  <FieldRow>
                    <Input
                      id="crop-color"
                      className="w-12.5 flex-none p-0.5"
                      type="color"
                      value={editCropColor}
                      onChange={(e) => {
                        setEditCropColor(e.target.value);
                        setEditCropAutoColor(false);
                      }}
                      title="Kultuuri värv kaardil"
                    />
                    <Input
                      type="text"
                      value={editCropIcon}
                      onChange={(e) => setEditCropIcon(e.target.value)}
                      className="w-15 flex-none text-center text-xl"
                      aria-label="Ikoon"
                      placeholder="🌾"
                      title="Emoji või sümbol"
                    />
                    <Input
                      type="text"
                      aria-label="PRIA kood"
                      placeholder="PRIA kood (nt TNS)"
                      value={editCropPriaCode}
                      onChange={(e) => setEditCropPriaCode(e.target.value)}
                    />
                  </FieldRow>
                  {editCropId === null && (
                    <span title="Talivili saab külma, suvivili sooja tooni, mida ükski kultuur veel ei kasuta">
                      <CheckboxField
                        className="mt-1.5 text-xs text-muted-foreground"
                        checked={editCropAutoColor}
                        onCheckedChange={(checked) => {
                          setEditCropAutoColor(checked);
                          if (checked) setEditCropColor(pickCropColor(editCropIsWinter, crops.map((c) => c.color)));
                        }}
                        label="Genereeri värv automaatselt (talivili külm, suvivili soe toon)"
                      />
                    </span>
                  )}
                </Field>

                <Field label="Vaikimisi külvinorm (kg/ha)" htmlFor="crop-seed-rate">
                  <NumberInput
                    id="crop-seed-rate"
                    decimals={1}
                    placeholder="nt 220"
                    value={editCropSeedRate === '' ? null : editCropSeedRate}
                    onChange={(v) => setEditCropSeedRate(v ?? '')}
                  />
                </Field>

                <Field label="Baas-saagiootus (t/ha)" htmlFor="crop-yield">
                  <NumberInput
                    id="crop-yield"
                    decimals={1}
                    placeholder="nt 7,5"
                    value={editCropYield === '' ? null : editCropYield}
                    onChange={(v) => setEditCropYield(v ?? '')}
                  />
                </Field>

                <Field label="Agrotehniline kirjeldus ja märkused" htmlFor="crop-description" span="full">
                  <Input
                    id="crop-description"
                    type="text"
                    placeholder="nt Nõudlik eelvilja suhtes, sobib varajaseks külviks..."
                    value={editCropDescription}
                    onChange={(e) => setEditCropDescription(e.target.value)}
                  />
                </Field>

                <Field label="Taimekaitse registri kultuurid" htmlFor="crop-ppp-labels" span="full">
                  <PppCropLabelsSelect value={editPppLabels} onChange={setEditPppLabels} auto={pppRef.auto} all={pppRef.all} />
                </Field>

                <Field label="PRIA nimetus" htmlFor="crop-pria-name" span="full">
                  <Input
                    id="crop-pria-name"
                    type="text"
                    placeholder={editCropName.trim() || 'nt Muu põlduba'}
                    value={editCropPria.name}
                    onChange={(e) => setEditCropPria({ ...editCropPria, name: e.target.value })}
                    title="Nimi PRIA põllumajanduskultuuride loetelust; tühi = kultuuri nimi. Põllu hooaja PRIA nimetus tuletatakse sellest."
                  />
                  <CheckboxField
                    checked={editCropPria.undersowing}
                    onCheckedChange={(checked) => setEditCropPria({ ...editCropPria, undersowing: checked })}
                    label="PRIA eristab allakülvi (nimele lisandub allakülvi variant)"
                  />
                </Field>

                {editCropPria.undersowing && (Object.keys(UNDERSOWING_LABELS) as Undersowing[]).map((u) => (
                  <Field label={`PRIA nimetus: ${UNDERSOWING_LABELS[u].toLowerCase()}`} htmlFor={`crop-pria-${u}`} span="full" key={u}>
                    <Input
                      id={`crop-pria-${u}`}
                      type="text"
                      placeholder={defaultPriaVariantName(editCropPria.name.trim() || editCropName.trim() || 'Kultuur', u)}
                      value={editCropPria[u]}
                      onChange={(e) => setEditCropPria({ ...editCropPria, [u]: e.target.value })}
                      title="Täida ainult siis, kui PRIA nimi erineb vaikimisi nimest"
                    />
                  </Field>
                ))}
              </FormGrid>

              </DialogBody>

              <DialogFooter>
                <Button type="button" variant="ghost" disabled={busy} onClick={() => setIsEditingCrop(false)}>
                  Loobu
                </Button>
                <Button type="submit" variant="primary" disabled={busy}>
                  Salvesta kultuur
                </Button>
              </DialogFooter>
            </DialogForm>
            </DialogContent>
            </Dialog>
          )}

          {/* 2. Sordi lisamine/muutmine eraldi aknas registri peal */}
          {isEditingVariety && targetCropForVariety && (
            <Dialog open onOpenChange={(open) => { if (!open) setIsEditingVariety(false); }}>
            <DialogContent size="lg" className={CROP_DIALOG} dismissible={!busy}>
            <DialogForm onSubmit={handleSaveVarietyForm}>
              <DialogHeader
                icon={<Tag size={20} />}
                title={editVarietyId ? `Muuda sorti: ${editVarietyName}` : `Lisa sort: ${targetCropForVariety.name}`}
              />

              <DialogBody>

              <SectionTitle ruled>
                <Sparkles size={14} />
                <span>Sordi omadused ja aretusandmed ({targetCropForVariety.name})</span>
              </SectionTitle>
              <FormGrid>
                <Field label="Sordinimi *" htmlFor="variety-name">
                  <Input
                    id="variety-name"
                    type="text"
                    required
                    placeholder="nt Skagen, Planet, Mercedes"
                    value={editVarietyName}
                    onChange={(e) => setEditVarietyName(e.target.value)}
                  />
                </Field>

                <Field label="Aretaja / Esindaja" htmlFor="variety-breeder">
                  <Input
                    id="variety-breeder"
                    type="text"
                    placeholder="nt Nordic Seed, KWS, Saaten-Union"
                    value={editVarietyBreeder}
                    onChange={(e) => setEditVarietyBreeder(e.target.value)}
                  />
                </Field>

                <Field label="Valmimisaeg / Kasvuea pikkus" htmlFor="variety-maturity">
                  <Input
                    id="variety-maturity"
                    type="text"
                    placeholder="nt Varajane, Keskvalmiv, 95 päeva"
                    value={editVarietyMaturity}
                    onChange={(e) => setEditVarietyMaturity(e.target.value)}
                  />
                </Field>

                <Field label="Talvekindlus" htmlFor="variety-hardiness">
                  <Input
                    id="variety-hardiness"
                    type="text"
                    placeholder="nt Väga hea, Hea, Kevadine"
                    value={editVarietyWinterHardiness}
                    onChange={(e) => setEditVarietyWinterHardiness(e.target.value)}
                  />
                </Field>

                <Field label="Soovituslik külvinorm (kg/ha)" htmlFor="variety-seed-rate">
                  <NumberInput
                    id="variety-seed-rate"
                    decimals={1}
                    placeholder="nt 210"
                    value={editVarietySeedRate === '' ? null : editVarietySeedRate}
                    onChange={(v) => setEditVarietySeedRate(v ?? '')}
                  />
                </Field>

                <Field label="Saagipotentsiaal (t/ha)" htmlFor="variety-yield">
                  <NumberInput
                    id="variety-yield"
                    decimals={1}
                    placeholder="nt 9,5"
                    value={editVarietyPotentialYield === '' ? null : editVarietyPotentialYield}
                    onChange={(v) => setEditVarietyPotentialYield(v ?? '')}
                  />
                </Field>

                <Field label="Kvaliteediklass / Sihtotstarve" htmlFor="variety-quality">
                  <Input
                    id="variety-quality"
                    type="text"
                    placeholder="nt Toiduvili (E), Õlleoder, Sööt"
                    value={editVarietyQualityClass}
                    onChange={(e) => setEditVarietyQualityClass(e.target.value)}
                  />
                </Field>

                <Field label="PRIA nimetus" htmlFor="variety-pria-name">
                  <Input
                    id="variety-pria-name"
                    type="text"
                    placeholder="tühi = kultuuri PRIA nimetus"
                    value={editVarietyPriaName}
                    onChange={(e) => setEditVarietyPriaName(e.target.value)}
                    title='Ainult siis, kui PRIA loetelus on sort eraldi (nt "Sangaste" rukis, põlduba "Jõgeva")'
                  />
                </Field>

                <Field label="Sordiregistri sort" htmlFor="variety-pria-registry" span="full">
                  <PriaRegistrySelect id="variety-pria-registry" kind="VARIETY" value={editVarietyRegistry} onChange={setEditVarietyRegistry} />
                </Field>

                <Field label="Märkused sordi kohta" htmlFor="variety-notes">
                  <Input
                    id="variety-notes"
                    type="text"
                    placeholder="nt Kõrge proteiinisisaldus, vastupidav pruunroostele"
                    value={editVarietyNotes}
                    onChange={(e) => setEditVarietyNotes(e.target.value)}
                  />
                </Field>

              </FormGrid>

              </DialogBody>

              <DialogFooter>
                <Button type="button" variant="ghost" disabled={busy} onClick={() => setIsEditingVariety(false)}>
                  Loobu
                </Button>
                <Button type="submit" variant="primary" disabled={busy}>
                  Salvesta sort
                </Button>
              </DialogFooter>
            </DialogForm>
            </DialogContent>
            </Dialog>
          )}

          {/* Kultuurid neljas veerus (teraviljad, õlikultuurid, kaunviljad, muud);
              sortide alamregister avaneb kultuuri rea alla */}
          <div className={CROP_GROUPS}>
            {cropBlocks.map((block) => {
              const blockCrops = filteredCrops
                .filter((c) => block.groups.includes(c.group))
                .sort((a, b) => a.name.localeCompare(b.name, 'et'));
              const blockHa = blockCrops.reduce((sum, c) => sum + (cropAcreageMap[c.id] || 0), 0);
              const showGroupTag = block.groups.length > 1;

              return (
                <section key={block.key} className="flex min-h-0 min-w-0 flex-col gap-2">
                  <div className="flex items-center gap-2 px-0.5">
                    <h4 className="m-0 flex items-center gap-1.5 text-base font-semibold text-foreground">
                      <span>{block.icon}</span>
                      <span>{block.label}</span>
                      <Badge>{blockCrops.length}</Badge>
                    </h4>
                    {blockHa > 0 && <span className="ml-auto text-sm font-semibold text-muted-foreground tabular-nums">{formatDecimal(blockHa)} ha</span>}
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      className="ml-auto"
                      onClick={() => startCreateCrop(block.groups[0])}
                      title={`Lisa uus kultuur: ${block.label}`}
                    >
                      <Plus size={15} />
                    </Button>
                  </div>

                  {blockCrops.length > 0 ? (
                    <Table scroll="fill" bordered containerClassName="max-[1881px]:min-h-0 max-[1881px]:flex-none">
                        <TableHeader>
                          <TableRow>
                            <TableHead>Kultuur</TableHead>
                            <TableHead numeric className="px-1.5 whitespace-normal">Pind, ha</TableHead>
                            <TableHead numeric className={cn('px-1.5 whitespace-normal', WIDE_ONLY)}>Külvinorm, kg/ha</TableHead>
                            <TableHead numeric className={cn('px-1.5 whitespace-normal', WIDE_ONLY)}>Saagiootus, t/ha</TableHead>
                            <TableHead actions><span className="sr-only">Tegevused</span></TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {blockCrops.map((crop) => {
                            const groupCfg = CROP_GROUP_CONFIG[crop.group] || CROP_GROUP_CONFIG.OTHER;
                            const acreageHa = cropAcreageMap[crop.id] || 0;
                            const cropStyle = { '--crop-color': crop.color } as React.CSSProperties;

                            return (
                              <React.Fragment key={crop.id}>
                                <TableRow className={cn(crop.varieties.length > 0 && NO_ROW_LINE)}>
                                  <TableCell wrap className="crop-bar pl-3" style={cropStyle} title={crop.description || undefined}>
                                    <div className={tableTitleLineClass}>
                                      <span className={cn(tableNameClass, 'font-medium leading-4')}>{crop.name}</span>
                                    </div>
                                    {crop.scientificName && <div className={cn(cellSubStackedClass, 'italic')}>{crop.scientificName}</div>}
                                    <RatesLine seedRateKgHa={crop.defaultSeedRateKgHa} yieldTonsHa={crop.defaultYieldTonsHa} />
                                    <div className={cn(tableSubTagsClass, 'mt-0')}>
                                      <Badge tone={crop.isWinterCrop ? 'info' : 'neutral'}>
                                        {crop.isWinterCrop ? '❄️ Talivili' : '☀️ Suvivili'}
                                      </Badge>
                                      {crop.priaCode && <Badge tone="info" className="num" title="PRIA toetuse kultuurikood">{crop.priaCode}</Badge>}
                                      {showGroupTag && <Badge>{groupCfg.icon} {groupCfg.label}</Badge>}
                                    </div>
                                  </TableCell>
                                  <TableCell numeric className={cn('px-1.5', !(acreageHa > 0) && tableMutedClass)}>
                                    {acreageHa > 0 ? formatDecimal(acreageHa) : '–'}
                                  </TableCell>
                                  <TableCell numeric className={cn('px-1.5', WIDE_ONLY, !crop.defaultSeedRateKgHa && tableMutedClass)}>
                                    {crop.defaultSeedRateKgHa ? formatDecimal(crop.defaultSeedRateKgHa, 2, 0) : '–'}
                                  </TableCell>
                                  <TableCell numeric className={cn('px-1.5', WIDE_ONLY, !crop.defaultYieldTonsHa && tableMutedClass)}>
                                    {crop.defaultYieldTonsHa ? formatDecimal(crop.defaultYieldTonsHa, 2, 0) : '–'}
                                  </TableCell>
                                  <TableCell actions>
                                      <Button
                                        variant="ghost"
                                        size="icon-sm"
                                        onClick={() => startCreateVariety(crop)}
                                        title={`Lisa uus sort kultuurile "${crop.name}"`}
                                      >
                                        <Plus size={14} />
                                      </Button>
                                      <Button variant="ghost" size="icon-sm" onClick={() => startEditCrop(crop)} title="Muuda">
                                        <Pencil size={14} />
                                      </Button>
                                      <Button
                                        variant="danger-ghost"
                                        size="icon-sm"
                                        onClick={async () => {
                                          if (await confirmDialog(`Kas soovid kindlasti kustutada kultuuri "${crop.name}" ja kõik selle sordid?`)) {
                                            onDeleteCrop(crop.id);
                                          }
                                        }}
                                        title="Kustuta kultuur registrist"
                                      >
                                        <Trash2 size={14} />
                                      </Button>
</TableCell>
                                </TableRow>

                                {/* Sordid kohe kultuuri all, nihkega */}
                                {crop.varieties.map((variety, vIdx) => {
                                  const details = [
                                    variety.breeder,
                                    variety.maturityDays,
                                    variety.winterHardiness && `talvekindlus: ${variety.winterHardiness}`,
                                    variety.qualityClass
                                  ].filter(Boolean).join(' · ');
                                  const isLast = vIdx === crop.varieties.length - 1;
                                  const varietyHa = cropAcreageMap[`${crop.id}|${variety.name.toLowerCase().trim()}`] || 0;
                                  return (
                                    <TableRow key={variety.id} className={cn(CROP_ROW_CELLS, !isLast && NO_ROW_LINE, isLast && '[&>td]:pb-2')}>
                                      <TableCell wrap className="crop-bar pl-6" style={cropStyle} title={variety.notes || undefined}>
                                        <span className="font-medium text-foreground">{variety.name}</span>
                                        {details && <div className={cellSubStackedClass}>{details}</div>}
                                        <RatesLine seedRateKgHa={variety.recommendedSeedRateKgHa} yieldTonsHa={variety.potentialYieldTonsHa} />
                                      </TableCell>
                                      <TableCell numeric className={cn('px-1.5', !(varietyHa > 0) && tableMutedClass)}>
                                        {varietyHa > 0 ? formatDecimal(varietyHa) : '–'}
                                      </TableCell>
                                      <TableCell numeric className={cn('px-1.5', WIDE_ONLY, !variety.recommendedSeedRateKgHa && tableMutedClass)}>
                                        {variety.recommendedSeedRateKgHa ? formatDecimal(variety.recommendedSeedRateKgHa, 2, 0) : '–'}
                                      </TableCell>
                                      <TableCell numeric className={cn('px-1.5', WIDE_ONLY, !variety.potentialYieldTonsHa && tableMutedClass)}>
                                        {variety.potentialYieldTonsHa ? formatDecimal(variety.potentialYieldTonsHa, 2, 0) : '–'}
                                      </TableCell>
                                      <TableCell actions>
                                          <Button
                                            type="button"
                                            variant="ghost"
                                            size="icon-sm"
                                            onClick={() => startEditVariety(crop, variety)}
                                            title="Muuda sordi andmeid"
                                          >
                                            <Pencil size={14} />
                                          </Button>
                                          <Button
                                            type="button"
                                            variant="danger-ghost"
                                            size="icon-sm"
                                            onClick={() => handleDeleteVariety(crop, variety.id, variety.name)}
                                            title="Kustuta sort"
                                          >
                                            <Trash2 size={14} />
                                          </Button>
</TableCell>
                                    </TableRow>
                                  );
                                })}
                              </React.Fragment>
                            );
                          })}
                        </TableBody>
                      </Table>
                  ) : (
                    <div className="min-h-0 flex-1 rounded-md border border-dashed border-border bg-popover px-3 py-4 text-center text-sm text-subtle max-[1881px]:flex-none">
                      {searchQuery ? 'Otsingule vastavaid kultuure pole' : 'Kultuure pole lisatud'}
                    </div>
                  )}
                </section>
              );
            })}
          </div>
    </>
  );

  if (isFullPage) {
    return (
      <div className={boardViewClass}>
        <main className={boardMainClass}>
          <PageHeader icon={<Sprout />} title="Kultuurid" helpKey="view.crops" subtitle="Kultuuride ja sortide register, värvikoodid, külvinormid ja saagiootused" />
          <div className={boardBodyClass}>
            <div className={boardContentClass}>
              {bodyContent}
            </div>
          </div>
          <div className={boardFooterClass}>
            <span>
              Kuvatakse {filteredCrops.length} kultuuri {crops.length}-st &bull; Seotud hooaeg: {selectedYear}
            </span>
          </div>
        </main>
      </div>
    );
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent size="full" className="flex flex-col">
        <DialogHeader
          icon={<Sprout size={24} />}
          title="Kultuuride ja Sortide Register"
          description={`Põllukultuurid, sortide alamregistrid, külvinormid ja saagiootused (${stats.totalCrops} kultuuri, ${stats.totalVarieties} sorti)`}
        />

        <DialogBody>
          {bodyContent}
        </DialogBody>

        <DialogFooter>
          <div className="mr-auto">
            <span className="text-sm text-muted-foreground">
              Kuvatakse {filteredCrops.length} kultuuri {crops.length}-st &bull; Seotud hooaeg: {selectedYear}
            </span>
          </div>
          <Button variant="ghost" onClick={onClose}>
            Sulge
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
