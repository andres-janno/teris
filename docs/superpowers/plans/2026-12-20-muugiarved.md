# Müügiarved: tööplaan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Laoarvestuse alla tuleb sakk „Müügiarved“. Arve sisestatakse käsitsi või PDF-ist, salvestamine kannab müüdud kauba laost maha ning arvel on näha omahind ja kate.

**Architecture:**
- Puhtad reeglid (`src/services/salesInvoiceRules.ts`) teevad sisendi kontrolli, summad ja laokannete plaani.
- Serveri operatsioonid (`src/server/salesInvoices.ts`) salvestavad arve ja ehitavad tema laokanded tehingus uuesti üles olemasoleva `saveStockDocument`-iga. Laokanne viitab arvele: `StockDocument.salesInvoiceId`, onDelete Cascade.
- PDF-i lugejad (`src/services/salesInvoicePdf/`) on iga vormi kohta eraldi puhas funktsioon. Server täiendab nende ettepanekut andmebaasi põhjal (`src/server/salesInvoicePdf.ts`).
- UI kasutab olemasolevat manuste plokki. Salvestamata arve PDF jääb ootele (`useAttachments(null)` + `flushTo`) ja saadetakse paralleelselt lugemisotspunkti.

**Tech Stack:** TypeScript, Prisma 6 + Postgres (RLS), React + shadcn/Tailwind (`src/components/ui`), unpdf (`extractPdfText`), vitest, MCP (`defineTool`, zod).

**Spec:** docs/superpowers/specs/2026-12-20-muugiarved-design.md

## Global Constraints

- Käsud serveris: `ssh debian@uvn-243-120.tll07.zonevs.eu 'cd /home/debian/teris && …'`. Kohalik kaust on sshfs-mount. Kui mount puudub, kirjuta failid ssh või scp kaudu.
- Enne teste: `find src -name "._*" -delete`.
- Tüübikontroll: `NODE_OPTIONS=--max-old-space-size=1792 npx tsc --noEmit -p tsconfig.app.json`.
- Väljalase: `NODE_OPTIONS=--max-old-space-size=2048 npm run release`.
- Identifikaatorid (URL, id, class, staatused) on inglise keeles. Kommentaarid ja UI-tekst on eesti keeles. UI nimed on koodinimede tõlked (customer → „Ostja“).
- Kuupäevad on UI-s pp.kk.aaaa (`formatDate`, sisestuses `DateInput`, mitte natiivne `type=date`). Numbrid on paremale joondatud (`numeric`), kogused `formatQty`, summad `fmtEur` (et-EE, EUR).
- Kõik filtrid mähitakse `FilterClear`-i.
- Andmebaasi muudatused on ainult lisanduvad: `npx prisma db push` ilma `--accept-data-loss`-ita. Uued tabelid lähevad `scripts/tenancy/02-rls.sql` nimekirja, seejärel käivitatakse `scripts/tenancy/05-tenant-fk-triggers.mts` uuesti.
- Tehingus kasutatakse ainult `tx`, mitte `prisma`.
- Müügiarved ja nende manused on ainult finantsjuhile ja adminile (`isAdmin || isFinanceManager`), muidu 403 tekstiga `Müügiarved on nähtavad ainult finantsjuhile ja adminile`.
- Summad on 2 komakohaga, kogused 3 komakohaga. Valuuta on ainult EUR. Vaikimisi käibemaksumäär on 24.
- Koorma ületamise lubatud viga on 0,005 t. PDF-i summa kontrolli lubatud viga on 0,01 €.
- Iga kasutajale nähtava muudatuse juurde käib release notes rida `npm run note -- --type <feature|improvement|fix> --area "<Laoarvestus|AI ühendus>" "<tekst>"`.
- Commiti lõpus on rida `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Failid

| Fail | Vastutus |
|---|---|
| `prisma/schema.prisma` | `SalesInvoice`, `SalesInvoiceLine`, `PartyRole.CUSTOMER`, `StockDocument.salesInvoiceId`, `Attachment.salesInvoiceId` |
| `scripts/tenancy/02-rls.sql` | RLS uutele tabelitele |
| `src/types/salesInvoice.ts` (uus) | Ühised tüübid (brauser + server) |
| `src/services/salesInvoiceRules.ts` (uus) | Sisendi kontroll, summad, laokannete plaan, koorma ületamine, kogused ühikute kaupa |
| `src/services/salesInvoicePdf/kevili.ts` (uus) | Kevili ostuarve teksti lugeja |
| `src/services/salesInvoicePdf/index.ts` (uus) | Lugejate register: `parseInvoicePdfText(text)` |
| `src/services/salesInvoicePdf/__fixtures__/kevili-OA-057291.txt` (uus) | Näidisarve tekst unpdf väljundist |
| `src/server/salesInvoices.ts` (uus) | Salvestamine, kustutamine, DTO, laokannete ülesehitus |
| `src/server/salesInvoicePdf.ts` (uus) | PDF-i baitidest tekst ja ettepaneku täiendamine (ostja, koorem, artikkel) |
| `src/server/salesInvoiceApi.ts` (uus) | HTTP: `/api/sales-invoices…` |
| `src/server/apiHandler.ts` | `handleSalesInvoices` ühendamine |
| `src/server/stockApi.ts` | Arvest tehtud laokannet ei saa muuta ega kustutada; DTO-s `salesInvoiceId` ja `salesInvoiceNo` |
| `src/services/attachmentTypes.ts`, `src/server/attachments.ts` (+ sildid) | Manuse omanik `salesInvoice` |
| `src/types/party.ts` | Roll `CUSTOMER` → „Ostja“ |
| `src/services/api.ts` | Kliendi meetodid |
| `src/components/SalesInvoicesPanel.tsx` (uus) | Tabel, filtrid, Kokku rida, CSV |
| `src/components/SalesInvoiceDialog.tsx` (uus) | Vorm, read, summad, manused ja PDF-ist täitmine |
| `src/components/ArticlesView.tsx` | Sakk „Müügiarved“ |
| `src/components/StockDocumentsPanel.tsx` | Arve laokande rida avab müügiarve |
| `src/server/mcp/tools/salesInvoices.ts` (uus), `server.ts`, `instructions.ts` | AI tööriistad |

---

### Task 1: Andmemudel

**Files:**
- Modify: `prisma/schema.prisma`, `scripts/tenancy/02-rls.sql`
- Test: `src/server/tenantScope.test.ts` ja `src/server/tenantIsolation.test.ts` (kui seal on tabelite loendus kõvakodeeritud, suurenda seda 2 võrra)

**Produces:** Prisma mudelid `SalesInvoice`, `SalesInvoiceLine`; `PartyRole.CUSTOMER`; `StockDocument.salesInvoiceId?`; `Attachment.salesInvoiceId?`.

- [ ] **Step 1: Skeem.** Lisa `enum PartyRole`-i rida `CUSTOMER // "Ostja" (müügiarved)`. Lisa mudelid:

