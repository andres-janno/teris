import { afterAll, describe, expect, it } from 'vitest';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { extractPdfText } from './pdfText';
import { buildPdf } from './testPdf';

let dir = '';
const file = async (name: string, data: Buffer | string) => {
  dir ||= await mkdtemp(join(tmpdir(), 'teris-pdf-'));
  const p = join(dir, name);
  await writeFile(p, data);
  return p;
};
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
  it('mitu üheaegset päringut lõpevad (järjekord)', async () => {
    const p = await file('b.pdf', buildPdf('Kaks tekstiga PDF-i korraga'));
    const [x, y] = await Promise.all([extractPdfText(p), extractPdfText(p)]);
    expect(x).toContain('Kaks');
    expect(y).toContain('Kaks');
  });
});
