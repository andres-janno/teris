// src/server/ppp/pppApi.ts — /api/ppp/* marsruudid
import type { IncomingMessage, ServerResponse } from 'node:http';
import { json, parseBody } from '../http.ts';
import { prisma } from '../db.ts';
import { PppRequestError, runPppCheck } from './check.ts';
import { checkPppForYear } from './batch.ts';
import { loadPppEnv } from './context.ts';
import { matchCropLabels } from './cropMatch.ts';
import type { PppMessage } from '../../types/ppp.ts';

export async function handlePpp(req: IncomingMessage, res: ServerResponse, pathname: string, method: string, _url: URL): Promise<boolean> {
  if (!pathname.startsWith('/api/ppp/')) return false;
  try {
    if (pathname === '/api/ppp/check' && method === 'POST') {
      json(res, await runPppCheck(await parseBody(req)));
      return true;
    }
    if (pathname === '/api/ppp/checks' && method === 'GET') {
      const year = Number(_url.searchParams.get('year'));
      if (!Number.isInteger(year)) throw new PppRequestError('Aasta puudub');
      const b = await checkPppForYear(year);
      const nonEmpty = (o: Record<string, PppMessage[]>) => Object.fromEntries(Object.entries(o).filter(([, v]) => v.length));
      json(res, { entries: nonEmpty(b.entries), works: nonEmpty(b.works) });
      return true;
    }
    if (pathname === '/api/ppp/uses' && method === 'GET') {
      const productId = _url.searchParams.get('productId');
      if (!productId) throw new PppRequestError('Toode puudub');
      const p = await prisma.priaPlantProtectionProduct.findUnique({ where: { id: productId }, include: { uses: { orderBy: [{ place: 'asc' }, { cropLabel: 'asc' }] } } });
      if (!p) throw new PppRequestError('Toodet ei leitud', 404);
      const sync = await prisma.priaRegistrySync.findUnique({ where: { source: 'PLANT_PROTECTION' } });
      json(res, { product: { id: p.id, name: p.name, regNo: p.regNo, activeInRegister: p.activeInRegister, authorizationEndsAt: p.authorizationEndsAt?.toISOString().slice(0, 10) ?? null },
        uses: p.uses.map(({ id: _id, productId: _pid, ...u }) => u), registryAsOf: sync?.lastSuccessAt?.toISOString() ?? null });
      return true;
    }
    if (pathname === '/api/ppp/crop-labels' && method === 'GET') {
      const env = await loadPppEnv();
      const q = _url.searchParams;
      const auto = matchCropLabels({ name: q.get('name') ?? '', priaName: q.get('priaName'), group: (q.get('group') as any) ?? null, isWinterCrop: q.get('winter') === '1', pppCropLabels: [] }, env.labels).labels;
      json(res, { auto, all: [...env.labels].sort((a, b) => a.localeCompare(b, 'et')) });
      return true;
    }
  } catch (e) {
    if (e instanceof PppRequestError) { json(res, { error: e.message }, e.status); return true; }
    throw e;
  }
  return false;
}