```prisma
// Müügiarve; salvestamine loob arve laokanded (StockDocument.salesInvoiceId)
model SalesInvoice {
  id                  String    @id @default(cuid())
  tenantId            String    @default(dbgenerated("current_setting('app.tenant_id')")) @map("tenant_id") // Ettevõte; täitub päringu kontekstist
  invoiceNo           String    @map("invoice_no") // arve nr, ostja kohta unikaalne
  date                DateTime
  dueDate             DateTime? @map("due_date")
  buyerId             String    @map("buyer_id") // osapool rolliga Ostja
  contractNo          String?   @map("contract_no")
  factoringContractNo String?   @map("factoring_contract_no")
  vatRate             Float     @default(24) @map("vat_rate")
  warehouseId         String    @map("warehouse_id") // vaikimisi ladu, millest maha kantakse
  creditOfId          String?   @map("credit_of_id") // kreeditarve: algne arve
  notes               String?
  createdAt           DateTime  @default(now())
  updatedAt           DateTime  @updatedAt
  createdBy           String? // looja kasutajatunnus (täidetakse automaatselt)
  updatedBy           String? // viimase muutja kasutajatunnus (täidetakse automaatselt)

  buyer          RelatedParty       @relation("SalesInvoiceBuyer", fields: [buyerId], references: [id], onDelete: Restrict)
  warehouse      Warehouse          @relation("SalesInvoiceWarehouse", fields: [warehouseId], references: [id], onDelete: Restrict)
  creditOf       SalesInvoice?      @relation("SalesInvoiceCredit", fields: [creditOfId], references: [id], onDelete: SetNull)
  credits        SalesInvoice[]     @relation("SalesInvoiceCredit")
  lines          SalesInvoiceLine[]
  stockDocuments StockDocument[]
  attachments    Attachment[]

  @@unique([tenantId, buyerId, invoiceNo])
  @@index([date])
  @@index([tenantId])
  @@map("sales_invoices")
}

model SalesInvoiceLine {
  id          String   @id @default(cuid())
  tenantId    String   @default(dbgenerated("current_setting('app.tenant_id')")) @map("tenant_id") // Ettevõte; täitub päringu kontekstist
  invoiceId   String   @map("invoice_id")
  articleId   String   @map("article_id")
  description String? // kirjeldus arvelt
  buyerCode   String?  @map("buyer_code") // ostja kaubakood, nt "01TOIDUNISU I"; järgmisel korral pakutakse sama artiklit
  quantity    Float? // laoühikus; tühi = ainult raha rida; negatiivne = tagastus
  unitPrice   Decimal? @db.Decimal(12, 4) @map("unit_price")
  amount      Decimal  @db.Decimal(12, 2) // summa km-ta
  grainLoadId String?  @map("grain_load_id") // seotud Kevili koorem
  warehouseId String?  @map("warehouse_id") // rea ladu; tühi = arve ladu
  sortOrder   Int      @default(0) @map("sort_order")

  invoice   SalesInvoice @relation(fields: [invoiceId], references: [id], onDelete: Cascade)
  article   Article      @relation(fields: [articleId], references: [id], onDelete: Restrict)
  grainLoad GrainLoad?   @relation(fields: [grainLoadId], references: [id], onDelete: SetNull)
  warehouse Warehouse?   @relation("SalesInvoiceLineWarehouse", fields: [warehouseId], references: [id], onDelete: Restrict)

  @@index([invoiceId])
  @@index([grainLoadId])
  @@index([articleId])
  @@index([tenantId])
  @@map("sales_invoice_lines")
}
```

Lisa vastasseosed:
- `RelatedParty`: `salesInvoices SalesInvoice[] @relation("SalesInvoiceBuyer")`
- `Warehouse`: `salesInvoices SalesInvoice[] @relation("SalesInvoiceWarehouse")` ja `salesInvoiceLines SalesInvoiceLine[] @relation("SalesInvoiceLineWarehouse")`
- `Article`: `salesInvoiceLines SalesInvoiceLine[]`
- `GrainLoad`: `salesLines SalesInvoiceLine[]`
- `StockDocument`: `salesInvoiceId String? @map("sales_invoice_id") // müügiarve, mis kande lõi; muudetakse ainult arve kaudu`, `salesInvoice SalesInvoice? @relation(fields: [salesInvoiceId], references: [id], onDelete: Cascade)`, `@@index([salesInvoiceId])`
- `Attachment`: `salesInvoiceId String? // müügiarve dokument; näeb ainult finantsjuht ja admin`, `salesInvoice SalesInvoice? @relation(fields: [salesInvoiceId], references: [id], onDelete: Cascade)`, `@@index([salesInvoiceId])`

Kontrolli `model Attachment` olemasolevat omaniku piirangut, nt CHECK-skripti, mis lubab täpselt ühte omaniku veergu. Kui selline on (`grep -rn "num_nonnulls\|owner" scripts/`), lisa sinna `sales_invoice_id`.

- [ ] **Step 2: RLS.** Lisa `02-rls.sql` massiivi `'sales_invoices','sales_invoice_lines'`.

- [ ] **Step 3: Rakenda (enne varukoopia).**

```bash
ssh debian@uvn-243-120.tll07.zonevs.eu 'cd /home/debian/teris && set -a && . ./.env && set +a && pg_dump -Fc -d "${PLATFORM_DATABASE_URL%%\?*}" -f ~/backups/teris-$(date +%F-%H%M)-muugiarved.dump && chmod 600 ~/backups/*.dump && npx prisma db push && npx prisma generate && psql "${MIGRATE_DATABASE_URL%%\?*}" -v ON_ERROR_STOP=1 -f scripts/tenancy/02-rls.sql && npx tsx scripts/tenancy/05-tenant-fk-triggers.mts'
```

Kui `db push` küsib andmekao kohta, peatu ja küsi kasutajalt.

- [ ] **Step 4: Testid.** `npx vitest run src/server/tenantIsolation.test.ts src/server/tenantScope.test.ts` peab andma PASS. Kui loendus on kõvakodeeritud, uuenda see.
- [ ] **Step 5: Commit** `feat(müügiarved): andmemudel`.

---

### Task 2: Tüübid ja reeglid

**Files:**
- Create: `src/types/salesInvoice.ts`, `src/services/salesInvoiceRules.ts`
- Test: `src/services/salesInvoiceRules.test.ts`

**Produces:**

