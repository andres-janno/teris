import { describe, expect, it } from 'vitest';
import { soilSampleMcpRow } from './soilSampleRow';

const row = {
  id: 1, tenantId: 't', sampleNumber: 'KEV1-371/01', fieldCode: '61044404832', year: 2025, lab: 'YARA',
  orderNo: 'KEV1-371/01', sampleName: 'Proov 1', cropName: 'TALINISU', sampledAt: new Date('2025-10-30T00:00:00Z'),
  geometry: { type: 'LineString', coordinates: [[25.9, 58.1], [25.91, 58.11]] },
  ph: 6.1, phosphorus: 114, potassium: 144, calcium: 1206, magnesium: 97, copper: 1.8, manganese: 68, boron: 1.05,
  organicCarbon: 1.4, limeRequirement: null, sulphur: 5, iron: 533, molybdenum: 0.05, sodium: 14, zinc: 1.3,
  cec: 8.4, organicMatter: 2.3, sand: 48.51, silt: 42.93, clay: 8.56, textureClass: 'SASILO', labRatings: null,
  createdAt: new Date(), updatedAt: new Date(), createdBy: null, updatedBy: null
} as const;

describe('MCP mullaproovi rida', () => {
  it('väljad, asukoha liik ja Terise tasemed', () => {
    const r = soilSampleMcpRow(row as any);
    expect(r).toMatchObject({
      sampleNumber: 'KEV1-371/01', lab: 'YARA', sampleName: 'Proov 1', crop: 'TALINISU', location: 'line',
      s: 5, zn: 1.3, cec: 8.4, organicMatterPct: 2.3, sandPct: 48.51, textureClass: 'SASILO', p: 114
    });
    expect(r.sampledAt).toBe('30.10.2025');
    expect(r.levels).toMatchObject({ sulphur: 'low', boron: 'borderline', iron: 'good', cec: 'borderline' });
    expect(r.levels).not.toHaveProperty('limeRequirement'); // väärtus puudub
    expect(r).not.toHaveProperty('labRatings'); // tühi → välja
  });
  it('manuste arv ainult siis, kui see on antud', () => {
    expect(soilSampleMcpRow({ ...row, _count: { attachments: 2 } } as any).attachmentCount).toBe(2);
    expect(soilSampleMcpRow(row as any)).not.toHaveProperty('attachmentCount');
  });
  it('asukohata → none', () => {
    expect(soilSampleMcpRow({ ...row, geometry: null } as any).location).toBe('none');
  });
});
