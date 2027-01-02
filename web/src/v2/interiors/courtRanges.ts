// The city and the workshop must submit the same wall outlines to the solver.
import { bbox, dist, netPolygonArea, polygonArea } from '../../gen/core/geom';
import { fromGeom, toGeom } from '../../gen/geo/bool';
import { isSimple } from '../../gen/geo/poly';
import { orientedBox } from '../../render/city3d/roofGeometry';
import polygonClipping from '../../vendor/polygonClipping';
import type { Point } from './contract';
import type { Shape } from '../atelier/types';

export const shape = (outer: Point[]): Shape => ({ outer, holes: [] });
const size = (pieces: Shape[]): number => pieces.reduce((sum, s) => sum + netPolygonArea(s.outer, s.holes), 0);

// Solver cuts are floating point. Snapping each room separately to the editor grid
// would create hairline gaps along oblique walls and at T-junctions.
type Geom = ReturnType<typeof toGeom>;
export function clip(a: Shape[], b: Shape[], op: 'intersection' | 'difference' | 'xor' | 'union'): Shape[] {
  const operation = polygonClipping[op] as (a: Geom, b: Geom) => Geom;
  const left = toGeom(a),
    right = toGeom(b);
  let result: Geom;
  try {
    result = operation(left, right);
  } catch (error) {
    // At an oblique room boundary a computed intersection can differ from
    // the slab edge by a few ulps. Retry just that failed sweep on a shared
    // micrometre lattice. Do not snap the plan or discard stairwell holes.
    if (!(error instanceof Error && /^Unable to (complete output ring|find segment)/.test(error.message))) throw error;
    const scale = 1e6;
    const grid = (g: Geom): Geom => g.map(poly => poly.map(ring => ring.map(([x, y]) => [Math.round(x * scale), Math.round(y * scale)])));
    result = operation(grid(left), grid(right)).map(poly => poly.map(ring => ring.map(([x, y]) => [x / scale, y / scale])));
  }
  return fromGeom(result, Number.MIN_VALUE, false, true);
}

// Extend the four actual courtyard corners out to the facade, along
// the court's long axis. Follow the real courtyard edge between corners:
// a chord via the centre would cross the walls of an L-shaped courtyard.
function courtWings(s: Shape, court: Point[]): Shape[] | undefined {
  const box = orientedBox(court);
  if (!box || box.halfWidth < 1e-5) return;
  const { center, axis, half, halfWidth } = box;
  const across = { x: -axis.y, y: axis.x };
  const corners = court.map(p => {
    const x = p.x - center.x,
      y = p.y - center.y;
    return { p, u: (x * axis.x + y * axis.y) / half, v: (x * across.x + y * across.y) / halfWidth };
  });
  const corner = (i: number, j: number) => {
    const score = (c: (typeof corners)[number]) => i * c.u + j * c.v;
    return corners.reduce((a, b) => (score(a) >= score(b) ? a : b)).p;
  };
  const winding = polygonArea(court) > 0 ? 1 : -1;
  const span = 2 * Math.max(...s.outer.map(p => dist(p, center))) + 1;
  const wings: Shape[] = [];
  let middle = [s];
  for (const sign of [-1, 1]) {
    const a = corner(-1, sign),
      b = corner(1, sign);
    if (a === b) return;
    const edge = (p: Point, side: number, far = 0) => ({ x: p.x + span * (side * axis.x + far * across.x), y: p.y + span * (side * axis.y + far * across.y) });
    const chain = [a];
    const step = -sign * winding;
    for (let k = court.indexOf(a); court[k] !== b;) {
      k = (k + step + court.length) % court.length;
      chain.push(court[k]);
    }
    const mask = [shape([edge(a, -1), ...chain, edge(b, 1), edge(b, 1, sign), edge(a, -1, sign)])];
    const wing = clip(middle, mask, 'intersection');
    if (wing.length !== 1 || wing[0].holes.length >= s.holes.length) return;
    wings.push(wing[0]);
    middle = clip(middle, mask, 'difference');
  }
  const split = [...wings, ...middle];
  if (middle.length !== 2 || split.some(p => p.holes.length >= s.holes.length || netPolygonArea(p.outer, p.holes) < 1 || !isSimple(p.outer))) return;
  if (Math.abs(size(split) - netPolygonArea(s.outer, s.holes)) > 1e-5) return;
  return split;
}

export function ranges(s: Shape): Shape[] {
  if (!s.holes.length) return [s];
  const h = s.holes[0];
  const { minX, minY, maxX, maxY } = bbox(s.outer);
  const hole = bbox(h);
  // Four ranges for a rectangular court. For a curved or oblique court a cut
  // through the middle avoids slivers at tangencies. Each cut opens at least one hole.
  const square = h.length === 4 && h.every((p, i) => p.x === h[(i + 1) % 4].x || p.y === h[(i + 1) % 4].y);
  if (!square) {
    // Re-entrant or multi-court sites can cross the chosen seams. The
    // through-cut below still opens the courtyard without losing any land.
    let wings: Shape[] | undefined;
    try {
      wings = courtWings(s, h);
    } catch {
      /* retry with the axial cut */
    }
    if (wings) return wings.flatMap(ranges);
  }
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
