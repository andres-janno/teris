// src/components/ArticleFormDialog.tsx — artikli lisamine/muutmine (Artiklite leht ja Tööde register)
import React, { useEffect, useState } from 'react';
import { Pencil } from 'lucide-react';
import { api } from '../services/api';
import { OwnerAttachments } from './attachments/OwnerAttachments';
import { LinkedAttachments } from './attachments/LinkedAttachments';
import type { LinkedAttachmentDto } from '../services/attachmentTypes';
import { alertDialog, confirmDialog } from './ConfirmDialog';
import type { Article, ArticleCategory } from '../types/fieldWork';
import type { Warehouse } from '../types/stock';
import { ARTICLE_GROUPS, ARTICLE_GROUP_LABEL, articleFieldRules, sanitizeArticleFields, type ArticleSystemKind } from '../services/articleRules';
import { convertQty } from '../services/units';
import { PriaRegistrySelect, type PriaRegistryValue } from './pria/PriaRegistrySelect';
import { PppUsesDialog } from './ppp/PppUsesDialog';
import { usePriaClassifier, priaOptions } from './pria/usePriaClassifier';
import {
  Alert, Button, CheckboxField, Dialog, DialogBody, DialogContent, DialogFooter, DialogForm, DialogHeader, Field, FormGrid, Input, NumberInput, Select, Textarea, SectionTitle } from './ui';

// Kordusteta (tõstutundetult) ja tähestiku järjekorras
const distinctValues = (values: (string | null | undefined)[]) => {
  const byKey = new Map<string, string>();
  for (const raw of values) {
    const v = raw?.trim();
    if (v && !byKey.has(v.toLowerCase())) byKey.set(v.toLowerCase(), v);
  }
  return [...byKey.values()].sort((a, b) => a.localeCompare(b, 'et'));
};

// PRIA materjali liigi nimekirjad (PRIA klassifikaatorid) artikli süsteemse liigi järgi; väetisel ka lupjamise materjalid
const REGISTER_KINDS: readonly ArticleSystemKind[] = ['SEED', 'FERTILIZER', 'PLANT_PROTECTION'];
const NUTRIENTS = [['nPct', 'N'], ['pPct', 'P'], ['kPct', 'K']] as const;
type NutrientKey = (typeof NUTRIENTS)[number][0];

const fmtPct = (n: number | null | undefined) => (n == null ? '' : n.toLocaleString('et-EE', { maximumFractionDigits: 3, useGrouping: false }));

interface ArticleFormDialogProps {
  initial: Partial<Article>;
  onClose: () => void;
  onSaved: () => void;
  canManageFinance: boolean;
}

