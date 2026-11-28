// src/services/soilSampleCsvParser.ts — Yara Megalab (Kevili PÜ) mullaanalüüsi CSV → SoilSample[].
// Asukohta ja labori hinnanguid CSV-s pole; proovivõtu kuupäev on ainult PDF-is.
import type { SoilSample } from '../types/soilSample';
import type { SoilNumericField } from './soilSampleFields';

/** Lihtne RFC 4180 lugeja: jutumärgid, "" paoks, koma ja reavahetus jutumärkides, BOM, tühjad read välja. */
export function parseCsvRows(text: string): string[][] {
  const src = text.replace(/^﻿/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.some((c) => c !== '')) rows.push(row);
      row = [];
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((c) => c !== '')) rows.push(row);
  return rows;
}

const REQUIRED = ['ORDER_NO', 'DATE_REC', 'FIELDREF', 'PLOT_NO'] as const;

const NUMERIC_COLUMNS: Record<string, SoilNumericField> = {
  'pH-KCl': 'ph',
  'Phosphorus (ppm)': 'phosphorus',
  'Potassium (ppm)': 'potassium',
  'Calcium (ppm)': 'calcium',
  'Magnesium (ppm)': 'magnesium',
  'Copper (ppm)': 'copper',
  'Manganese (ppm)': 'manganese',
  'Boron (ppm)': 'boron',
  'Iron (ppm)': 'iron',
  'Molybdenum (ppm)': 'molybdenum',
  'Sodium (ppm)': 'sodium',
  'Sulphur (ppm)': 'sulphur',
  'Zinc (ppm)': 'zinc',
  'C.E.C. (meq/100g)': 'cec',
  'Organic Matter (LOI) (%)': 'organicMatter',
  'Organic Carbon (LOI) (%)': 'organicCarbon',
  'Sand (%)': 'sand',
  'Silt (%)': 'silt',
  'Clay (%)': 'clay'
};

export function isYaraCsvHeader(header: string[]): boolean {
  const set = new Set(header.map((h) => h.trim()));
  return REQUIRED.every((h) => set.has(h));
}

const num = (raw: string | undefined): number | null => {
  const t = (raw ?? '').trim().replace(',', '.');
  if (t === '') return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
};

const yearOf = (dateRec: string): number | null => {
  const m = /^\d{1,2}\/\d{1,2}\/(\d{4})$/.exec(dateRec.trim());
  return m ? Number(m[1]) : null;
};

export function parseYaraSoilCsv(text: string): SoilSample[] {
  const rows = parseCsvRows(text);
  const header = (rows[0] ?? []).map((h) => h.trim());
  if (!isYaraCsvHeader(header)) {
    throw new Error('See ei ole Yara/Kevili mullaanalüüsi CSV (puuduvad veerud ORDER_NO, DATE_REC, FIELDREF, PLOT_NO).');
  }
  const col = (r: string[], name: string) => r[header.indexOf(name)]?.trim() ?? '';
  const samples: SoilSample[] = [];
  for (const r of rows.slice(1)) {
    const orderNo = col(r, 'ORDER_NO');
    const fieldCode = col(r, 'FIELDREF');
    const year = yearOf(col(r, 'DATE_REC'));
    if (!orderNo || !fieldCode || year === null) {
      throw new Error(`Rida „${orderNo || '?'}“: puudub tellimuse number, põllu number või kuupäev (DATE_REC pp/kk/aaaa).`);
    }
    const s: SoilSample = {
      id: 0, sampleNumber: orderNo, orderNo, fieldCode, year, lab: 'YARA',
      sampleName: col(r, 'PLOT_NO') || null,
      cropName: col(r, 'CROPNAME_1') || null,
      textureClass: col(r, 'Texture Class') || null,
      sampledAt: null, geometry: null, limeRequirement: null
    };
    for (const [column, field] of Object.entries(NUMERIC_COLUMNS)) s[field] = header.includes(column) ? num(col(r, column)) : null;
    samples.push(s);
  }
  if (samples.length === 0) throw new Error('CSV-failist ei leitud ühtegi proovi.');
  return samples;
}
