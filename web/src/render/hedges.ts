import type { LandArea, Polyline, Vec2 } from '../gen/types';
import { hexToRgb, type Palette } from './styles';
import enclosures from '../../../rust/crates/core/src/urban/enclosures.json';

/** Culture yard profile: who fences (`plot`, 0 = no yards), with what, and how the yards are drawn (cityLotEnclosures.ts). */
export interface CultureEnclosure {
  plot: number;
  /** The same share for the lots outside the town. */
  country: number;
  material: 'wall' | 'hedge' | 'fence';
  fenceStyle?: 'plank' | 'wattle';
  front: number;
  side: number;
  back: number;
  yardMerge: number;
  wallHeight: number;
  /** Metres between the fence and the lot limit: 0 on the limit, shared with the neighbour; above, each lot has its own inner ring. */
  inset: number;
}
/** Same culture table as Rust; no renderer-specific list of fenced cultures. */
export function cultureEnclosure(culture: string): CultureEnclosure {
  const table = enclosures as unknown as { default: CultureEnclosure; groups: Record<string, Partial<CultureEnclosure> & { cultures: string[] }>; cultures: Record<string, Partial<CultureEnclosure>> };
  const group = Object.values(table.groups).find(g => g.cultures.includes(culture));
  const { cultures: _, ...grouped } = group ?? { cultures: [] };
  return { ...table.default, ...grouped, ...table.cultures[culture] };
}

/** Dry-stone walls and fences of the closes: same ink family as the hedge, drier and darker; continuous strokes. */
export function fieldBoundaryStyle(pal: Palette, u: number, material: 'wall' | 'fence'): { color: string; width: number; alpha: number } {
  const s = Math.pow(Math.max(1, u), 0.55);
  return material === 'wall' ? { color: '#6f6254', width: 0.7 * s, alpha: 0.75 } : { color: '#8a6a43', width: 0.5 * s, alpha: 0.7 };
}

/** Field boundaries sit below roads and forest edges in both renderers. */
export function fieldHedgeStyle(pal: Palette, u: number): { color: string; width: number; alpha: number } {
  const green = hexToRgb(pal.hedge),
    earth = hexToRgb(pal.furrow);
  const color =
    '#' +
    green
      .map((v, i) =>
        Math.round(v * 0.35 + earth[i] * 0.65)
          .toString(16)
          .padStart(2, '0'),
      )
      .join('');
  return { color, width: 0.55 * Math.pow(Math.max(1, u), 0.55), alpha: 0.35 };
}

const hash2 = (x: number, y: number): number => {
  let h = Math.imul(Math.round(x * 7) ^ 0x9e3779b1, 0x85ebca6b) ^ Math.imul(Math.round(y * 7) + 0x7f4a7c15, 0xc2b2ae35);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  return ((h ^ (h >>> 12)) >>> 0) / 4294967296;
};

/** Boundary material of an enclosed field (absent on an area = hedge). */
type FieldEnclosureMaterial = 'hedge' | 'wall' | 'fence';
export interface HedgeTree {
  center: Vec2;
  radius: number;
}

/** Shared geometry, including enclosed pasture: draw identical edges and their trees once. */
export function fieldHedges(areas: LandArea[], u: number): { lines: Polyline[]; trees: HedgeTree[]; walls: Polyline[]; fences: Polyline[] } {
  const edges = new Map<string, Polyline>(),
    material = new Map<string, FieldEnclosureMaterial>();
  const key = (p: Vec2) => `${p.x},${p.y}`;
  for (const area of areas) {
    if (!(area as LandArea & { enclosed?: boolean }).enclosed) continue;
    const kind = (area as LandArea & { enclosure?: FieldEnclosureMaterial }).enclosure ?? 'hedge';
    for (const ring of [area.poly, ...(area.holes ?? [])]) {
      for (let i = 0; i < ring.length; i++) {
        let a = ring[i],
          b = ring[(i + 1) % ring.length];
        if (a.x > b.x || (a.x === b.x && a.y > b.y)) [a, b] = [b, a];
        if (Math.hypot(b.x - a.x, b.y - a.y) < 0.001) continue;
        edges.set(`${key(a)}|${key(b)}`, [a, b]);
        material.set(`${key(a)}|${key(b)}`, kind);
      }
    }
  }
  const order = (a: Polyline, b: Polyline): number => a[0].x - b[0].x || a[0].y - b[0].y || a[1].x - b[1].x || a[1].y - b[1].y;
  const of = (m: FieldEnclosureMaterial): Polyline[] =>
    [...edges]
      .filter(([k]) => material.get(k) === m)
      .map(([, v]) => v)
      .sort(order);
  const lines = of('hedge'),
    walls = of('wall'),
    fences = of('fence');
  const trees: HedgeTree[] = [];
  const s = Math.max(1, u),
    radius = 1.15 * Math.pow(s, 0.4),
    spacing = Math.pow(s, 0.55);
  for (const [a, b] of lines) {
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    let t = (8 + 10 * hash2(a.x, a.y)) * spacing;
    while (t < length) {
      const x = a.x + ((b.x - a.x) * t) / length,
        y = a.y + ((b.y - a.y) * t) / length;
      const h = hash2(x, y);
      if (h < 0.3) trees.push({ center: { x, y }, radius: radius * (0.75 + 0.6 * h) });
      t += (18 + 28 * hash2(y, x)) * spacing;
    }
  }
  return { lines, trees, walls, fences };
}