```ts
// src/types/salesInvoice.ts
export interface SalesInvoiceLineInput {
  articleId: string; description: string | null; buyerCode: string | null;
  quantity: number | null; unitPrice: number | null; amount: number;
  grainLoadId: string | null; warehouseId: string | null;
}
export interface SalesInvoiceInput {
  invoiceNo: string; date: string /* YYYY-MM-DD */; dueDate: string | null; buyerId: string;
  contractNo: string | null; factoringContractNo: string | null; vatRate: number;
  warehouseId: string; creditOfId: string | null; notes: string | null; lines: SalesInvoiceLineInput[];
}
export interface UnitQty { unit: string; qty: number }
export interface SalesInvoiceLineDto extends SalesInvoiceLineInput {
  id: string; articleName: string; unit: string; waybillNo: string | null; warehouseName: string | null;
  fifoCost: number | null; margin: number | null; // ainult kogusega laokauba real; null = hindamata
}
export interface SalesInvoiceDto extends Omit<SalesInvoiceInput, 'lines'> {
  id: string; buyerName: string; warehouseName: string; creditOfNo: string | null;
  lines: SalesInvoiceLineDto[];
  totalNet: number; vat: number; totalGross: number;
  costTotal: number | null; marginTotal: number | null; // null, kui mõni laorida on hindamata
  quantities: UnitQty[]; articleNames: string[]; stockDocumentIds: string[];
}
export interface SalesInvoiceFilter { buyerId?: string; articleId?: string; from?: string; to?: string; q?: string }
export interface PdfInvoiceLine {
  buyerCode: string; description: string; unit: string; quantity: number; unitPrice: number; amount: number; waybillNo: string | null;
}
export interface PdfInvoiceProposal {
  format: 'KEVILI'; invoiceNo: string; date: string; dueDate: string | null;
  buyerRegCode: string | null; buyerName: string | null; contractNo: string | null; factoringContractNo: string | null;
  vatRate: number; totalNet: number; vat: number; totalGross: number; lines: PdfInvoiceLine[];
}
export interface EnrichedProposal extends Omit<PdfInvoiceProposal, 'lines'> {
  buyerId: string | null; warehouseId: string | null;
  lines: (PdfInvoiceLine & { articleId: string | null; grainLoadId: string | null; warehouseId: string | null })[];
}
export type PdfParseResult = { ok: true; proposal: EnrichedProposal } | { ok: false; reason: 'NO_TEXT' | 'UNKNOWN_FORMAT' };
```

```ts
// src/services/salesInvoiceRules.ts
export const LOAD_TOLERANCE_T = 0.005;
export function parseSalesInvoiceInput(body: unknown): { ok: true; input: SalesInvoiceInput } | { ok: false; error: string };
export function invoiceTotals(lines: { amount: number }[], vatRate: number): { net: number; vat: number; gross: number };
export type StockPlanDoc = { kind: 'WRITE_OFF' | 'RECEIPT'; warehouseId: string; lines: { articleId: string; quantity: number }[] };
export function stockPlan(lines: SalesInvoiceLineInput[], invoiceWarehouseId: string, isStockArticle: (articleId: string) => boolean): StockPlanDoc[];
export function loadOversold(loadNet: number, soldOnOtherInvoices: number, soldHere: number): boolean;
export function quantitiesByUnit(rows: { unit: string; qty: number | null }[]): UnitQty[];
```

- [ ] **Step 1: Kirjuta testid.**

```ts
import { describe, it, expect } from 'vitest';
import { parseSalesInvoiceInput, invoiceTotals, stockPlan, loadOversold, quantitiesByUnit } from './salesInvoiceRules';

const line = (o: object = {}) => ({ articleId: 'a', description: null, buyerCode: null, quantity: 30.16, unitPrice: 205, amount: 6182.8, grainLoadId: null, warehouseId: null, ...o });
const body = (o: object = {}) => ({ invoiceNo: 'OA-1', date: '2026-07-23', dueDate: null, buyerId: 'b', contractNo: null, factoringContractNo: null, vatRate: 24, warehouseId: 'w', creditOfId: null, notes: null, lines: [line()], ...o });

describe('parseSalesInvoiceInput', () => {
  it('lubab korrektse arve ja ümardab', () => {
    const r = parseSalesInvoiceInput(body({ lines: [line({ quantity: 30.1604, amount: 6182.804 })] }));
    expect(r).toMatchObject({ ok: true, input: { lines: [{ quantity: 30.16, amount: 6182.8 }] } });
  });
  it('nõuab arve nr, kuupäeva, ostjat, ladu ja vähemalt üht rida', () => {
    expect(parseSalesInvoiceInput(body({ invoiceNo: ' ' }))).toEqual({ ok: false, error: 'Arve nr on kohustuslik' });
    expect(parseSalesInvoiceInput(body({ date: '23.07.2026' }))).toEqual({ ok: false, error: 'Kuupäev on vigane' });
    expect(parseSalesInvoiceInput(body({ buyerId: '' }))).toEqual({ ok: false, error: 'Vali ostja' });
    expect(parseSalesInvoiceInput(body({ warehouseId: '' }))).toEqual({ ok: false, error: 'Vali ladu' });
    expect(parseSalesInvoiceInput(body({ lines: [] }))).toEqual({ ok: false, error: 'Arvel peab olema vähemalt üks rida' });
  });
  it('rida vajab artiklit ja summat; kogus 0 on keelatud', () => {
    expect(parseSalesInvoiceInput(body({ lines: [line({ articleId: '' })] }))).toEqual({ ok: false, error: 'Rida 1: vali artikkel' });
    expect(parseSalesInvoiceInput(body({ lines: [line({ amount: 'x' })] }))).toEqual({ ok: false, error: 'Rida 1: summa on vigane' });
    expect(parseSalesInvoiceInput(body({ lines: [line({ quantity: 0 })] }))).toEqual({ ok: false, error: 'Rida 1: kogus ei saa olla 0 (jäta tühjaks, kui rida on ainult raha)' });
  });
  it('negatiivne kogus või summa ainult kreeditarvel', () => {
    expect(parseSalesInvoiceInput(body({ lines: [line({ quantity: -1 })] }))).toEqual({ ok: false, error: 'Rida 1: negatiivne kogus või summa on lubatud ainult kreeditarvel' });
    expect(parseSalesInvoiceInput(body({ creditOfId: 'x', lines: [line({ quantity: -1, amount: -205 })] })).ok).toBe(true);
  });
});

describe('invoiceTotals', () => {
  it('Kevili näidis: 16 146,12 + 24% = 20 021,19', () => {
    expect(invoiceTotals([{ amount: 6182.8 }, { amount: 6289.4 }, { amount: 1861.4 }, { amount: 1812.52 }], 24))
      .toEqual({ net: 16146.12, vat: 3875.07, gross: 20021.19 });
  });
});

describe('stockPlan', () => {
  const isStock = (id: string) => id !== 'svc';
  it('jagab lao kaupa, jätab raha read ja teenused välja, liidab sama artikli', () => {
    const plan = stockPlan([
      line({ quantity: 9.08 }), line({ quantity: 8.02 }), line({ quantity: 5, warehouseId: 'w2' }),
      line({ quantity: null, amount: 50 }), line({ articleId: 'svc', quantity: 1 })
    ], 'w', isStock);
    expect(plan).toEqual([
      { kind: 'WRITE_OFF', warehouseId: 'w', lines: [{ articleId: 'a', quantity: 17.1 }] },
      { kind: 'WRITE_OFF', warehouseId: 'w2', lines: [{ articleId: 'a', quantity: 5 }] }
    ]);
  });
  it('negatiivne kogus on tagastus (RECEIPT positiivse kogusega)', () => {
    expect(stockPlan([line({ quantity: -2 })], 'w', isStock)).toEqual([{ kind: 'RECEIPT', warehouseId: 'w', lines: [{ articleId: 'a', quantity: 2 }] }]);
  });
});

describe('loadOversold', () => {
  it('lubab 0,005 t ümardust', () => {
    expect(loadOversold(17.1, 9.08, 8.02)).toBe(false);
    expect(loadOversold(17.1, 9.08, 8.025)).toBe(false);
    expect(loadOversold(17.1, 9.08, 8.03)).toBe(true);
  });
});

describe('quantitiesByUnit', () => {
  it('liidab ühikute kaupa, jätab tühjad ja nullid välja, suurim ees', () => {
    expect(quantitiesByUnit([{ unit: 't', qty: 30.16 }, { unit: 'kg', qty: 5 }, { unit: 't', qty: 9.08 }, { unit: 'tk', qty: null }]))
      .toEqual([{ unit: 't', qty: 39.24 }, { unit: 'kg', qty: 5 }]);
  });
});
```

