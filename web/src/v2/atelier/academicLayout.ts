/** Lay out the circulation first. Reserve the same length of shared wall on
 * both sides of each junction, then cut occupied rooms out of the remaining
 * banks. Each gallery, including its branches, has a single physical outline. */
import { add, bbox, cross, dist, dot, norm, perp, scale, sub } from '../../gen/core/geom';
import { Rng } from '../../gen/core/rng';
import { inscribed, obb } from '../../gen/geo/poly';
import { OUTER_WALL } from '../interiors/contract';
import { recalculate, roomSides, withoutOpenings } from './editGeometry';
import { area, valid } from './geometry';
import { clip, fits, shape, size, type Footprint } from './planFootprint';
import type { PlanStorey, Point, Shape } from './types';

interface Wing {
  body: number;
  floor: Shape;
  junctions: Point[];
}

// Collinear edges frequently have different endpoints (a tower against a
// longer range, for example). An isolated touching vertex is never a route.
function shared(a: Shape, edge: Point[]) {
  let length = 0;
  let center = a.outer[0];
  for (const [i, p] of a.outer.entries()) {
    const q = a.outer[(i + 1) % a.outer.length];
    const along = norm(sub(q, p));
    for (const [j, r] of edge.entries()) {
      if (edge.length === 2 && j === 1) break;
      const start = sub(r, p);
      const end = sub(edge[(j + 1) % edge.length], p);
      if (Math.abs(cross(along, start)) > 1e-6 || Math.abs(cross(along, end)) > 1e-6) continue;
      const x = dot(along, start),
        y = dot(along, end);
      const lo = Math.max(0, Math.min(x, y));
      const hi = Math.min(dist(p, q), Math.max(x, y));
      if (hi - lo <= length) continue;
      length = hi - lo;
      center = add(p, scale(along, (lo + hi) / 2));
    }
  }
  return { length, center };
}

function ranges(map: Footprint): Wing[] {
  const wings: Wing[] = map.bodies.map((outer, body) => ({ body, floor: shape(outer), junctions: [] }));
  // Drawing a turret can leave triangles in the old wing. Absorb them before
  // deciding which walls should have doors, retaining the larger body's ID.
  for (const wing of wings.slice().sort((a, b) => area(a.floor) - area(b.floor))) {
    if (area(wing.floor) >= 16) continue;
    const choices = wings.filter(w => w !== wing).map(w => ({ w, span: shared(w.floor, wing.floor.outer).length }));
    for (const { w, span } of choices.sort((a, b) => b.span - a.span)) {
      if (!span) break;
      const merged = clip([w.floor], [wing.floor], 'union');
      if (merged.length !== 1 || merged[0].holes.length || !valid(merged[0])) continue;
      w.floor = merged[0];
      wings.splice(wings.indexOf(wing), 1);
      break;
    }
  }
  for (const [i, a] of wings.entries()) {
    for (const b of wings.slice(i + 1)) {
      const { length, center } = shared(a.floor, b.floor.outer);
      if (length < 1.2) continue;
      a.junctions.push(center);
      b.junctions.push(center);
    }
  }
  return wings;
}

// The approach can be on a courtyard. Use the exposed portion of the wing,
// never a seam behind it, and leave space on either side of the door.
function approach(wings: Wing[], map: Footprint, toward: Point) {
  let nearest = Infinity;
  let entry: { wing: Wing; point: Point } | undefined;
  for (const wing of wings) {
    for (const { outer, holes } of map.land) {
      for (const ring of [outer, ...holes]) {
        for (const [i, a] of ring.entries()) {
          const b = ring[(i + 1) % ring.length];
          const { center, length } = shared(wing.floor, [a, b]);
          if (length < 1.2) continue;
          const u = norm(sub(b, a));
          const reach = Math.max(0, length / 2 - 0.9);
          const point = add(center, scale(u, Math.min(reach, Math.max(-reach, dot(sub(toward, center), u)))));
          if (dist(point, toward) >= nearest) continue;
          nearest = dist(point, toward);
          entry = { wing, point };
        }
      }
    }
  }
  return entry;
}

