// src/server/fieldBookImport.ts — PRIA põlluraamatu väljavõtte rida → Terise töö (plaan) + kanne.
// Olemasolev sobiv töö (sama tegevus, ±2 päeva või kuupäevata mallitöö, taimekaitsel/väetamisel ühine toode)
// täiendatakse: täidetakse tühjad plaaniväljad ja puuduvad plaaniread; kui tööl pole ühtegi kannet, lisatakse
// PRIA reast kanne (rida tähendab, et töö on tehtud). Olemasolevaid kandeid ei muudeta.
// Ei impordi db.ts-i ega HTTP käsitlejat — kasutab ka eraldiseisev üleviimisskript.
import type { Prisma } from '@prisma/client';
import type { FieldBookImportOperation } from '../types/fieldOperation.ts';
import type { WorkPhase } from '../types/fieldWork.ts';
import { PRIA_ACTIVITIES, nameKey, totalFromRate } from '../services/pria.ts';
import { findMatchingWork, operationLines, type ExistingWork, type OperationLine } from './fieldBookRules.ts';
import { syncFieldWorkStatus, type PrismaClientLike } from './fieldWorkStatus.ts';
import { categoryIdForPriaKind } from './articleCategories.ts';
import type { TxClient } from './db.ts';
import { refreshEntryYields } from './harvestYield.ts';
import { loadClassifierIndex } from './pria/classifiers.ts';
import { normalizeLinePria, priaMethodCode } from './pria/normalize.ts';

type Tx = Prisma.TransactionClient;
type Fn = (args: any) => Promise<unknown>;
// Laiendatud kliendi (tenantTransaction) tehing ei ühildu TransactionClient tüübiga — struktuurne tüüp,
// käitusajal samad päringud (vt fieldWorkStatus.ts).
export interface ImportClientLike extends PrismaClientLike {
  workType: { findFirst: Fn; create: Fn };
  article: { findFirst: Fn; create: Fn; update: Fn };
  fieldWork: PrismaClientLike['fieldWork'] & { findMany: Fn; findFirst: Fn; create: Fn };
  fieldWorkLine: { create: Fn };
  workEntry: PrismaClientLike['workEntry'] & { create: Fn };
}
export type ImportClient = Tx | ImportClientLike;
const day = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);
const asDate = (s: string | null) => (s ? new Date(`${s}T00:00:00Z`) : null);

export type PriaWorkTypes = Map<string, { id: string; phase: WorkPhase }>;

export async function ensurePriaWorkTypes(client: ImportClient): Promise<PriaWorkTypes> {
  const tx = client as Tx;
  const map: PriaWorkTypes = new Map();
  for (const a of PRIA_ACTIVITIES) {
    const row = (await tx.workType.findFirst({ where: { priaCode: a.name } }))
      ?? (await tx.workType.create({ data: { name: a.name, priaCode: a.name, phase: a.phase, usesMaterials: a.usesMaterials, sortOrder: a.sortOrder } }));
    map.set(a.name, { id: row.id, phase: row.phase as WorkPhase });
  }
  return map;
}

// Artikli PRIA väljad, mida import tühjadele täidab (materjali PRIA andmed elavad ainult artiklil)
const ARTICLE_PRIA_FIELDS = ['priaRegister', 'priaKind', 'priaSpec', 'activeIngredient'] as const;
type ArticleCacheEntry = { id: string; name: string } & Partial<Record<(typeof ARTICLE_PRIA_FIELDS)[number], string | null>>;

async function articleFor(tx: Tx, line: OperationLine, cache: Map<string, ArticleCacheEntry>): Promise<string | null> {
  if (line.kind !== 'MATERIAL' || !line.priaArticleKind) return null;
  const key = `${line.priaArticleKind}:${nameKey(line.label)}`;
  let hit = cache.get(key);
  if (!hit) {
    const categoryId = await categoryIdForPriaKind(tx as unknown as TxClient, line.priaArticleKind);
    const existing = await tx.article.findFirst({ where: { categoryId, name: { equals: line.label, mode: 'insensitive' } } })
      ?? await tx.article.findFirst({ where: { categoryId, aliases: { has: nameKey(line.label) } } });
    const art = existing ?? await tx.article.create({ data: { name: line.label, categoryId, unit: line.unit || 'kg' } });
    hit = { id: art.id, name: art.name };
    for (const f of ARTICLE_PRIA_FIELDS) hit[f] = art[f] ?? null;
    cache.set(key, hit);
  }
  // Täidab ainult artikli tühjad PRIA väljad; olemasolevat väärtust ei muuda (vahemälu hoiab seisu, nii et
  // sama artikli järgmine rida samas impordis esimese täidetut üle ei kirjuta)
  const fill: Record<string, string> = {};
  for (const f of ARTICLE_PRIA_FIELDS) if (hit[f] == null && line[f]) fill[f] = line[f]!;
  if (Object.keys(fill).length) {
    await tx.article.update({ where: { id: hit.id }, data: fill });
    Object.assign(hit, fill);
  }
  // Varunime järgi leitud artikkel: real kasutatakse artikli õiget nime (asendatud kirjaviga ei tule tagasi)
  if (nameKey(hit.name) !== nameKey(line.label)) line.label = hit.name;
  return hit.id;
}

