// src/server/telemetryAccess.ts — kõik TimescaleDB (tsdb) telemeetriapäringud.
// Ettevõte näeb mõõtmisi ainult oma seadmete omandiperioodide (DeviceOwnership) piires;
// ilma omandita on tulemus tühi. Päringud on parameetriseeritud (unnest massiividest).
import { prisma, tsdb } from './db.ts';
import { resolveHistoryWindow, HISTORY_MAX_POINTS } from './historyWindow.ts';
import type { TripSample } from './tripSegments.ts';
import type { GapSample } from './tripGaps.ts';

export type OwnershipWindow = { from: Date; to: Date | null };

export type RawMeasurementRow = {
  device: string;
  measurement: string;
  field: string;
  value_bool: boolean | null;
  value_int: number | null;
  value_bigint: bigint | null;
  value_double: number | null;
  value_text: string | null;
  time: Date;
};

export type LiveFields = Record<string, boolean | number | string> & { lastUpdate: string };

export type HistoryRow = {
  time: Date;
  fields: Record<string, number>;
};

// Avatud perioodi lõpp SQL-i massiivides (null-elemente massiivi parameetrites ei kasutata).
const FAR_FUTURE = new Date('9999-12-31T00:00:00.000Z');

function coalesceValue(row: RawMeasurementRow): boolean | number | string | null {
  if (row.value_bool !== null) return row.value_bool;
  if (row.value_int !== null) return row.value_int;
  if (row.value_bigint !== null) return Number(row.value_bigint);
  if (row.value_double !== null) return row.value_double;
  if (row.value_text !== null) return row.value_text;
  return null;
}

const normalize = (kind: 'IMEI' | 'MAC', id: string) => (kind === 'MAC' ? id.toUpperCase() : id);

function toWindowMap(kind: 'IMEI' | 'MAC', rows: { identifier: string; validFrom: Date; validTo: Date | null }[]): Map<string, OwnershipWindow[]> {
  const map = new Map<string, OwnershipWindow[]>();
  for (const r of rows) {
    const key = normalize(kind, r.identifier);
    const list = map.get(key) ?? [];
    list.push({ from: r.validFrom, to: r.validTo });
    map.set(key, list);
  }
  return map;
}

/** Jooksva ettevõtte omandiperioodid antud tunnustele (RLS piirab ettevõtte). MAC-i võtmed on suurtähtedega. */
export async function ownershipWindows(kind: 'IMEI' | 'MAC', identifiers: string[]): Promise<Map<string, OwnershipWindow[]>> {
  if (identifiers.length === 0) return new Map();
  const rows = await prisma.deviceOwnership.findMany({
    where: { kind, identifier: { in: [...new Set(identifiers.flatMap((i) => (kind === 'MAC' ? [i, i.toUpperCase()] : [i])))] } },
    orderBy: { validFrom: 'asc' }
  });
  return toWindowMap(kind, rows);
}

export type Segment = { from: Date; to: Date; toInclusive: boolean };

/**
 * Omandiperioodide lõige vahemikuga [from, to]: omandiperiood on poollõigatud [validFrom, validTo),
 * päringuakna lõpp (`to`) on kaasa arvatud. Tulemus on järjestatud, kattuvad/külgnevad liidetud, tühjad välja jäetud.
 */
export function clampWindow(windows: OwnershipWindow[], from: Date, to: Date): Segment[] {
  const clipped: Segment[] = windows
    .map((w): Segment => (w.to && w.to <= to ? { from: w.from > from ? w.from : from, to: w.to, toInclusive: false } : { from: w.from > from ? w.from : from, to, toInclusive: true }))
    .filter((w) => w.from < w.to || (w.toInclusive && w.from.getTime() === w.to.getTime()))
    .sort((a, b) => a.from.getTime() - b.from.getTime());
  const merged: Segment[] = [];
  for (const w of clipped) {
    const last = merged[merged.length - 1];
    if (last && w.from <= last.to) {
      if (w.to > last.to) { last.to = w.to; last.toInclusive = w.toInclusive; }
      else if (w.to.getTime() === last.to.getTime()) last.toInclusive = last.toInclusive || w.toInclusive;
    } else {
      merged.push({ ...w });
    }
  }
  return merged;
}

