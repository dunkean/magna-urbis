import { polygonArea } from '../../gen/core/geom';
import { distToSeg } from '../../gen/geo/poly';
import { lpoly, polyInside, splitByChord } from '../../gen/geo/split';
import { OUTER_WALL, PARTITION, type PlanDoor, type PlanRoom, type PlanWindow } from '../interiors/contract';
import { alongWall, insideRing, wallsOf, type Wall } from '../interiors/walls';
import { area } from './geometry';
import { clip } from './planFootprint';
import type { PlanStorey, Point } from './types';

export const delta = (a: Point, b: Point): Point => ({ x: a.x - b.x, y: a.y - b.y });
export const dot = (a: Point, b: Point): number => a.x * b.x + a.y * b.y;
export const step = (a: Point, v: Point, t = 1): Point => ({ x: a.x + v.x * t, y: a.y + v.y * t });
export const span = (a: Point, b: Point): number => Math.hypot(a.x - b.x, a.y - b.y);
export const normalOf = ({ x, y }: Point): Point => ({ x: -y, y: x });
export const shapeOf = (outer: Point[]) => ({ outer, holes: [] });
export const roomAt = (rooms: PlanRoom[], p: Point): number => rooms.findIndex(({ outline }) => insideRing(outline, p));
export type Opening = PlanDoor | PlanWindow;
export const isDoor = (opening: Opening): opening is PlanDoor => 'rooms' in opening;
export const items = (storey: PlanStorey): Opening[] => [...storey.doors, ...storey.windows];

export function splitOutline(outline: Point[], origin: Point, axis: Point, probe: Point): [Point[], Point[]] | undefined {
  const ring = polygonArea(outline) >= 0 ? outline : [...outline].reverse(),
    normal = normalOf(axis),
    signed = (p: Point) => dot(delta(p, origin), normal),
    along = (p: Point) => dot(delta(p, origin), axis);
  const hits: number[] = [];
  for (const [i, a] of ring.entries()) {
    const b = ring[(i + 1) % ring.length],
      da = signed(a),
      db = signed(b);
    if (Math.abs(da) < 1e-8) hits.push(along(a));
    if ((da < -1e-8 && db > 1e-8) || (da > 1e-8 && db < -1e-8)) hits.push(along(step(a, delta(b, a), da / (da - db))));
  }
  hits.sort((a, b) => a - b);
  const unique = hits.filter((t, i) => !i || t - hits[i - 1] > 1e-7),
    wanted = along(probe);
  let nearest: [number, number] | undefined,
    best = Infinity;
  for (let i = 1; i < unique.length; i++) {
    const a = unique[i - 1],
      b = unique[i],
      distance = Math.max(a - wanted, wanted - b, 0);
    if (distance < best && insideRing(ring, step(origin, axis, (a + b) / 2))) {
      nearest = [a, b];
      best = distance;
    }
  }
  if (!nearest) return;
  const cut = splitByChord(
    lpoly(ring, 0),
    nearest.map(t => step(origin, axis, t)),
    1,
    0.0001,
  );
  if (!cut || cut.some(p => Math.abs(polygonArea(p.pts)) < 0.35)) return;
  return [cut[0].pts, cut[1].pts];
}

export const jointOutline = (a: PlanRoom, b: PlanRoom): Point[] | undefined => {
  const joined = clip([shapeOf(a.outline), shapeOf(b.outline)], [], 'union');
  if (joined.length === 1 && !joined[0].holes.length) return joined[0].outer;
};

export function roomSides(rooms: PlanRoom[], wall: Wall, position = wall.length / 2): [number, number] {
  for (const d of [0.025, 0.06, 0.1]) {
    const a = roomAt(rooms, alongWall(wall, position, d)),
      b = wall.outer ? -1 : roomAt(rooms, alongWall(wall, position, -d));
    if (a >= 0 && ((b >= 0 && a !== b) || wall.outer)) return [a, b];
  }
  return [-1, -1];
}

