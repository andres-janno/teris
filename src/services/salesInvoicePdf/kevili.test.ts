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

describe('Kevili ostuarve hinnalisaga (raps, 5 arvu real)', () => {
  const raps = readFileSync(new URL('./__fixtures__/kevili-OA-058763.txt', import.meta.url), 'utf8');
  it('loeb 5 rida: hind on hinnalisaga hind, mitte baashind', () => {
    const p = parseKeviliInvoice(raps)!;
    expect(p).toMatchObject({ invoiceNo: 'OA-058763', date: '2026-08-17', dueDate: '2027-04-14', totalNet: 52124.08, vat: 12509.78, totalGross: 64633.86 });
    expect(p.lines.map((l) => [l.buyerCode, l.quantity, l.unitPrice, l.amount, l.waybillNo])).toEqual([
      ['07RAPS', 28.28, 520.9, 14730.94, 'LOI2630849'],
      ['07RAPS', 21.72, 515.59, 11198.66, 'LOI2633771'],
      ['07RAPS', 5.555, 545.67, 3031.19, 'LOI2633771'],
      ['07RAPS', 28.7, 562.31, 16138.16, 'LOI2651568'],
      ['07RAPS', 12.857, 546.4, 7025.13, 'LOI2662441']
    ]);
    expect(p.lines[3].description).toContain('OSL-111387'); // tarne nr enne lehepiiri, rida pärast
    expect(Math.round(p.lines.reduce((s, l) => s + l.amount, 0) * 100) / 100).toBe(p.totalNet);
  });
});

it('murtud „Netokaal“ rida liidetakse kirjeldusse', () => {
  const raps = readFileSync(new URL('./__fixtures__/kevili-OA-058763.txt', import.meta.url), 'utf8');
  expect(parseKeviliInvoice(raps)!.lines[1].description).toContain('Netokaal 22,696');
});