// Tasandab {tunnus -> perioodid} paralleelmassiivideks unnest-i jaoks.
function flatten(windows: Map<string, OwnershipWindow[]>) {
  const ids: string[] = [];
  const froms: string[] = [];
  const tos: string[] = [];
  for (const [id, list] of windows) {
    for (const w of list) {
      ids.push(id);
      froms.push(w.from.toISOString());
      tos.push((w.to ?? FAR_FUTURE).toISOString());
    }
  }
  return { ids, froms, tos };
}

function pickWindows(all: Map<string, OwnershipWindow[]>, kind: 'IMEI' | 'MAC', wanted: string[]) {
  const picked = new Map<string, OwnershipWindow[]>();
  for (const id of wanted) {
    const w = all.get(normalize(kind, id));
    if (w?.length) picked.set(normalize(kind, id), w);
  }
  return picked;
}

// Mobiilsed (cellular) telemeetriaseadmed raporteerivad otse oma IMEI all,
// measurement='data' ridadena (üks rida välja kohta). Arvestatakse ainult omandiperioodi sees olevaid ridu.
export async function fetchCellularTelemetry(imeis: string[]): Promise<Map<string, LiveFields>> {
  const result = new Map<string, LiveFields>();
  if (!tsdb || imeis.length === 0) return result;

  try {
    const windows = pickWindows(await ownershipWindows('IMEI', imeis), 'IMEI', imeis);
    const { ids, froms, tos } = flatten(windows);
    if (ids.length === 0) return result;

    // Enne iga perioodi viimane pakett (ajaindeksi järgi), siis ainult sellele eelnev ööpäev: seade saadab väljad koos.
    // Kogu ajaloo sorteerimine (miljonid read) võttis 8–10 s.
    const rows = await tsdb.$queryRaw<RawMeasurementRow[]>`
      WITH latest AS (
        SELECT w.device, w.valid_from, (
          SELECT m.time FROM measurements m
          WHERE m.device = w.device AND m.measurement = 'data' AND m.time >= w.valid_from AND m.time < w.valid_to
          ORDER BY m.time DESC LIMIT 1
        ) AS t
        FROM unnest(${ids}::text[], ${froms}::timestamptz[], ${tos}::timestamptz[]) AS w(device, valid_from, valid_to)
      )
      SELECT x.* FROM latest l
      CROSS JOIN LATERAL (
        SELECT DISTINCT ON (m.field)
          m.device, m.measurement, m.field, m.value_bool, m.value_int, m.value_bigint, m.value_double, m.value_text, m.time
        FROM measurements m
        WHERE m.device = l.device AND m.measurement = 'data'
          AND m.time <= l.t AND m.time > l.t - interval '1 day' AND m.time >= l.valid_from
          -- kütuseandur annab süüte lülitamise hetkel 0: see ei ole näit, kehtib eelmine
          AND (m.field <> 'fuel_level_percent' OR COALESCE(m.value_double, m.value_int, m.value_bigint) IS DISTINCT FROM 0)
        ORDER BY m.field, m.time DESC
      ) x
      ORDER BY x.time
    `;

    // Viimases ööpäevas asukohta polnud (nt GPS-i levi puudus): viimane teadaolev asukoht kogu perioodist
    const positioned = new Set(rows.filter((r) => r.field === 'latitude').map((r) => r.device));
    const lost = new Set(rows.map((r) => r.device).filter((id) => !positioned.has(id)));
    if (lost.size > 0) {
      const w = flatten(new Map([...windows].filter(([id]) => lost.has(id))));
      rows.unshift(...await tsdb.$queryRaw<RawMeasurementRow[]>`
        SELECT m.device, 'data' AS measurement, m.field, last(m.value_bool, m.time) AS value_bool, last(m.value_int, m.time) AS value_int,
          last(m.value_bigint, m.time) AS value_bigint, last(m.value_double, m.time) AS value_double, last(m.value_text, m.time) AS value_text,
          max(m.time) AS time
        FROM measurements m
        JOIN unnest(${w.ids}::text[], ${w.froms}::timestamptz[], ${w.tos}::timestamptz[]) AS w(device, valid_from, valid_to)
          ON m.device = w.device AND m.time >= w.valid_from AND m.time < w.valid_to
        WHERE m.measurement = 'data' AND m.field IN ('latitude', 'longitude')
        GROUP BY m.device, m.field
      `);
    }

    // Read on ajas kasvavalt: hilisem väärtus kirjutab varasema üle
    for (const row of rows) {
      const entry = (result.get(row.device) ?? { lastUpdate: '' }) as LiveFields;
      const value = coalesceValue(row);
      if (value !== null) entry[row.field] = value;
      const t = row.time.toISOString();
      if (!entry.lastUpdate || t > entry.lastUpdate) entry.lastUpdate = t;
      result.set(row.device, entry);
    }
  } catch (err) {
    console.error('telemetry_tsdb: cellular telemetry query failed:', err);
  }

  return result;
}

