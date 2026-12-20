// src/server/salesInvoiceApi.ts — müügiarved (HTTP): loend, ühe arve vaatamine, salvestamine, kustutamine, PDF-ist ettepaneku lugemine.
// Müügiarved on finantsvaade: kõik teed ainult finantsjuhile ja adminile. Reeglid: salesInvoiceRules.ts, salesInvoices.ts.
import type { IncomingMessage, ServerResponse } from 'http';
import { tenantTransaction } from './db.ts';
import { json, parseBody } from './http.ts';
import { sessionUserOf } from './authGate.ts';
import { SalesInvoiceError, deleteSalesInvoice, listSalesInvoices, saveSalesInvoice, salesInvoiceDto } from './salesInvoices.ts';
import { proposalFromPdfText } from './salesInvoicePdf.ts';
import { extractPdfTextFromBuffer } from './pdfText.ts';
import { parseSalesInvoiceInput } from '../services/salesInvoiceRules.ts';
import { MAX_PDF_BYTES } from '../services/attachmentTypes.ts';
import type { SalesInvoiceFilter } from '../types/salesInvoice.ts';

const FINANCE_FORBIDDEN = 'Müügiarved on nähtavad ainult finantsjuhile ja adminile';
const TX = { timeout: 60000 };
const canSeeFinance = (req: IncomingMessage) => {
  const u = sessionUserOf(req) as { isAdmin?: boolean; isFinanceManager?: boolean } | null;
  return u?.isAdmin === true || u?.isFinanceManager === true;
};

class BodyTooLarge extends Error {}

/** Toores päringu keha baitidena; üle piiri → BodyTooLarge (ülejäänud osad loetakse ja visatakse ära, pistik jääb kehtima). */
function readRawBody(req: IncomingMessage, maxBytes: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let bytes = 0;
    let tooLarge = false;
    req.on('data', (chunk: Buffer | string) => {
      if (tooLarge) return;
      const b = typeof chunk === 'string' ? Buffer.from(chunk) : chunk;
      bytes += b.length;
      if (bytes > maxBytes) {
        tooLarge = true;
        chunks.length = 0;
        reject(new BodyTooLarge());
        return;
      }
      chunks.push(b);
    });
    req.on('end', () => { if (!tooLarge) resolve(Buffer.concat(chunks)); });
    req.on('error', (err) => { if (!tooLarge) reject(err); });
  });
}

const PDF_MAGIC = Buffer.from('%PDF');

export async function handleSalesInvoices(req: IncomingMessage, res: ServerResponse, pathname: string, method: string, url: URL): Promise<boolean> {
  if (pathname !== '/api/sales-invoices' && !pathname.startsWith('/api/sales-invoices/')) return false;
  if (!canSeeFinance(req)) {
    json(res, { error: FINANCE_FORBIDDEN }, 403);
    return true;
  }
  const fail = (err: unknown) => {
    if (err instanceof SalesInvoiceError) json(res, { error: err.message }, err.status);
    else throw err;
  };
  const idOf = () => decodeURIComponent(pathname.slice('/api/sales-invoices/'.length));

  if (pathname === '/api/sales-invoices' && method === 'GET') {
    const q = url.searchParams;
    const f: SalesInvoiceFilter = {};
    for (const k of ['buyerId', 'articleId', 'from', 'to', 'q'] as const) {
      const v = q.get(k);
      if (v) f[k] = v;
    }
    json(res, await tenantTransaction((tx) => listSalesInvoices(tx, f), TX));
    return true;
  }

  if (pathname === '/api/sales-invoices/parse-pdf' && method === 'POST') {
    let body: Buffer;
    try {
      body = await readRawBody(req, MAX_PDF_BYTES);
    } catch (err) {
      if (err instanceof BodyTooLarge) {
        json(res, { error: 'Fail on liiga suur' }, 413);
        return true;
      }
      throw err;
    }
    if (body.length < PDF_MAGIC.length || !body.subarray(0, PDF_MAGIC.length).equals(PDF_MAGIC)) {
      json(res, { error: 'Fail pole PDF' }, 400);
      return true;
    }
    const text = await extractPdfTextFromBuffer(new Uint8Array(body));
    json(res, await tenantTransaction((tx) => proposalFromPdfText(tx, text), TX));
    return true;
  }

  if (pathname === '/api/sales-invoices' && method === 'POST') {
    const parsed = parseSalesInvoiceInput(await parseBody(req));
    if (!parsed.ok) {
      json(res, { error: parsed.error }, 400);
      return true;
    }
    try {
      json(res, await tenantTransaction(async (tx) => salesInvoiceDto(tx, await saveSalesInvoice(tx, null, parsed.input)), TX));
    } catch (err) { fail(err); }
    return true;
  }

  const one = pathname.startsWith('/api/sales-invoices/') && !pathname.slice('/api/sales-invoices/'.length).includes('/');
  if (one && method === 'GET') {
    try {
      json(res, await tenantTransaction((tx) => salesInvoiceDto(tx, idOf()), TX));
    } catch (err) { fail(err); }
    return true;
  }
  if (one && method === 'PUT') {
    const parsed = parseSalesInvoiceInput(await parseBody(req));
    if (!parsed.ok) {
      json(res, { error: parsed.error }, 400);
      return true;
    }
    try {
      const id = idOf();
      json(res, await tenantTransaction(async (tx) => salesInvoiceDto(tx, await saveSalesInvoice(tx, id, parsed.input)), TX));
    } catch (err) { fail(err); }
    return true;
  }
  if (one && method === 'DELETE') {
    try {
      await tenantTransaction((tx) => deleteSalesInvoice(tx, idOf()), TX);
      json(res, { success: true });
    } catch (err) { fail(err); }
    return true;
  }
  return false;
}
