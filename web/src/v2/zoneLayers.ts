/**
 * E27/E33 diagnostic layers and scoped local edits on the displayed world, without the DOM: the outlines of quarters,
 * blocks, parcels, land use, terrain water and biome; the hit test that names the exact object under a point; the
 * land-use paint and the local relief brush, both limited to dry, unfarmed, unbuilt ground. Edits return a new World
 * (the inputs are never mutated) so the page applies them through `applyDirectMapEdit`, which the edit history undoes.
 */
import type { World, Polygon, Vec2, LandArea, LandKind, UrbanLayer } from '../gen/types';
import { paintHeightMasked, type HeightBrush } from './reliefPaint';

export const ZONE_LAYERS = ['quarters', 'blocks', 'parcels', 'landuse', 'terrain', 'biome'] as const;
export type ZoneLayerId = (typeof ZONE_LAYERS)[number];
export const LAND_KINDS: readonly LandKind[] = ['field', 'meadow', 'pasture', 'forest', 'orchard', 'garden', 'marsh', 'commons'];

export type ZoneRef = { kind: 'quarter' | 'block' | 'parcel'; settlement: string; index: number } | { kind: 'landuse'; index: number; land: LandKind } | { kind: 'farm'; index: number } | { kind: 'water'; water: 'sea' | 'lake' } | { kind: 'biome'; biome: string };

export interface ZoneShape {
  layer: ZoneLayerId;
  ring: Polygon;
  holes?: Polygon[];
  ref: ZoneRef;
  tone: string;
  box: [number, number, number, number];
}

const TONES: Record<string, string> = {
  quarter: '#d0368a',
  block: '#e07b00',
  parcel: '#6a6a6a',
  field: '#c9a227',
  meadow: '#7fbf4d',
  pasture: '#a5c96a',
  forest: '#2e7d32',
  orchard: '#8bc34a',
  garden: '#66bb6a',
  marsh: '#4db6ac',
  commons: '#9e9d24',
  farm: '#8d5524',
  sea: '#1e88e5',
  lake: '#42a5f5',
  biome: '#7e57c2',
};

/** Hit priority: the finest object first. */
const PRIORITY: Record<ZoneRef['kind'], number> = { parcel: 0, block: 1, quarter: 2, farm: 3, landuse: 4, water: 5, biome: 6 };

function bbox(ring: Polygon): [number, number, number, number] {
  let x0 = Infinity,
    y0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity;
  for (const p of ring) {
    if (p.x < x0) x0 = p.x;
    if (p.y < y0) y0 = p.y;
    if (p.x > x1) x1 = p.x;
    if (p.y > y1) y1 = p.y;
  }
  return [x0, y0, x1, y1];
}