// Eye sensorid ei raporteeri iseseisvalt — nad on nähtavad mõne mobiilse
// telemeetriaseadme (gateway) alt kuni 3 "pesa" kaudu (eye1/eye2/eye3),
// kus field='mac' ütleb, milline füüsiline sensor hetkel selles pesas on.
// Pesa loetakse meie omaks ainult siis, kui selle viimane 'mac' väärtus on meie MAC ja
// kirje jääb MAC-i omandiperioodi [validFrom, validTo) sisse. Tagastatakse ainult sensori väljad ('mac', 'eye_*'; gateway asukohta mitte), mis on kirjutatud
// pärast pesa eelmist (teise) MAC-i — gateway enda andmeid ega võõra sensori ridu ei lisandu.
// Täispäring loeb läbi kogu mõõtmiste tabeli (sobivat indeksit pole, õigus on ainult lugeda), seetõttu jääb tulemus
// meelde, kuni tabelisse lisandub uusi anduriridu. Võti on omandiperioodid: teise ettevõtte tulemust ei saa kunagi.
type EyeCacheEntry = { baseId: bigint; signature: string; at: number; data: Map<string, LiveFields> };
const eyeCache = new Map<string, EyeCacheEntry>();
const EYE_CACHE_MAX_AGE_MS = 24 * 3600_000;
const EYE_CACHE_MAX_ENTRIES = 50;
// Varu id-des: paralleelne kirjutaja võib väiksema id-ga rea nähtavaks teha pärast suuremat
const EYE_ID_MARGIN = 5000n;

/** Anduriridade arv ja viimane id alates baseId-st: muutub, kui lisandub uusi ridu (otsib id-indeksi järgi). */
async function eyeSignature(baseId: bigint): Promise<string> {
  const [row] = await tsdb!.$queryRaw<{ n: bigint; top: bigint | null }[]>`
    SELECT count(*) AS n, max(id) AS top FROM measurements
    WHERE id > ${baseId}::bigint AND measurement IN ('eye1', 'eye2', 'eye3')
  `;
  return `${row.n}:${row.top ?? 0}`;
}

export async function fetchEyeTelemetry(macAddresses: string[]): Promise<Map<string, LiveFields>> {
  if (!tsdb || macAddresses.length === 0) return new Map();
  try {
    const windows = pickWindows(await ownershipWindows('MAC', macAddresses), 'MAC', macAddresses);
    const flat = flatten(windows);
    if (flat.ids.length === 0) return new Map();

    const key = JSON.stringify(flat);
    const cached = eyeCache.get(key);
    if (cached && Date.now() - cached.at < EYE_CACHE_MAX_AGE_MS && (await eyeSignature(cached.baseId)) === cached.signature) {
      return structuredClone(cached.data);
    }

    // Allkiri võetakse enne täispäringut: päringu ajal lisandunud rida muudab järgmise kontrolli tulemust
    const [{ top }] = await tsdb.$queryRaw<{ top: bigint | null }[]>`SELECT max(id) AS top FROM measurements`;
    const baseId = (top ?? 0n) - EYE_ID_MARGIN;
    const signature = await eyeSignature(baseId);
    const data = await loadEyeTelemetry(flat);
    if (!eyeCache.has(key) && eyeCache.size >= EYE_CACHE_MAX_ENTRIES) eyeCache.clear();
    eyeCache.set(key, { baseId, signature, at: Date.now(), data });
    return structuredClone(data);
  } catch (err) {
    console.error('telemetry_tsdb: eye sensor telemetry query failed:', err);
    return new Map();
  }
}