- [ ] **Step 2:** `npx vitest run src/services/salesInvoiceRules.test.ts` peab kukkuma (moodulit pole).
- [ ] **Step 3: Teosta.** Reeglid:
  - `text()` lõikab tühikud ja annab tühja väärtuse asemel `null`.
  - Kuupäev `^\d{4}-\d{2}-\d{2}$` ja kehtiv kuupäev.
  - `vatRate` on vahemikus 0–100, vaikimisi 24.
  - Kogus ümardatakse 3 komakohani, summa ja hind 2 ja 4 komakohani.
  - `stockPlan` võti on `kind:warehouseId`. Ridade järjekord säilib nii, nagu need esimest korda esinesid. Sama artikli kogused liidetakse ja ümardatakse 3 komakohani.
  - `invoiceTotals`: `net` on ridade summa (2 komakohta), `vat = round2(net * vatRate / 100)`, `gross = net + vat`.
- [ ] **Step 4:** Testid peavad andma PASS ja `tsc` puhta tulemuse.
- [ ] **Step 5: Commit** `feat(müügiarved): reeglid ja tüübid`.

---

### Task 3: Serveri operatsioonid (salvestamine, laokanded, DTO)

**Files:**
- Create: `src/server/salesInvoices.ts`
- Test: `src/server/salesInvoices.test.ts` (live-andmebaas, oma testettevõte, muster nagu `src/server/grainLoads.test.ts`: `authDb().tenant.create`, `runAsTenant`, `afterAll` puhastus)

**Interfaces:**
- Consumes: `parseSalesInvoiceInput`, `stockPlan`, `loadOversold`, `invoiceTotals`, `quantitiesByUnit` (Task 2); `saveStockDocument(tx, id, doc)`, `deleteStockDocument(tx, id)`, `StockValidationError` (`src/server/stock.ts`).
- Produces:

```ts
export class SalesInvoiceError extends Error { constructor(message: string, readonly status = 400) { super(message); } }
export async function saveSalesInvoice(tx: TxClient, id: string | null, input: SalesInvoiceInput): Promise<string>;
export async function deleteSalesInvoice(tx: TxClient, id: string): Promise<void>;
export async function salesInvoiceDto(tx: TxClient, id: string): Promise<SalesInvoiceDto>;
export async function listSalesInvoices(tx: TxClient, f: SalesInvoiceFilter): Promise<SalesInvoiceDto[]>;
```

- [ ] **Step 1: Testid.** Ettevalmistus:
  - laod `Rõngu` ja `Salv`;
  - teraartikkel (kategooria `GRAIN` grupist, nagu `grainLoads.test.ts` loob partii kaudu) ja teenuse artikkel (kategooria `SERVICE`);
  - osapool `Kevili` rolliga `CUSTOMER`;
  - arvele võtmine `Rõngu` lattu: 100 t hinnaga 150 €/t (`saveStockDocument` RECEIPT, amount 15000);
  - üks `GrainLoad` (waybillNo `LOI1`, netTonnes 17.1, terminal „Rõngu“).

  Juhtumid:
  1. Salvestamine kahe reaga (10 t ja 5 t, hinnad 205 €/t) loob ühe WRITE_OFF kande põhjusega `SOLD`, `documentNo` = arve nr, kuupäev = arve kuupäev, `salesInvoiceId` = arve. Rõngu laoseis on 85. DTO `costTotal` on 2250, `marginTotal` on 825 ja `totalNet` on 3075.
  2. Muutmine (kogus 10 → 12 ja teise rea ladu `Salv`) kustutab vanad kanded ja loob kaks uut. Rõngu on 88, Salv −5 (miinus on lubatud) ning `stockDocumentIds.length` on 2.
  3. Tagastus kreeditarvega (`creditOfId` = esimene arve, rida −2 t) loob RECEIPT kande Rõngu lattu.
  4. Raha rida (`quantity: null`) ja teenuse artikli rida laokannet ei loo.
  5. Topeltarve (sama ostja ja nr) annab `SalesInvoiceError('Arve OA-1 on selle ostja kohta juba sisestatud')`.
  6. Koorem `LOI1`: arve A 9.08 t + arve B 8.02 t on lubatud. Kolmas arve 0.1 t keeldub veaga `Koorem LOI1 (17,1 t) on juba müüdud arvetel OA-A, OA-B`.
  7. Kustutamine kustutab arve, read ja laokanded. Laoseis taastub.
  8. Ostja ilma rollita `CUSTOMER` annab vea `Osapool pole ostja`.
