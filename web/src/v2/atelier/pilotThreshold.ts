import type { PlanDoor, PlanStorey, Point } from '../interiors/contract';
import { alongWall, stretches, wallsOf, type Wall } from '../interiors/walls';
import { delta, dot, nearestWall, roomAt, roomSides, span, step } from './editGeometry';

const CORNER = 0.1;
const BETWEEN_OPENINGS = 0.15;
const CLEAR = 0.6;
const STAIR_LANDING = 0.25;
const MIN_WIDTH = 0.8;
const EPS = 1e-6;
const LIMIT = 6;

/** Project the part of a segment inside a wall-parallel strip onto the wall. */
function project(a: Point, b: Point, low: number, high: number): [number, number] | undefined {
  if (Math.max(a.y, b.y) < low || Math.min(a.y, b.y) > high) return;
  const at = (y: number) => a.x + ((y - a.y) / (b.y - a.y)) * (b.x - a.x);
  const first = a.y < low ? at(low) : a.y > high ? at(high) : a.x;
  const last = b.y < low ? at(low) : b.y > high ? at(high) : b.x;
  return [Math.min(first, last), Math.max(first, last)];
}

/** Find places on a current wall from wallsOf, preserving all existing openings and fittings. */
export function doorCandidates(s: PlanStorey, wall: Wall, anchor?: PlanDoor, walls = wallsOf(s), manualWidth?: number): PlanDoor[] {
  const minimum = manualWidth ?? MIN_WIDTH;
  if (wall.loose || s.wall === 0 || wall.length + EPS < minimum + 2 * CORNER) return [];

  const current = walls.find(w => w.outer === wall.outer && !w.loose && span(w.a, wall.a) < EPS && span(w.b, wall.b) < EPS);
  if (!current) return [];

  const inside = current.outer ? current.thick : current.thick / 2;
  const outside = current.outer ? 0 : current.thick / 2;
  const local = (p: Point): Point => {
    const offset = delta(p, wall.a);
    return { x: dot(offset, wall.along), y: dot(offset, wall.inward) };
  };
  const cuts: Wall['openings'] = [];
  const reserve = (from: number, to: number, margin: number) => {
    from = Math.max(0, from - margin);
    to = Math.min(wall.length, to + margin);
    if (from < to) cuts.push({ from, to });
  };
  const low = -outside - CLEAR;
  const high = inside + CLEAR;
  reserve(0, CORNER, 0);
  reserve(wall.length - CORNER, wall.length, 0);
  for (const { from, to } of [...wall.openings, ...current.openings]) reserve(from, to, BETWEEN_OPENINGS);
  // An opening hung on a neighbouring wall can still meet this threshold.
  for (const { at, along, width } of [...s.doors, ...s.windows]) {
    const range = project(local(step(at, along, -width / 2)), local(step(at, along, width / 2)), low, high);
    if (range) reserve(...range, BETWEEN_OPENINGS);
  }
  const reserveOutline = (outline: Point[]) => {
    const ring = outline.map(local);
    let from = Infinity;
    let to = -Infinity;
    for (const [i, a] of ring.entries()) {
      const range = project(a, ring[(i + 1) % ring.length], low, high);
      if (range) {
        from = Math.min(from, range[0]);
        to = Math.max(to, range[1]);
      }
    }
    reserve(from, to, EPS);
  };
  for (const { outline } of [...(s.furniture ?? []), ...s.hearths, ...s.stairs]) reserveOutline(outline);
  for (const { foot, head } of s.stairs) {
    for (const point of [foot, head]) {
      const { x, y } = local(point);
      const distance = Math.max(0, low - y, y - high);
      if (distance < STAIR_LANDING) reserve(x, x, Math.sqrt(STAIR_LANDING ** 2 - distance ** 2) + EPS);
    }
  }
  for (const other of walls) {
    if (other === current) continue;
    const outerFace = other.outer ? 0 : -other.thick / 2;
    const innerFace = other.outer ? other.thick : other.thick / 2;
    reserveOutline([alongWall(other, 0, outerFace), alongWall(other, other.length, outerFace), alongWall(other, other.length, innerFace), alongWall(other, 0, innerFace)]);
  }
  // Cutting at every boundary inside either landing leaves stretches whose
  // whole threshold has the room membership of a point in its middle.
  for (const { outline } of s.rooms) {
    const ring = outline.map(local);
    for (const [i, a] of ring.entries()) {
      const b = ring[(i + 1) % ring.length];
      for (const range of [project(a, b, low + EPS, -outside - EPS), project(a, b, inside + EPS, high - EPS)])
        if (range) reserve(...range, EPS);
    }
  }
  const free = stretches({ ...wall, openings: cuts.sort((a, b) => a.from - b.from) }, () => true);
  const wanted = anchor ? local(anchor.at).x : wall.length / 2;
  const along = anchor && dot(anchor.along, wall.along) < 0 ? step({ x: 0, y: 0 }, wall.along, -1) : wall.along;
  const widths = manualWidth === undefined ? new Set([anchor?.width ?? 0.9, 0.9, MIN_WIDTH]) : [manualWidth];
  const result: PlanDoor[] = [];
  for (const width of widths) {
    if (!Number.isFinite(width) || width < minimum) continue;
    const positions = free.flatMap(([from, to]) => {
      if (to - from + EPS < width) return [];
      const middle = (from + to) / 2;
      const left = Math.min(middle, from + width / 2);
      const right = Math.max(middle, to - width / 2);
      return [Math.max(left, Math.min(wanted, right)), middle, left, right];
    });
    const seen = new Set<number>();
    for (const position of positions.sort((a, b) => Math.abs(a - wanted) - Math.abs(b - wanted))) {
      const key = Math.round(position / EPS);
      if (seen.has(key)) continue;
      seen.add(key);
      const [a, b] = roomSides(s.rooms, wall, position);
      if (a < 0 || roomAt(s.rooms, alongWall(wall, position, inside + CLEAR / 2)) !== a || roomAt(s.rooms, alongWall(wall, position, -outside - CLEAR / 2)) !== b) continue;
      result.push({ at: alongWall(wall, position), along: { ...along }, width, rooms: [a, b < 0 ? null : b], front: false });
      if (result.length === LIMIT) return result;
    }
  }
  return result;
}

/** Hover, drop and move must agree. Keep the requested width and the
 * selected face, including when a neighbouring wall has more free space. */
export function manualThreshold(s: PlanStorey, walls: Wall[], at: Point, width: number, reach: number, interiorOnly: boolean) {
  const nearest = nearestWall(walls, at, w => !w.loose && !(interiorOnly && w.outer), reach);
  if (!nearest) return;
  const { wall, along } = nearest;
  const anchor: PlanDoor = { at: alongWall(wall, along), width, along: wall.along, rooms: [-1, null], front: false };
  const candidate = doorCandidates(s, wall, anchor, walls, width)[0];
  if (!candidate || span(candidate.at, anchor.at) > Math.max(0.45, width/2 + CORNER) + EPS) return { wall, anchor };
  return { wall, anchor, candidate };
}
