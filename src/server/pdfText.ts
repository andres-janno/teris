// src/server/pdfText.ts — PDF-ist teksti väljalugemine (unpdf = pdf.js serverivaba ehitus, canvas'ita).
// Üks PDF korraga (mälu 2 GB serveril) ja 20 s ajapiir; tekstita (skannitud) või vigane PDF → null, üleslaadimine ei kuku.
import { readFile } from 'node:fs/promises';

const TIMEOUT_MS = 20_000;
const MAX_CHARS = 500_000;

let chain: Promise<unknown> = Promise.resolve();

/** Puhastab pdf.js teksti: NUL-märgid (Postgres ei salvesta), liigsed tühikud ja tühjad read. */
export function normalizePdfText(raw: string): string {
  return raw.replace(/\u0000/g, '').replace(/\r/g, '').replace(/[ \t]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n').trim().slice(0, MAX_CHARS);
}

/** Ajapiir (ms); testides muudetav `setPdfTimeoutForTests`-iga. */
let timeoutMs = TIMEOUT_MS;
export function setPdfTimeoutForTests(ms: number | null): void { timeoutMs = ms ?? TIMEOUT_MS; }

async function extract(data: Uint8Array): Promise<string | null> {
  let task: { destroy: () => Promise<void> } | undefined;
  let timer: NodeJS.Timeout | undefined;
  try {
    const { extractText, getDocumentProxy } = await import('unpdf');
    // Kogu töö (parsimine + tekst) on ajapiiri all: rippuv PDF ei jäta järjekorda igaveseks kinni.
    const work = (async () => {
      const pdf = await getDocumentProxy(data);
      task = pdf.loadingTask;
      const result = await extractText(pdf, { mergePages: true });
      return normalizePdfText(Array.isArray(result.text) ? result.text.join('\n') : result.text);
    })();
    work.catch(() => undefined); // ajapiiri järel hilinenud viga ei tohi jääda käsitlemata
    const timeout = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('PDF teksti ajapiir')), timeoutMs); });
    const text = await Promise.race([work, timeout]);
    return text.length > 0 ? text : null;
  } catch (err) {
    console.error('[pdfText]', err instanceof Error ? err.message : err);
    return null;
  } finally {
    if (timer) clearTimeout(timer);
    // unpdf-i dokumendil pole destroy(); mälu vabastab laadimisülesanne (ka ajapiiri ja vea korral)
    await task?.destroy().catch(() => undefined);
  }
}

/** PDF baitidest tekst; sama järjekord ja ajapiir mis failil. */
export function extractPdfTextFromBuffer(data: Uint8Array): Promise<string | null> {
  const run = chain.then(() => extract(data));
  chain = run.catch(() => undefined);
  return run;
}

export async function extractPdfText(filePath: string): Promise<string | null> {
  let data: Uint8Array;
  try {
    data = new Uint8Array(await readFile(filePath));
  } catch (err) {
    console.error('[pdfText]', err instanceof Error ? err.message : err);
    return null;
  }
  return extractPdfTextFromBuffer(data);
}