export function pointInRing(p: Vec2, ring: Polygon): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i],
      b = ring[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

export function pointInShape(p: Vec2, ring: Polygon, holes?: Polygon[]): boolean {
  return pointInRing(p, ring) && !(holes ?? []).some(h => pointInRing(p, h));
}

/** Every urban layer of the map with its settlement key (the main town is `world.urban` when it has no settlement). */
export function urbanLayers(world: World): { key: string; urban: UrbanLayer }[] {
  const out: { key: string; urban: UrbanLayer }[] = [];
  for (const s of world.settlements ?? []) {
    const urban = s.urban ?? (s.main ? world.urban : undefined);
    if (urban) out.push({ key: s.key, urban });
  }
  if (!out.length && world.urban) out.push({ key: 'main', urban: world.urban });
  return out;
}

const shape = (layer: ZoneLayerId, ring: Polygon, ref: ZoneRef, tone: string, holes?: Polygon[]): ZoneShape => ({ layer, ring, holes: holes?.length ? holes : undefined, ref, tone, box: bbox(ring) });

/** The outlines of the enabled layers, finest last so they draw on top. */
export function collectZoneShapes(world: World, layers: ReadonlySet<ZoneLayerId>): ZoneShape[] {
  const out: ZoneShape[] = [];
  if (layers.has('biome')) {
    const s = world.mapSize,
      biome = world.options?.biome ?? 'temperate';
    out.push(
      shape(
        'biome',
        [
          { x: 0, y: 0 },
          { x: s, y: 0 },
          { x: s, y: s },
          { x: 0, y: s },
        ],
        { kind: 'biome', biome },
        TONES.biome,
      ),
    );
  }
  if (layers.has('terrain')) {
    for (const ring of world.terrain.coastline ?? []) if (ring.length > 2) out.push(shape('terrain', ring, { kind: 'water', water: 'sea' }, TONES.sea, world.terrain.islands));
    for (const ring of world.terrain.lakes ?? []) if (ring.length > 2) out.push(shape('terrain', ring, { kind: 'water', water: 'lake' }, TONES.lake));
  }
  if (layers.has('landuse') && world.landuse) {
    world.landuse.areas.forEach((a, index) => a.poly.length > 2 && out.push(shape('landuse', a.poly, { kind: 'landuse', index, land: a.kind }, TONES[a.kind] ?? '#888', a.holes)));
    world.landuse.farmsteads.forEach((f, index) => {
      const lot = f.lot ?? f.yard;
      if (lot && lot.length > 2) out.push(shape('landuse', lot, { kind: 'farm', index }, TONES.farm));
    });
  }
  for (const { key, urban } of urbanLayers(world)) {
    if (layers.has('quarters')) urban.quarters?.forEach((q, index) => q.poly.outer.length > 2 && out.push(shape('quarters', q.poly.outer, { kind: 'quarter', settlement: key, index }, TONES.quarter, q.poly.holes)));
    if (layers.has('blocks')) urban.blocks?.forEach((b, index) => b.length > 2 && out.push(shape('blocks', b, { kind: 'block', settlement: key, index }, TONES.block)));
    if (layers.has('parcels')) urban.parcels?.forEach((p, index) => p.poly.length > 2 && out.push(shape('parcels', p.poly, { kind: 'parcel', settlement: key, index }, TONES.parcel)));
  }
  return out;
}

/** The finest shape under `p` (parcel before block before quarter, farm before field, water, biome). */
export function hitZoneShape(shapes: readonly ZoneShape[], p: Vec2): ZoneShape | undefined {
  let best: ZoneShape | undefined;
  for (const s of shapes) {
    const [x0, y0, x1, y1] = s.box;
    if (p.x < x0 || p.x > x1 || p.y < y0 || p.y > y1) continue;
    if (best && PRIORITY[s.ref.kind] >= PRIORITY[best.ref.kind]) continue;
    if (pointInShape(p, s.ring, s.holes)) best = s;
  }
  return best;
}

/** What stops a local paint: water cells, farm lots, built-up footprints and the urban reserve. */
export interface PaintBlockers {
  water(p: Vec2): boolean;
  blocked(p: Vec2): 'water' | 'farm' | 'town' | undefined;
  farmsNear(p: Vec2, radius: number): number[];
}

export function paintBlockers(world: World): PaintBlockers {
  const t = world.terrain,
    g = t.height;
  const water = (p: Vec2): boolean => {
    const x = Math.floor(p.x / g.cell),
      y = Math.floor(p.y / g.cell);
    if (x < 0 || y < 0 || x >= g.w || y >= g.h) return true;
    return (t.water[y * g.w + x] ?? 0) !== 0;
  };
  const farms = (world.landuse?.farmsteads ?? [])
    .map((f, index) => ({ index, ring: f.lot ?? f.yard }))
    .filter(f => f.ring && f.ring.length > 2)
    .map(f => ({ ...f, box: bbox(f.ring) }));
  const towns = [
    ...urbanLayers(world).flatMap(({ urban }) => [...(urban.footprintH ?? []).map(h => ({ ring: h.outer, holes: h.holes })), ...(urban.footprintH?.length ? [] : (urban.footprint ?? []).map(ring => ({ ring, holes: [] as Polygon[] })))]),
    ...(world.landuse?.reserve ?? []).map(ring => ({ ring, holes: [] as Polygon[] })),
  ]
    .filter(s => s.ring.length > 2)
    .map(s => ({ ...s, box: bbox(s.ring) }));
  const inBox = (p: Vec2, b: [number, number, number, number], m = 0) => p.x >= b[0] - m && p.x <= b[2] + m && p.y >= b[1] - m && p.y <= b[3] + m;
  return {
    water,
    blocked(p) {
      if (water(p)) return 'water';
      if (farms.some(f => inBox(p, f.box) && pointInRing(p, f.ring))) return 'farm';
      if (towns.some(s => inBox(p, s.box) && pointInShape(p, s.ring, s.holes))) return 'town';
      return undefined;
    },
    farmsNear: (p, radius) => farms.filter(f => inBox(p, f.box, radius)).map(f => f.index),
  };
}

export interface LandPaintPlan {
  center: Vec2;
  radius: number;
  /** 'clear' removes land use without adding any. */
  kind: LandKind | 'clear';
  /** The painted outline: the disc shrunk ray by ray before the first water, farm or town. */
  ring: Polygon;
  /** Land-use areas overlapped by the outline; `removed` ones lie wholly inside it. */
  affected: number[];
  removed: number[];
  /** Farms next to the stroke, kept untouched. */
  farms: number[];
  /** Rays cut short by water / farm / town. */
  cut: { water: number; farm: number; town: number };
  refused?: 'water' | 'farm' | 'town' | 'small' | 'no-landuse';
}

const RAYS = 40;

export function planLandPaint(world: World, center: Vec2, radius: number, kind: LandKind | 'clear', blockers = paintBlockers(world)): LandPaintPlan {
  const plan: LandPaintPlan = { center, radius, kind, ring: [], affected: [], removed: [], farms: blockers.farmsNear(center, radius), cut: { water: 0, farm: 0, town: 0 } };
  if (!world.landuse) return { ...plan, refused: 'no-landuse' };
  const atCenter = blockers.blocked(center);
  if (atCenter) return { ...plan, refused: atCenter };
  const step = Math.max(1, Math.min(world.terrain.height.cell / 2, radius / 8));
  for (let k = 0; k < RAYS; k++) {
    const a = (k / RAYS) * Math.PI * 2,
      dx = Math.cos(a),
      dy = Math.sin(a);
    let reach = radius;
    for (let d = step; d <= radius; d += step) {
      const why = blockers.blocked({ x: center.x + dx * d, y: center.y + dy * d });
      if (why) {
        plan.cut[why]++;
        reach = Math.max(0, d - step);
        break;
      }
    }
    plan.ring.push({ x: center.x + dx * reach, y: center.y + dy * reach });
  }
  if (ringArea(plan.ring) < Math.max(25, Math.PI * radius * radius * 0.02)) return { ...plan, refused: 'small' };
  const box = bbox(plan.ring);
  world.landuse.areas.forEach((area, index) => {
    const b = bbox(area.poly);
    if (b[2] < box[0] || b[0] > box[2] || b[3] < box[1] || b[1] > box[3]) return;
    const inside = area.poly.filter(p => pointInRing(p, plan.ring)).length;
    if (inside === area.poly.length) plan.removed.push(index);
    else if (inside > 0 || plan.ring.some(p => pointInShape(p, area.poly, area.holes)) || pointInShape(center, area.poly, area.holes)) plan.affected.push(index);
  });
  return plan;
}

export function ringArea(ring: Polygon): number {
  let s = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) s += ring[j].x * ring[i].y - ring[i].x * ring[j].y;
  return Math.abs(s) / 2;
}

