// src/server/mcp/soilSampleRow.ts — mullaproov AI ühenduse vastuses (list_soil_samples, põllu detail).
import type { SoilSample as SoilSampleRow } from '@prisma/client';
import { SOIL_METRIC_CONFIG, getSoilMetricLevel, type SoilSampleMetricKey } from '../../services/soilMetrics.ts';
import { fmtDate, round2 } from './format.ts';

const LEVEL_WORD = { bad: 'low', warn: 'borderline', good: 'good' } as const;

export function soilSampleMcpRow(s: SoilSampleRow & { _count?: { attachments: number } }) {
  const geometryType = (s.geometry as { type?: string } | null)?.type;
  const levels: Record<string, string> = {};
  for (const key of Object.keys(SOIL_METRIC_CONFIG) as SoilSampleMetricKey[]) {
    if (key === 'age') continue;
    const level = getSoilMetricLevel(key, s[key]);
    if (level !== 'none') levels[key] = LEVEL_WORD[level];
  }
  const ratings = s.labRatings && typeof s.labRatings === 'object' && Object.keys(s.labRatings).length > 0 ? s.labRatings : undefined;
  return {
    id: s.id, sampleNumber: s.sampleNumber, lab: s.lab, orderNo: s.orderNo, sampleName: s.sampleName, crop: s.cropName,
    year: s.year, sampledAt: fmtDate(s.sampledAt),
    location: geometryType === 'LineString' ? 'line' : geometryType === 'Point' ? 'point' : 'none',
    ph: round2(s.ph), p: round2(s.phosphorus), k: round2(s.potassium), ca: round2(s.calcium), mg: round2(s.magnesium),
    s: round2(s.sulphur), cu: round2(s.copper), zn: round2(s.zinc), b: round2(s.boron), mn: round2(s.manganese),
    fe: round2(s.iron), mo: round2(s.molybdenum), na: round2(s.sodium),
    cOrg: round2(s.organicCarbon), organicMatterPct: round2(s.organicMatter), cec: round2(s.cec),
    limeRequirementTHa: round2(s.limeRequirement),
    sandPct: round2(s.sand), siltPct: round2(s.silt), clayPct: round2(s.clay), textureClass: s.textureClass,
    levels,
    ...(s._count ? { attachmentCount: s._count.attachments } : {}),
    ...(ratings ? { labRatings: ratings } : {})
  };
}