// Prefer the main facade direction for an octagon with equal minimum boxes.
function axes({ outer }: Shape) {
  const box = obb(outer);
  const { minX, maxX, minY, maxY } = bbox(outer);
  const w = maxX - minX,
    h = maxY - minY;
  if (w * h > 4.1 * box.hu * box.hv) return box;
  const c = { x: (minX + maxX) / 2, y: (minY + maxY) / 2 };
  return { c, u: w >= h ? { x: 1, y: 0 } : { x: 0, y: 1 }, hu: Math.max(w, h) / 2, hv: Math.min(w, h) / 2 };
}

function occupied(s: Shape): boolean {
  return !s.holes.length && area(s) >= 13 && valid(s) && inscribed(s.outer, [], 0.1, 1.6).r >= 1.4;
}

// Offset only the internal partitions. Both adjacent rooms must use the
// same cut, even on an oblique facade. Each shift consumes at most half
// the spare width of a bay, leaving a usable bed wall and door frontage.
function bayEdges(left: number, right: number, count: number, rng: Rng, minimum: number) {
  const pitch = (right - left) / count;
  const shift = Math.min(1.65, pitch * 0.21, Math.max(0, (pitch - minimum) / 2));
  return Array.from({ length: count + 1 }, (_, i) => (i === 0 ? left : i === count ? right : left + pitch * i + rng.range(-shift, shift)));
}

// A narrow range can support a gallery or a flight, but not both abreast.
// Put the stair hall across the full width at the junction, and start the
// room bank beyond it. Keep the two circulation spaces separate so link()
// sees the real width of each instead of the bounding box of an L.
function narrowRange({ floor, junctions }: Wing, court: Point, service: boolean, rng: Rng) {
  if (junctions.length > 1 || floor.outer.length !== 4) return;
  const { c, u, hu, hv } = axes(floor);
  if (hv < 2.2 || hv >= 2.6 || hu < 5.5 || Math.abs(area(floor) - 4 * hu * hv) > 1e-6) return;
  const near = dot(sub(junctions[0] ?? court, c), u);
  if (junctions.length && Math.abs(near) < hu - 0.01) return;
  const v = perp(u);
  const sign = near > 0 ? -1 : 1;
  const side = dot(sub(court, c), v) < 0 ? -1 : 1;
  const at = (x: number, y: number) => add(c, add(scale(u, sign * (x - hu)), scale(v, side * (hv - y))));
  const bay = (l: number, t: number, r: number, b: number) => {
    const points = [at(l, t), at(r, t), at(r, b), at(l, b)];
    return shape(sign === side ? points.reverse() : points);
  };
  // A 3 m flight plus two 90 cm landings and wall margins.
  const start = 5.6,
    end = 2 * hu;
  const width = Math.min(1.75, 2 * hv - 2.85);
  const first = service && end - start >= 7.5 ? start + 2.2 : start;
  const count = Math.max(1, Math.min(20, Math.floor((end - first) / 5)));
  const edges = bayEdges(first, end, count, rng, 4.8);
  const rooms = Array.from({ length: count }, (_, i) => bay(edges[i], width, edges[i + 1], 2 * hv));
  if (!rooms.every(occupied)) return;
  return { landing: bay(0, 0, start, 2 * hv), gallery: bay(start, 0, end, width), service: first > start ? bay(start, width, first, 2 * hv) : undefined, rooms };
}

