// src/services/grainLoadWorkbook.ts — Kevili „Sissetulekud“ .xlsx → koormad. Loetakse ainult lehte „Lõpetatud koormad“
// („Märjad koormad“ kordab samu ridu, „Aktiivsed koormad“ on pooleli).
import { readFieldBookWorkbook } from './fieldBookWorkbook';
import { GRAIN_LOAD_SHEET, parseGrainLoadRows } from './grainLoadParser';
import type { GrainLoadRow } from '../types/grainLoad';

export function parseGrainLoadFile(buffer: ArrayBuffer): GrainLoadRow[] {
  const sheet = readFieldBookWorkbook(buffer).find((s) => s.sheetName.trim() === GRAIN_LOAD_SHEET);
  if (!sheet) throw new Error(`Failis pole lehte „${GRAIN_LOAD_SHEET}“ — vali Kevili sissetulekute fail`);
  const loads = parseGrainLoadRows(sheet.rows);
  if (!loads.length) throw new Error(`Lehel „${GRAIN_LOAD_SHEET}“ pole ühtegi koormat`);
  return loads;
}
