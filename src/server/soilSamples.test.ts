import { describe, expect, it } from 'vitest';
import { Prisma } from '@prisma/client';
import { buildSoilSampleUpsert, parseSoilSamplePatch, soilSampleDto } from './soilSamples';

const yara = {
  sampleNumber: 'KEV1-371/01', fieldCode: '61044404832', year: 2025, lab: 'YARA', orderNo: 'KEV1-371/01',
  sampleName: 'Proov 1', cropName: 'TALINISU', geometry: null, sampledAt: null, ph: 6.1, sulphur: 5, textureClass: 'SASILO'
};

describe('mullaproovi import', () => {
  it('Yara: asukohata ja kuupäevata uuendus ei kirjuta geometry-t ega sampledAt-i üle', () => {
    const { update, create } = buildSoilSampleUpsert(yara);
    expect('geometry' in update).toBe(false);
    expect('sampledAt' in update).toBe(false);
    expect(update.sulphur).toBe(5);
    expect(update.lab).toBe('YARA');
    expect(create.geometry).toBe(Prisma.DbNull);
    expect(create.sampledAt).toBeNull();
    expect(create.sampleNumber).toBe('KEV1-371/01');
    expect('labRatings' in update).toBe(false);
  });
  it('PMK: update ei sisalda asukohta, create sisaldab punkti; tundmatu labor → PMK', () => {
    const { update, create } = buildSoilSampleUpsert({ ...yara, lab: 'XX', geometry: { type: 'Point', coordinates: [25.9, 58.1] } });
    expect('geometry' in update).toBe(false);
    expect(create.geometry).toEqual({ type: 'Point', coordinates: [25.9, 58.1] });
    expect(update.lab).toBe('PMK');
  });
  it('puuduv proovinumber või põllu number → viga', () => {
    expect(() => buildSoilSampleUpsert({ ...yara, sampleNumber: '' })).toThrow('proovinumber');
    expect(() => buildSoilSampleUpsert({ ...yara, fieldCode: undefined })).toThrow('põllu number');
  });
});

describe('mullaproovi muutmine', () => {
  it('vigane keha lükatakse tagasi', () => {
    for (const b of [null, [], 'x', 5]) expect(parseSoilSamplePatch(b as any)).toEqual({ error: 'Vigane päring' });
  });
  it('vigane import rida viskab vea', () => {
    for (const r of [null, [], 'x']) expect(() => buildSoilSampleUpsert(r as any)).toThrow('Vigane mullaproovi rida');
  });
  it('geometry null eemaldab, vigane lükatakse tagasi', () => {
    expect(parseSoilSamplePatch({ geometry: null })).toEqual({ data: { geometry: Prisma.DbNull } });
    expect(parseSoilSamplePatch({ geometry: { type: 'Polygon' } })).toEqual({ error: 'Vigane asukoht' });
  });
  it('sampledAt ISO kuupäev või null; muu → viga; tühi keha → viga', () => {
    expect(parseSoilSamplePatch({ sampledAt: '2025-10-30' })).toEqual({ data: { sampledAt: new Date('2025-10-30T00:00:00Z') } });
    expect(parseSoilSamplePatch({ sampledAt: null })).toEqual({ data: { sampledAt: null } });
    expect(parseSoilSamplePatch({ sampledAt: '30.10.2025' })).toEqual({ error: 'Vigane kuupäev' });
    expect(parseSoilSamplePatch({})).toEqual({ error: 'Muudetavaid välju pole' });
  });
});

describe('soilSampleDto', () => {
  it('kuupäev YYYY-MM-DD, tenantId välja', () => {
    const dto = soilSampleDto({ id: 1, tenantId: 't', sampledAt: new Date('2025-10-30T00:00:00Z'), geometry: null } as any);
    expect(dto.sampledAt).toBe('2025-10-30');
    expect('tenantId' in dto).toBe(false);
  });
});

describe('soilSampleDto manuste arv', () => {
  it('lisab attachmentCount ja eemaldab _count; puudumisel 0', () => {
    const base = { id: 1, tenantId: 't', sampledAt: null } as never;
    expect(soilSampleDto({ ...(base as object), _count: { attachments: 3 } } as never).attachmentCount).toBe(3);
    const dto = soilSampleDto({ ...(base as object), _count: { attachments: 3 } } as never);
    expect(dto).not.toHaveProperty('_count');
    expect(soilSampleDto(base).attachmentCount).toBe(0);
  });
});