function divide({ floor, junctions }: Wing, rng: Rng, greatHall: boolean, court: Point, workshopFront?: Point): { gallery: Shape; rooms: Shape[] } {
  const { c, u, hu, hv } = axes(floor);
  const v = perp(u);
  const at = (x: number, y: number) => add(c, add(scale(u, x), scale(v, y)));
  const rect = (l: number, t: number, r: number, b: number) => shape([at(l, t), at(r, t), at(r, b), at(l, b)]);
  const open = { gallery: floor, rooms: [] };
  if (hv < 2.6) return open;

  // Double-loaded galleries in broad ranges. On a narrow walk put all rooms
  // on one side and turn the passage towards the adjoining wings.
  // Leave a clear lane beside a one metre flight, even against a facade.
  const width = hv >= 4.9 ? 2.45 : 2.3;
  // Face the same court on every floor. When an adjoining wing ends at
  // a setback its missing junction must not move the entire corridor.
  const side = dot(sub(workshopFront ?? court, c), v) < 0 ? -1 : 1;
  // Face the work floor with a lane along the approach. A central
  // corridor would divide the forge into two equally shallow strips.
  const axis = hv >= 4.9 && !workshopFront ? 0 : side * (hv - width / 2);
  const half = width / 2;
  const cuts = [rect(-hu - 1, axis - half - (axis < 0 ? 1 : 0), hu + 1, axis + half + (axis > 0 ? 1 : 0))];
  for (const p of junctions) {
    const x = dot(sub(p, c), u),
      y = dot(sub(p, c), v);
    if (Math.abs(y - axis) + 1 <= half) continue;
    // At an end wall the branch must extend a full landing inside the
    // building. A rectangle merely centred on the seam loses half its width.
    const left = x + hu < 2.6 ? -hu - 1 : Math.min(x - 1.1, hu - 2.35);
    const right = hu - x < 2.6 ? hu + 1 : Math.max(x + 1.1, 2.35 - hu);
    cuts.push(rect(left, Math.min(axis, y - 1.1), right, Math.max(axis, y + 1.1)));
  }
  const banks = clip([floor], cuts, 'difference');
  const main = clip([floor], cuts, 'intersection');
  const remnants = banks.filter(s => !occupied(s));
  const halls = remnants.length ? clip(main, remnants, 'union') : main;
  if (halls.length !== 1 || halls[0].holes.length || !valid(halls[0])) return open;
  const gallery = halls[0];
  const rooms: Shape[] = [];
  for (const bank of banks.filter(s => !remnants.includes(s)).sort((a, b) => area(b) - area(a))) {
    // Keep at least one door-sized wall to the gallery for every room. If
    // a cross-wall would strand an alcove, try the same bank with fewer bays.
    const x = bank.outer.map(p => dot(sub(p, c), u));
    const l = Math.min(...x),
      r = Math.max(...x);
    if (workshopFront && greatHall && !rooms.length) {
      // Keep one large working bay and a smaller stockroom, both with
      // independent access. If the cut fails keep the whole work floor.
      const end = dot(sub(workshopFront, c), u) < 0;
      const fraction = rng.range(0.65, 0.73);
      const cut = l + (r - l) * (end ? 1 - fraction : fraction);
      const bays = [rect(l - 1, -hv - 1, cut, hv + 1), rect(cut, -hv - 1, r + 1, hv + 1)].flatMap(half => clip([bank], [half], 'intersection'));
      if (bays.length === 2 && bays.every(b => valid(b) && !b.holes.length && area(b) >= 8 && inscribed(b.outer, [], 0.1, 1.3).r >= 1.15 && shared(b, gallery.outer).length >= 1.8) && Math.max(...bays.map(area)) >= 18) rooms.push(...bays);
      else if (shared(bank, gallery.outer).length >= 1.8) rooms.push(bank);
      else return open;
      continue;
    }
    const generous = greatHall && !rooms.length && area(bank) > 90;
    const pitch = generous ? rng.range(19, 26) : rng.range(6.3, 10.5);
    let count = Math.min(20, Math.round((r - l) / pitch), Math.floor(area(bank) / (generous ? 36 : 22)));
    for (; count > 1; count--) {
      const edges = bayEdges(l, r, count, rng.fork('bank/' + rooms.length + '/' + count), 4.2);
      const split = (cuts: number[]) => {
        const pieces = Array.from({ length: count }, (_, i) => clip([bank], [rect(i ? cuts[i] : l - 1, -hv - 1, i + 1 === count ? r + 1 : cuts[i + 1], hv + 1)], 'intersection')).flat();
        return pieces.length === count && pieces.every(s => occupied(s) && shared(s, gallery.outer).length >= 2.4) ? pieces : undefined;
      };
      // Revert to even bays before losing a room on an irregular bank.
      const pieces = split(edges) ?? split(edges.map((_, i) => l + ((r - l) * i) / count));
      if (pieces) {
        rooms.push(...pieces);
        break;
      }
    }
    if (count < 2) {
      if (shared(bank, gallery.outer).length < 1.8) return open;
      rooms.push(bank);
    }
  }
  return { gallery, rooms };
}

// Verify the partitions as the opening pass will see them. Separate upper
// buildings may each have their own route, reached by an independent flight.
function served(s: PlanStorey, walls: ReturnType<typeof withoutOpenings>, components: number) {
  const graph = s.rooms.map((): number[] => []);
  const passages = new Set(s.rooms.flatMap((r, i) => (r.kind === 'passage' ? [i] : [])));
  for (const w of walls) {
    if (w.outer || w.length < 1.2 - 1e-6) continue;
    const [a, b] = roomSides(s.rooms, w);
    if (a < 0 || b < 0) continue;
    if (passages.has(a)) graph[b].push(a);
    if (passages.has(b)) graph[a].push(b);
  }
  if (graph.some((adjacent, i) => !passages.has(i) && !adjacent.length)) return false;
  for (const start of passages) {
    if (--components < 0) return false;
    const stack = [start];
    while (stack.length) {
      const current = stack.pop()!;
      if (passages.delete(current)) stack.push(...graph[current]);
    }
  }
  return true;
}