- [ ] **Step 2:** Testid peavad kukkuma.
- [ ] **Step 3: Teosta.**
  - `saveSalesInvoice`:
    1. lukusta `pg_advisory_xact_lock(hashtext('sales-invoice:' || tenant))`;
    2. kontrolli ostjat (roll), ladu ja artikleid ning loe artiklite grupid (`category.group`; laokaup = `isGoods` sama loogikaga mis `ArticlesView`, teenus ei ole);
    3. kontrolli topeltarvet (`findFirst` sama buyerId ja invoiceNo, välja arvatud see id);
    4. kontrolli koormaid: iga `grainLoadId` kohta summeeri teiste arvete ridade `quantity` (`invoiceId ≠ id`) ja selle arve read, siis `loadOversold`;
    5. upserdi päis, kustuta ja loo read (`sortOrder` = indeks);
    6. kustuta arve vanad laokanded ükshaaval `deleteStockDocument` abil;
    7. loo `stockPlan` järgi uued `saveStockDocument(tx, null, { kind, date, warehouseId, toWarehouseId: null, supplierId: null, documentNo: invoiceNo, writeOffReason: kind === 'WRITE_OFF' ? 'SOLD' : null, notes: \`Müügiarve ${invoiceNo}\`, lines: plan.lines.map((l) => ({ articleId: l.articleId, quantity: l.quantity, amount: null })) })`;
    8. sea `tx.stockDocument.update({ where: { id }, data: { salesInvoiceId } })`.
    9. `StockValidationError` muutub `SalesInvoiceError`-iks.
  - `salesInvoiceDto`:
    - `fifoCost` rea kaupa: arve laokannete read `(articleId, warehouseId)` järgi. Kanderea `fifoCost` jagatakse arve ridade vahel koguse järgi, ümardatakse 2 komakohani. Rea `margin` = `amount − fifoCost`.
    - `costTotal`: kõigi kogusega laoridade summa. `null`, kui mõni neist on `null`.
    - Tagastuse (RECEIPT) ridade `fifoCost` ja `margin` on `null` ning need ei loe `costTotal`-is.
    - `quantities` = `quantitiesByUnit`, `articleNames` = korduseta nimed rea järjekorras.
  - `listSalesInvoices`:
    - `buyerId`; `articleId` → `lines: { some: { articleId } }`;
    - `from`/`to` kuupäev;
    - `q` → `OR: [{ invoiceNo: { contains: q, mode: 'insensitive' } }, { notes: { contains: q, mode: 'insensitive' } }]`;
    - järjestus `date desc, createdAt desc`.
  - `deleteSalesInvoice`: kustuta laokanded `deleteStockDocument`-iga (laoseisu ümberarvutus), siis arve.
- [ ] **Step 4:** `npx vitest run src/server/salesInvoices.test.ts` peab andma PASS, `tsc` puhta tulemuse.
- [ ] **Step 5: Commit** `feat(müügiarved): salvestamine ja laokanded`.

---

### Task 4: Laokannete kaitse ja viide arvele

**Files:**
- Modify: `src/server/stockApi.ts` (`DOC_INCLUDE`, `documentDto`, PUT, DELETE)
- Modify: `src/types/stock.ts` (`StockDocument.salesInvoiceId: string | null; salesInvoiceNo: string | null`)
- Test: `src/server/stockApi.test.ts` (või olemasolev laokannete API test; `grep -ln "api/stock/documents" src/server/*.test.ts`)

- [ ] **Step 1: Test.** Arve loodud laokande PUT ja DELETE annavad 409 ja `{ error: 'Kanne on loodud müügiarvest OA-1 — muuda või kustuta müügiarve' }`. GET annab `salesInvoiceId` ja `salesInvoiceNo`.
- [ ] **Step 2:** Test peab kukkuma.
- [ ] **Step 3: Teosta.**
  - `DOC_INCLUDE`-i lisandub `salesInvoice: { select: { id: true, invoiceNo: true } }`.
  - DTO-sse lisanduvad `salesInvoiceId: d.salesInvoice?.id ?? null` ja `salesInvoiceNo: d.salesInvoice?.invoiceNo ?? null`.
  - PUT ja DELETE alguses: `const linked = await prisma.stockDocument.findUnique({ where: { id }, select: { salesInvoice: { select: { invoiceNo: true } } } }); if (linked?.salesInvoice) { json(res, { error: … }, 409); return true; }`.
- [ ] **Step 4:** PASS.
- [ ] **Step 5: Commit** `feat(müügiarved): arve laokandeid muudetakse ainult arve kaudu`.

---

### Task 5: Kevili PDF-i lugeja

**Files:**
- Create: `src/services/salesInvoicePdf/kevili.ts`, `src/services/salesInvoicePdf/index.ts`, `src/services/salesInvoicePdf/__fixtures__/kevili-OA-057291.txt`
- Test: `src/services/salesInvoicePdf/kevili.test.ts`

**Produces:**

```ts
// kevili.ts
export function parseKeviliInvoice(text: string): PdfInvoiceProposal | null; // null = pole Kevili vorm
// index.ts
export function parseInvoicePdfText(text: string): PdfInvoiceProposal | null; // proovib lugejaid järjest
```

- [ ] **Step 1: Fixture tegelikust PDF-ist.** Kasutaja annab faili „Ostuarve OA-057291.pdf“. Kopeeri see serverisse `.superpowers/tmp/OA-057291.pdf`. Kui fail pole serveris, küsi kasutajalt. Ära loo fixture'it vestluse tekstist, sest unpdf-i väljundi paigutus on teine. Siis:

```bash
ssh debian@uvn-243-120.tll07.zonevs.eu 'cd /home/debian/teris && cat > .superpowers/tmp/pdf2txt.mts <<"EOF"
import { extractPdfText } from "../../src/server/pdfText.ts";
process.stdout.write((await extractPdfText(process.argv[2])) ?? "");
EOF
npx tsx .superpowers/tmp/pdf2txt.mts .superpowers/tmp/OA-057291.pdf > src/services/salesInvoicePdf/__fixtures__/kevili-OA-057291.txt && rm .superpowers/tmp/pdf2txt.mts && wc -l src/services/salesInvoicePdf/__fixtures__/kevili-OA-057291.txt'
```

Loe fixture läbi ja kirjuta lugeja selle paigutuse järgi.

- [ ] **Step 2: Testid.**

