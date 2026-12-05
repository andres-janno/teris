// @vitest-environment jsdom
// PRIA vormiridade puhtad abifunktsioonid: koguse ümberarvutus pindala muutumisel
import { describe, it, expect } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { TooltipProvider } from './ui';
import { PRIA_ACTIVITY } from '../services/pria';
import { emptyPriaRow, recomputeTotals, recomputeHarvestTotal, PriaLinesEditor, defaultCertificate, npkText, fillDefaultCertificates, entryRowFromLine } from './PriaLinesEditor';

describe('recomputeTotals', () => {
  it('arvutab koguse kokku normist uue pindala järgi', () => {
    const rows = [{ ...emptyPriaRow(), label: 'NPK', ratePerHa: '250', total: '605' }];
    expect(recomputeTotals(rows, 1.21)[0].total).toBe('302,5');
  });

  it('normita rida jätab koguse kokku alles', () => {
    const rows = [{ ...emptyPriaRow(), label: 'NPK', ratePerHa: '', total: '605' }];
    expect(recomputeTotals(rows, 1.21)[0].total).toBe('605');
  });

  it('loeb komaga normi', () => {
    const rows = [{ ...emptyPriaRow(), label: 'Herbitsiid', ratePerHa: '0,5', total: '' }];
    expect(recomputeTotals(rows, 10)[0].total).toBe('5');
  });
});

describe('recomputeHarvestTotal', () => {
  it('arvutab saagi kokku normist', () => {
    expect(recomputeHarvestTotal({ ratePerHa: '4', total: '9,68', priaKind: 'Terad', priaSpec: '' }, 1.21).total).toBe('4,84');
  });

  it('normita saak jätab koguse alles', () => {
    expect(recomputeHarvestTotal({ ratePerHa: '', total: '9,68', priaKind: '', priaSpec: '' }, 1.21).total).toBe('9,68');
  });
});

describe('külvirea PRIA väljad', () => {
  const render = (mode: 'plan' | 'entry') => renderToStaticMarkup(createElement(TooltipProvider, null, createElement(PriaLinesEditor, {
    activity: PRIA_ACTIVITY.SOWING, rows: [{ ...emptyPriaRow(), label: 'Nisu' }], onChange: () => {}, articles: [], areaHa: 1, showTotals: true, mode
  })));
  it('plaani redaktoris ei näita sertifikaati, märkeruute ega PRIA välju', () => {
    const html = render('plan');
    expect(html).not.toContain('Puhitud');
    expect(html).not.toContain('Register/materjal');
    expect(html).not.toContain('Kategooria');
    expect(html).not.toContain('Seemne sertifikaat');
    expect(html).toContain('Kogus kokku');
  });
  it('kandel näitab need', () => {
    const html = render('entry');
    expect(html).toContain('Puhitud');
    expect(html).toContain('Allakülv');
    expect(html).toContain('Seemne sertifikaat');
  });
});

describe('defaultCertificate ja npkText', () => {
  it('sertifikaadi algväärtus on artikli priaSpec ainult loendis olles', () => {
    expect(defaultCertificate('A', ['A', 'B'])).toBe('A');
    expect(defaultCertificate('Põhikultuur', ['A', 'B'])).toBe('');
    expect(defaultCertificate(null, ['A'])).toBe('');
  });
  it('N/P/K loetav tekst artikli sisaldusest ja normist', () => {
    const art = { unit: 'kg', nPct: 20, pPct: null, kPct: 10 } as never;
    expect(npkText(art, '200')).toEqual({ n: '40', p: '–', k: '20' });
    expect(npkText(undefined, '200')).toEqual({ n: '–', p: '–', k: '–' });
  });
});

describe('fillDefaultCertificates', () => {
  const arts = [{ id: 'a', priaSpec: 'C1' }, { id: 'b', priaSpec: 'Põhikultuur' }] as never;
  it('täidab ainult tühjad sertifikaadid loendis oleva priaSpec-iga', () => {
    const rows = [
      { ...emptyPriaRow(), articleId: 'a' },
      { ...emptyPriaRow(), articleId: 'a', seedCertificate: 'X' },
      { ...emptyPriaRow(), articleId: 'b' }
    ];
    const out = fillDefaultCertificates(rows, arts, ['C1']);
    expect(out.map((r) => r.seedCertificate)).toEqual(['C1', 'X', '']);
  });
});

describe('entryRowFromLine', () => {
  const line = (o: object) => ({ kind: 'MATERIAL', label: 'Oder', unit: 'kg', priaSpec: 'EE-123', priaSeedCertificate: null, ...o }) as never;
  it('külvil võtab vana rea priaSpec-i sertifikaadiks', () => {
    expect(entryRowFromLine(line({}), 10, PRIA_ACTIVITY.SOWING).seedCertificate).toBe('EE-123');
  });
  it('uus priaSeedCertificate võidab vana priaSpec-i', () => {
    expect(entryRowFromLine(line({ priaSeedCertificate: 'NEW-1' }), 10, PRIA_ACTIVITY.SOWING).seedCertificate).toBe('NEW-1');
  });
  it('muul tegevusel priaSpec sertifikaadiks ei lähe', () => {
    expect(entryRowFromLine(line({}), 10, PRIA_ACTIVITY.FERTILIZING).seedCertificate).toBe('');
  });
});