async function loadEyeTelemetry({ ids, froms, tos }: ReturnType<typeof flatten>): Promise<Map<string, LiveFields>> {
  const result = new Map<string, LiveFields>();
  const minFrom = froms.reduce((a, b) => (a < b ? a : b));

  // 1) Pesad, mille viimane MAC on meie ja jääb omandiperioodi sisse (+ pesa eelmise teise MAC-i aeg).
  const slotRows = await tsdb!.$queryRaw<{ device: string; measurement: string; mac: string; valid_from: string; valid_to: string; other_time: string }[]>`
    WITH w AS (
      SELECT upper(mac) AS mac, valid_from, valid_to
      FROM unnest(${ids}::text[], ${froms}::timestamptz[], ${tos}::timestamptz[]) AS x(mac, valid_from, valid_to)
    ),
    mac_rows AS (
      SELECT device, measurement, upper(value_text) AS mac, time
      FROM measurements
      WHERE measurement IN ('eye1', 'eye2', 'eye3') AND field = 'mac' AND time >= ${minFrom}::timestamptz
    ),
    latest_mac AS (
      SELECT DISTINCT ON (device, measurement) device, measurement, mac, time
      FROM mac_rows
      ORDER BY device, measurement, time DESC
    )
    SELECT lm.device, lm.measurement, lm.mac, w.valid_from::text AS valid_from, w.valid_to::text AS valid_to,
      COALESCE((
        SELECT max(o.time) FROM mac_rows o
        WHERE o.device = lm.device AND o.measurement = lm.measurement AND o.mac IS DISTINCT FROM lm.mac
      ), '-infinity'::timestamptz)::text AS other_time
    FROM latest_mac lm
    JOIN w ON w.mac = lm.mac AND lm.time >= w.valid_from AND lm.time < w.valid_to
  `;
  if (slotRows.length === 0) return result;

  // 2) Ainult nende pesade sensoriväljad (mitte gateway asukoht) omandiperioodi ja pesa viimase MAC-i vahetuse piires.
  const rows = await tsdb!.$queryRaw<(RawMeasurementRow & { slot_mac: string })[]>`
    SELECT DISTINCT ON (m.device, m.measurement, m.field)
      s.mac AS slot_mac,
      m.device, m.measurement, m.field, m.value_bool, m.value_int, m.value_bigint, m.value_double, m.value_text, m.time
    FROM unnest(${slotRows.map((r) => r.device)}::text[], ${slotRows.map((r) => r.measurement)}::text[], ${slotRows.map((r) => r.mac)}::text[],
        ${slotRows.map((r) => r.valid_from)}::timestamptz[], ${slotRows.map((r) => r.valid_to)}::timestamptz[], ${slotRows.map((r) => r.other_time)}::timestamptz[])
      AS s(device, measurement, mac, valid_from, valid_to, other_time)
    JOIN measurements m ON m.device = s.device AND m.measurement = s.measurement
      AND m.time >= s.valid_from AND m.time < s.valid_to AND m.time > s.other_time
    WHERE m.time >= ${minFrom}::timestamptz
      AND (m.field = 'mac' OR starts_with(m.field, 'eye_'))
    ORDER BY m.device, m.measurement, m.field, m.time DESC
  `;

  const slots = new Map<string, { mac: string; entry: LiveFields }>();
  for (const row of rows) {
    const slotKey = `${row.device}:${row.measurement}`;
    const slot = slots.get(slotKey) ?? { mac: row.slot_mac, entry: { lastUpdate: '' } as LiveFields };
    const value = coalesceValue(row);
    if (value !== null) slot.entry[row.field] = value;
    const t = row.time.toISOString();
    if (!slot.entry.lastUpdate || t > slot.entry.lastUpdate) slot.entry.lastUpdate = t;
    slots.set(slotKey, slot);
  }

  for (const { mac, entry } of slots.values()) {
    const prev = result.get(mac);
    if (!prev || entry.lastUpdate > prev.lastUpdate) result.set(mac, entry);
  }

  return result;
}

