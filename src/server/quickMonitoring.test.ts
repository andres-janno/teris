// Kiirpildistamise Seire kande lõpp-punkt (live-andmebaas, ajutine ettevõte; puhastatakse testi lõpus).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Readable } from 'stream';
import type { IncomingMessage, ServerResponse } from 'http';
import { prisma, authDb, runAsTenant } from './db';
import { setSessionUserForTest } from './authGate';
import { handleFieldWorks } from './fieldWorks';
import { decideLicense } from './licenseGate';

const T = `test-tenant-quickmon-${process.pid}`;
const run = <R>(fn: () => Promise<R>): Promise<R> => runAsTenant(T, async () => await fn());
const USER = {
  id: `quickmon-u-${process.pid}`, username: `quickmon-${process.pid}`, displayName: null, passwordHash: '', isActive: true,
  isAdmin: false, isFinanceManager: false, mustChangePassword: false, tenantId: T
};
const TODAY = '2026-11-29';
let seasonId = 0;

async function post(body: unknown) {
  const raw = JSON.stringify(body);
  const req = Object.assign(Readable.from([Buffer.from(raw)]), {
    method: 'POST', url: '/api/field-works/quick-monitoring', headers: { host: 'localhost', 'content-type': 'application/json' }, socket: {}
  }) as unknown as IncomingMessage;
  setSessionUserForTest(req, USER);
  const out = { status: 200, body: '' };
  const res = {
    statusCode: 200, setHeader() {}, writeHead(code: number) { out.status = code; },
    end(chunk?: string) { out.body += chunk ?? ''; out.status = (res as any).statusCode; }
  } as unknown as ServerResponse;
  const url = new URL('/api/field-works/quick-monitoring', 'http://localhost');
  await run(() => handleFieldWorks(req, res, url.pathname, 'POST', url));
  return { status: out.status, json: JSON.parse(out.body) };
}

beforeAll(async () => {
  await authDb().tenant.create({ data: { id: T, name: 'Test kiirseire' } });
  await authDb().user.create({ data: USER });
  await run(async () => {
    const field = await prisma.field.create({ data: { num: '1', name: 'Testpõld', fieldCode: 'T-1' } });
    seasonId = (await prisma.fieldSeason.create({ data: { fieldId: field.id, year: 2026, areaHa: 2, crop: 'test', geometry: {} } })).id;
  });
});
afterAll(async () => {
  await run(async () => {
    await prisma.workEntry.deleteMany({});
    await prisma.fieldWork.deleteMany({});
    await prisma.workType.deleteMany({});
    await prisma.fieldSeason.deleteMany({});
    await prisma.field.deleteMany({});
  }).catch((e) => console.error('Testi puhastus ebaõnnestus', e));
  await authDb().user.deleteMany({ where: { tenantId: T } });
  await authDb().tenant.deleteMany({ where: { id: T } });
});

describe('POST /api/field-works/quick-monitoring', () => {
  it('ilma tööliigita „Seire“ annab 400', async () => {
    const r = await post({ fieldSeasonId: seasonId, date: TODAY });
    expect(r.status).toBe(400);
    expect(r.json.error).toBe('Tööliiki „Seire“ pole registris');
  });

  it('puuduv kuupäev või hooaeg', async () => {
    await run(() => prisma.workType.create({ data: { name: 'Seire', phase: 'CARE' } }));
    expect((await post({ fieldSeasonId: seasonId })).status).toBe(400);
    expect((await post({ fieldSeasonId: 999999, date: TODAY })).status).toBe(404);
  });

  it('loob töö ja kande, töö on pooleli; sama päev annab sama kande', async () => {
    const a = await post({ fieldSeasonId: seasonId, date: TODAY });
    expect(a.status).toBe(200);
    const b = await post({ fieldSeasonId: seasonId, date: TODAY });
    expect(b.json.entryId).toBe(a.json.entryId);
    const works = await run(() => prisma.fieldWork.findMany({ where: { fieldSeasonId: seasonId }, include: { entries: true } }));
    expect(works).toHaveLength(1);
    expect(works[0].phase).toBe('CARE');
    expect(works[0].status).toBe('IN_PROGRESS');
    expect(works[0].entries).toHaveLength(1);
  });

  it('uus päev lisab kande samale lõpetamata tööle', async () => {
    const c = await post({ fieldSeasonId: seasonId, date: '2026-11-30' });
    const works = await run(() => prisma.fieldWork.findMany({ where: { fieldSeasonId: seasonId }, include: { entries: true } }));
    expect(works).toHaveLength(1);
    expect(works[0].entries.map((e) => e.id)).toContain(c.json.entryId);
    expect(works[0].entries).toHaveLength(2);
  });

  it('lõpetatud töö jääb lõpetatuks ja kanne tehakse uude töösse', async () => {
    const [done] = await run(() => prisma.fieldWork.findMany({ where: { fieldSeasonId: seasonId } }));
    await run(() => prisma.fieldWork.update({ where: { id: done.id }, data: { status: 'DONE', finishedAt: new Date() } }));
    const r = await post({ fieldSeasonId: seasonId, date: TODAY });
    expect(r.status).toBe(200);
    const entry = await run(() => prisma.workEntry.findUniqueOrThrow({ where: { id: r.json.entryId } }));
    expect(entry.fieldWorkId).not.toBe(done.id);
    const after = await run(() => prisma.fieldWork.findMany({ where: { fieldSeasonId: seasonId }, orderBy: { createdAt: 'asc' } }));
    expect(after).toHaveLength(2);
    expect(after[0].status).toBe('DONE');
    expect(after[1].status).toBe('IN_PROGRESS');
  });
});

describe('samaaegsed päringud', () => {
  it('kaks samaaegset salvestust annavad ühe töö ja ühe kande', async () => {
    const field = await run(() => prisma.field.create({ data: { num: '2', name: 'Võistluspõld', fieldCode: 'T-2' } }));
    const fs = await run(() => prisma.fieldSeason.create({ data: { fieldId: field.id, year: 2026, areaHa: 1, crop: 'test', geometry: {} } }));
    const results = await Promise.all([1, 2, 3, 4].map(() => post({ fieldSeasonId: fs.id, date: TODAY })));
    expect(new Set(results.map((r) => r.json.entryId)).size).toBe(1);
    const works = await run(() => prisma.fieldWork.findMany({ where: { fieldSeasonId: fs.id }, include: { entries: true } }));
    expect(works).toHaveLength(1);
    expect(works[0].entries).toHaveLength(1);
  });
});

describe('litsents ja tugivaade', () => {
  const state = { modules: ['FIELDS'], readOnly: true } as any;
  it('lugemisrežiimis ja tugivaates on lõpp-punkt keelatud', () => {
    expect(decideLicense(state, '/api/field-works/quick-monitoring', 'POST')?.body.code).toBe('LICENSE_READ_ONLY');
    expect(decideLicense({ ...state, readOnly: false }, '/api/field-works/quick-monitoring', 'POST', true)?.body.code).toBe('SUPPORT_READ_ONLY');
  });
});
