// src/server/soilSamples.ts — mullaproovide impordi ja muutmise andmeloogika (API kasutab).
import { Prisma, type SoilSample as SoilSampleRow } from '@prisma/client';
import { SOIL_NUMERIC_FIELDS, isSoilGeometry, isoDateOrNull, type SoilLab, type SoilNumericField } from '../services/soilSampleFields.ts';

const numOrNull = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) ? v : null;
const strOrNull = (v: unknown): string | null =>
  typeof v === 'string' && v.trim() !== '' ? v.trim() : null;
const toDbDate = (iso: string) => new Date(`${iso}T00:00:00Z`);

/** API vastus: kuupäev 'YYYY-MM-DD', ilma tenantId-ta, koos manuste arvuga. */
export function soilSampleDto(row: SoilSampleRow & { _count?: { attachments: number } }) {
  const { tenantId: _t, sampledAt, _count, ...rest } = row;
  return { ...rest, sampledAt: sampledAt ? sampledAt.toISOString().slice(0, 10) : null, attachmentCount: _count?.attachments ?? 0 };
}

/** Impordi rida → Prisma upsert'i update/create. Asukohta seab ainult create (failist või tühi); kordusimport ei kirjuta olemasolevat asukohta kunagi üle. Null kuupäev ei kirjuta üle; labRatings jääb puutumata. */
export function buildSoilSampleUpsert(s: Record<string, unknown>) {
  if (!s || typeof s !== 'object' || Array.isArray(s)) throw new Error('Vigane mullaproovi rida');
  const sampleNumber = strOrNull(s.sampleNumber);
  const fieldCode = strOrNull(s.fieldCode);
  const year = Number(s.year);
  if (!sampleNumber) throw new Error('Mullaproovil puudub proovinumber');
  if (!fieldCode) throw new Error(`Proovil ${sampleNumber} puudub põllu number`);
  if (!Number.isInteger(year)) throw new Error(`Proovil ${sampleNumber} puudub aasta`);

  const lab: SoilLab = s.lab === 'YARA' ? 'YARA' : 'PMK';
  const values = Object.fromEntries(SOIL_NUMERIC_FIELDS.map((k) => [k, numOrNull(s[k])])) as Record<SoilNumericField, number | null>;
  const common = {
    fieldCode, year, lab,
    orderNo: strOrNull(s.orderNo), sampleName: strOrNull(s.sampleName), cropName: strOrNull(s.cropName),
    textureClass: strOrNull(s.textureClass),
    ...values
  };
  const geometry = isSoilGeometry(s.geometry) ? (s.geometry as Prisma.InputJsonValue) : null;
  const sampledAt = isoDateOrNull(s.sampledAt);
  return {
    update: { ...common, ...(sampledAt ? { sampledAt: toDbDate(sampledAt) } : {}) },
    create: { sampleNumber, ...common, geometry: geometry ?? Prisma.DbNull, sampledAt: sampledAt ? toDbDate(sampledAt) : null }
  };
}

/** PATCH keha: geometry (GeoJSON | null) ja/või sampledAt ('YYYY-MM-DD' | null). */
export function parseSoilSamplePatch(body: Record<string, unknown>):
  { data: Prisma.SoilSampleUpdateInput } | { error: string } {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { error: 'Vigane päring' };
  const data: Prisma.SoilSampleUpdateInput = {};
  if ('geometry' in body) {
    if (body.geometry === null) data.geometry = Prisma.DbNull;
    else if (isSoilGeometry(body.geometry)) data.geometry = body.geometry as Prisma.InputJsonValue;
    else return { error: 'Vigane asukoht' };
  }
  if ('sampledAt' in body) {
    if (body.sampledAt === null) data.sampledAt = null;
    else {
      const iso = isoDateOrNull(body.sampledAt);
      if (!iso || iso !== body.sampledAt) return { error: 'Vigane kuupäev' };
      data.sampledAt = toDbDate(iso);
    }
  }
  if (Object.keys(data).length === 0) return { error: 'Muudetavaid välju pole' };
  return { data };
}
