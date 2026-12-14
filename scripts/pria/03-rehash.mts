// scripts/pria/03-rehash.mts — arvutab PRIA-sse saadetud ridade sentHash uuesti salvestatud sentPayload-ist (pärast hash.ts muutust).
// Korduvkäivitatav; muudab ainult ridu, mille räsi erineb. Käivitus serveris:
//   set -a && . ./.env && set +a && npx tsx scripts/pria/03-rehash.mts
import { authDb } from '../../src/server/db.ts';
import { activityHash } from '../../src/server/pria/hash.ts';
import type { PriaActivityDto } from '../../src/server/pria/types.ts';

const db = authDb();
const rows = await db.priaActivitySync.findMany({ where: { sentHash: { not: null } }, select: { id: true, sentHash: true, sentPayload: true } });
let changed = 0;
for (const r of rows) {
  if (!r.sentPayload) continue;
  const h = activityHash(r.sentPayload as unknown as PriaActivityDto);
  if (h === r.sentHash) continue;
  await db.priaActivitySync.update({ where: { id: r.id }, data: { sentHash: h } });
  changed++;
}
console.log(`PRIA saadetud ridu ${rows.length}, räsi uuendatud ${changed}`);
process.exit(0);
