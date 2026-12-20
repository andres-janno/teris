import { describe, expect, it } from 'vitest';
import {
  attachmentUrl, cleanDescription, extensionOfMime, isGeoPoint, kindOfMime, parseOwnerId, parseOwnerType, parseTakenAt,
  safeFileName, sniffMime
} from './attachmentTypes';

const bytes = (...b: number[]) => Uint8Array.from(b);
const ascii = (s: string) => Uint8Array.from([...s].map((c) => c.charCodeAt(0)));

describe('sniffMime', () => {
  it('tunneb JPEG, PNG, WebP ja PDF signatuuri', () => {
    expect(sniffMime(bytes(0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0))).toBe('image/jpeg');
    expect(sniffMime(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0))).toBe('image/png');
    expect(sniffMime(Uint8Array.from([...ascii('RIFF'), 1, 2, 3, 4, ...ascii('WEBP')]))).toBe('image/webp');
    expect(sniffMime(ascii('%PDF-1.7\n%'))).toBe('application/pdf');
  });
  it('lükkab tagasi muu sisu, ka siis kui nimi/laiend valetab', () => {
    expect(sniffMime(ascii('hello world!'))).toBeNull();
    expect(sniffMime(Uint8Array.from([...ascii('RIFF'), 1, 2, 3, 4, ...ascii('WAVE')]))).toBeNull(); // RIFF, aga mitte WebP
    expect(sniffMime(bytes())).toBeNull();
    expect(sniffMime(bytes(0xff, 0xd8))).toBeNull(); // liiga lühike
  });
});

describe('MIME abid', () => {
  it('kindOfMime ja extensionOfMime', () => {
    expect(kindOfMime('image/png')).toBe('IMAGE');
    expect(kindOfMime('application/pdf')).toBe('PDF');
    expect(extensionOfMime('image/jpeg')).toBe('jpg');
    expect(extensionOfMime('image/webp')).toBe('webp');
    expect(extensionOfMime('application/pdf')).toBe('pdf');
  });
});

describe('omanik', () => {
  it('parseOwnerType', () => {
    expect(parseOwnerType('soilSample')).toBe('soilSample');
    expect(parseOwnerType('field')).toBeNull();
    expect(parseOwnerType(5)).toBeNull();
  });
  it('mullaproovi id on positiivne täisarv, teistel turvaline sõne', () => {
    expect(parseOwnerId('soilSample', '12')).toBe(12);
    expect(parseOwnerId('soilSample', 7)).toBe(7);
    expect(parseOwnerId('salesInvoice', 'clx1abc23def')).toBe('clx1abc23def');
    expect(parseOwnerId('soilSample', '0')).toBeNull();
    expect(parseOwnerId('soilSample', '1.5')).toBeNull();
    expect(parseOwnerId('soilSample', 'abc')).toBeNull();
    expect(parseOwnerId('vehicle', 'veh-1730000000000')).toBe('veh-1730000000000');
    expect(parseOwnerId('workEntry', 'cm1abcDEF_9')).toBe('cm1abcDEF_9');
    expect(parseOwnerId('implement', '../x')).toBeNull();
    expect(parseOwnerId('vehicle', '')).toBeNull();
    expect(parseOwnerId('vehicle', 'a'.repeat(65))).toBeNull();
  });
});

describe('isGeoPoint', () => {
  it('kontrollib kuju ja piire', () => {
    expect(isGeoPoint({ type: 'Point', coordinates: [25.9, 58.1] })).toBe(true);
    expect(isGeoPoint({ type: 'Point', coordinates: [200, 58.1] })).toBe(false);
    expect(isGeoPoint({ type: 'Point', coordinates: [25.9] })).toBe(false);
    expect(isGeoPoint({ type: 'LineString', coordinates: [[1, 2], [3, 4]] })).toBe(false);
    expect(isGeoPoint(null)).toBe(false);
    expect(isGeoPoint({ type: 'Point', coordinates: [NaN, 1] })).toBe(false);
  });
});

describe('sisendi puhastus', () => {
  it('parseTakenAt', () => {
    expect(parseTakenAt('2026-06-12T11:05:33.000Z')).toBe('2026-06-12T11:05:33.000Z');
    expect(parseTakenAt('2026-06-12T11:05:33+03:00')).toBe('2026-06-12T08:05:33.000Z');
    expect(parseTakenAt('12.06.2026')).toBeNull();
    expect(parseTakenAt('1970-01-01T00:00:00Z')).toBeNull(); // enne 1990 = usaldamatu kell
    expect(parseTakenAt(null)).toBeNull();
  });
  it('cleanDescription', () => {
    expect(cleanDescription('  Lehetäid  ')).toBe('Lehetäid');
    expect(cleanDescription('   ')).toBeNull();
    expect(cleanDescription(5)).toBeNull();
    expect(cleanDescription('x'.repeat(600))).toHaveLength(500);
  });
  it('safeFileName eemaldab tee ja juhtmärgid', () => {
    expect(safeFileName('C:\\Users\\a\\pilt 1.jpg')).toBe('pilt 1.jpg');
    expect(safeFileName('../../etc/passwd')).toBe('passwd');
    expect(safeFileName('a\u0000b\nc.pdf')).toBe('abc.pdf');
    expect(safeFileName('   ')).toBe('fail');
    expect(safeFileName('x'.repeat(300) + '.jpg')).toHaveLength(200);
  });
  it('attachmentUrl', () => {
    expect(attachmentUrl('abc', 'file')).toBe('/api/attachments/abc/file');
    expect(attachmentUrl('abc', 'thumb')).toBe('/api/attachments/abc/thumb');
    expect(attachmentUrl('abc', 'file', true)).toBe('/api/attachments/abc/file?download=1');
  });
});
