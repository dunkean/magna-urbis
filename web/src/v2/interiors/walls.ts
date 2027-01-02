/** The walls of a storey, read from the outlines of its rooms, with the openings each one holds. */
import { polygonArea } from '../../gen/core/geom';
import { ARCH, OUTER_WALL, PARTITION, type InteriorPlan, type PlanDoor, type PlanStorey, type PlanWindow, type Point } from './contract';

export interface Opening {
  /** Distances (m) from the start of the wall. */
  from: number;
  to: number;
  door?: PlanDoor;
  window?: PlanWindow;
}
export interface Wall {
  a: Point;
  b: Point;
  length: number;
  /** Unit vector from `a` to `b`, and the one that points into the house. */
  along: Point;
  inward: Point;
  /** On the outline of the building: its thickness lies inside. A partition is astride its line. */
  outer: boolean;
  loose?: boolean;
  thick: number;
  openings: Opening[];
}
const NEAR = 0.06;
/** An arch has no leaf: nothing to open or to shut. */
export const isArch = (door: PlanDoor): boolean => !!door.arch || !!door.open || door.width > ARCH;

export function wallsOf(storey: PlanStorey): Wall[] {
  if (storey.wall === 0) return [];
  const edges = storey.rooms.flatMap(({ outline }, room) => {
    const turn = polygonArea(outline) > 0 ? 1 : -1;
    return outline.flatMap((a, i) => {
      const b = outline[(i + 1) % outline.length],
        length = Math.hypot(b.x - a.x, b.y - a.y);
      if (length < 1e-3) return [];
      const along = { x: (b.x - a.x) / length, y: (b.y - a.y) / length };
      return [{ room, a, b, length, along, inward: { x: -along.y * turn, y: along.x * turn } }];
    });
  });
  const walls: Wall[] = [];
  for (const edge of edges) {
    const { a, along, length, room } = edge,
      shared: [number, number][] = [],
      put = (from: number, to: number, outer: boolean): void => {
        const at = (s: number): Point => ({ x: a.x + along.x * s, y: a.y + along.y * s });
        if (to - from > 0.02) walls.push({ a: at(from), b: at(to), length: to - from, along, inward: edge.inward, outer, thick: outer ? (storey.wall ?? OUTER_WALL) : (storey.partition ?? PARTITION), openings: [] });
      };
    for (const other of edges) {
      if (other.room === room) continue;
      // Along this edge, and beside it.
      const place = (p: Point): [number, number] => [(p.x - a.x) * along.x + (p.y - a.y) * along.y, (p.x - a.x) * along.y - (p.y - a.y) * along.x],
        [s, u] = place(other.a),
        [t, v] = place(other.b);
      if (Math.abs(along.x * other.along.y - along.y * other.along.x) > 0.05 || Math.max(Math.abs(u), Math.abs(v)) > NEAR + 0.05 * other.length) continue;
      const from = Math.max(0, Math.min(s, t)),
        to = Math.min(length, Math.max(s, t));
      if (to - from < 0.02) continue;
      const off = u + ((v - u) * ((from + to) / 2 - s)) / (t - s);
      if (Math.abs(off) > NEAR) continue;
      shared.push([from, to]);
      const { zone } = storey.rooms[room];
      if (room < other.room && (zone === undefined || zone !== storey.rooms[other.room].zone)) put(from, to, false);
    }
    shared.sort((p, q) => p[0] - q[0]);
    let done = 0;
    for (const [from, to] of [...shared, [length, length] as const]) {
      put(done, from, true);
      done = Math.max(done, to);
    }
  }
  const hang = (at: Point, width: number, inside: boolean, opening: Omit<Opening, 'from' | 'to'>): void => {
    let best: Wall | undefined,
      least = 0.35,
      place = 0;
    for (const wall of walls) {
      if (wall.outer === inside) continue;
      const s = (at.x - wall.a.x) * wall.along.x + (at.y - wall.a.y) * wall.along.y,
        beyond = Math.max(0, -s, s - wall.length),
        d = Math.abs((at.x - wall.a.x) * wall.along.y - (at.y - wall.a.y) * wall.along.x) + beyond;
      if (d < least) [best, least, place] = [wall, d, s];
    }
    best?.openings.push({ from: Math.max(0, place - width / 2), to: Math.min(best.length, place + width / 2), ...opening });
  };
  for (const door of storey.doors) hang(door.at, door.width, door.rooms[1] !== null, { door });
  for (const window of storey.windows) hang(window.at, window.width, false, { window });
  for (const wall of walls) wall.openings.sort((p, q) => p.from - q.from);
  for (const { a, b } of storey.looseWalls ?? []) {
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    if (length < 0.001) continue;
    const along = { x: (b.x - a.x) / length, y: (b.y - a.y) / length };
    walls.push({ a, b, length, along, inward: { x: -along.y, y: along.x }, outer: false, loose: true, thick: storey.partition ?? PARTITION, openings: [] });
  }
  return walls;
}
/** The full stretches of a wall, between the openings that `cut` it. */
export function stretches(wall: Wall, cut: (opening: Opening) => boolean): [number, number][] {
  const out: [number, number][] = [];
  let done = 0;
  for (const opening of wall.openings)
    if (cut(opening)) {
      if (opening.from > done) out.push([done, opening.from]);
      done = Math.max(done, opening.to);
    }
  if (done < wall.length) out.push([done, wall.length]);
  return out;
}
export const alongWall = ({ a, along, inward }: Wall, s: number, inside = 0): Point => ({ x: a.x + along.x * s + inward.x * inside, y: a.y + along.y * s + inward.y * inside });
const middle = (ring: readonly Point[]): Point => ({ x: ring.reduce((s, p) => s + p.x, 0) / ring.length, y: ring.reduce((s, p) => s + p.y, 0) / ring.length });
/** A part of a building the plan puts rooms in, or lays out as a terrace or a basin; a kiln or a shed beside it may have none. */
export const isPlanned = (outline: readonly Point[], plan: InteriorPlan): boolean =>
  plan.storeys[plan.ground ?? 0].rooms.some(
    room => room.outline === outline || (outline.length === room.outline.length && outline.every((p, i) => p.x === room.outline[i].x && p.y === room.outline[i].y)) || insideRing(outline, middle(room.outline)) || insideRing(room.outline, middle(outline)),
  ) || !!plan.storeys[plan.ground ?? 0].grounds?.some(({ outline: ring }) => insideRing(outline, middle(ring)));
export const insideRing = (ring: readonly Point[], p: Point): boolean => {
  let inside = false;
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  });
  return inside;
};