// Toore GPS-jälje ajalugu ühe mobiilse seadme kohta (kasutusel harimise
// taasesituse paneelis) — pivotib measurement='data' read ajatempli järgi
// üheks JSON-objektiks per pakett, kuna seade saadab kõik väljad
// (lat/lng/kiirus/suund) sama ajatempliga korraga.
export async function fetchDeviceHistory(imei: string, hours: number, from?: string | null, to?: string | null): Promise<HistoryRow[]> {
  if (!tsdb) return [];
  try {
    // Seotud seadme puhul piirab akent nii seotuse vahemik kui ka valitud tundide arv; lisaks
    // lõigatakse aken ettevõtte omandiperioodidega. Kui pakette on rohkem kui HISTORY_MAX_POINTS,
    // hõrendatakse neid ühtlaselt üle kogu akna (mitte ei võeta viimaseid N).
    const { start, end } = resolveHistoryWindow(hours, from, to);
    const segments = clampWindow((await ownershipWindows('IMEI', [imei])).get(imei) ?? [], start, end);
    if (segments.length === 0) return [];
    const froms = segments.map((s) => s.from.toISOString());
    const tos = segments.map((s) => s.to.toISOString());
    const incl = segments.map((s) => s.toInclusive);
    const lo = segments[0].from;
    const hi = segments[segments.length - 1].to;
    return await tsdb.$queryRaw<HistoryRow[]>`
      WITH packets AS (
        SELECT m.time,
          jsonb_object_agg(
            m.field,
            COALESCE(m.value_double, m.value_int::double precision, m.value_bigint::double precision)
          ) AS fields
        FROM measurements m
        JOIN unnest(${froms}::timestamptz[], ${tos}::timestamptz[], ${incl}::boolean[]) AS s(seg_from, seg_to, seg_incl)
          ON m.time >= s.seg_from AND (m.time < s.seg_to OR (s.seg_incl AND m.time = s.seg_to))
        WHERE m.device = ${imei}
          AND m.time >= ${lo} AND m.time <= ${hi}
          AND m.measurement = 'data'
          AND m.field IN ('latitude', 'longitude', 'angle', 'speed', 'speed_avl_kmh', 'altitude')
        GROUP BY m.time
        HAVING bool_or(m.field = 'latitude') AND bool_or(m.field = 'longitude')
      ),
      numbered AS (
        SELECT time, fields,
          row_number() OVER (ORDER BY time) AS rn,
          count(*) OVER () AS cnt
        FROM packets
      )
      SELECT time, fields FROM numbered
      WHERE (rn - 1) % GREATEST(1, CEIL(cnt / ${HISTORY_MAX_POINTS}::numeric))::bigint = 0
        OR rn = cnt
      ORDER BY time ASC
    `;
  } catch (err) {
    console.error('telemetry_tsdb: device history query failed:', err);
    return [];
  }
}

export type DevicePacket = { time: Date; lat: number; lng: number; ignition: boolean | null };

/**
 * Ühe seadme GPS-paketid [startUtc, endUtc] jooksul ettevõtte omandiperioodide piires (sõidu teekonna jaoks).
 * Süüde: value_bool (numbrilised veerud varuks, 0 = väljas); välja puudumisel null.
 */