// Plaanile ainult materjaliread; PRIA tekstiväljad jäävad tühjaks (materjali PRIA andmed on artiklil)
const planLine = (l: OperationLine, articleId: string | null, sortOrder: number) => ({
  kind: 'MATERIAL' as const,
  articleId,
  label: l.label,
  unit: l.unit,
  ratePerHa: l.perHa ? l.amount : null,
  nKgHa: l.nKgHa, pKgHa: l.pKgHa, kKgHa: l.kKgHa,
  sortOrder
});

// Kande andmed PRIA reast (sama uue töö ja kanneteta sobinud töö puhul)
// warehouseId: põhilao id (kanne seotakse päris laoga, et põhilao vahetus ajalugu ei liigutaks)
function entryData(op: FieldBookImportOperation, lines: { line: OperationLine; articleId: string | null }[], area: number, userId: string | null, warehouseId: string | null) {
  const method = op.type === 'Saagikoristus' ? null : op.method;
  return {
    date: asDate(op.dateFrom)!, dateTo: asDate(op.dateTo), areaHa: area, method, workerId: op.performerId,
    notes: op.notes, source: 'PRIA_IMPORT' as const, createdById: userId, warehouseId, harvestTonnesManual: true,
    lines: {
      create: lines.map(({ line: l, articleId }, i) => ({
        kind: l.kind, articleId, label: l.label, unit: l.unit,
        quantity: (l.perHa ? totalFromRate(l.amount, area) : l.amount) ?? 0,
        ratePerHa: l.perHa ? l.amount : null,
        // Materjali PRIA andmed on artiklil; saagi tüübid (HARVEST) ja seire liik (OBSERVATION) jäävad kande reale
        ...(l.kind === 'MATERIAL'
          ? { priaRegister: null, priaKind: null, priaSpec: null, activeIngredient: null }
          : { priaRegister: l.priaRegister, priaKind: l.priaKind, priaSpec: l.priaSpec, activeIngredient: l.activeIngredient }),
        nKgHa: l.nKgHa, pKgHa: l.pKgHa, kKgHa: l.kKgHa,
        sortOrder: i
      }))
    }
  };
}

export interface FieldSeasonImportResult {
  created: number;      // uued tööd + kanded
  complemented: number; // sobinud tööd, mida muudeti (plaaniväljad, plaaniread või kanne)
  linked: number;       // sobinud tööd, kus midagi ei muutunud
  entriesAdded: number; // kanded, mis lisati kanneteta sobinud töödele
  unknown: number;      // tundmatu tegevusega read (PRIA lisas uue) — vahele jäetud
}