```ts
import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';
import { parseKeviliInvoice } from './kevili';
import { parseInvoicePdfText } from './index';

const text = readFileSync(new URL('./__fixtures__/kevili-OA-057291.txt', import.meta.url), 'utf8');

describe('Kevili ostuarve', () => {
  it('loeb päise', () => {
    expect(parseKeviliInvoice(text)).toMatchObject({
      format: 'KEVILI', invoiceNo: 'OA-057291', date: '2026-07-23', dueDate: '2027-03-20',
      buyerRegCode: '11107675', contractNo: 'VML192678', factoringContractNo: '215050-067',
      vatRate: 24, totalNet: 16146.12, vat: 3875.07, totalGross: 20021.19
    });
  });
  it('loeb 4 rida koos saatelehtedega, ka üle lehepiiri', () => {
    const p = parseKeviliInvoice(text)!;
    expect(p.lines.map((l) => [l.buyerCode, l.quantity, l.unitPrice, l.amount, l.waybillNo])).toEqual([
      ['01TOIDUNISU I', 30.16, 205, 6182.8, 'LOI2524948'],
      ['01TOIDUNISU I', 30.68, 205, 6289.4, 'LOI2526233'],
      ['01TOIDUNISU I', 9.08, 205, 1861.4, 'LOI2528974'],
      ['01TOIDUNISU I', 8.02, 226, 1812.52, 'LOI2528974']
    ]);
    expect(p.lines[0].description).toContain('Toidunisu/ Milling Wheat');
    expect(p.lines[0].description).toContain('OSL-105674');
    expect(p.lines[0].unit).toBe('t'); // „tonn“ → Terise ühik
  });
  it('ridade summa = arve summa km-ta', () => {
    const p = parseKeviliInvoice(text)!;
    expect(Math.round(p.lines.reduce((s, l) => s + l.amount, 0) * 100) / 100).toBe(p.totalNet);
  });
  it('teine vorm → null; register leiab Kevili', () => {
    expect(parseKeviliInvoice('Arve nr 123\nHordeum OÜ')).toBeNull();
    expect(parseInvoicePdfText(text)?.format).toBe('KEVILI');
    expect(parseInvoicePdfText('juhuslik tekst')).toBeNull();
  });
});
```

- [ ] **Step 3:** Testid peavad kukkuma.
- [ ] **Step 4: Teosta** fixture'i paigutuse järgi.
  - Vormi tunneb ära, kui tekstis on `Arve nr. OA-` ja kas `Põllumeeste ühistu KEVILI` või `EE100961926`.
  - Arvud on eesti kujul: koma on kümnendmärk, tühik tuhandete eraldaja (`16 146,12`).
  - Kuupäev `pp.kk.aa` muutub `20aa-kk-pp`-ks.
  - Rea algus on kaubakoodiga rida (`^\d{2}[A-ZÕÄÖÜ]+`, kood võib sisaldada tühikut ja rooma numbrit, nt `01TOIDUNISU I`), millele järgnevad kirjeldus, ühik, kogus, baashind, hind ja summa.
  - Saatelehe nr on esimene `LOI\d+` pärast rida ja enne järgmise rea algust. Leheküljevahetuse päis (`Loisu-Agro OÜ Arve nr. …`, `Kuupäev`, `Maksetähtaeg`) jäetakse vahelt välja.
  - `Tarne nr. OSL-…` ja `DAP Hind …` lähevad kirjeldusse.
  - Ühik `tonn` muutub `t`-ks.
  - `vatRate` tuleb realt `24% KM`. Ostja registrikood tuleb `OSTJA` ploki `Reg. Nr.` realt, mitte müüja omalt.
- [ ] **Step 5:** PASS.
- [ ] **Step 6: Commit** `feat(müügiarved): Kevili ostuarve PDF-i lugeja`.

---

### Task 6: PDF-i ettepanek serveris

**Files:**
- Create: `src/server/salesInvoicePdf.ts`
- Modify: `src/server/pdfText.ts`, kuhu lisandub `extractPdfTextFromBuffer(data: Uint8Array): Promise<string | null>`. Sama järjekord ja ajapiir; `extract` võtab baite, `extractPdfText(path)` loeb faili ja kutsub seda.
- Test: `src/server/salesInvoicePdf.test.ts` (live-andmebaas)

**Produces:**

```ts
export async function enrichProposal(tx: TxClient, p: PdfInvoiceProposal): Promise<EnrichedProposal>;
export async function proposalFromPdfText(tx: TxClient, text: string | null): Promise<PdfParseResult>;
```

- [ ] **Step 1: Testid.** Ettevalmistus:
  - osapool `code: '11107675'`, rolliga `CUSTOMER`;
  - partii artikliga „Nisu terad“ ja `GrainLoad` `LOI2524948`, mille kaalumine viitab partiile ja laole „Rõngu“;
  - varasem arve, mille real on `buyerCode: '01TOIDUNISU I'` ja artikkel X.

  Juhtumid:
  1. Ostja leitakse registrikoodi järgi (`buyerId`). Rolli puudumisel jääb `buyerId: null`.
  2. Koormaga rida saab `grainLoadId`, partii artikli ja koorma lao.
  3. Koormata real (`waybillNo` puudub või tundmatu) tuleb artikkel sama ostja varasemalt realt sama `buyerCode`-iga (uusim). Kui seda pole, on `articleId: null`.
  4. `warehouseId` (päis) on esimese koormarea ladu, muidu `null`.
  5. `proposalFromPdfText(tx, null)` annab `{ ok: false, reason: 'NO_TEXT' }`, tundmatu tekst `UNKNOWN_FORMAT`. Fixture'ist tuleb `ok: true`.
- [ ] **Step 2:** Testid peavad kukkuma.
- [ ] **Step 3: Teosta.** Koorma artikkel ja ladu:
  - `GrainLoad.weighing → lot.articleId` ja `weighing.warehouseId ?? lot.warehouseId`;
  - kui koorem on ülekanne: `stockDocument.lines[0].articleId` ja `stockDocument.toWarehouseId`.
- [ ] **Step 4:** PASS. Kontrolli, et olemasolevad `pdfText` testid annavad endiselt PASS (`npx vitest run src/server/pdfText.test.ts src/server/attachments.test.ts`).
- [ ] **Step 5: Commit** `feat(müügiarved): PDF-i ettepanek koormate ja ostjaga`.

---

### Task 7: HTTP API ja manuse omanik

**Files:**
- Create: `src/server/salesInvoiceApi.ts`
- Modify: `src/server/apiHandler.ts` (`if (await handleSalesInvoices(req, res, pathname, method, url)) return;` pärast `handleStock`)
- Modify: `src/services/attachmentTypes.ts`:
  - `ATTACHMENT_OWNER_TYPES` saab juurde `'salesInvoice'`;
  - `FINANCE_OWNER_TYPES = ['stockDocument', 'salesInvoice']`;
  - `parseOwnerId` võtab salesInvoice'i puhul stringi.
- Modify: `src/server/attachments.ts`:
  - `OWNER_COLUMN.salesInvoice = 'salesInvoiceId'`;
  - `OwnerColumns` ja `ownerRefOf`;
  - omaniku olemasolu kontroll (`grep -n "stockDocument" src/server/attachments*.ts src/server/attachmentLabels.ts` ja lisa paralleelne haru);
  - silt `Müügiarve OA-…`.
