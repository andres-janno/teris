// src/server/harvestLotBase.ts — saagipartiide ühine alus (viga ja lukk), et harvestLots.ts ja harvestYield.ts ei viitaks teineteisele ringiratast.
import type { TxClient } from './db.ts';

export class HarvestLotError extends Error { http?: number }
export const closedLotError = (name: string) => `Partii „${name}“ on suletud — ava partii uuesti`;

// Partii muutmised ja automaatne loomine serialiseeritakse ettevõtte piires (sama hooaja ja kultuuri topeltpartii vältimiseks)
export async function lockLots(tx: TxClient): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('harvest-lot:' || current_setting('app.tenant_id')))`;
}
