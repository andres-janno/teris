// Manuste tabel: omaniku kontroll, kaskaadkustutus ja ettevõtteülese viite keeld (live-andmebaas, ajutised ettevõtted).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { authDb, prisma, runAsTenant } from './db';

const A = `test-att-model-a-${process.pid}`;
const B = `test-att-model-b-${process.pid}`;
const inA = <R>(fn: () => Promise<R>) => runAsTenant(A, async () => await fn());
const inB = <R>(fn: () => Promise<R>) => runAsTenant(B, async () => await fn());
let vehicleA = '';
let sampleA = 0;
let n = 0;
const base = () => ({ kind: 'IMAGE', fileName: 'a.jpg', mimeType: 'image/jpeg', sizeBytes: 10, storageKey: `${A}/2026/${process.pid}-${++n}.jpg` });

beforeAll(async () => {
  await authDb().tenant.createMany({ data: [{ id: A, name: 'Test manused A' }, { id: B, name: 'Test manused B' }] });
  await inA(async () => {
    vehicleA = (await prisma.vehicle.create({ data: { name: 'Traktor', type: 'TRACTOR', model: 'X' } })).id;
    sampleA = (await prisma.soilSample.create({ data: { sampleNumber: 'S1', fieldCode: 'F1', year: 2026 } })).id;
  });
});
afterAll(async () => {
  for (const t of [A, B]) {
    await runAsTenant(t, async () => {
      await prisma.attachment.deleteMany({});
      await prisma.vehicle.deleteMany({});
      await prisma.soilSample.deleteMany({});
    }).catch((e) => console.error('Testi puhastus ebaõnnestus', e));
  }
  await authDb().tenant.deleteMany({ where: { id: { in: [A, B] } } });
});

describe('attachments tabel', () => {
  it('täpselt üks omanik: null ja kaks omanikku lükatakse tagasi', async () => {
    await expect(inA(() => prisma.attachment.create({ data: base() }))).rejects.toThrow();
    await expect(inA(() => prisma.attachment.create({ data: { ...base(), vehicleId: vehicleA, soilSampleId: sampleA } }))).rejects.toThrow();
    const ok = await inA(() => prisma.attachment.create({ data: { ...base(), vehicleId: vehicleA } }));
    expect(ok.tenantId).toBe(A);
  });
  it('omaniku kustutamine kustutab manuse kirje', async () => {
    const row = await inA(() => prisma.attachment.create({ data: { ...base(), soilSampleId: sampleA } }));
    await inA(() => prisma.soilSample.delete({ where: { id: sampleA } }));
    expect(await inA(() => prisma.attachment.findUnique({ where: { id: row.id } }))).toBeNull();
  });
  it('teise ettevõtte kirjele viitamine ebaõnnestub (tenant_fk triger)', async () => {
    await expect(inB(() => prisma.attachment.create({ data: { ...base(), storageKey: `${B}/2026/x${++n}.jpg`, vehicleId: vehicleA } }))).rejects.toThrow(/Viide teise ettevõtte kirjele/);
  });
  it('teise ettevõtte manust ei näe (RLS)', async () => {
    const row = await inA(() => prisma.attachment.findFirstOrThrow({ where: { vehicleId: vehicleA } }));
    expect(await inB(() => prisma.attachment.findUnique({ where: { id: row.id } }))).toBeNull();
    expect(await inB(() => prisma.attachment.count())).toBe(0);
  });
});
