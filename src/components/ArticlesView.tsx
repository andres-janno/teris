// src/components/ArticlesView.tsx — laoarvestus täislehena: artiklid, laokanded, laod
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Package, Plus, Download, Pencil, Trash2, Calendar, Lock, GitMerge, Tags, Link2, Warehouse as WarehouseIcon } from 'lucide-react';
import { api } from '../services/api';
import { startLoad } from '../services/backgroundLoad';
import { confirmDialog, alertDialog } from './ConfirmDialog';
import { ArticleFormDialog } from './ArticleFormDialog';
import { ArticleMergeDialog } from './ArticleMergeDialog';
import { ArticleCategoriesDialog } from './ArticleCategoriesDialog';
import { PriaArticleMatchDialog } from './pria/PriaArticleMatchDialog';
import type { FarmingSeason } from '../types/season';
import { seasonSelectorYears } from '../types/season';
import type { Article, ArticleCategory } from '../types/fieldWork';
import { NEW_ARTICLE } from '../types/fieldWork';
import { ARTICLE_GROUPS, ARTICLE_GROUP_LABEL, isGoods, type ArticleGroup } from '../services/articleRules';
import { warehouseFilterOptions } from './WarehouseOptions';
import { ArticleStockCard } from './ArticleStockCard';
import type { Warehouse } from '../types/stock';
import { StockDocumentsPanel } from './StockDocumentsPanel';
import { SalesInvoicesPanel } from './SalesInvoicesPanel';
import { HarvestLotsPanel } from './HarvestLotsPanel';
import { WarehousesPanel } from './WarehousesPanel';

import { formatQty } from '../services/units';
import { articlePriaMatch, ARTICLE_PRIA_STATE_LABEL, type ArticlePriaState } from '../services/articlePria';
import { Badge, type BadgeTone, Button, Table, TableBody, TableCell, TableEmpty, TableFooter, TableHead, TableHeader, TableRow, Tabs, TabsList, TabsTrigger, ToggleGroup, ToggleGroupItem, FilterClear, FilterSelect, SearchInput, PageHeader, Dialog, DialogBody, DialogContent, DialogHeader, CheckboxField } from './ui';
import { boardViewClass, boardMainClass, boardBodyClass, boardContentClass, boardFooterClass, registerHeaderControlsClass, registerActionsBarClass, registerIoButtonsClass, searchFieldClass, yearSelectorGroupClass, yearLabelClass, cellBadgeClass, overuseClass, stockQtyClass, cellSubClass } from './ui/variants';
const errorText = (err: unknown) => (err instanceof Error ? err.message : 'Toiming ebaõnnestus');

const fmtQty = formatQty;
const fmtEur = (n: number) => n.toLocaleString('et-EE', { style: 'currency', currency: 'EUR' });
const hasQty = (m: Article) => !!(m.plannedQty || m.usedQty);
const PRIA_TONE: Record<ArticlePriaState, BadgeTone> = { linked: 'success', inactive: 'warning', notNeeded: 'neutral', missing: 'danger' };
const diffQty = (m: Article) => Math.round(((m.plannedQty ?? 0) - (m.usedQty ?? 0)) * 100) / 100;

/** Kogused ühikute kaupa (t ja punker ei liitu); nullid jäetakse välja, suurim ees. */
function sumByUnit(rows: Article[], pick: (m: Article) => number | null): { unit: string; qty: number }[] {
  const by = new Map<string, number>();
  for (const m of rows) {
    const v = pick(m);
    if (v != null) by.set(m.unit, (by.get(m.unit) ?? 0) + v);
  }
  return [...by].map(([unit, qty]) => ({ unit, qty: Math.round(qty * 100) / 100 })).filter((x) => x.qty !== 0)
    .sort((a, b) => Math.abs(b.qty) - Math.abs(a.qty));
}

const UnitTotals: React.FC<{ totals: { unit: string; qty: number }[] }> = ({ totals }) =>
  totals.length === 0 ? <strong>–</strong>
    : <>{totals.map((t) => <div key={t.unit}><strong>{formatQty(t.qty)} {t.unit}</strong></div>)}</>;

interface ArticlesViewProps {
  selectedYear: number;
  onSelectYear: (year: number) => void;
  seasons: FarmingSeason[];
  canManageFinance: boolean;
  isAdmin?: boolean; // PRIA registrisidumise abivahend
  initialWarehouseId?: string | null; // kaardilt avatud lao filter
  onInitialWarehouseConsumed?: () => void;
}

