import { describe, it, expect } from 'vitest';
import { firstMailDay, firstMailText } from './morningSettingsLogic';

// 2026-12-16 on kolmapäev; Tallinn on talvel UTC+2 (06:00 kohalik = 04:00Z)
const T = (iso: string) => new Date(iso);

describe('firstMailDay (ainult tööpäevadel)', () => {
  it('tööpäeval enne kellaaega: täna', () => {
    expect(firstMailDay(T('2026-12-16T03:59:00Z'), '06:00', true)).toBe('today');
  });
  it('täpselt kellaajal ja pärast seda: homme (server loeb tänase juba möödunuks)', () => {
    expect(firstMailDay(T('2026-12-16T04:00:00Z'), '06:00', true)).toBe('tomorrow');
    expect(firstMailDay(T('2026-12-16T09:00:00Z'), '06:00', true)).toBe('tomorrow');
  });
  it('reedel enne kellaaega: täna', () => {
    expect(firstMailDay(T('2026-12-18T03:00:00Z'), '06:00', true)).toBe('today');
  });
  it('reedel pärast kellaaega: esmaspäeval (homme on laupäev)', () => {
    expect(firstMailDay(T('2026-12-18T05:00:00Z'), '06:00', true)).toBe('monday');
  });
  it('laupäeval: esmaspäeval, nii enne kui pärast kellaaega', () => {
    expect(firstMailDay(T('2026-12-19T03:00:00Z'), '06:00', true)).toBe('monday');
    expect(firstMailDay(T('2026-12-19T09:00:00Z'), '06:00', true)).toBe('monday');
  });
  it('pühapäeval: homme (homme on esmaspäev), nii enne kui pärast kellaaega', () => {
    expect(firstMailDay(T('2026-12-20T03:00:00Z'), '06:00', true)).toBe('tomorrow');
    expect(firstMailDay(T('2026-12-20T09:00:00Z'), '06:00', true)).toBe('tomorrow');
  });
  it('esmaspäeval enne kellaaega: täna, pärast: homme', () => {
    expect(firstMailDay(T('2026-12-21T03:00:00Z'), '06:00', true)).toBe('today');
    expect(firstMailDay(T('2026-12-21T05:00:00Z'), '06:00', true)).toBe('tomorrow');
  });
  it('arvestab Tallinna aega: pühapäeva 22:30 UTC on juba esmaspäeva 00:30', () => {
    expect(firstMailDay(T('2026-12-20T22:30:00Z'), '06:00', true)).toBe('today');
  });
  it('kellaaeg 09:00 nihutab piiri', () => {
    expect(firstMailDay(T('2026-12-16T05:00:00Z'), '09:00', true)).toBe('today');
    expect(firstMailDay(T('2026-12-16T07:00:00Z'), '09:00', true)).toBe('tomorrow');
  });
});

describe('firstMailDay (iga päev)', () => {
  it('laupäeval enne kellaaega: täna, pärast: homme', () => {
    expect(firstMailDay(T('2026-12-19T03:00:00Z'), '06:00', false)).toBe('today');
    expect(firstMailDay(T('2026-12-19T09:00:00Z'), '06:00', false)).toBe('tomorrow');
  });
  it('reedel pärast kellaaega: homme', () => {
    expect(firstMailDay(T('2026-12-18T05:00:00Z'), '06:00', false)).toBe('tomorrow');
  });
});

describe('firstMailText', () => {
  it('lause vastab päevale', () => {
    expect(firstMailText('today', '06:00')).toBe('Esimene kiri tuleb täna kell 06:00, kui täna kirja veel saadetud pole; muidu järgmisel saatmispäeval.');
    expect(firstMailText('tomorrow', '06:30')).toBe('Esimene kiri tuleb homme kell 06:30.');
    expect(firstMailText('monday', '07:00')).toBe('Esimene kiri tuleb esmaspäeval kell 07:00.');
  });
});
