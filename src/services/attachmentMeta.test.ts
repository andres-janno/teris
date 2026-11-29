import { describe, expect, it } from 'vitest';
import { exifDateToIso, fitWithin, formatFileSize, jpegFileName, metaFromExif, tallinnDayStartIso, tallinnWallToIso } from './attachmentMeta';

describe('Tallinna aeg', () => {
  it('suvi (UTC+3) ja talv (UTC+2)', () => {
    expect(tallinnWallToIso(2026, 6, 12, 14, 5, 33)).toBe('2026-06-12T11:05:33.000Z');
    expect(tallinnWallToIso(2026, 1, 15, 10, 0, 0)).toBe('2026-01-15T08:00:00.000Z');
  });
  it('päeva algus, ka suveaja üleminekupäeva ümber', () => {
    expect(tallinnDayStartIso('2026-06-12')).toBe('2026-06-11T21:00:00.000Z');
    expect(tallinnDayStartIso('2026-01-15')).toBe('2026-01-14T22:00:00.000Z');
    expect(tallinnDayStartIso('2026-03-28', 1)).toBe('2026-03-28T22:00:00.000Z'); // 29.03 00:00 = veel UTC+2
    expect(tallinnDayStartIso('2026-03-29', 1)).toBe('2026-03-29T21:00:00.000Z'); // 30.03 00:00 = UTC+3
  });
});

describe('fitWithin', () => {
  it('väiksemat ei suurendata, suurem vähendatakse pikema külje järgi', () => {
    expect(fitWithin(1200, 800, 2560)).toEqual({ width: 1200, height: 800 });
    expect(fitWithin(4000, 3000, 2560)).toEqual({ width: 2560, height: 1920 });
    expect(fitWithin(3000, 4000, 2560)).toEqual({ width: 1920, height: 2560 });
    expect(fitWithin(4000, 3000, 400)).toEqual({ width: 400, height: 300 });
    expect(fitWithin(10000, 1, 400)).toEqual({ width: 400, height: 1 });
  });
});
describe('failinimi ja suurus', () => {
  it('jpegFileName', () => {
    expect(jpegFileName('IMG_0001.HEIC')).toBe('IMG_0001.jpg');
    expect(jpegFileName('pilt.v2.png')).toBe('pilt.v2.jpg');
    expect(jpegFileName('ilma-laiendita')).toBe('ilma-laiendita.jpg');
    expect(jpegFileName('.png')).toBe('pilt.jpg');
  });
  it('formatFileSize', () => {
    expect(formatFileSize(512)).toBe('512 B');
    expect(formatFileSize(2048)).toBe('2 kB');
    expect(formatFileSize(1_468_006)).toBe('1,4 MB');
  });
});
describe('EXIF aeg ja koht', () => {
  it('aeg ilma ajavööndita loetakse Tallinna ajana', () => {
    expect(exifDateToIso('2026:06:12 14:05:33')).toBe('2026-06-12T11:05:33.000Z');
    expect(exifDateToIso('2026:01:15 10:00:00')).toBe('2026-01-15T08:00:00.000Z');
  });
  it('ajavööndi nihe on olemas → seda kasutatakse', () => {
    expect(exifDateToIso('2026:06:12 14:05:33', '+02:00')).toBe('2026-06-12T12:05:33.000Z');
    expect(exifDateToIso('2026:06:12 14:05:33', '-05:30')).toBe('2026-06-12T19:35:33.000Z');
  });
  it('vigane või kasutu aeg → null', () => {
    expect(exifDateToIso('0000:00:00 00:00:00')).toBeNull();
    expect(exifDateToIso('eile')).toBeNull();
    expect(exifDateToIso(undefined)).toBeNull();
    expect(exifDateToIso('2026:13:40 25:00:00')).toBeNull();
  });
  it('metaFromExif: originaalaeg võidab, vastasel juhul CreateDate; asukoht [lng, lat]', () => {
    const a = metaFromExif({ DateTimeOriginal: '2026:06:12 14:05:33', CreateDate: '2020:01:01 00:00:00' }, { latitude: 58.1, longitude: 25.9 });
    expect(a).toEqual({ takenAt: '2026-06-12T11:05:33.000Z', location: { type: 'Point', coordinates: [25.9, 58.1] } });
    expect(metaFromExif({ CreateDate: '2026:01:15 10:00:00' }, null)).toEqual({ takenAt: '2026-01-15T08:00:00.000Z', location: null });
    expect(metaFromExif(null, undefined)).toEqual({ takenAt: null, location: null });
  });
  it('asukoht 0,0 (GPS-fiksi pole) ja vigased väärtused → null', () => {
    expect(metaFromExif({}, { latitude: 0, longitude: 0 }).location).toBeNull();
    expect(metaFromExif({}, { latitude: 'a', longitude: 25.9 }).location).toBeNull();
    expect(metaFromExif({}, { latitude: 95, longitude: 25.9 }).location).toBeNull();
  });
});
