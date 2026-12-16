import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { prisma, runAsTenant } from '../db';
import { createTestTenant, type TestTenant } from '../mcp/testTenant';
import { classifyWork, buildWorksBlock, type WorkFacts } from './worksBlock';

const w = (o: Partial<WorkFacts> = {}): WorkFacts => ({ status: 'PLANNED', planFrom: '2026-05-10', planTo: '2026-05-12', plannedHa: 10, doneHa: 0, entryCount: 0, seasonYear: 2026, ...o });

describe('classifyWork', () => {
  it('täna: plaan hõlmab tänast päeva ja kandeid pole', () => {
    expect(classifyWork(w(), '2026-05-11')).toBe('today');
    expect(classifyWork(w({ planFrom: '2026-05-11', planTo: '2026-05-11' }), '2026-05-11')).toBe('today');
  });
  it('hilinenud: plaani lõpp on möödas ja töö pole tehtud', () => {
    expect(classifyWork(w(), '2026-05-13')).toBe('late');
    expect(classifyWork(w({ planTo: null, planFrom: '2026-05-10' }), '2026-05-11')).toBe('late');
  });
  it('tehtud töö (DONE) ei kuulu kuhugi; tuleviku plaan ei kuulu kuhugi', () => {
    expect(classifyWork(w({ status: 'DONE' }), '2026-05-13')).toBeNull();
    expect(classifyWork(w({ planFrom: '2026-05-20', planTo: '2026-05-22' }), '2026-05-11')).toBeNull();
  });
  it('pooleli: on kandeid, tehtud pind < planeeritud (tolerants 0,01 ha); hilinenu eelistatud pooleli tööle', () => {
    expect(classifyWork(w({ entryCount: 1, doneHa: 4 }), '2026-05-11')).toBe('inProgress');
    expect(classifyWork(w({ entryCount: 1, doneHa: 9.995 }), '2026-05-11')).toBeNull();
    expect(classifyWork(w({ entryCount: 1, doneHa: 4 }), '2026-05-13')).toBe('late');
  });
  it('plaani lõpp möödas: täielikult tehtud (kuid staatus pole DONE) ei ole hilinenud', () => {
    expect(classifyWork(w({ entryCount: 1, doneHa: 10 }), '2026-05-13')).toBeNull();
    expect(classifyWork(w({ entryCount: 2, doneHa: 9.995 }), '2026-05-13')).toBeNull();
  });
  it('plaani lõpp möödas: osaliselt tehtud on hilinenud; tundmatu plaanipind koos kandega ei ole', () => {
    expect(classifyWork(w({ entryCount: 1, doneHa: 4 }), '2026-05-13')).toBe('late');
    expect(classifyWork(w({ entryCount: 1, doneHa: 4, plannedHa: null }), '2026-05-13')).toBeNull();
    expect(classifyWork(w({ entryCount: 0, plannedHa: null }), '2026-05-13')).toBe('late');
  });
  it('pooleli töö plaanipindala puudumisel kasutatakse hooaja pinda (plannedHa = hooaja pind)', () => {
    expect(classifyWork(w({ entryCount: 1, doneHa: 12.4, plannedHa: 12.4 }), '2026-05-11')).toBeNull();
  });
  it('plaanita töö (kuupäevi pole) ja varasema aasta hooaeg ei kuulu kuhugi', () => {
    expect(classifyWork(w({ planFrom: null, planTo: null }), '2026-05-11')).toBeNull();
    expect(classifyWork(w({ seasonYear: 2025 }), '2026-05-13')).toBeNull();
  });
});

describe('classifyWork: minYear', () => {
  it('varasem hooaeg kehtib, kui antud minimaalne aasta on sama', () => {
    expect(classifyWork(w({ seasonYear: 2026, planFrom: '2026-12-30', planTo: '2026-12-31' }), '2027-01-02', 2026)).toBe('late');
    expect(classifyWork(w({ seasonYear: 2026, planFrom: '2026-12-30', planTo: '2026-12-31' }), '2027-01-02')).toBeNull();
  });
});

describe('buildWorksBlock (live-andmebaas)', () => {
  let t: TestTenant;
  beforeAll(async () => { t = await createTestTenant('works'); });
  afterAll(async () => { await t?.cleanup(); });
  const run = (today: string) => runAsTenant(t.tenantId, () => buildWorksBlock(today), 'morning-test');

  it('testettevõtte DONE töö ei ilmu ühegi plokki', async () => {
    const b = await run('2026-06-01');
    expect(b).toEqual({ today: [], late: [], olderLate: 0, inProgress: [] });
  });
  it('plaanitud töö: täna → tänaste hulgas; hiljem → hilinenud päevade arvuga; > 30 päeva → ainult loendur', async () => {
    const work = await runAsTenant(t.tenantId, async () => await prisma.fieldWork.findFirstOrThrow({ select: { id: true } }), 'morning-test');
    await runAsTenant(t.tenantId, async () => await prisma.fieldWork.update({ where: { id: work.id }, data: { status: 'PLANNED', plannedDateFrom: new Date('2026-07-01T00:00:00Z'), plannedDateTo: new Date('2026-07-03T00:00:00Z') } }), 'morning-test');
    await runAsTenant(t.tenantId, async () => await prisma.workEntry.deleteMany({ where: { fieldWorkId: work.id } }), 'morning-test');
    const todayBlock = await run('2026-07-02');
    expect(todayBlock.today).toHaveLength(1);
    expect(todayBlock.today[0]).toMatchObject({ fieldName: 'Toosi', planFrom: '2026-07-01', planTo: '2026-07-03', daysLate: null });
    const late = await run('2026-07-06');
    expect(late.late[0]).toMatchObject({ daysLate: 3 });
    const edge30 = await run('2026-08-02'); // plaani lõpust 30 päeva: veel real
    expect(edge30.late).toHaveLength(1);
    expect(edge30.olderLate).toBe(0);
    const edge31 = await run('2026-08-03'); // 31 päeva: ainult loendur
    expect(edge31.late).toHaveLength(0);
    expect(edge31.olderLate).toBe(1);
    const old = await run('2026-09-01');
    expect(old.late).toHaveLength(0);
    expect(old.olderLate).toBe(1);
  });
  it('1. jaanuar ilma uue aasta hooaegadeta: eelmise aasta hooaja hilinenud töö jääb nähtavale', async () => {
    const work = await runAsTenant(t.tenantId, async () => await prisma.fieldWork.findFirstOrThrow({ select: { id: true } }), 'morning-test');
    await runAsTenant(t.tenantId, async () => await prisma.fieldWork.update({ where: { id: work.id }, data: { status: 'PLANNED', plannedDateFrom: new Date('2026-12-30T00:00:00Z'), plannedDateTo: new Date('2026-12-31T00:00:00Z') } }), 'morning-test');
    const b = await run('2027-01-02');
    expect(b.late).toHaveLength(1);
    expect(b.late[0]).toMatchObject({ daysLate: 2, fieldName: 'Toosi' });
  });
});
