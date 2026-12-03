// src/server/pria/access.ts — kas kasutaja saab PRIA-ga suhelda: isikukood, ettevõtte PRIA klient (registrikoodi järgi
// või admini valik), õigus. Esindatavate päringu tulemus kehtib 1 h (kasutaja + ettevõtte kaupa).
import { authDb } from '../db.ts';
import type { PriaTransport } from './transport.ts';
import { PriaUnavailableError, type PriaRepresented } from './types.ts';

export type PriaAccess =
  | { state: 'OK' | 'VIEW_ONLY'; clientId: number; clientName: string; rights: string; senderName: string }
  | { state: 'NOT_CONFIGURED' | 'NO_PERSONAL_CODE' | 'NO_CLIENT' | 'NO_RIGHTS' | 'UNAVAILABLE'; message: string; clients?: { id: number; name: string; registryCode: string | null }[] };
// personalCode puudub sünteetilisel tugikasutajal
type AccessUser = { id: string; tenantId: string; personalCode?: string | null; personalCodeCountry?: string; displayName: string | null; username: string };

const TTL_MS = 3_600_000;
const cache = new Map<string, { at: number; value: PriaAccess }>();
export function clearPriaAccess(userId?: string) {
  if (!userId) return cache.clear();
  for (const k of cache.keys()) if (k.endsWith(`:${userId}`)) cache.delete(k);
}

const rightsOf = (c: PriaRepresented) => c.onTaielikVolitus ? 'täielik volitus' : c.onEsitamineOigus ? 'esitamise õigus' : c.onSisestamiseOigus ? 'sisestamise õigus' : c.onVaatamiseOigus ? 'vaatamise õigus' : null;

export async function getPriaAccess(user: AccessUser, transport: PriaTransport | null, now = Date.now()): Promise<PriaAccess> {
  if (!transport) return { state: 'NOT_CONFIGURED', message: 'PRIA ühendus pole seadistatud' };
  if (!user.personalCode) return { state: 'NO_PERSONAL_CODE', message: 'Lisa oma isikukood: kasutajamenüü → PRIA isikukood' };
  const key = `${user.tenantId}:${user.id}`;
  const hit = cache.get(key);
  if (hit && now - hit.at < TTL_MS) return hit.value;

  let list: PriaRepresented[];
  try { list = await transport.represented({ country: user.personalCodeCountry ?? 'EST', personalCode: user.personalCode }); }
  catch (e) { if (e instanceof PriaUnavailableError) return { state: 'UNAVAILABLE', message: e.message }; throw e; }

  const tenant = await authDb().tenant.findUniqueOrThrow({ where: { id: user.tenantId }, select: { registryCode: true, priaClientId: true } });
  const byReg = tenant.registryCode ? list.filter((c) => c.registrikood === tenant.registryCode) : [];
  const client = tenant.priaClientId != null ? list.find((c) => BigInt(c.id) === tenant.priaClientId) : byReg.length === 1 ? byReg[0] : undefined;
  let value: PriaAccess;
  if (!client) {
    value = { state: 'NO_CLIENT', message: tenant.priaClientId != null ? 'Sul pole PRIA-s selle ettevõtte esindusõigust' : 'Vali, millise PRIA kliendina ettevõte andmeid saadab',
      clients: list.map((c) => ({ id: c.id, name: c.nimi ?? String(c.id), registryCode: c.registrikood })) };
  } else {
    if (tenant.priaClientId == null) await authDb().tenant.update({ where: { id: user.tenantId }, data: { priaClientId: BigInt(client.id) } });
    const rights = rightsOf(client);
    const canSend = client.onSisestamiseOigus || client.onEsitamineOigus || client.onTaielikVolitus;
    value = !rights ? { state: 'NO_RIGHTS', message: 'Sul pole PRIA-s selle kliendi andmete õigust' }
      : { state: canSend ? 'OK' : 'VIEW_ONLY', clientId: client.id, clientName: client.nimi ?? String(client.id), rights, senderName: user.displayName || user.username };
  }
  cache.set(key, { at: now, value });
  return value;
}
