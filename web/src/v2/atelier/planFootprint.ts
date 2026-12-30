/** A MU body/room has a single ring. Keep the drawn wings when they are disjoint,
 * dissolve overlaps, and give the solver adjoining ranges around each courtyard. */
import { bbox, dist, lerp, polygonArea } from '../../gen/core/geom';
import { fromGeom, toGeom } from '../../gen/geo/bool';
import polygonClipping from '../../vendor/polygonClipping';
import { area, combine, has, valid } from './geometry';
import type { Level, Part, PlanStorey, Point, Shape } from './types';

export const shape = (outer: Point[]): Shape => ({ outer, holes: [] });
export const size = (pieces: Shape[]): number => pieces.reduce((sum, s) => sum + area(s), 0);

// Solver cuts are floating point. Snapping each room separately to the editor grid
// would create hairline gaps along oblique walls and at T-junctions.
type Geom = ReturnType<typeof toGeom>;
export function clip(a: Shape[], b: Shape[], op: 'intersection' | 'difference' | 'xor' | 'union'): Shape[] {
  const operation = polygonClipping[op] as (a: Geom, b: Geom) => Geom;
  const left = toGeom(a), right = toGeom(b);
  let result: Geom;
  try {
    result = operation(left, right);
  } catch (error) {
    // At an oblique room boundary a computed intersection can differ from
    // the slab edge by a few ulps. Retry just that failed sweep on a shared
    // micrometre lattice. Do not snap the plan or discard stairwell holes.
    if (!(error instanceof Error && error.message.startsWith('Unable to complete output ring'))) throw error;
    const scale = 1e6;
    const grid = (g: Geom): Geom => g.map(poly => poly.map(ring => ring.map(([x, y]) => [Math.round(x * scale), Math.round(y * scale)])));
    result = operation(grid(left), grid(right)).map(poly => poly.map(ring => ring.map(([x, y]) => [x / scale, y / scale])));
  }
  return fromGeom(result, Number.MIN_VALUE, false, true);
}

export function ranges(s: Shape): Shape[] {
  if (!s.holes.length) return [s];
  const h = s.holes[0];
  const { minX, minY, maxX, maxY } = bbox(s.outer);
  const hole = bbox(h);
  // Four ranges for a rectangular court. For a curved or oblique court a cut
  // through the middle avoids slivers at tangencies. Each cut opens at least one hole.
  const square = h.length === 4 && h.every((p, i) => p.x === h[(i + 1) % 4].x || p.y === h[(i + 1) % 4].y);
  const cuts = square ? [hole.minX, hole.maxX] : [(hole.minX + hole.maxX) / 2];
  return [...cuts, maxX].flatMap((right, i) => {
    const left = cuts[i - 1] ?? minX;
    const strip = shape([
      { x: left, y: minY },
      { x: right, y: minY },
      { x: right, y: maxY },
      { x: left, y: maxY },
    ]);
    const pieces = clip([s], [strip], 'intersection');
    if (pieces.some(p => p.holes.length >= s.holes.length)) throw new Error('Impossible de découper la cour.');
    return pieces.flatMap(ranges);
  });
}

// A khan's polygonal towers can touch the wings at one vertex.
// Their union pinches at that vertex and has no single valid contour.
// Keep the original cells only if their interiors are provably disjoint.
export function floorLand(parts: Part[]): Shape[] {
  try {
    return parts.length ? combine(parts, [], 'union') : [];
  } catch (error) {
    if (parts.length < 2 || !parts.every(valid)) throw error;
    for (let i=1; i<parts.length; i++) {
      if (size(clip([parts[i]], parts.slice(0,i), 'intersection')) > 1e-7) throw error;
    }
    return parts;
  }
}

// Test connected floor masses, not individual parts. A projecting window
// or a bridge joined to a supported wing can legitimately have no base.
export function lacksSupport(upper: Shape[], lower: Shape[], landings: Point[] = []) {
  return upper.some(part => !landings.some(p => has(part,p) && lower.some(base=>has(base,p))) &&
    (!lower.length || size(clip([part], lower, 'intersection')) < 1e-5));
}