export async function importFieldSeasonOperations(
  client: ImportClient,
  fieldSeasonId: number,
  ops: (FieldBookImportOperation & { phase?: WorkPhase })[], // phase: uue töö faas (nt järgmise hooaja alla viidud sügistöö)
  opts: { userId: string | null; fieldAreaHa: number; types?: PriaWorkTypes; warehouseId?: string | null } // warehouseId: kannete ladu (põhiladu)
): Promise<FieldSeasonImportResult> {
  const tx = client as Tx;
  const types = opts.types ?? (await ensurePriaWorkTypes(tx));
  const typeById = new Map([...types].map(([name, t]) => [t.id, name]));
  const rows = await tx.fieldWork.findMany({
    where: { fieldSeasonId },
    orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
    include: { lines: true, entries: { include: { lines: true } } }
  });
  const existing: ExistingWork[] = rows.map((w) => ({
    id: w.id,
    activity: typeById.get(w.workTypeId) ?? '',
    plannedFrom: day(w.plannedDateFrom),
    plannedTo: day(w.plannedDateTo),
    entries: w.entries.map((e) => ({ from: day(e.date)!, to: day(e.dateTo) })),
    productKeys: [...w.lines.map((l) => nameKey(l.label)), ...w.entries.flatMap((e) => e.lines.filter((l) => l.kind === 'MATERIAL').map((l) => nameKey(l.label)))],
    fromTemplate: w.fromTemplate
  }));
  const rowById = new Map(rows.map((w) => [w.id, w]));
  const taken = new Set<string>();
  const articles = new Map<string, ArticleCacheEntry>();
  const res: FieldSeasonImportResult = { created: 0, complemented: 0, linked: 0, entriesAdded: 0, unknown: 0 };
  const last = await tx.fieldWork.findFirst({ where: { fieldSeasonId }, orderBy: { sortOrder: 'desc' }, select: { sortOrder: true } });
  let sortOrder = (last?.sortOrder ?? -1) + 1;
  const cls = await loadClassifierIndex();

  for (const rawOp of ops) {
    const type = types.get(rawOp.type);
    if (!type) { res.unknown++; continue; } // tundmatu tegevus (PRIA lisas uue) — jääb vahele
    // PRIA valikud salvestatakse koodina (saagi kultuuri tüüp tuleb rea loomisel viisist, seega read enne viisi teisendust)
    const lines = operationLines(rawOp).map((l) => normalizeLinePria(cls, l));
    const op = { ...rawOp, method: priaMethodCode(cls, rawOp.method) };
    const area = op.areaHa ?? opts.fieldAreaHa;
    const match = findMatchingWork(op, existing, taken);

    if (match) {
      taken.add(match.id);
      const w = rowById.get(match.id)!;
      const patch: Prisma.FieldWorkUncheckedUpdateInput = {};
      if (!w.plannedDateFrom) { patch.plannedDateFrom = asDate(op.dateFrom); patch.plannedDateTo = asDate(op.dateTo); }
      if (w.plannedAreaHa == null && op.areaHa != null) patch.plannedAreaHa = op.areaHa;
      if (!w.method && op.method && op.type !== 'Saagikoristus') patch.method = op.method;
      if (!w.plannedWorkerId && op.performerId) patch.plannedWorkerId = op.performerId;
      if (!w.notes && op.notes) patch.notes = op.notes;
      if (Object.keys(patch).length) await tx.fieldWork.update({ where: { id: w.id }, data: patch });
      // Materjalide nimed varunimede järgi õigeks enne olemasolevate ridadega võrdlemist
      for (const l of lines) await articleFor(tx, l, articles);
      const have = new Set(w.lines.map((l) => `${l.kind}:${nameKey(l.label)}`));
      const add = lines.filter((l) => l.kind === 'MATERIAL' && !have.has(`${l.kind}:${nameKey(l.label)}`));
      for (const [i, l] of add.entries()) {
        await tx.fieldWorkLine.create({ data: { ...planLine(l, await articleFor(tx, l, articles), w.lines.length + i), fieldWorkId: w.id } });
      }
      let entryAdded = false;
      if (w.entries.length === 0) {
        const withArticles = [];
        for (const l of lines) withArticles.push({ line: l, articleId: await articleFor(tx, l, articles) });
        await tx.workEntry.create({ data: { ...entryData(op, withArticles, area, opts.userId, opts.warehouseId ?? null), fieldWorkId: w.id } });
        await syncFieldWorkStatus(w.id, true, opts.userId, tx);
        entryAdded = true;
        res.entriesAdded++;
      }
      if (Object.keys(patch).length || add.length || entryAdded) res.complemented++;
      else res.linked++;
      continue;
    }

    const planLines = [];
    const withArticles = [];
    for (const l of lines) {
      const articleId = await articleFor(tx, l, articles);
      if (l.kind === 'MATERIAL') planLines.push(planLine(l, articleId, planLines.length));
      withArticles.push({ line: l, articleId });
    }
    const work = await tx.fieldWork.create({
      data: {
        fieldSeasonId, workTypeId: type.id, phase: op.phase ?? type.phase, sortOrder: sortOrder++, plannedCount: 1, source: 'PRIA_IMPORT',
        plannedDateFrom: asDate(op.dateFrom), plannedDateTo: asDate(op.dateTo), plannedAreaHa: op.areaHa,
        method: op.type === 'Saagikoristus' ? null : op.method, plannedWorkerId: op.performerId, notes: op.notes,
        lines: { create: planLines },
        entries: { create: entryData(op, withArticles, area, opts.userId, opts.warehouseId ?? null) }
      }
    });
    await syncFieldWorkStatus(work.id, true, opts.userId, tx);
    taken.add(work.id);
    res.created++;
  }
  await refreshEntryYields(tx as unknown as TxClient, [fieldSeasonId]); // koristuskannetega põllu tegelik saak kannetest
  return res;
}
