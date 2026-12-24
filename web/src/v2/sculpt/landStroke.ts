/**
 * One stroke of the land-use brush: the ground passed over becomes one area with a slightly irregular edge, cut out of
 * the areas it covers. Water, farm lots and towns are left out of it.
 */
import type { LandArea, LandKind, Polygon, Vec2, World } from '../../gen/types';
import { tryDifference, type PolyH } from '../../gen/geo/bool';
import { marchingSquares } from '../../gen/terrain/contour';
import { windowed } from '../ringWindow';
import { bbox, paintBlockers, pointInRing, ringArea } from '../zoneLayers';

export type LandPaint = LandKind | 'clear';
/** Samples across the brush radius, and the most samples along a side of the stroke. */
const RADIUS_CELLS = 12;
const MAX_SIDE = 700;
/** The edge wanders by up to this share of the radius. */
const EDGE_NOISE = 0.16;

/** Smooth value noise in -1..1, fixed to the ground: strokes side by side share the same wander. */
function wander(x: number, y: number): number {
  const at = (i: number, j: number): number => {
    const h = Math.sin(i * 127.1 + j * 311.7) * 43758.5453;
    return (h - Math.floor(h)) * 2 - 1;
  };
  const i = Math.floor(x),
    j = Math.floor(y),
    u = (x - i) ** 2 * (3 - 2 * (x - i)),
    v = (y - j) ** 2 * (3 - 2 * (y - j));
  return (at(i, j) * (1 - u) + at(i + 1, j) * u) * (1 - v) + (at(i, j + 1) * (1 - u) + at(i + 1, j + 1) * u) * v;
}
function distanceToSegment(px: number, py: number, a: Vec2, b: Vec2): number {
  const dx = b.x - a.x,
    dy = b.y - a.y,
    length = dx * dx + dy * dy,
    t = length ? Math.max(0, Math.min(1, ((px - a.x) * dx + (py - a.y) * dy) / length)) : 0;
  return Math.hypot(px - a.x - t * dx, py - a.y - t * dy);
}
const overlaps = (a: readonly number[], b: readonly number[]): boolean => a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3];

export interface StrokeGrid {
  x: number;
  y: number;
  cell: number;
  w: number;
  h: number;
}
/** Metres inside the stroke at each sample of a grid, negative outside, -Infinity farther than `beyond` from it. The edge
 * wanders a little, fixed to the ground. */
export function strokeDepth(path: readonly Vec2[], radius: number, grid: StrokeGrid, beyond = 0): Float32Array {
  const { cell, w, h } = grid,
    reach = new Float32Array(w * h).fill(Infinity),
    pad = radius * (1 + EDGE_NOISE) + beyond,
    margin = Math.ceil(pad / cell) + 1;
  for (let k = 0; k < path.length; k++) {
    const a = path[Math.max(0, k - 1)],
      b = path[k];
    const left = Math.max(0, Math.floor((Math.min(a.x, b.x) - grid.x) / cell) - margin),
      right = Math.min(w - 1, Math.ceil((Math.max(a.x, b.x) - grid.x) / cell) + margin),
      top = Math.max(0, Math.floor((Math.min(a.y, b.y) - grid.y) / cell) - margin),
      bottom = Math.min(h - 1, Math.ceil((Math.max(a.y, b.y) - grid.y) / cell) + margin);
    for (let j = top; j <= bottom; j++) for (let i = left; i <= right; i++) reach[j * w + i] = Math.min(reach[j * w + i], distanceToSegment(grid.x + i * cell, grid.y + j * cell, a, b));
  }
  return reach.map((distance, at) => {
    if (distance > pad) return -Infinity;
    const x = grid.x + (at % w) * cell,
      y = grid.y + Math.floor(at / w) * cell;
    return radius * (1 + EDGE_NOISE * wander((x / radius) * 2.2, (y / radius) * 2.2)) - distance;
  });
}