export async function fetchDevicePackets(device: string, startUtc: Date, endUtc: Date): Promise<DevicePacket[]> {
  if (!tsdb) return [];
  const segments = clampWindow((await ownershipWindows('IMEI', [device])).get(device) ?? [], startUtc, endUtc);
  if (segments.length === 0) return [];
  const froms = segments.map((s) => s.from.toISOString());
  const tos = segments.map((s) => s.to.toISOString());
  const incl = segments.map((s) => s.toInclusive);
  const rows = await tsdb.$queryRaw<{ time: Date; lat: number | null; lng: number | null; ign: boolean | null }[]>`
    WITH pts AS (
      SELECT m.time, m.field, m.value_bool,
        COALESCE(m.value_double, m.value_int::double precision, m.value_bigint::double precision) AS v
      FROM measurements m
      JOIN unnest(${froms}::timestamptz[], ${tos}::timestamptz[], ${incl}::boolean[]) AS s(seg_from, seg_to, seg_incl)
        ON m.time >= s.seg_from AND (m.time < s.seg_to OR (s.seg_incl AND m.time = s.seg_to))
      WHERE m.device = ${device}
        AND m.time >= ${startUtc} AND m.time <= ${endUtc}
        AND m.measurement = 'data'
        AND m.field IN ('latitude', 'longitude', 'ignition')
    )
    SELECT time,
      max(v) FILTER (WHERE field = 'latitude') AS lat,
      max(v) FILTER (WHERE field = 'longitude') AS lng,
      bool_or(COALESCE(value_bool, v <> 0)) FILTER (WHERE field = 'ignition') AS ign
    FROM pts
    GROUP BY time
    HAVING bool_or(field = 'latitude') AND bool_or(field = 'longitude')
    ORDER BY time ASC
  `;
  const out: DevicePacket[] = [];
  for (const r of rows) {
    if (r.lat == null || r.lng == null) continue;
    out.push({ time: r.time, lat: Number(r.lat), lng: Number(r.lng), ignition: r.ign ?? null });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Sõitude import: seadme punktid koos kiiruse, kütuse ja mootoritundidega
// ---------------------------------------------------------------------------

/** fuel_consumed_counted väärtuse ühik liitrites (Teltonika loendur 0,1 l sammuga). */
export const FUEL_CONSUMED_COUNTED_L = 0.1;

// Mootoriaeg: CAN-i koguaja (h) või FMC150 loendatud tööaeg (AVL 103, minutid; enne nimetamist io_103) — seade saadab ühte neist
const TRIP_FIELDS = ['latitude', 'longitude', 'ignition', 'speed', 'fuel_consumed_counted', 'fuel_rate_lph', 'fuel_level_percent', 'engine_total_hours_h', 'engine_worktime_counted_min', 'io_103'];

/**
 * Ühe seadme punktid (fromExclusive, toInclusive] ettevõtte omandiperioodide piires, ajas kasvavalt.
 * Punkt ilma asukohata jäetakse välja. Süüde: value_bool (numbrilised varuks), välja puudumisel null.
 */
export async function fetchTripSamples(imei: string, fromExclusive: Date, toInclusive: Date): Promise<TripSample[]> {
  if (!tsdb) return [];
  const segments = clampWindow((await ownershipWindows('IMEI', [imei])).get(imei) ?? [], fromExclusive, toInclusive);
  if (segments.length === 0) return [];
  const froms = segments.map((s) => s.from.toISOString());
  const tos = segments.map((s) => s.to.toISOString());
  const incl = segments.map((s) => s.toInclusive);
  const rows = await tsdb.$queryRaw<{
    time: Date; lat: number | null; lng: number | null; ign: boolean | null; speed: number | null;
    fuel_used: number | null; fuel_rate: number | null; fuel_level: number | null; engine_hours: number | null; engine_min: number | null;
  }[]>`
    WITH pts AS (
      SELECT m.time, m.field, m.value_bool,
        COALESCE(m.value_double, m.value_int::double precision, m.value_bigint::double precision) AS v
      FROM measurements m
      JOIN unnest(${froms}::timestamptz[], ${tos}::timestamptz[], ${incl}::boolean[]) AS s(seg_from, seg_to, seg_incl)
        ON m.time >= s.seg_from AND (m.time < s.seg_to OR (s.seg_incl AND m.time = s.seg_to))
      WHERE m.device = ${imei}
        AND m.time > ${fromExclusive} AND m.time <= ${toInclusive}
        AND m.measurement = 'data'
        AND m.field = ANY(${TRIP_FIELDS}::text[])
    )
    SELECT time,
      max(v) FILTER (WHERE field = 'latitude') AS lat,
      max(v) FILTER (WHERE field = 'longitude') AS lng,
      bool_or(COALESCE(value_bool, v <> 0)) FILTER (WHERE field = 'ignition') AS ign,
      max(v) FILTER (WHERE field = 'speed') AS speed,
      max(v) FILTER (WHERE field = 'fuel_consumed_counted') AS fuel_used,
      max(v) FILTER (WHERE field = 'fuel_rate_lph') AS fuel_rate,
      max(v) FILTER (WHERE field = 'fuel_level_percent') AS fuel_level,
      max(v) FILTER (WHERE field = 'engine_total_hours_h') AS engine_hours,
      max(v) FILTER (WHERE field IN ('engine_worktime_counted_min', 'io_103')) AS engine_min
    FROM pts
    GROUP BY time
    HAVING bool_or(field = 'latitude') AND bool_or(field = 'longitude')
    ORDER BY time ASC
  `;
  const num = (v: unknown) => (v == null ? null : Number(v));
  const out: TripSample[] = [];
  for (const r of rows) {
    if (r.lat == null || r.lng == null) continue;
    const used = num(r.fuel_used);
    out.push({
      time: r.time, lat: Number(r.lat), lng: Number(r.lng), ignition: r.ign ?? null,
      speedKmh: num(r.speed), fuelUsedL: used == null ? null : used * FUEL_CONSUMED_COUNTED_L,
      fuelRateLph: num(r.fuel_rate), fuelLevelPct: num(r.fuel_level), engineHours: num(r.engine_hours) ?? (r.engine_min == null ? null : Number(r.engine_min) / 60)
    });
  }
  return out;
}

/**
 * Sõitude vahede jaoks: iga seadme punkti aeg, toitepinge ja masina CAN mootori koguaeg (fromExclusive, toInclusive],
 * omandiperioodide piires, ajas kasvavalt. Punkt loeb saadetuks, kui sellel on pinge, CAN tunnid või asukoht
 * (asukoha rida jääb päringusse vaid selleks; asukohta ennast ei loeta).
 */
export async function fetchGapSamples(imei: string, fromExclusive: Date, toInclusive: Date): Promise<GapSample[]> {
  if (!tsdb) return [];
  const segments = clampWindow((await ownershipWindows('IMEI', [imei])).get(imei) ?? [], fromExclusive, toInclusive);
  if (segments.length === 0) return [];
  const froms = segments.map((s) => s.from.toISOString());
  const tos = segments.map((s) => s.to.toISOString());
  const incl = segments.map((s) => s.toInclusive);
  const rows = await tsdb.$queryRaw<{ time: Date; voltage: number | null; can_hours: number | null }[]>`
    WITH pts AS (
      SELECT m.time, m.field,
        COALESCE(m.value_double, m.value_int::double precision, m.value_bigint::double precision) AS v
      FROM measurements m
      JOIN unnest(${froms}::timestamptz[], ${tos}::timestamptz[], ${incl}::boolean[]) AS s(seg_from, seg_to, seg_incl)
        ON m.time >= s.seg_from AND (m.time < s.seg_to OR (s.seg_incl AND m.time = s.seg_to))
      WHERE m.device = ${imei}
        AND m.time > ${fromExclusive} AND m.time <= ${toInclusive}
        AND m.measurement = 'data'
        AND m.field IN ('external_voltage_v', 'engine_total_hours_h', 'latitude')
    )
    SELECT time,
      max(v) FILTER (WHERE field = 'external_voltage_v') AS voltage,
      max(v) FILTER (WHERE field = 'engine_total_hours_h') AS can_hours
    FROM pts
    GROUP BY time
    ORDER BY time ASC
  `;
  return rows.map((r) => ({
    time: r.time,
    voltage: r.voltage == null ? null : Number(r.voltage),
    canHours: r.can_hours == null ? null : Number(r.can_hours)
  }));
}