export function nearestWall(walls: readonly Wall[], p: Point, accept: (wall: Wall) => boolean, max: number) {
  let nearest: { wall: Wall; along: number } | undefined;
  for (const wall of walls) {
    if (!accept(wall)) continue;
    const along = Math.max(0, Math.min(wall.length, dot(delta(p, wall.a), wall.along))),
      distance = span(p, alongWall(wall, along));
    if (distance <= max && (!nearest || distance < max)) {
      nearest = { wall, along };
      max = distance;
    }
  }
  return nearest;
}

export const openingDistance = (opening: Opening, p: Point): number => distToSeg(p, step(opening.at, opening.along, -opening.width / 2), step(opening.at, opening.along, opening.width / 2));

export function openingAt(opening: Opening, rooms: PlanRoom[], wall: Wall, along: number): Opening | undefined {
  const [a, b] = roomSides(rooms, wall, along);
  if (a < 0 || (!wall.outer && b < 0)) return;
  const at = alongWall(wall, along),
    axis = dot(opening.along, wall.along) < 0 ? step({ x: 0, y: 0 }, wall.along, -1) : wall.along;
  if (isDoor(opening)) {
    const sides: PlanDoor['rooms'] = b < 0 ? [a, null] : opening.rooms[0] === b ? [b, a] : [a, b];
    const door = { ...opening, at, along: axis, rooms: sides, front: wall.outer && opening.front };
    if (!wall.outer) delete door.courtDoor;
    return door;
  }
  return { ...opening, at, along: axis, room: a };
}

export function recalculate(storey: PlanStorey, walls: readonly Wall[]): PlanRoom[] {
  const wallsArea = storey.rooms.map(() => 0);
  const external = storey.rooms.map(() => 0);
  for (const wall of walls) {
    const [a, b] = roomSides(storey.rooms, wall);
    if (a >= 0 && wall.outer) external[a] += wall.length;
    if (a >= 0) wallsArea[a] += wall.length * (wall.outer ? (storey.wall ?? OUTER_WALL) : PARTITION / 2);
    if (b >= 0) wallsArea[b] += (wall.length * PARTITION) / 2;
  }
  return storey.rooms.map((room, i) => {
    const ring = room.outline;
    const gross = Math.abs(polygonArea(ring));
    // Four wall strips overlap at their corners. In a tiny detached
    // building, subtracting them twice can erase most of the usable area.
    if (storey.checkedAccess && external[i] && ring.length === 4) {
      const w = span(ring[0], ring[1]),
        h = span(ring[1], ring[2]);
      if (Math.abs(gross - w * h) < 1e-6 && Math.abs(external[i] - 2 * (w + h)) < 1e-6 && Math.abs(w - span(ring[2], ring[3])) < 1e-6 && Math.abs(h - span(ring[3], ring[0])) < 1e-6) {
        const margin = 2 * (storey.wall ?? OUTER_WALL);
        return { ...room, area: Math.max(0, w - margin) * Math.max(0, h - margin) };
      }
    }
    return { ...room, area: Math.max(0, gross - wallsArea[i]) };
  });
}

export function fits(storey: PlanStorey, outline: Point[]): boolean {
  if (storey.rooms.some(room => polyInside(room.outline, outline))) return true;
  const zones = new Map<number, Point[][]>();
  for (const { outline: ring, zone } of storey.rooms) if (zone !== undefined) zones.set(zone, [...(zones.get(zone) ?? []), ring]);
  const covered = (rings: Point[][]): boolean => clip([shapeOf(outline)], rings.map(shapeOf), 'difference').every(shape => area(shape) < 0.0001);
  if (!storey.rooms.length && storey.wall === 0) return covered(storey.grounds?.map(x => x.outline) ?? []);
  return [...zones.values()].some(rings => rings.length > 1 && covered(rings));
}

export function overlaps(a: Point[], b: Point[]): boolean {
  if (
    [0, 1].some(axis => {
      const before = a.map(axis ? p => p.y : p => p.x),
        after = b.map(axis ? p => p.y : p => p.x);
      return Math.max(...before) <= Math.min(...after) || Math.max(...after) <= Math.min(...before);
    })
  )
    return false;
  return clip([shapeOf(a)], [shapeOf(b)], 'intersection').some(shape => area(shape) > 0.005);
}

export const withoutOpenings = (storey: PlanStorey): Wall[] => wallsOf({ ...storey, looseWalls: undefined, doors: [], windows: [] });
