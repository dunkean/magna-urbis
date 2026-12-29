/** A single occupied house. Distances are physical map metres, including the collision skin. */
import { difference } from '../../gen/geo/bool';
import { WALK_RADIUS, sweep, type Hit } from '../../render/world/terrain3dCollisions';
import type { House } from './card';
import type { InteriorPlan, PlanStorey, Point } from './contract';
import { fittingLook } from './furniture';
import { floorAt, houseModelSteps, rgb, stairRun, storeyHeights, treadCount, type HouseConstruction, type HouseModel } from './model';
import { alongWall, insideRing, stretches, wallsOf } from './walls';

const RADIUS = 0.2;
type Stair = PlanStorey['stairs'][number];
type Flight = NonNullable<ReturnType<typeof stairRun>> & { stair: Stair; lower: number };
type Edge = [Point, Point];
const along = (p: Point, f: Flight) => (p.x - f.stair.foot.x) * f.ux + (p.y - f.stair.foot.y) * f.uy;
const across = (p: Point, f: Flight) => (p.y - f.stair.foot.y) * f.ux - (p.x - f.stair.foot.x) * f.uy;

function barriers(storey: PlanStorey, plan: InteriorPlan, up: Flight[], down: Flight[]): Edge[] {
  const edges: Edge[] = [];
  function solid(outline: Point[]) {
    outline.forEach((p, i) => edges.push([p, outline[(i + 1) % outline.length]]));
  }
  for (const wall of wallsOf(storey)) {
    const outer = wall.outer ? 0 : -wall.thick / 2,
      inner = outer + wall.thick;
    for (const [a, b] of stretches(wall, o => !!o.door && (!wall.outer || (storey === plan.storeys[0] && o.door.front)))) solid([alongWall(wall, a, outer), alongWall(wall, b, outer), alongWall(wall, b, inner), alongWall(wall, a, inner)]);
  }
  for (const { outline } of storey.hearths) solid(outline);
  const look = fittingLook(plan);
  for (const { kind, outline } of storey.furniture ?? []) if (look(kind).height >= 0.5) solid(outline);
  // Only the two landings admit a walker. On an intermediate floor the same well may serve both directions.
  for (const f of [...up, ...down]) {
    const [a, b, c, d] = f.ring(f.from, f.to);
    edges.push([a, b], [c, d]);
    if (!up.some(other => sameFlight(f.stair, other.stair))) edges.push([a, d]);
    if (!down.some(other => sameFlight(f.stair, other.stair))) edges.push([b, c]);
  }
  return edges;
}

const sameFlight = (a: Stair, b: Stair): boolean => Math.hypot(a.foot.x - b.foot.x, a.foot.y - b.foot.y) < 0.02 && Math.hypot(a.head.x - b.head.x, a.head.y - b.head.y) < 0.02;

/** Same continuous capsule sweep as outdoors. Slide along the first contact, including the ends of door jambs. */
function slide(p: Point, dx: number, dy: number, edges: Edge[]): Point {
  let { x, y } = p;
  const hit: Hit = { t: Infinity, nx: 0, ny: 0 };
  for (let pass = 0; pass < 4; pass++) {
    let t = Infinity,
      nx = 0,
      ny = 0;
    for (const [a, b] of edges) {
      sweep(x, y, dx, dy, a, b, hit, RADIUS);
      if (hit.t < t) ({ t, nx, ny } = hit);
    }
    if (t === Infinity) return { x: x + dx, y: y + dy };
    x += dx * t + nx * 1e-5;
    y += dy * t + ny * 1e-5;
    const into = dx * nx + dy * ny;
    dx = (dx - nx * into) * (1 - t);
    dy = (dy - ny * into) * (1 - t);
  }
  return { x, y };
}

function clear(p: Point, edges: Edge[]): boolean {
  return edges.every(([a, b]) => {
    const x = b.x - a.x,
      y = b.y - a.y,
      t = Math.max(0, Math.min(1, ((p.x - a.x) * x + (p.y - a.y) * y) / (x * x + y * y || 1)));
    return Math.hypot(p.x - a.x - t * x, p.y - a.y - t * y) >= RADIUS - 1e-5;
  });
}

export interface WalkFloor {
  model: HouseModel;
  roof: number;
  /** Begin on the street side, preserving both the lateral offset and the heading. */
  enter(at: Point): boolean;
  readonly crossing: number;
  readonly position: Point;
  readonly height: number;
  move(dx: number, dy: number): boolean;
}

