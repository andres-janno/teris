// src/components/pria/ShapePreview.tsx — kahe põllukuju võrdlus (Teris vs PRIA) sidumise kinnitamiseks.
type G = GeoJSON.Geometry | null | undefined;
const rings = (g: G): number[][][] => !g ? [] : g.type === 'Polygon' ? [g.coordinates[0]] : g.type === 'MultiPolygon' ? g.coordinates.map((p) => p[0]) : [];

export function ShapePreview({ teris, pria, size = 96 }: { teris: G; pria: G; size?: number }) {
  const all = [...rings(teris), ...rings(pria)].flat();
  if (!all.length) return <div style={{ width: size, height: size }} className="rounded-sm bg-muted" />;
  const lats = all.map((p) => p[1]), lons = all.map((p) => p[0]);
  const k = Math.cos(((Math.min(...lats) + Math.max(...lats)) / 2) * Math.PI / 180);
  const minX = Math.min(...lons) * k, maxX = Math.max(...lons) * k, minY = Math.min(...lats), maxY = Math.max(...lats);
  const span = Math.max(maxX - minX, maxY - minY) || 1, pad = 4, s = (size - 2 * pad) / span;
  const path = (g: G) => rings(g).map((r) => `M${r.map(([x, y]) => `${pad + (x * k - minX) * s},${pad + (maxY - y) * s}`).join('L')}Z`).join('');
  return (
    <svg width={size} height={size} className="shrink-0 rounded-sm bg-muted" aria-hidden>
      <path d={path(teris)} className="fill-primary/20 stroke-primary" strokeWidth={1.5} />
      <path d={path(pria)} className="fill-none stroke-foreground" strokeWidth={1.5} strokeDasharray="4 3" />
    </svg>
  );
}
