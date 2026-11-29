import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as unpdf from 'unpdf';
import { extractPdfText, setPdfTimeoutForTests } from './pdfText';
import { buildPdf } from './testPdf';

// unpdf-i funktsioonid on vi.fn-id, mis vaikimisi kutsuvad päris implementatsiooni; üksikutes testides asendatakse.
vi.mock('unpdf', async (importOriginal) => {
  const actual = await importOriginal<typeof import('unpdf')>();
  return { ...actual, extractText: vi.fn(actual.extractText), getDocumentProxy: vi.fn(actual.getDocumentProxy) };
});

let dir = '';
const file = async (name: string, data: Buffer | string) => {
  dir ||= await mkdtemp(join(tmpdir(), 'teris-pdf-'));
  const p = join(dir, name);
  await writeFile(p, data);
  return p;
};
afterEach(() => setPdfTimeoutForTests(null));
afterAll(async () => { if (dir) await rm(dir, { recursive: true, force: true }); });

describe('extractPdfText', () => {
  it('loeb tekstiga PDF-ist teksti', async () => {
    const text = await extractPdfText(await file('a.pdf', buildPdf('Mulla pH 6.2 Kevili analyys')));
    expect(text).toContain('Kevili analyys');
  });
  it('tekstita (skannitud) PDF → null', async () => {
    expect(await extractPdfText(await file('scan.pdf', buildPdf(null)))).toBeNull();
  });
  it('rikutud fail → null, mitte viga', async () => {
    expect(await extractPdfText(await file('bad.pdf', 'see pole pdf'))).toBeNull();
    expect(await extractPdfText(join(tmpdir(), 'olematu-fail.pdf'))).toBeNull();
  });
  it('üheaegsed päringud töötavad järjest, mitte paralleelselt', async () => {
    const p = await file('b.pdf', buildPdf('Kaks tekstiga PDF-i korraga'));
    let active = 0;
    let maxActive = 0;
    const spy = vi.mocked(unpdf.extractText).mockImplementation(async () => {
      active++;
      maxActive = Math.max(maxActive, active);
      await new Promise((r) => setTimeout(r, 30));
      active--;
      return { totalPages: 1, text: 'Kaks' } as never;
    });
    try {
      const [x, y] = await Promise.all([extractPdfText(p), extractPdfText(p)]);
      expect(x).toContain('Kaks');
      expect(y).toContain('Kaks');
      expect(spy).toHaveBeenCalledTimes(2);
      expect(maxActive).toBe(1);
    } finally {
      spy.mockReset();
      spy.mockImplementation((await vi.importActual<typeof import('unpdf')>('unpdf')).extractText as never);
    }
  });
  it('rippuv parsimine katkeb ajapiiriga (null) ja järjekord liigub edasi', async () => {
    const p = await file('c.pdf', buildPdf('Pärast ajapiiri'));
    setPdfTimeoutForTests(100);
    vi.mocked(unpdf.getDocumentProxy).mockImplementationOnce(() => new Promise(() => undefined));
    expect(await extractPdfText(p)).toBeNull();
    setPdfTimeoutForTests(null);
    expect(await extractPdfText(p)).toContain('ajapiiri');
  });
});