export const ArticleFormDialog: React.FC<ArticleFormDialogProps> = ({ initial, onClose, onSaved, canManageFinance }) => {
  const [form, setForm] = useState<Partial<Article>>(initial);
  // Laokannete dokumendid selle artikliga (tarne saatelehed, analüüsid): ainult finantsjuht ja admin
  const [docAttachments, setDocAttachments] = useState<LinkedAttachmentDto[] | null>(null);
  useEffect(() => {
    if (!initial.id || !canManageFinance) return;
    let alive = true;
    api.listArticleDocumentAttachments(initial.id)
      .then((rows) => { if (alive) setDocAttachments(rows); })
      .catch(() => { if (alive) setDocAttachments(null); });
    return () => { alive = false; };
  }, [initial.id, canManageFinance]);
  const [busy, setBusy] = useState(false);
  // Tootja ja ühiku valikud: teistel materjalidel kasutatud väärtused; uus väärtus lisandub salvestamisel
  const [manufacturers, setManufacturers] = useState<string[]>([]);
  const [units, setUnits] = useState<string[]>([]);
  const [all, setAll] = useState<Article[]>([]);
  const [categories, setCategories] = useState<ArticleCategory[]>([]);
  const [crops, setCrops] = useState<{ id: string; name: string }[]>([]);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [price, setPrice] = useState<number | null>(initial.price ?? null);
  const cat = categories.find((c) => c.id === form.categoryId);
  const rules = cat ? articleFieldRules(cat.group, cat.systemKind) : null;
  const isTimeService = cat?.group === 'SERVICE' && ['LABOR_TIME', 'MACHINE_TIME', 'IMPLEMENT_TIME', 'DRYING_TIME'].includes(cat.systemKind ?? '');
  const registerKind = rules?.pria && cat?.systemKind && REGISTER_KINDS.includes(cat.systemKind) ? cat.systemKind : null;
  const seedRegisters = usePriaClassifier(registerKind === 'SEED' ? 'SORDIREGISTER' : '');
  const fertilizerMaterials = usePriaClassifier(registerKind === 'FERTILIZER' ? 'VAETAMISE_MATERJAL' : '');
  const limingMaterials = usePriaClassifier(registerKind === 'FERTILIZER' ? 'LUPJAMISE_MATERJAL' : '');
  const plantProtectionMaterials = usePriaClassifier(registerKind === 'PLANT_PROTECTION' ? 'TKV_MATERJAL' : '');
  const certificates = usePriaClassifier(rules?.seed ? 'SERTIFIKAAT' : '');
  // Väärtus = PRIA kood; väetisel on väetamise ja lupjamise liigid ühes loendis (lupjamise omad märgitud)
  const registers = registerKind === 'SEED' ? seedRegisters
    : registerKind === 'PLANT_PROTECTION' ? plantProtectionMaterials
    : registerKind === 'FERTILIZER' ? [...fertilizerMaterials, ...limingMaterials.map((m) => ({ ...m, name: `${m.name} (lupjamine)` }))]
    : undefined;
  // Ühiku muutmisel teisendustegur: 1 vana ühik = tegur uut ühikut (kaaluühikutel automaatne)
  const [unitFactor, setUnitFactor] = useState<number | null>(null);
  const unitChanged = !!initial.id && !!initial.unit && !!form.unit?.trim() && initial.unit.trim().toLowerCase() !== form.unit.trim().toLowerCase();
  const autoFactor = unitChanged ? convertQty(1, initial.unit!, form.unit!) : null;
  // PRIA registri kirje: taimekaitse → TKV register, väetis (ka lubi) → väetiste register; seemet seotakse sordi kaudu
  const registryKind = cat?.systemKind === 'PLANT_PROTECTION' ? 'PLANT_PROTECTION' : cat?.systemKind === 'FERTILIZER' ? 'FERTILIZER' : null;
  const [registry, setRegistry] = useState<PriaRegistryValue | null>(() => {
    const id = initial.priaPlantProtectionId ?? initial.priaFertilizerId;
    return id ? { id, name: initial.priaRegistryName ?? 'tundmatu registrikirje', regNo: initial.priaRegNo ?? '', active: initial.priaRegistryActive ?? undefined } : null;
  });
  const [pppUses, setPppUses] = useState<{ id: string; name: string } | null>(null);
  const [offRegister, setOffRegister] = useState(!!initial.priaOffRegister);
  // Seemne sort Eesti sordiregistrist; uus sort lisatakse kultuuride registrisse valitud kultuuri alla
  const [variety, setVariety] = useState<PriaRegistryValue | null>(() => initial.priaVarietyRegistryId
    ? { id: initial.priaVarietyRegistryId, name: initial.priaVarietyName ?? 'tundmatu sort', regNo: String(initial.priaVarietySrid ?? ''), active: initial.priaVarietyActive ?? undefined } : null);
  const [varietyCropId, setVarietyCropId] = useState<string>(initial.varietyCropId ?? '');
  const showVariety = !!rules?.seed && (!form.priaRegister || form.priaRegister === 'SORT_EST');
  const varietyChanged = !!variety && variety.id !== initial.priaVarietyRegistryId;
  // Kultuuri vaikeväärtus: PRIA täpsustus (nt „Suvinisu“) kultuuri nimena
  const suggestedCropId = crops.find((c) => c.name.toLowerCase() === (form.priaKind ?? '').trim().toLowerCase())?.id ?? '';
  const [pct, setPct] = useState<Record<NutrientKey, number | null>>({
    nPct: initial.nPct ?? null, pPct: initial.pPct ?? null, kPct: initial.kPct ?? null
  });

  useEffect(() => {
    api.getArticles()
      .then((ms) => {
        setManufacturers(distinctValues(ms.map((m) => m.manufacturer)));
        setUnits(distinctValues(ms.map((m) => m.unit)));
        setAll(ms);
      })
      .catch(() => {
        setManufacturers([]);
        setUnits([]);
      });
    api.getArticleCategories().then(setCategories).catch(() => setCategories([]));
    api.getCrops().then((cs) => setCrops(cs.map((c) => ({ id: c.id, name: c.name })))).catch(() => setCrops([]));
    api.getWarehouses().then(setWarehouses).catch(() => setWarehouses([]));
  }, []);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    // Liigiga mittesobivad väljad tühjendatakse (nt liigi muutmisel)
    if (!rules) return alertDialog('Vali kategooria');
    const payload: Partial<Article> & { unitFactor?: number | null; priaVarietyId?: string | null; varietyCropId?: string | null } = {
      ...form,
      ...sanitizeArticleFields({
        price: rules.price && canManageFinance ? price : (form.price ?? null), cropId: form.cropId ?? null, defaultWarehouseId: form.defaultWarehouseId ?? null,
        cropVarietyId: form.cropVarietyId ?? null, priaRegister: form.priaRegister || null, priaKind: form.priaKind || null,
        priaSpec: form.priaSpec || null, activeIngredient: form.activeIngredient || null,
        nPct: pct.nPct, pPct: pct.pPct, kPct: pct.kPct
      }, rules),
      isDefaultService: isTimeService && !!form.isDefaultService,
      priaPlantProtectionId: registryKind === 'PLANT_PROTECTION' && !offRegister ? registry?.id ?? null : null,
      priaFertilizerId: registryKind === 'FERTILIZER' && !offRegister ? registry?.id ?? null : null,
      priaOffRegister: !!registryKind && offRegister,
      ...(showVariety ? { priaVarietyId: variety?.id ?? null, varietyCropId: varietyCropId || suggestedCropId || null } : {}),
      unitFactor: unitChanged ? unitFactor ?? autoFactor : null
    };
    if (unitChanged && payload.unitFactor != null && !(payload.unitFactor > 0)) return alertDialog('Teisendustegur peab olema suurem kui 0');
    setBusy(true);
    try {
      try {
        await api.saveArticle(payload);
      } catch (err: any) {
        if (!err?.body?.needsConfirm) throw err;
        if (!(await confirmDialog(`${err.message} Kas muudan ühiku ikkagi?`))) return;
        await api.saveArticle(payload, true);
      }
      onSaved();
    } catch (err) {
      alertDialog(err instanceof Error ? err.message : 'Artikli salvestamine ebaõnnestus');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent size="md" className="[&_[data-slot=input]]:text-ellipsis" dismissible={!busy}>
        <DialogForm onSubmit={save}>
        <DialogHeader icon={<Pencil size={20} />} title={form.id ? `Muuda artiklit: ${initial.name}` : 'Lisa artikkel'} />
        <DialogBody className="overflow-x-hidden">
          <FormGrid>
            <Field span="full" label="Nimi *" htmlFor="mt-name">
              <Input id="mt-name" required placeholder="nt YaraMila 16-27-7" value={form.name ?? ''} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            </Field>
            <Field span="full" label="Tootja" htmlFor="mt-manufacturer">
              <Input id="mt-manufacturer" list="article-manufacturers" placeholder="vali olemasolev või sisesta uus" value={form.manufacturer ?? ''} onChange={(e) => setForm({ ...form, manufacturer: e.target.value })} />
              <datalist id="article-manufacturers">{manufacturers.map((m) => <option key={m} value={m} />)}</datalist>
            </Field>
            <Field label="Kategooria *" htmlFor="mt-cat">
              <Select
                id="mt-cat"
                required
                disabled={!!initial?.isDefaultService}
                placeholder="– vali –"
                value={form.categoryId ?? ''}
                onValueChange={(v) => {
                  const c = categories.find((x) => x.id === v);
                  if (c?.systemKind !== cat?.systemKind) setRegistry(null); // registri kirje kehtib ainult oma liigi registris
                  setForm({ ...form, categoryId: v, unit: form.unit || (c?.group === 'SERVICE' ? 'h' : form.unit) });
                }}
                options={ARTICLE_GROUPS.flatMap((g) => categories
                  .filter((c) => c.group === g && (c.isActive || c.id === form.categoryId))
                  .map((c) => ({ value: c.id, label: c.name, group: ARTICLE_GROUP_LABEL[g] })))}
              />
            </Field>
            <Field label="Ühik *" htmlFor="mt-unit">
              <Input id="mt-unit" required list="article-units" placeholder="vali olemasolev või sisesta uus" value={form.unit ?? ''} onChange={(e) => setForm({ ...form, unit: e.target.value })} />
              <datalist id="article-units">{units.map((u) => <option key={u} value={u} />)}</datalist>
            </Field>
            {rules?.price && canManageFinance && (
              <Field label={`Hind (€ / ${form.unit || 'ühik'})`} htmlFor="mt-price">
                <NumberInput id="mt-price" decimals={4} value={price} onChange={setPrice} />
              </Field>
            )}
            {isTimeService && (
              <CheckboxField
                checked={!!form.isDefaultService}
                disabled={!!initial?.isDefaultService}
                onCheckedChange={(v) => setForm({ ...form, isDefaultService: v })}
                label="Vaikimisi teenus"
                hint="Kanne kasutab seda teenust, kui töötajal, masinal või haakeriistal pole oma teenust"
              />
            )}
            {rules?.crop && (
              <Field label="Kultuur" htmlFor="mt-crop">
                <Select id="mt-crop" value={form.cropId ?? ''} onValueChange={(v) => setForm({ ...form, cropId: v || null })}
                  options={[{ value: '', label: '–' }, ...crops.map((c) => ({ value: c.id, label: c.name }))]} />
              </Field>
            )}
            {rules?.defaultWarehouse && (
              <Field label="Vaikimisi ladu" htmlFor="mt-wh">
                <Select id="mt-wh" value={form.defaultWarehouseId ?? ''} onValueChange={(v) => setForm({ ...form, defaultWarehouseId: v || null })}
                  options={[
                    { value: '', label: 'Kande ladu' },
                    ...warehouses.filter((w) => (w.isActive && !w.fieldId) || w.id === form.defaultWarehouseId).map((w) => ({ value: w.id, label: w.name }))
                  ]} />
              </Field>
            )}
            {unitChanged && (
              <Field
                span="full"
                label={`Teisendus: 1 ${initial.unit} = ? ${form.unit}`}
                htmlFor="mt-unit-factor"
                hint={`Kanded, plaanid ja laokanded teisendatakse uude ühikusse, rahaline väärtus ei muutu.${autoFactor == null ? ' Teisendusteguriga muudetakse ka laokannetega materjali ühik.' : ''}`}
              >
                <NumberInput
                  id="mt-unit-factor"
                  decimals={6}
                  placeholder={autoFactor != null ? fmtPct(autoFactor) : `mitu ${form.unit} on üks ${initial.unit}`}
                  value={unitFactor}
                  onChange={setUnitFactor}
                />
              </Field>
            )}
            {registers && (
              <>
                <SectionTitle className="col-span-2 mt-1.5 border-t border-border pt-2.5" title="Täidavad plaani ja kande rea materjali valimisel">PRIA andmed</SectionTitle>
                <Field span="full" label="PRIA materjali liik" htmlFor="mt-pria-register">
                  <Select id="mt-pria-register" value={form.priaRegister ?? ''} onValueChange={(v) => setForm({ ...form, priaRegister: v })}
                    options={priaOptions(registers, form.priaRegister, '–')} />
                </Field>
                {showVariety && (
                  <>
                    <Field span="full" label="Sort (Eesti sordiregister)" htmlFor="mt-pria-variety"
                      hint="PRIA vajab Eesti sordiregistri sordi puhul sordi ID-d. Valitud sort seotakse kultuuride registri sordiga.">
                      <PriaRegistrySelect id="mt-pria-variety" kind="VARIETY" value={variety} placeholder="Otsi sorti registrist…"
                        onChange={(v) => { setVariety(v); if (v && !form.priaRegister) setForm({ ...form, priaRegister: 'SORT_EST' }); }} />
                    </Field>
                    {varietyChanged && (
                      <Field span="full" label="Sordi kultuur" htmlFor="mt-variety-crop"
                        hint="Kui sorti kultuuride registris veel pole, lisatakse see selle kultuuri alla.">
                        <Select id="mt-variety-crop" value={varietyCropId || suggestedCropId} onValueChange={setVarietyCropId}
                          options={[{ value: '', label: '–' }, ...crops.map((c) => ({ value: c.id, label: c.name }))]} />
                      </Field>
                    )}
                  </>
                )}
                {registryKind && (
                  <>
                    {/* Registrikirje valik ja registriväline märge koos: PRIA vajab ühte neist */}
                    {!offRegister && (
                      <Field span="full" label={registryKind === 'PLANT_PROTECTION' ? 'Registrikirje (taimekaitsevahendid)' : 'Registrikirje (väetised)'} htmlFor="mt-pria-registry">
                        <PriaRegistrySelect id="mt-pria-registry" kind={registryKind} value={registry} onChange={setRegistry} />
                        {registryKind === 'PLANT_PROTECTION' && registry?.id && (
                          <div className="mt-2">
                            <Button type="button" variant="secondary" size="sm" onClick={() => setPppUses({ id: String(registry.id), name: registry.name })}>Kasutusalad</Button>
                          </div>
                        )}
                      </Field>
                    )}
                    {pppUses && <PppUsesDialog productId={pppUses.id} productName={pppUses.name} onClose={() => setPppUses(null)} />}
                    <div className="col-span-2">
                      <CheckboxField
                        checked={offRegister}
                        onCheckedChange={(v) => { setOffRegister(v); if (v) setRegistry(null); }}
                        label="Registriväline toode"
                        hint="PRIA-sse saatmiseks on vaja registrikirjet või märget, et toode on registriväline."
                      />
                    </div>
                  </>
                )}
                <Field label="PRIA täpsustus" htmlFor="mt-pria-kind">
                  <Input id="mt-pria-kind" list="article-pria-kinds" placeholder={rules?.seed ? 'nt Taliraps' : rules?.fertilizer ? 'nt NPK väetis' : 'nt Herbitsiid'} value={form.priaKind ?? ''} onChange={(e) => setForm({ ...form, priaKind: e.target.value })} />
                  <datalist id="article-pria-kinds">{distinctValues(all.filter((m) => m.categoryId === form.categoryId).map((m) => m.priaKind)).map((k) => <option key={k} value={k} />)}</datalist>
                </Field>
                {rules?.seed && (
                  <Field label="PRIA spetsifikatsioon" htmlFor="mt-pria-spec">
                    <Select id="mt-pria-spec" value={form.priaSpec ?? ''} onValueChange={(v) => setForm({ ...form, priaSpec: v })}
                      options={priaOptions(certificates, form.priaSpec, '–')} />
                  </Field>
                )}
                {rules?.plantProtection && (
                  <Field label="Toimeaine" htmlFor="mt-active">
                    <Input id="mt-active" value={form.activeIngredient ?? ''} onChange={(e) => setForm({ ...form, activeIngredient: e.target.value })} />
                  </Field>
                )}
                {rules?.fertilizer && (
                  <Field label={<span title="PRIA arvestab P ja K elemendina, mitte P₂O₅ / K₂O">Sisaldus % (N / P / K elemendina)</span>}>
                    <div className="grid grid-cols-3 gap-1.5">
                      {NUTRIENTS.map(([k, label]) => (
                        <NumberInput key={k} decimals={3} aria-label={`${label} %`} placeholder={label} value={pct[k]} onChange={(n) => setPct({ ...pct, [k]: n })} />
                      ))}
                    </div>
                  </Field>
                )}
              </>
            )}
            <Field span="full" label="Koostisosad" htmlFor="mt-composition">
              <Textarea id="mt-composition" autosize rows={2} placeholder="nt toimeained ja sisaldus, N-P-K" value={form.composition ?? ''} onChange={(e) => setForm({ ...form, composition: e.target.value })} />
            </Field>
            <Field span="full" label="Märkus" htmlFor="mt-notes">
              <Textarea id="mt-notes" autosize rows={2} placeholder="nt ERP tootekood" value={form.notes ?? ''} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
            </Field>
            <Field span="full">
              <CheckboxField
                checked={form.isActive ?? true}
                disabled={!!initial?.isDefaultService}
                onCheckedChange={(v) => setForm({ ...form, isActive: v })}
                label="Aktiivne (kannetes valitav)"
              />
            </Field>
          </FormGrid>
          {initial.id ? (
            <OwnerAttachments owner={{ type: 'article', id: initial.id }} title="Dokumendid ja pildid" />
          ) : (
            <Alert tone="info">Sertifikaadi, analüüsi protokolli või muu dokumendi saab lisada pärast artikli salvestamist.</Alert>
          )}
          {docAttachments && docAttachments.length > 0 && (
            <LinkedAttachments items={docAttachments} title="Laokannete dokumendid" onChange={setDocAttachments} />
          )}
        </DialogBody>
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={onClose}>Loobu</Button>
          <Button type="submit" variant="primary" disabled={busy}>Salvesta</Button>
        </DialogFooter>
        </DialogForm>
      </DialogContent>
    </Dialog>
  );
};
