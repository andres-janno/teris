// src/server/restrictions/wfs.test.ts — WFS pärija salvestatud näidisvastustega (internetita).
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { fetchLayer, buildGetFeatureUrl, WfsError } from './wfs';
import { lestBbox, toWgs84 } from './projection';

const fx = (n: string) => readFileSync(new URL(`./__fixtures__/${n}`, import.meta.url), 'utf8');
const resp = (body: string, status = 200) => new Response(body, { status });

describe('buildGetFeatureUrl', () => {
  it('bbox on telgede järjekorras ymin,xmin,ymax,xmax', () => {
    const u = new URL(buildGetFeatureUrl('pta:msr_vork', [641000, 6462000, 642000, 6463000], 0, 1000));
    expect(u.searchParams.get('bbox')).toBe('6462000,641000,6463000,642000');
    expect(u.searchParams.get('version')).toBe('1.1.0');
    expect(u.searchParams.get('typeName')).toBe('pta:msr_vork');
    expect(u.searchParams.get('startIndex')).toBe('0');
  });
});

describe('fetchLayer', () => {
  it('loeb objektid', async () => {
    const fetchFn = (async () => resp(fx('msr_vork.json'))) as typeof fetch;
    const f = await fetchLayer('pta:msr_vork', [0, 0, 1, 1], { fetchFn });
    expect(f.length).toBeGreaterThan(0);
    expect(f[0].geometry.type).toMatch(/Polygon/);
  });
  it('käib lehekülgi läbi, kuni leht on vajaku', async () => {
    const one = JSON.parse(fx('msr_vork.json')).features[0];
    const page = (n: number) => JSON.stringify({ type: 'FeatureCollection', features: Array(n).fill(one) });
    const starts: string[] = [];
    const fetchFn = (async (url: string) => {
      const s = new URL(url).searchParams.get('startIndex')!;
      starts.push(s);
      return resp(page(s === '0' ? 2 : 1));
    }) as unknown as typeof fetch;
    const f = await fetchLayer('x', [0, 0, 1, 1], { fetchFn, pageSize: 2 });
    expect(starts).toEqual(['0', '2']);
    expect(f).toHaveLength(3);
  });
  it('XML veateade → WfsError kihi nime ja tekstiga', async () => {
    const fetchFn = (async () => resp(fx('exception.xml'))) as typeof fetch;
    await expect(fetchLayer('pta:puudub', [0, 0, 1, 1], { fetchFn })).rejects.toThrow(WfsError);
    await expect(fetchLayer('pta:puudub', [0, 0, 1, 1], { fetchFn })).rejects.toThrow(/pta:puudub/);
  });
  it('HTTP viga → WfsError', async () => {
    const fetchFn = (async () => resp('x', 503)) as typeof fetch;
    await expect(fetchLayer('a', [0, 0, 1, 1], { fetchFn })).rejects.toThrow(/503/);
  });
});

describe('projection', () => {
  it('EPSG:3301 → WGS84 Eesti piires ja ristkülik varuga', () => {
    const g = toWgs84({ type: 'Point', coordinates: [641500, 6462500] }) as { coordinates: number[] };
    expect(g.coordinates[0]).toBeGreaterThan(21); expect(g.coordinates[0]).toBeLessThan(28.5);
    expect(g.coordinates[1]).toBeGreaterThan(57.5); expect(g.coordinates[1]).toBeLessThan(59.8);
    const b = lestBbox({ type: 'Point', coordinates: g.coordinates }, 20);
    expect(b[0]).toBeCloseTo(641480, 0); expect(b[3]).toBeCloseTo(6462520, 0);
  });
});
