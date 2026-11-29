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

async function extract(filePath: string): Promise<string | null> {
  try {
    const { extractText, getDocumentProxy } = await import('unpdf');
    const data = new Uint8Array(await readFile(filePath));
    const pdf = await getDocumentProxy(data);
    let timer: NodeJS.Timeout | undefined;
    try {
      const timeout = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('PDF teksti ajapiir')), TIMEOUT_MS); });
      const result = await Promise.race([extractText(pdf, { mergePages: true }), timeout]);
      const text = normalizePdfText(Array.isArray(result.text) ? result.text.join('\n') : result.text);
      return text.length > 0 ? text : null;
    } finally {
      if (timer) clearTimeout(timer);
      await pdf.loadingTask.destroy().catch(() => undefined); // unpdf-i dokumendil pole destroy(); mälu vabastab laadimisülesanne
    }
  } catch (err) {
    console.error('[pdfText]', err instanceof Error ? err.message : err);
    return null;
  }
}

export function extractPdfText(filePath: string): Promise<string | null> {
  const run = chain.then(() => extract(filePath));
  chain = run.catch(() => undefined);
  return run;
}