export function academicLayout(map: Footprint, level: number, toward: Point, seed: number, base = map, adjoining?: PlanStorey, above?: Footprint, production = false): PlanStorey | undefined {
  if (!map.bodies.length) return;
  const s: PlanStorey = { rooms: [], windows: [], doors: [], hearths: [], stairs: [], wall: OUTER_WALL };
  const bounds = bbox((base.bodies.length ? base : map).bodies.flat());
  const court = { x: (bounds.minX + bounds.maxX) / 2, y: (bounds.minY + bounds.maxY) / 2 };
  const wings = ranges(map);
  // An attached range takes its circulation from the shared wall, not
  // the notional entrance of the card used to generate the addition.
  const contacts =
    adjoining &&
    wings
      .flatMap(wing =>
        adjoining.rooms.map(room => {
          const { center, length } = shared(wing.floor, room.outline);
          const priority = ['passage', 'landing', 'gallery', 'hall', 'shop', 'gateway', 'porch'].includes(room.kind) ? 1 : 0;
          return { wing, point: center, length, priority };
        }),
      )
      .filter(c => c.length >= 1.2)
      .sort((a, b) => b.priority - a.priority || b.length - a.length);
  const entry = contacts?.[0] ?? (level === 0 ? approach(wings, map, toward) : undefined);
  if (entry) entry.wing.junctions.push(entry.point);
  const largest = wings.reduce((a, b) => (area(a.floor) >= area(b.floor) ? a : b));
  for (const wing of wings) {
    const { body, floor } = wing;
    const addRoom = (part: Shape, kind: 'hall' | 'chamber' | 'passage' | 'closet') => {
      s.rooms.push({ body, kind, outline: part.outer, area: area(part) });
    };
    const rng = new Rng([seed, level, body].join('/'));
    if (level > 0 && !adjoining) {
      const range = narrowRange(wing, court, level === 1 && !s.rooms.some(r => r.kind === 'closet'), rng.fork('narrow'));
      if (range) {
        addRoom(range.landing, 'passage');
        addRoom(range.gallery, 'passage');
        if (range.service) addRoom(range.service, 'closet');
        for (const room of range.rooms) addRoom(room, 'chamber');
        continue;
      }
    }
    // A compact end turret can itself be the room off the gallery. Never
    // do this to a through-route, an entrance or an isolated upper floor.
    // Two terminal ranges touching only one another form an independent
    // upper component. Reserve their junction on both sides.
    const pair = level > 0 && wing.junctions.length === 1 && wings.some(other => other !== wing && other.junctions.length === 1 && other.junctions[0] === wing.junctions[0]);
    // The rear bay over a compact shop is a destination. Its only
    // connection already faces the landing in the main range.
    const rear = production && pair && wings.length === 2 && wing !== largest && !above;
    if ((rear || (!pair && wings.length > 2)) && wing !== entry?.wing && wing.junctions.length === 1 && area(floor) < 90 && occupied(floor)) {
      // An end bay in plan can still carry the only flight to a setback.
      // Leave its use open until link() reserves the stair. The programme
      // can assign a bedroom only if the bay really remains a destination.
      const supportsUpper = above && size(clip([floor], above.land, 'intersection')) > 2;
      addRoom(floor, supportsUpper ? 'hall' : 'chamber');
      continue;
    }
    const { gallery, rooms } = divide(wing, rng, wing === largest && level === 0, court, production && wing === largest ? toward : undefined);
    addRoom(gallery, 'passage');
    for (const room of rooms) addRoom(room, area(room) >= 34 ? 'hall' : 'chamber');
  }
  if (!s.rooms.some(r => r.kind !== 'passage') || s.rooms.length > 256 || !fits(s, map.land)) return;
  const walls = withoutOpenings(s);
  if (!served(s, walls, map.land.length)) return;
  s.rooms = recalculate(s, walls);
  return s;
}
