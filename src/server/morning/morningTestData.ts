// src/server/morning/morningTestData.ts — hommikuse kokkuvõtte testandmed: Eestist kauge prognoosiruut (live-ruute ei puudutata) ja tunniread.
import type { Prisma } from '@prisma/client';
import { prisma, runAsTenant } from '../db.ts';
import type { TestTenant } from '../mcp/testTenant.ts';
import type { ForecastHour } from '../../types/morning.ts';

/** Ruut (0,05° keskpunkt), kuhu TEST_POLYGON keskpunkt (11,02 / 21,02) kuulub. */
export const TEST_CELL = { lat: 11, lon: 21 };
export const TEST_POLYGON = {
  type: 'Polygon',
  coordinates: [[[21.019, 11.019], [21.021, 11.019], [21.021, 11.021], [21.019, 11.021], [21.019, 11.019]]]
};

/** Paneb testettevõtte hooaja põllule kuju (testettevõtte vaikekuju on `{}`). */
export async function placeTestField(t: TestTenant): Promise<void> {
  await runAsTenant(t.tenantId, async () => { await prisma.fieldSeason.update({ where: { id: t.ids.fieldSeasonId }, data: { geometry: TEST_POLYGON } }); }); // async: Prisma päring on laisk ega pärandaks muidu ettevõtte konteksti
}

/** Järjestikused tunniread alates `startIso`; vaikimisi rahulik, soe, sajuta ilm. */
export function fakeHours(startIso: string, count: number, o: Partial<ForecastHour> | ((i: number) => Partial<ForecastHour>) = {}): ForecastHour[] {
  const start = Date.parse(startIso);
  return Array.from({ length: count }, (_, i) => ({
    time: new Date(start + i * 3_600_000).toISOString(),
    tempC: 12, humidityPct: 70, windMs: 2, gustMs: 4, precipMm: 0, precipProb: 0,
    ...(typeof o === 'function' ? o(i) : o)
  }));
}

export async function seedTestCell(hours: ForecastHour[], opts: { fetchedAt?: Date; expiresAt?: Date } = {}): Promise<void> {
  const fetchedAt = opts.fetchedAt ?? new Date();
  const expiresAt = opts.expiresAt ?? new Date(Date.now() + 3_600_000);
  const data = { fetchedAt, expiresAt, hours: hours as unknown as Prisma.InputJsonValue, error: null, errorAt: null };
  await prisma.weatherForecastCell.upsert({ where: { lat_lon: TEST_CELL }, update: data, create: { ...TEST_CELL, ...data } });
}

export const cleanupTestCell = async (): Promise<void> => { await prisma.weatherForecastCell.deleteMany({ where: TEST_CELL }); };