export function footprint({ parts }: Level) {
  const land = floorLand(parts);
  const wings = Math.abs(size(parts) - size(land)) < 1e-7 ? parts : land;
  return footprintOf(land, wings);
}

export function footprintOf(land: Shape[], wings: (Shape & Pick<Part, 'program' | 'extra'>)[] = land) {
  const rangesByWing = wings.flatMap(wing => ranges(wing).map(({ outer }) => ({ outer, program: wing.program, extra: wing.extra ?? 0 })));
  const bodies = rangesByWing.map(r => r.outer);
  const programs = rangesByWing.map(r => r.program);
  const heights = rangesByWing.map(r => r.extra);
  // The longest exterior wall, never a seam between two bodies or a courtyard.
  const walls = land.flatMap(({ outer }) =>
    outer.map((a, i) => {
      const b = outer[(i + 1) % outer.length];
      return { at: lerp(a, b, 0.5), length: dist(a, b) };
    }),
  );
  const entrance = walls.sort((a, b) => b.length - a.length)[0]?.at;
  return { land, bodies, entrance, programs, heights };
}

export type Footprint = ReturnType<typeof footprint>;

/** Compare actual polygons (including the voids), not just the sum of room areas.
 * Sites and halls can deliberately lay a terrace, basin or stage instead of rooms. */
export function fits(storey: PlanStorey, land: Shape[]): boolean {
  const rooms = storey.rooms.map(room => shape(room.outline));
  if (!rooms.length || !rooms.every(valid)) return false;
  const grounds = (storey.grounds ?? []).map(item => shape(item.outline));
  const tolerance = 1e-6 * Math.max(1, rooms.length);
  const covered = [...rooms, ...grounds];
  try {
    if (size(clip(covered, land, 'xor')) > tolerance) return false;
  } catch {
    // At an oblique facade two partition cuts can differ by one ULP.
    // Retry just the coverage test on a nanometre grid. Still check
    // the original, unsnapped room areas for overlap below.
    const snap = (p:Point) => ({x:Math.round(p.x*1e9)/1e9, y:Math.round(p.y*1e9)/1e9});
    const rounded = (p:Shape) => ({outer:p.outer.map(snap),holes:p.holes.map(h=>h.map(snap))});
    if (size(clip(covered.map(rounded),land.map(rounded),'xor')) > tolerance) return false;
  }
  // Even when their union is correct, rooms must not overlap one another.
  const net = grounds.length ? size(clip(rooms, land, 'intersection')) : size(land);
  return size(rooms) <= net + tolerance;
}

/** Never draw a bridge across an explicitly cut void, even for an arena or a pool. */
export function contained(outline: Point[], land: Shape[]): boolean {
  if (!land.length || !(Math.abs(polygonArea(outline)) > 1e-8)) return false;
  // Furniture and stair checks commonly share a rectangular floor. In a
  // convex rectangle containment of every vertex also proves every edge.
  // Keep the clipping tolerance for anything just beyond the boundary.
  if (land.length === 1 && !land[0].holes.length && land[0].outer.length === 4) {
    const [a, b, c, d] = land[0].outer;
    if (a.x !== c.x && a.y !== c.y &&
        ((a.x === b.x && b.y === c.y && c.x === d.x && d.y === a.y) ||
         (a.y === b.y && b.x === c.x && c.y === d.y && d.x === a.x))) {
      const { minX, maxX, minY, maxY } = bbox(land[0].outer);
      if (outline.every(p => p.x >= minX && p.x <= maxX && p.y >= minY && p.y <= maxY)) return true;
    }
  }
  try {
    return size(clip([shape(outline)], land, 'difference')) < 1e-7;
  } catch {
    // Drop an unrepresentable fitting rather than the rest of the building.
    return false;
  }
}