- Modify: `src/services/api.ts`
- Test: `src/server/salesInvoiceApi.test.ts`; uuenda manuste teste, mis loendavad omanikutüüpe.

**Produces (HTTP):**
- `GET /api/sales-invoices?buyerId&articleId&from&to&q` → `SalesInvoiceDto[]`
- `GET /api/sales-invoices/:id` → `SalesInvoiceDto`
- `POST /api/sales-invoices`, `PUT /api/sales-invoices/:id` → `SalesInvoiceDto`; 400 `{ error }` (`SalesInvoiceError` või parse viga)
- `DELETE /api/sales-invoices/:id` → `{ success: true }`
- `POST /api/sales-invoices/parse-pdf`: keha on toores PDF (`Content-Type: application/pdf`, kuni `MAX_PDF_BYTES`; esimesed baidid `%PDF`, muidu 400 `Fail pole PDF`) → `PdfParseResult`. Midagi ei salvestata.

**Produces (api.ts):** `getSalesInvoices(f)`, `getSalesInvoice(id)`, `saveSalesInvoice(input, id?)`, `deleteSalesInvoice(id)`, `parseSalesInvoicePdf(file: File): Promise<PdfParseResult>`.

- [ ] **Step 1: Testid.**
  - Töötaja (pole finants) saab kõigil teedel 403.
  - POST → GET → PUT → DELETE ring.
  - `parse-pdf`: mitte-PDF keha annab 400 `Fail pole PDF` ja üle `MAX_PDF_BYTES` keha annab 413. Lugemise sisu on kaetud Task 6 testidega. Päris PDF-i reposse ei panda, sest selles on ärilised andmed.
  - Manuse lisamine `salesInvoice` omanikule töötajana annab 403, finantsjuhina 200.
- [ ] **Step 2:** Testid peavad kukkuma.
- [ ] **Step 3: Teosta.** Muster on `stockApi.ts`: `canSeeFinance`, `tenantTransaction(…, { timeout: 60000 })`, `SalesInvoiceError` → `json(res, { error }, err.status)`. Toores keha kogutakse `req` voost piiriga `MAX_PDF_BYTES` (413 üle piiri).
- [ ] **Step 4:** PASS, `tsc` puhas.
- [ ] **Step 5: Commit** `feat(müügiarved): API ja manused`.

---

### Task 8: Tabel ja sakk