/** The ground a stroke through `path` paints, free of water, farm lots and towns. */
export function strokeShapes(world: World, path: readonly Vec2[], radius: number): PolyH[] {
  const pad = radius * (1 + EDGE_NOISE),
    [x0, y0, x1, y1] = bbox(path as Polygon),
    width = x1 - x0 + 2 * pad,
    height = y1 - y0 + 2 * pad,
    cell = Math.max(radius / RADIUS_CELLS, Math.max(width, height) / MAX_SIDE),
    // One empty sample all round closes every contour.
    ox = x0 - pad - cell,
    oy = y0 - pad - cell,
    w = Math.ceil(width / cell) + 3,
    h = Math.ceil(height / cell) + 3,
    blockers = paintBlockers(world),
    inside = strokeDepth(path, radius, { x: ox, y: oy, cell, w, h }).map((depth, at) => (depth > 0 && blockers.blocked({ x: ox + (at % w) * cell, y: oy + Math.floor(at / w) * cell }) ? -cell / 2 : Math.max(-cell, depth)));
  for (let i = 0; i < w; i++) inside[i] = inside[(h - 1) * w + i] = -cell;
  for (let j = 0; j < h; j++) inside[j * w] = inside[j * w + w - 1] = -cell;
  return contourShapes(inside, w, h, cell, ox, oy);
}

/** The closed grounds where a field is positive, holes assigned. */
export function contourShapes(field: Float32Array, w: number, h: number, cell: number, ox: number, oy: number): PolyH[] {
  const rings = marchingSquares(field, w, h, 0, cell, ox, oy)
    .filter(ring => ring.closed && ring.pts.length > 3 && ringArea(ring.pts) > cell * cell * 6)
    .map(ring => ring.pts)
    .sort((a, b) => ringArea(b) - ringArea(a));
  const shapes: PolyH[] = [];
  for (const ring of rings) {
    // Contours never cross: a ring inside the ground of a larger one is a hole of it.
    const around = shapes.find(shape => pointInRing(ring[0], shape.outer) && !shape.holes.some(hole => pointInRing(ring[0], hole)));
    if (around) around.holes.push(ring);
    else shapes.push({ outer: ring, holes: [] });
  }
  return shapes;
}

/** An area without the ground of `shapes`; the area itself when they do not meet or cannot be told apart. */
export function cutArea(area: LandArea, shapes: readonly { shape: PolyH; box: readonly number[] }[]): LandArea[] {
  const box = bbox(area.poly),
    over: PolyH[] = [];
  for (const { shape, box: around } of shapes) {
    if (!overlaps(around, box)) continue;
    const part = windowed(shape, box);
    if (part === 'covers') return [];
    if (part) over.push(part);
  }
  if (!over.length) return [area];
  const cut = tryDifference({ outer: area.poly, holes: area.holes ?? [] }, ...over);
  if (cut.failed) return [area];
  return cut.pieces.map(piece => {
    const strips = area.strips?.flatMap(strip => tryDifference(strip, ...over).pieces.map(part => part.outer)).filter(strip => pointInRing(strip[0], piece.outer));
    return { ...area, poly: piece.outer, holes: piece.holes.length ? piece.holes : undefined, ...(strips ? { strips } : {}) };
  });
}

/** The world with the stroke painted, or undefined when it touched no free ground. */
export function paintLand(world: World, path: readonly Vec2[], radius: number, kind: LandPaint): World | undefined {
  if (!world.landuse) return undefined;
  const shapes = strokeShapes(world, path, radius).map(shape => ({ shape, box: bbox(shape.outer) }));
  if (!shapes.length) return undefined;
  let touched = kind !== 'clear';
  const areas = world.landuse.areas.flatMap(area => {
    const left = cutArea(area, shapes);
    touched ||= left.length !== 1 || left[0] !== area;
    return left;
  });
  if (!touched) return undefined;
  if (kind !== 'clear') for (const { shape } of shapes) areas.push({ kind, poly: shape.outer, ...(shape.holes.length ? { holes: shape.holes } : {}), ...(kind === 'field' ? { fieldLayout: 'parcel' as const } : {}) });
  return { ...world, landuse: { ...world.landuse, areas } };
}