/** The world with the plan applied: overlapped areas get the outline as a hole, covered ones go, the new area is added. */
export function applyLandPaint(world: World, plan: LandPaintPlan): World {
  if (plan.refused || !world.landuse) return world;
  const removed = new Set(plan.removed),
    affected = new Set(plan.affected),
    hole = plan.ring.map(p => ({ ...p }));
  const areas: LandArea[] = [];
  world.landuse.areas.forEach((area, index) => {
    if (removed.has(index)) return;
    areas.push(affected.has(index) ? { ...area, holes: [...(area.holes ?? []), hole] } : area);
  });
  if (plan.kind !== 'clear') areas.push({ kind: plan.kind, poly: hole, ...(plan.kind === 'field' ? { fieldLayout: 'parcel' as const } : {}) });
  return { ...world, landuse: { ...world.landuse, areas } };
}

export interface ReliefStroke {
  center: Vec2;
  radius: number;
  tool: HeightBrush;
  /** Metres for raise/lower, target altitude for level. */
  amount: number;
}

/** Local relief brush: water cells, farm lots and towns keep their altitude; dry land never drops to the sea level. */
export function applyLocalRelief(world: World, stroke: ReliefStroke, original?: Float32Array, blockers = paintBlockers(world)): { world: World; changed: number } {
  const t = world.terrain,
    g = t.height;
  if (g.w !== g.h || !(g.cell > 0)) return { world, changed: 0 };
  const n = g.w,
    span = n * g.cell,
    data = g.data.slice();
  const locked = (i: number) => blockers.blocked({ x: ((i % n) + 0.5) * g.cell, y: (Math.floor(i / n) + 0.5) * g.cell }) !== undefined;
  const changed = paintHeightMasked(data, original ?? g.data, n, stroke.center.x / span, stroke.center.y / span, { radius: stroke.radius / span, softness: 0.6, strength: stroke.amount, target: stroke.amount }, stroke.tool, locked, t.seaLevel + 0.5);
  if (!changed) return { world, changed };
  const slope = new Float32Array(t.slope.data);
  const r = Math.ceil(stroke.radius / g.cell) + 1,
    cx = Math.floor(stroke.center.x / g.cell),
    cy = Math.floor(stroke.center.y / g.cell);
  for (let y = Math.max(0, cy - r); y <= Math.min(n - 1, cy + r); y++)
    for (let x = Math.max(0, cx - r); x <= Math.min(n - 1, cx + r); x++) {
      const dx = (data[y * n + Math.min(n - 1, x + 1)] - data[y * n + Math.max(0, x - 1)]) / (2 * g.cell),
        dy = (data[Math.min(n - 1, y + 1) * n + x] - data[Math.max(0, y - 1) * n + x]) / (2 * g.cell);
      if (t.slope.w === n) slope[y * n + x] = Math.hypot(dx, dy);
    }
  return { world: { ...world, terrain: { ...t, height: { ...g, data }, slope: { ...t.slope, data: slope } } }, changed };
}