**Files:**
- Create: `src/components/SalesInvoicesPanel.tsx`
- Modify:
  - `src/components/ArticlesView.tsx`: `<TabsTrigger value="sales">Müügiarved</TabsTrigger>` saki „Laokanded“ järel, ainult `canManageFinance` korral; sisu nagu `documents` sakil.
  - `src/types/party.ts`: `CUSTOMER: { label: 'Ostja', icon: '🧾', color: '#0f766e', tone: 'success' }`; kontrolli, et `PartyRole` tüüp ja rolli valikud osapoole vormis saavad selle automaatselt.
  - `src/components/StockDocumentsPanel.tsx`: kui `d.salesInvoiceId`, avab rea klõps ja pliiats müügiarve (`onOpenSalesInvoice(d.salesInvoiceId)` prop ArticlesView'st, mis vahetab saki ja avab dialoogi). Prügikasti nuppu ei näidata, tiitel on „Muuda müügiarve kaudu“.

**Tabel (järjekord spec'ist):** Arve nr, Kuupäev, Maksetähtaeg, Ostja, Müüdud kaubad (`articleNames.join(', ')`), Kogus (`quantities` igaüks oma real `formatQty(qty) unit`), Summa KM-ta (`fmtEur(totalNet)`), Lepingu nr, Fakt. leping, Märkused. Alguses on pliiats, lõpus prügikast nagu `StockDocumentsPanel`-is.

- Filtrid (`FilterClear`):
  - ostja (`FilterSelect`; osapooled rolliga `CUSTOMER`);
  - artikkel (`FilterSelect` artiklitest);
  - `DateInput` alates–kuni;
  - `SearchInput` „Otsi arve nr või märkusest…“ (serveri `q`, 300 ms viivitusega).
- Nupud: „Uus müügiarve“ (primary) ja „Ekspordi CSV“, sama muster mis artiklitel.
- Kokku rida (`TableFooter sticky`): kogused ühikute kaupa (`quantitiesByUnit` kõigist arvetest) ja `totalNet`-ide summa.
- Kustutamine: `confirmDialog('Kas kustutan müügiarve OA-…? Arve laokanded kustutatakse ka ja kaup läheb lattu tagasi.')`.

- [ ] **Step 1:** Teosta paneel ja sakk.
- [ ] **Step 2:** `tsc` puhas. Pärast väljalaset tee ekraanipildid (`npx tsx scripts/shot.mts --user andresj --out /tmp/mi --wait 1500 --do "click:text=Laoarvestus" --do "click:role=tab[name=\"Müügiarved\"]" /`), mõlemad teemad, ja vaata need üle.
- [ ] **Step 3: Commit** `feat(müügiarved): sakk ja tabel`.

---

### Task 9: Vorm ja PDF-ist täitmine

**Files:**
- Create: `src/components/SalesInvoiceDialog.tsx`
- Modify: `src/components/SalesInvoicesPanel.tsx` (avab dialoogi)

**Vorm:**
- **Päis:** Arve nr*, Kuupäev* (`DateInput`), Maksetähtaeg (`DateInput`), Ostja* (osapooled rolliga `CUSTOMER`), Ladu* (aktiivsed laod, vaikimisi põhiladu), Lepingu nr, Fakt. leping, KM % (vaikimisi 24), Kreeditarve algne arve (valikuline, sama ostja arvetest), Märkus.
- **Read** (tabel, „Lisa rida“, rea kustutamine):
  - Artikkel*, Kirjeldus, Koorem (saatelehe nr, ainult kuvamine; koorem tuleb PDF-ist), Ladu (tühi = arve ladu), Kogus (`num`), Hind (`num`), Summa (`num`).
  - Kogus × hind täidab summa, kui summa on tühi või kasutaja polnud seda käsitsi muutnud.
  - Pärast salvestamist lisanduvad Omahind ja Kate (DTO-st).
- **Kokku:** summa ilma käibemaksuga, käibemaks, summa käibemaksuga (`invoiceTotals`) ja kogused ühikute kaupa.
- **PDF-i hoiatus:** kui täitmine tuli PDF-ist ja `|ridade summa − proposal.totalNet| > 0,01`, kuvatakse `Alert tone="danger"`: „Ridade summa (X) erineb PDF-i summast (Y)“.
- **Manused:** `useAttachments(invoiceId ? { type: 'salesInvoice', id } : null)` + `AttachmentsPanel`. Salvestamisel uue arve korral `controller.flushTo({ type: 'salesInvoice', id: savedId })`.
- **PDF-ist täitmine:**
  - Ümbritse `controller.addFiles`: iga `application/pdf` faili puhul kutsu lisaks `api.parseSalesInvoicePdf(file)`.
  - `ok` korral täida tühjad päiseväljad. Read asenda kohe, kui vormil pole ühtegi täidetud rida. Muidu `confirmDialog('Vormil on juba read. Kas asendan need PDF-i ridadega?')`.
  - `UNKNOWN_FORMAT` või `NO_TEXT` korral kuvatakse `Alert tone="warning"`: „Arve vormi ei tundnud, täida väljad käsitsi“ (NO_TEXT puhul „PDF-is pole teksti (skannitud?)…“).
  - Ridadele, kus `articleId` on `null`, jääb artikli valik punaseks, kuni see on valitud.
- **Salvestamine:** `api.saveSalesInvoice`. Vea korral `alertDialog(error)`. Edu korral vorm sulgub ja tabel laeb uuesti.

- [ ] **Step 1:** Teosta.
- [ ] **Step 2:** `tsc` puhas.
- [ ] **Step 3:** Pärast väljalaset ekraanipildid: tühi vorm ja fixture-PDF-iga täidetud vorm. Täidetud vormi jaoks laadi PDF testarvele tarbetu kirjeta. Ekraanipildi skript ei saa faili valida, seega kontrolli täitmist API kaudu (Task 7) ja vormi pilti käsitsi täidetuna.
- [ ] **Step 4: Commit** `feat(müügiarved): vorm ja PDF-ist täitmine`.

---

### Task 10: AI ühendus

**Files:**
- Create: `src/server/mcp/tools/salesInvoices.ts`
- Modify: `src/server/mcp/server.ts` (`ALL_TOOLS`), `src/server/mcp/instructions.ts` (iga tööriista nimi koos lühikirjeldusega; juhise pikkus ≤ 20000 märki)
- Test: `src/server/mcp/mcp.test.ts` (uus `describe('müügiarved')`)

**Produces:**
- `list_sales_invoices` (readOnly): filtrid `buyer` (nimi või id), `article`, `from`, `to`, `query`. Tagastab arved koos summade ja kogustega.
- `get_sales_invoice` (readOnly): `id` või `invoiceNo`. Tagastab read, omahinna ja katte.
- `save_sales_invoice`: kogu `SalesInvoiceInput` (+ `id` muutmisel). Kasutab `saveSalesInvoice`.
- `create_sales_invoice_from_pdf`: `attachmentId` (olemasolev PDF-manus ükskõik millisel omanikul, mille `pdfText` on olemas) ja `confirm: boolean`.
  - `confirm: false` tagastab ettepaneku ja puuduolevad väljad (ostja, artiklid, ladu).
  - `confirm: true` salvestab, kui kõik vajalik on olemas, ja seob manuse arvega: kopeerib või uuendab omaniku, kui manus polnud kellegi oma. Muul juhul jäetakse see sinna, kus ta on, ja seda öeldakse vastuses.
- Õigused: kõik neli ainult finantsjuhile ja adminile, sama kontroll mis harvest tööriistadel (`grep -n "isFinanceManager" src/server/mcp/tools/harvest.ts`).

- [ ] **Step 1: Testid:**
  - töötaja saab keeldumise;
  - `save_sales_invoice` → `list_sales_invoices` leiab arve;
  - `get_sales_invoice` arve numbri järgi;
  - `create_sales_invoice_from_pdf` ilma `confirm`-ita ei loo arvet;
  - juhise test leiab kõik neli nime.
- [ ] **Step 2:** Testid peavad kukkuma.
- [ ] **Step 3:** Teosta.
- [ ] **Step 4:** `npx vitest run src/server/mcp` peab andma PASS.
- [ ] **Step 5: Commit** `feat(müügiarved): AI tööriistad`.

---

### Task 11: Juhend, andmed ja väljalase

**Files:**
- Kasutusjuhendi tekst on adminis (`grep -rn "Laoarvestus" src/services/guide*`, et leida peatüki võti). Lisa müügiarvete lõik admini kaudu või peatüki koodi vaikeväärtusesse, sama moodi nagu varasematel peatükkidel (vaata `kasutusjuhend` memo).
- `changelog/unreleased.jsonl`

- [ ] **Step 1: Release notes:**
  - `npm run note -- --type feature --area "Laoarvestus" "Uus sakk Müügiarved: arve sisestamine käsitsi või PDF-ist, müüdud kaup kantakse laost maha ning arvel on näha omahind ja kate"`
  - `npm run note -- --type feature --area "AI ühendus" "Müügiarvete vaatamine ja sisestamine, ka PDF-ist"`
- [ ] **Step 2:** Kogu testikomplekt: `find src -name "._*" -delete && npx vitest run`. Kõik peab andma PASS. Kukkuvad testid paranda enne väljalaset.
- [ ] **Step 3: Väljalase**, siis commiti tühjendatud changelog (`chore: väljalasketeadete fail pärast väljalaset`).
- [ ] **Step 4: Andmed Loisu ettevõttes:** lisa osapoolele „Põllumeeste ühistu KEVILI“ (registrikood 11107675) roll `CUSTOMER`. Ühekordne skript `.superpowers/tmp/*.mts` `runAsTenant('tenant-loisu-agro', …)`. Kontrolli enne, et registrikood on osapoolel olemas, ja puudumisel lisa see. Skript kustutatakse pärast kasutamist.
- [ ] **Step 5: Ekraanipildid** (light ja dark): sakk, tühi vorm ja salvestatud arve omahinna ning kattega. Proovi Kevili PDF-iga tehingus, mis keeratakse tagasi: ettepanek → salvestamine → laoseis ja kate. Ära salvesta päris arvet ilma kasutaja loata.
- [ ] **Step 6:** Uuenda mälu: uus memo „Müügiarved“ ja rida `MEMORY.md`-sse (live kuupäev, põhiotsused, pooleli: tasumise jälgimine, põllu tulu, teised vormid).

---

## Avatud küsimused täitjale

- Kevili PDF on vaja serverisse Task 5 jaoks. Kui seda pole, küsi kasutajalt.
- Kui `Attachment`-il on andmebaasis CHECK-piirang „täpselt üks omanik“, lisa uus veerg sinna (Task 1).
- Teiste ostjate (Hordeum) lugejad tulevad pärast näidis-PDF-i saamist eraldi ülesandena: uus fail `src/services/salesInvoicePdf/<ostja>.ts` ja registreerimine `index.ts`-is.