export function* walkFloor(house: House, plan: InteriorPlan): Generator<void, WalkFloor | undefined> {
  if (plan.fallback === 2 || !plan.storeys.length || plan.storeys.some(s => !s.rooms.length || s.wall === 0 || s.rooms.length > 48)) return;
  const front = wallsOf(plan.storeys[0]).find(w => w.outer && w.openings.some(o => o.door?.front));
  if (!front) return;
  const { from, to } = front.openings.find(o => o.door?.front)!;
  const door = alongWall(front, (from + to) / 2);
  const depth = (p: Point) => (p.x - door.x) * front.inward.x + (p.y - door.y) * front.inward.y;
  const within = (p: Point) => Math.abs((p.x - door.x) * front.along.x + (p.y - door.y) * front.along.y) <= (to - from) / 2 - RADIUS + 0.0001;
  const threshold = (p: Point) => depth(p) >= -WALK_RADIUS - 0.12 && depth(p) <= front.thick + RADIUS && within(p);
  const heights = storeyHeights(house, plan);
  const flights = plan.storeys.map(({ stairs }, lower) =>
    stairs.flatMap(stair => {
      const run = stairRun(stair);
      return run && run.half > RADIUS && plan.storeys[lower + 1]?.stairs.some(other => sameFlight(stair, other)) ? [{ ...run, stair, lower }] : [];
    }),
  );
  function cut(outline: Point[], holes: Flight[]) {
    const surface = holes.length ? difference(outline, ...holes.map(f => f.ring(f.from, f.to))) : [{ outer: outline, holes: [] }];
    if (!surface.length) throw new Error('Empty floor');
    return surface;
  }
  const levels: (HouseConstruction['storeys'][number] & { edges: Edge[]; up: Flight[]; down: Flight[] })[] = [];
  for (const [i, s] of plan.storeys.entries()) {
    yield;
    const up = flights[i],
      down = flights[i - 1] ?? [];
    const floors = s.rooms.map(r => cut(r.outline, down));
    levels.push({ up, down, edges: barriers(s, plan, up, down), height: heights[i], floors, slab: floors.flat(), ceiling: s.rooms.flatMap(r => cut(r.outline, up)), climbs: new Set(up.map(f => f.stair)) });
  }
  // Continue the jambs to the outdoor collision line. Sideways movement here must not slip behind the facade.
  for (const s of [from, to]) levels[0].edges.push([alongWall(front, s, -WALK_RADIUS - 0.15), alongWall(front, s)]);
  const start = alongWall(front, (from + to) / 2, front.thick + RADIUS + 0.025);
  if (!clear(start, levels[0].edges) || !plan.storeys[0].rooms.some(r => insideRing(r.outline, start))) return;
  const built: HouseConstruction = { storeys: levels, ground: rgb('#897764'), slab: rgb('#957759'), frame: rgb('#694531'), glass: rgb('#b5d7e4'), front: rgb('#994122'), wallPattern: 0, facing: 0 };
  const model = yield* houseModelSteps(house, plan, -1, rgb('#c6b895'), true, false, built);
  let position = start,
    level = 0,
    flight: Flight | undefined;
  function step(dx: number, dy: number) {
    if (!flight) {
      const { edges, up, down } = levels[level];
      const next = slide(position, dx, dy, edges);
      // A landing only connects to its own end. The same XY may be on three different flights/floors.
      const enters = (f: Flight) => Math.abs(across(next, f)) <= f.half - RADIUS + 1e-5;
      flight = up.find(f => enters(f) && along(position, f) <= f.from && along(next, f) > f.from) ?? down.find(f => enters(f) && along(position, f) >= f.to && along(next, f) < f.to);
      if (!flight && (level || !threshold(next)) && !plan.storeys[level].rooms.some(r => insideRing(r.outline, next))) return;
      position = next;
      return;
    }
    const f = flight,
      next = { x: position.x + dx, y: position.y + dy };
    const limit = f.half - RADIUS,
      side = across(next, f),
      excess = side - Math.max(-limit, Math.min(side, limit));
    next.x += excess * f.uy;
    next.y -= excess * f.ux;
    const s = along(next, f);
    if (s <= f.from || s >= f.to) {
      const landing = f.lower + Number(s >= f.to);
      if (!clear(next, levels[landing].edges) || !plan.storeys[landing].rooms.some(r => insideRing(r.outline, next))) return;
      level = landing;
      flight = undefined;
    }
    position = next;
  }
  return {
    model,
    roof: floorAt(heights, levels.length),
    enter(at) {
      if (!threshold(at) || depth(at) > -0.15 || !clear(at, levels[0].edges)) return false;
      position = at;
      return true;
    },
    get crossing() {
      if (level || flight || !threshold(position)) return 1;
      return Math.max(0, Math.min(1, (depth(position) + WALK_RADIUS) / (WALK_RADIUS + front.thick)));
    },
    get position() {
      return position;
    },
    get height() {
      if (!flight) return floorAt(heights, level);
      const { lower, from, to } = flight,
        steps = treadCount(heights[lower]);
      const tread = Math.ceil((steps * (along(position, flight) - from)) / (to - from));
      return floorAt(heights, lower) + (heights[lower] * tread) / steps;
    },
    /** Subdivide only indoors, so fast wheel strides also meet each stair mouth and the exit. */
    move(dx: number, dy: number): boolean {
      const n = Math.max(1, Math.ceil(Math.hypot(dx, dy) / 0.09));
      for (let i = 0; i < n; i++) {
        step(dx / n, dy / n);
        if (!level && !flight && threshold(position) && depth(position) <= -WALK_RADIUS && dx * front.inward.x + dy * front.inward.y < 0) return true;
      }
      return false;
    },
  };
}