export const ArticlesView: React.FC<ArticlesViewProps> = ({ selectedYear, onSelectYear, seasons, canManageFinance, isAdmin = false, initialWarehouseId, onInitialWarehouseConsumed }) => {
  const availableYearsList = useMemo(() => seasonSelectorYears(seasons), [seasons]);
  const [articles, setArticles] = useState<Article[]>([]);
  const [loading, setLoading] = useState(true);
  const [group, setGroup] = useState<ArticleGroup | 'all'>('all');
  const [search, setSearch] = useState('');
  const [form, setForm] = useState<Partial<Article> | null>(null);

  const [categories, setCategories] = useState<ArticleCategory[]>([]);
  const [categoryId, setCategoryId] = useState('');
  const [showCategories, setShowCategories] = useState(false);
  const [showPriaMatch, setShowPriaMatch] = useState(false);
  const [priaState, setPriaState] = useState<ArticlePriaState | ''>(''); // PRIA vaste filter
  const reloadCategories = useCallback(() => {
    api.getArticleCategories().then(setCategories).catch((err) => alertDialog(errorText(err)));
  }, []);
  useEffect(() => { reloadCategories(); }, [reloadCategories]);

  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [warehouseId, setWarehouseId] = useState<string>(initialWarehouseId ?? '');
  const [openInvoiceId, setOpenInvoiceId] = useState<string | null>(null); // laokandelt avatav müügiarve
  const [stockCard, setStockCard] = useState<Article | null>(null);
  const [merge, setMerge] = useState<Article | null>(null);
  const [selectedTab, setTab] = useState<'articles' | 'documents' | 'sales' | 'lots'>('articles');
  const [warehousesOpen, setWarehousesOpen] = useState(false);
  // Vaikimisi peidetakse read, mille kõik arvveerud on null või „–“ (kasutaja soov 2026-12-20)
  const [onlyWithNumbers, setOnlyWithNumbers] = useState(true);
  // Finantsõiguse kadumisel näita alati artikleid (muidu jääks vaade tühjaks)
  const tab = canManageFinance ? selectedTab : 'articles';

  useEffect(() => {
    if (initialWarehouseId) {
      setWarehouseId(initialWarehouseId);
      onInitialWarehouseConsumed?.();
    }
  }, [initialWarehouseId, onInitialWarehouseConsumed]);

  const reloadWarehouses = useCallback(() => {
    api.getWarehouses().then(setWarehouses).catch((err) => alertDialog(errorText(err)));
  }, []);
  useEffect(() => { reloadWarehouses(); }, [reloadWarehouses]);

  // Täpsustus: terade kultuur ja/või PRIA täpsustav liik
  const [cropNames, setCropNames] = useState<Map<string, string>>(new Map());
  useEffect(() => {
    return startLoad('kultuurid', () => api.getCrops(), (cs) => setCropNames(new Map(cs.map((c) => [c.id, c.name]))));
  }, []);
  const refinement = (m: Article) => [m.cropId ? cropNames.get(m.cropId) : null, m.priaKind].filter(Boolean).join(" · ");

  const reload = useCallback(async () => {
    try {
      setArticles(await api.getArticles(selectedYear, warehouseId || undefined));
    } catch (err) {
      alertDialog(errorText(err));
    } finally {
      setLoading(false);
    }
  }, [selectedYear, warehouseId]);

  useEffect(() => {
    void reload();
  }, [reload]);

  // Rida, kus vähemalt üks tabeli arvveerg (hind, laoseis, laoväärtus, plaanitud, kasutatud, kasutusi) pole null
  const hasNumbers = (m: Article) =>
    (!isGoods(m.category.group) && !!m.price) ||
    (isGoods(m.category.group) && (!!m.stockQty || !!m.stockValue)) ||
    hasQty(m) ||
    (m.usageCount ?? 0) > 0;

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return articles
      .filter((m) => group === 'all' || m.category.group === group)
      .filter((m) => !categoryId || m.categoryId === categoryId)
      .filter((m) => !priaState || articlePriaMatch(m)?.state === priaState)
      .filter((m) => !onlyWithNumbers || hasNumbers(m))
      .filter((m) => !q || m.name.toLowerCase().includes(q) || (m.manufacturer ?? '').toLowerCase().includes(q) || (m.composition ?? '').toLowerCase().includes(q) || (m.notes ?? '').toLowerCase().includes(q) || (m.priaKind ?? '').toLowerCase().includes(q))
      .sort((a, b) => a.name.localeCompare(b.name, 'et'));
  }, [articles, group, categoryId, search, priaState, onlyWithNumbers]);

  const totals = useMemo(() => ({
    stock: sumByUnit(filtered, (m) => (isGoods(m.category.group) ? m.stockQty ?? 0 : null)),
    planned: sumByUnit(filtered, (m) => (hasQty(m) ? m.plannedQty ?? 0 : null)),
    used: sumByUnit(filtered, (m) => (hasQty(m) ? m.usedQty ?? 0 : null)),
    diff: sumByUnit(filtered, (m) => (hasQty(m) ? diffQty(m) : null)),
    usage: filtered.reduce((acc, m) => acc + (m.usageCount ?? 0), 0)
  }), [filtered]);

  const totalStockValue = useMemo(() => {
    const sum = filtered.reduce((acc, m) => acc + (isGoods(m.category.group) ? (m.stockValue ?? 0) : 0), 0);
    return Math.round(sum * 100) / 100 || 0;
  }, [filtered]);


  const remove = async (m: Article) => {
    if (!(await confirmDialog(`Kas soovid kindlasti kustutada artikli "${m.name}"?`))) return;
    try {
      await api.deleteArticle(m.id);
      await reload();
    } catch (err) {
      alertDialog(errorText(err));
    }
  };

  const exportCsv = () => {
    const headers = ['ID', 'Kategooria', 'Täpsustus', 'PRIA vaste', 'Nimetus', 'Tootja', 'Ühik', 'Laoseis', ...(canManageFinance ? ['Laoväärtus'] : []), 'Planeeritud', 'Kasutatud', 'Ala/ülekulu', 'Aktiivne', 'Kandeid', 'Märkus'];
    const rows = filtered.map((m) => [
      `"${m.id}"`,
      `"${m.category.name}"`,
      `"${refinement(m)}"`,
      `"${articlePriaMatch(m)?.label ?? ''}"`,
      `"${m.name}"`,
      `"${m.manufacturer ?? ''}"`,
      `"${m.unit}"`,
      m.stockQty ?? 0,
      ...(canManageFinance ? [m.stockValue ?? 0] : []),
      m.plannedQty ?? 0,
      m.usedQty ?? 0,
      diffQty(m),
      m.isActive ? 'jah' : 'ei',
      m.usageCount ?? 0,
      `"${m.notes ?? ''}"`
    ].join(','));
    const csvContent = 'data:text/csv;charset=utf-8,﻿' + [headers.join(','), ...rows].join('\n');
    const link = document.createElement('a');
    link.setAttribute('href', encodeURI(csvContent));
    link.setAttribute('download', 'teris_materjalide_register.csv');
    document.body.appendChild(link);
    link.click();
    link.remove();
  };

  return (
    <div className={boardViewClass}>
      <main className={boardMainClass}>
        <PageHeader icon={<Package />} title="Laoarvestus" helpKey="view.stock" subtitle="Artiklid (kulumaterjalid, teenused, toodang), laokanded ja laod" />

        <div className={boardBodyClass}>
          <div className={boardContentClass}>
            {canManageFinance && (
              <div className="mb-3 flex items-end justify-between gap-3">
                <Tabs activationMode="manual" value={tab} onValueChange={(next) => setTab(next as typeof selectedTab)}>
                  <TabsList>
                    <TabsTrigger value="articles">Artiklid</TabsTrigger>
                    <TabsTrigger value="documents">Laokanded</TabsTrigger>
                    <TabsTrigger value="lots">Saagipartiid</TabsTrigger>
                    <TabsTrigger value="sales">Müügiarved</TabsTrigger>
                  </TabsList>
                </Tabs>
                <Button type="button" size="sm" onClick={() => setWarehousesOpen(true)} title="Ava ladude register">
                  <WarehouseIcon size={14} />
                  <span>Laod</span>
                </Button>
              </div>
            )}
            {tab === 'documents' && canManageFinance && <StockDocumentsPanel warehouses={warehouses} articles={articles} onChanged={() => void reload()} onOpenSalesInvoice={(id) => { setOpenInvoiceId(id); setTab('sales'); }} />}
            {tab === 'sales' && canManageFinance && <SalesInvoicesPanel articles={articles} warehouses={warehouses} openInvoiceId={openInvoiceId} onOpenInvoiceConsumed={() => setOpenInvoiceId(null)} onChanged={() => void reload()} />}
            {tab === 'lots' && canManageFinance && <HarvestLotsPanel warehouses={warehouses} articles={articles} onChanged={() => void reload()} />}
            {warehousesOpen && canManageFinance && (
              <Dialog open onOpenChange={(open) => { if (!open) setWarehousesOpen(false); }}>
                <DialogContent size="xl">
                  <DialogHeader icon={<WarehouseIcon size={20} />} title="Laod" description="Laod ja põllu laod koos asukohaga" />
                  <DialogBody className="min-h-105 gap-3">
                    <WarehousesPanel warehouses={warehouses} onChanged={() => { reloadWarehouses(); void reload(); }} />
                  </DialogBody>
                </DialogContent>
              </Dialog>
            )}
            {tab === 'articles' && (<>
            <div className={registerHeaderControlsClass}>
              <div className={yearSelectorGroupClass}>
                <span className={yearLabelClass}>
                  <Calendar size={15} />
                  <span>Hooaeg:</span>
                </span>
                <ToggleGroup variant="pills" aria-label="Hooaasta" value={String(selectedYear)} onValueChange={(v) => onSelectYear(Number(v))}>
                  {availableYearsList.map((yr) => {
                    const isLocked = seasons.find((s) => s.year === yr)?.isLocked ?? false;
                    return (
                      <ToggleGroupItem
                        key={yr}
                        value={String(yr)}
                        title={`${yr}. a hooaeg ${isLocked ? '(Suletud muudatusteks)' : '(Aktiivne)'}`}
                      >
                        {yr}
                        {isLocked && <Lock size={10} />}
                      </ToggleGroupItem>
                    );
                  })}
                </ToggleGroup>
                <div className={registerIoButtonsClass}>
                  {canManageFinance && (
                    <Button size="sm" onClick={() => setShowCategories(true)} title="Artikli kategooriate haldus">
                      <Tags size={14} />
                      <span>Kategooriad</span>
                    </Button>
                  )}
                  {isAdmin && (
                    <Button size="sm" onClick={() => setShowPriaMatch(true)} title="Paku artiklitele ja sortidele PRIA registri kirjeid nime järgi">
                      <Link2 size={14} />
                      <span>Seo PRIA registritega</span>
                    </Button>
                  )}
                  <Button size="sm" onClick={exportCsv} title="Ekspordi materjalide register CSV failina">
                    <Download size={14} />
                    <span>CSV Eksport</span>
                  </Button>
                  <Button variant="primary" size="sm" onClick={() => setForm(NEW_ARTICLE)}>
                    <Plus size={14} />
                    <span>Lisa artikkel</span>
                  </Button>
                </div>
              </div>
            </div>

            <div className={registerActionsBarClass}>
              <SearchInput className={searchFieldClass} value={search} onChange={setSearch} placeholder="Otsi materjali nime, tootjat või märkust..." aria-label="Otsi materjali nime, tootjat või märkust..." />
              <ToggleGroup aria-label="Artikli grupp" value={group} onValueChange={(v) => { setGroup(v as typeof group); setCategoryId(''); }}>
                <ToggleGroupItem value="all">Kõik ({articles.length})</ToggleGroupItem>
                {ARTICLE_GROUPS.map((g) => {
                  const count = articles.filter((m) => m.category.group === g).length;
                  return (
                    <ToggleGroupItem key={g} value={g} disabled={count === 0}>
                      {ARTICLE_GROUP_LABEL[g]} ({count})
                    </ToggleGroupItem>
                  );
                })}
              </ToggleGroup>
              <FilterClear active={!!warehouseId} onClear={() => setWarehouseId('')}>
                <FilterSelect ariaLabel="Ladu" value={warehouseId} onChange={setWarehouseId}
                  options={[{ value: '', label: 'Kõik laod' }, ...warehouseFilterOptions(warehouses, true)]} />
              </FilterClear>
              <FilterClear active={!!categoryId} onClear={() => setCategoryId('')}>
                <FilterSelect ariaLabel="Kategooria" value={categoryId} onChange={setCategoryId}
                  options={[{ value: '', label: 'Kõik kategooriad' }, ...categories.filter((c) => group === 'all' || c.group === group).map((c) => ({ value: c.id, label: c.name }))]} />
              </FilterClear>
              <FilterClear active={!!priaState} onClear={() => setPriaState('')}>
                <FilterSelect ariaLabel="PRIA vaste" value={priaState} onChange={(v) => setPriaState(v as ArticlePriaState | '')}
                  options={[{ value: '', label: 'Kõik PRIA vasted' }, ...(Object.keys(ARTICLE_PRIA_STATE_LABEL) as ArticlePriaState[]).map((s) => ({ value: s, label: ARTICLE_PRIA_STATE_LABEL[s] }))]} />
              </FilterClear>
              <CheckboxField checked={onlyWithNumbers} onCheckedChange={setOnlyWithNumbers} label="Ainult arvudega read" />
            </div>

            <Table scroll="fill" bordered className="[&>tfoot>tr>td]:border-t">
              <TableHeader>
                <TableRow>
                  <TableHead actions pin="start"><span className="sr-only">Muuda</span></TableHead>
                  <TableHead>Kategooria</TableHead>
                  <TableHead title="Terade kultuur, väetise ja taimekaitsevahendi täpsustus (PRIA)">Täpsustus</TableHead>
                  <TableHead title="PRIA registri vaste: registrinumber (väetis, taimekaitsevahend) või Eesti sordiregistri sort (seeme)">PRIA</TableHead>
                  <TableHead>Nimetus</TableHead>
                  <TableHead>Tootja</TableHead>
                  <TableHead>Ühik</TableHead>
                  {canManageFinance && <TableHead numeric>Hind</TableHead>}
                  <TableHead numeric title="Tänane laoseis laoühikus (hooajast sõltumatu)">Laoseis</TableHead>
                  {canManageFinance && <TableHead numeric>Laoväärtus</TableHead>}
                  {canManageFinance && <TableHead numeric title="Laoväärtus / hinnatud laoseis">Keskm. hind</TableHead>}
                  <TableHead numeric>Planeeritud</TableHead>
                  <TableHead numeric>Kasutatud</TableHead>
                  <TableHead numeric title="Planeeritud miinus kasutatud; negatiivne = ülekulu">Ala/ülekulu</TableHead>
                  <TableHead numeric>Kandeid</TableHead>
                  <TableHead actions><span className="sr-only">Tegevused</span></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {!loading && filtered.length === 0 && (
                  <TableEmpty colSpan={canManageFinance ? 16 : 13}>
                    {articles.length === 0
                      ? 'Artikleid pole. Lisa seemned, väetised, taimekaitsevahendid ja teenused.'
                      : 'Otsingule vastavaid artikleid ei leitud.'}
                  </TableEmpty>
                )}
                {filtered.map((m) => (
                  <TableRow key={m.id} tone={m.isActive ? undefined : 'muted'} onClick={() => (isGoods(m.category.group) ? setStockCard(m) : setForm(m))}>
                    <TableCell actions pin="start">
                      <Button variant="ghost" size="icon-sm" title="Muuda" aria-label="Muuda" onClick={(e) => { e.stopPropagation(); setForm(m); }}>
                        <Pencil size={14} />
                      </Button>
                    </TableCell>
                    <TableCell wrap>{m.category.name}</TableCell>
                    <TableCell wrap>{refinement(m)}</TableCell>
                    <TableCell>{(() => { const p = articlePriaMatch(m); return p ? <Badge tone={PRIA_TONE[p.state]} title={p.title}>{p.label}</Badge> : null; })()}</TableCell>
                    <TableCell wrap title={m.notes ?? undefined}>
                      <span>{m.name}</span>
                      {m.isDefaultService && <Badge className={cellBadgeClass} title="Tööaja kategooria vaikimisi teenus">vaikimisi</Badge>}
                      {!m.isActive && <Badge className={cellBadgeClass}>Mitteaktiivne</Badge>}
                    </TableCell>
                    <TableCell wrap>{m.manufacturer ?? ''}</TableCell>
                    <TableCell>{m.unit}</TableCell>
                    {canManageFinance && (
                      <TableCell numeric>{!isGoods(m.category.group) && m.price != null ? `${fmtEur(m.price)} / ${m.unit}` : ''}</TableCell>
                    )}
                    {isGoods(m.category.group) ? (
                      <TableCell numeric className={stockQtyClass({ sign: (m.stockQty ?? 0) < 0 ? 'out' : (m.stockQty ?? 0) > 0 ? 'in' : undefined })}>
                        {fmtQty(m.stockQty ?? 0)}
                        {m.category.systemKind === 'BUNKERS' && (m.stockQty ?? 0) > 0 && <div className={cellSubClass}>ootab kaalumist</div>}
                      </TableCell>
                    ) : <TableCell numeric>–</TableCell>}
                    {canManageFinance && <TableCell numeric>{isGoods(m.category.group) ? fmtEur(m.stockValue ?? 0) : '–'}</TableCell>}
                    {canManageFinance && (
                      <TableCell numeric>
                        {isGoods(m.category.group) && (m.pricedQty ?? 0) > 0 ? fmtEur((m.stockValue ?? 0) / m.pricedQty!) : '–'}
                      </TableCell>
                    )}
                    <TableCell numeric>{hasQty(m) ? fmtQty(m.plannedQty ?? 0) : '–'}</TableCell>
                    <TableCell numeric>{hasQty(m) ? fmtQty(m.usedQty ?? 0) : '–'}</TableCell>
                    <TableCell numeric className={diffQty(m) < 0 ? overuseClass : undefined}>{hasQty(m) ? fmtQty(diffQty(m)) : '–'}</TableCell>
                    <TableCell numeric>{m.usageCount ?? 0}</TableCell>
                    <TableCell actions>
                      <Button variant="ghost" size="icon-sm" title="Asenda teise materjaliga (nt kirjaviga nimes)" aria-label="Asenda" onClick={(e) => { e.stopPropagation(); setMerge(m); }}>
                        <GitMerge size={15} />
                      </Button>
                      <Button variant="danger-ghost" size="icon-sm" title="Kustuta" aria-label="Kustuta" onClick={(e) => { e.stopPropagation(); void remove(m); }}>
                        <Trash2 size={14} />
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
              {filtered.length > 0 && (
                <TableFooter sticky>
                  <TableRow>
                    <TableCell actions pin="start" className="z-3!" />
                    <TableCell colSpan={canManageFinance ? 7 : 6}><strong>Kokku</strong></TableCell>
                    <TableCell numeric><UnitTotals totals={totals.stock} /></TableCell>
                    {canManageFinance && <TableCell numeric><strong>{fmtEur(totalStockValue)}</strong></TableCell>}
                    {canManageFinance && <TableCell />}
                    <TableCell numeric><UnitTotals totals={totals.planned} /></TableCell>
                    <TableCell numeric><UnitTotals totals={totals.used} /></TableCell>
                    <TableCell numeric><UnitTotals totals={totals.diff} /></TableCell>
                    <TableCell numeric><strong>{totals.usage}</strong></TableCell>
                    <TableCell actions className="z-3!" />
                  </TableRow>
                </TableFooter>
              )}
            </Table>
            </>)}
          </div>
        </div>
        {tab === 'articles' && (
        <div className={boardFooterClass}>
          <span>
            Kuvatakse <strong>{filtered.length}</strong> materjali <strong>{articles.length}</strong>-st
          </span>
          {canManageFinance && (
            <span>
              {' '}&bull; Laoväärtus kokku: <strong className="tabular-nums text-foreground">{fmtEur(totalStockValue)}</strong>
            </span>
          )}
        </div>
        )}
      </main>

      {stockCard && (
        <ArticleStockCard
          article={stockCard}
          warehouseId={warehouseId}
          warehouses={warehouses}
          articles={articles}
          canSeeMoney={canManageFinance}
          onClose={() => setStockCard(null)}
          onChanged={() => void reload()}
          onOpenSalesInvoice={(id) => { setStockCard(null); setOpenInvoiceId(id); setTab('sales'); }}
        />
      )}

      {merge && (
        <ArticleMergeDialog
          source={merge}
          articles={articles}
          onClose={() => setMerge(null)}
          onMerged={() => {
            setMerge(null);
            void reload();
          }}
        />
      )}

      {showPriaMatch && <PriaArticleMatchDialog onClose={() => setShowPriaMatch(false)} onApplied={() => void reload()} />}

      {showCategories && <ArticleCategoriesDialog onClose={() => setShowCategories(false)} onChanged={() => { reloadCategories(); void reload(); }} />}

      {form && (
        <ArticleFormDialog
          initial={form}
          canManageFinance={canManageFinance}
          onClose={() => setForm(null)}
          onSaved={() => {
            setForm(null);
            void reload();
          }}
        />
      )}
    </div>
  );
};
