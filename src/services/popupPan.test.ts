import { describe, expect, it } from 'vitest';
import { popupShift, type Box } from './popupPan';

const map: Box = { left: 0, top: 64, right: 1440, bottom: 900 };
const season: Box = { left: 16, top: 80, right: 332, bottom: 632 };
const layers: Box = { left: 1124, top: 80, right: 1424, bottom: 776 };
const box = (left: number, top: number, width = 230, height = 150): Box => ({ left, top, right: left + width, bottom: top + height });

describe('popupShift', () => {
  it('vaba koht: ei nihuta', () => {
    expect(popupShift(box(600, 300), map, [season, layers])).toEqual({ x: 0, y: 0 });
  });
  it('vasaku ja parema paneeli alt nihkub kõrvale', () => {
    expect(popupShift(box(290, 160), map, [season, layers])).toEqual({ x: 54, y: 0 });
    expect(popupShift(box(1000, 160), map, [season, layers])).toEqual({ x: -118, y: 0 });
  });
  it('paneelist allpool pole nihet vaja', () => {
    expect(popupShift(box(100, 700), map, [season, layers])).toEqual({ x: 0, y: 0 });
  });
  it('ülaserva taga: nihkub alla ja vajadusel ka paneeli kõrvale', () => {
    expect(popupShift(box(290, 20), map, [season, layers])).toEqual({ x: 54, y: 56 });
  });
  it('telefon: paneeli kõrvale ei mahu, läheb alla; kui sinna ka ei mahu, jääb kaardi piiresse', () => {
    const phone: Box = { left: 0, top: 64, right: 390, bottom: 800 };
    expect(popupShift(box(50, 200), phone, [{ left: 8, top: 72, right: 382, bottom: 400 }])).toEqual({ x: 0, y: 212 });
    expect(popupShift(box(-40, 200), phone, [{ left: 8, top: 72, right: 382, bottom: 750 }])).toEqual({ x: 52, y: 0 });
  });
  it('peidetud (tühi) paneel ei loe', () => {
    expect(popupShift(box(290, 160), map, [{ left: 0, top: 0, right: 0, bottom: 0 }])).toEqual({ x: 0, y: 0 });
  });
});
