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
