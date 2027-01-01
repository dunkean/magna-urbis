import { bbox, dist, lerp, norm, sub } from '../../gen/core/geom';
import { Rng } from '../../gen/core/rng';
import { familyOf, isSite } from '../interiors/families';
import { level, part } from './document';
import { area, has, polygon } from './geometry';
import type { Design, Level, Part, PlanStorey, Point, Shape } from './types';

const tenth = (v: number) => Math.round(v * 10) / 10;
const radial = (x: number, y: number, quarter: number): Point =>
  [
    { x, y },
    { x: -y, y: x },
    { x: -x, y: -y },
    { x: y, y: -x },
  ][quarter];

// A hollow bole with a wide flat chord on each cardinal side. The entire
// entrance chord is shared with the stair hall, even on the smallest plot.
function bole(r: number, neck: number, depth = r): Shape {
  return polygon([0, 1, 2, 3].flatMap(q => [radial(q % 2 ? depth : r, -neck, q), radial(q % 2 ? depth : r, neck, q), radial((q % 2 ? depth : r) * 0.755, (q % 2 ? r : depth) * 0.755, q)]));
}

// Project a leaf-shaped room directly from one chord. Keeping its full width
// inside the two perpendicular chords makes neighbouring rooms disjoint.
function bower(q: number, r: number, neck: number, reach: number, half: number, points = 10): Shape {
  const at = (u: number, v: number) => radial(r + u * reach, v, q);
  if (points === 8) return polygon([at(0, -neck), at(0.39, -half), at(0.75, -half * 0.88), at(1, -half * 0.52), at(1, half * 0.52), at(0.75, half * 0.88), at(0.39, half), at(0, neck)]);
  if (points === 12) return polygon([at(0, -neck), at(0.18, -half * 0.81), at(0.41, -half), at(0.63, -half * 0.97), at(0.87, -half * 0.72), at(1, -half * 0.27), at(1, half * 0.27), at(0.87, half * 0.72), at(0.63, half * 0.97), at(0.41, half), at(0.18, half * 0.81), at(0, neck)]);
  return polygon([at(0, -neck), at(0.26, -0.91 * half), at(0.54, -half), at(0.83, -0.77 * half), at(1, -0.34 * half), at(1, 0.34 * half), at(0.83, 0.77 * half), at(0.54, half), at(0.26, 0.91 * half), at(0, neck)]);
}

function chamber(shape: Shape, pitch: number, dome = false): Part {
  return { ...part(shape), roof: dome ? 'dome' : 'cone', pitch, windows: 'more' };
}

/** A street door into the living trunk, a continuous stair core and actual
 * rooms on its forks. All storeys and their roofs remain normal editor parts. */
export function treeHabitat(role: string, culture: string, width: number, depth: number, wealth: number, seed: number): { levels: Level[]; entrance: Point } | undefined {
  const family = familyOf(role);
  if (culture !== 'elven' || isSite(family) || Math.min(width, depth) < 6) return;
  if (['gate', 'mill', 'waterTower', 'power', 'latrine', 'vault', 'tomb'].includes(family)) return;

  const rng = new Rng('living-tree/' + role + '/' + seed),
    tower = family === 'watch' || family === 'fort' || /tower|spire/.test(role),
    sacred = ['temple', 'church', 'monastery', 'mosque'].includes(family),
    great = ['palace', 'school', 'hospital', 'barracks', 'mansion', 'library', 'prison', 'office', 'habitat'].includes(family),
    lodging = ['inn', 'lodging', 'tavern', 'farm'].includes(family) || /tenement|compound|courtyard/.test(role),
    working = ['craft', 'works', 'store', 'market', 'shop', 'stable', 'growing', 'station', 'kitchen', 'wash'].includes(family),
    small = /hut|shelter|cottage/.test(role),
    radius = tower ? 3.35 : great ? 5.4 : sacred ? 5.15 : lodging ? 4.5 : working ? 4.05 : small ? 2.85 : 3.15,
    // Reserve lateral span for rooms on narrow town plots.
    limit = Math.min(width, depth),
    narrowStable = family === 'stable' && width >= 10 && width < 11.5,
    r = Math.min(narrowStable ? 2.8 : Infinity, Math.floor((limit >= 11.5 ? limit / 2 - 2.8 : limit * 0.43) * 10) / 10, tenth(radius * rng.range(0.82, 1.13) + wealth * (great ? 1.45 : 0.6))),
    neck = tenth(r * rng.range(0.37, 0.44)),
    trunk = bole(r, neck),
    levels: Level[] = [],
    hand = rng.chance(0.5) ? 0 : 2,
    // These are structural choices, independent of roof and colour variation.
    profiles = tower ? ['spire', 'spire', 'cascade', 'hall'] : sacred || great ? ['hall', 'hall', 'cascade', 'spire', 'fan'] : small ? ['fan', 'hall', 'bower'] : working ? ['fan', 'hall', 'bower', 'cascade'] : ['fan', 'cascade', 'spire', 'hall', 'bower'],
    profile = rng.pick(profiles),
    stem = tower ? rng.int(2, 3) : profile === 'spire' ? 2 : !small && rng.chance((great ? 0.38 : 0.09) + wealth * 0.25) ? 2 : 1,
    available = (q: number) => (q % 2 ? depth : width) / 2 - r,
    yard = ['stable', 'farm', 'baths', 'works', 'craft'].includes(family) && available(3) >= 3,
    axes = rng
      .pick([
        [hand, 2 - hand, 3, 1],
        [3, hand, 1, 2 - hand],
        [hand, 1, 2 - hand, 3],
        [hand, 3, 2 - hand, 1],
      ])
      .filter(q => available(q) >= (narrowStable ? 2.15 : 2.65) && !(yard && q === 3));
  if (sacred && axes.includes(3)) axes.sort((a, b) => Number(b === 3) - Number(a === 3));

  const min = great ? 3 : sacred || lodging || working ? 2 : 1;
  const max = small ? 2 : tower ? 3 : great || lodging || sacred || wealth > 0.65 ? 4 : 3;
  const wanted = profile === 'bower' ? min : rng.int(min, max);
  // A great hall spans a pair of opposed forks. Its remaining flats
  // connect to the wings on the other axis, never through an upper void.
  const hall = profile === 'hall' || !axes.length;
  const longX = width >= depth * 1.35 || (depth < width * 1.35 && rng.chance(0.5));
  const selected = axes.filter(q => !hall || (q % 2 === 1) === longX).slice(0, wanted);
  const shiftHall = family === 'stable' && !selected.length && axes.length > 0;
  if (shiftHall) selected.push(axes[0]);
  const count = selected.length;
  const tiers = profile === 'cascade' ? Math.min(3, Math.max(2, count)) : profile === 'fan' ? 1 : great || lodging || rng.chance(wealth * 0.78) ? 2 : 1;
  const hallFloor = hall && tiers > 1 && count && rng.chance(0.5) ? 0 : tiers - 1;
  const assignments = selected.map((q, j) => {
    const floor = profile === 'cascade' ? j % tiers : profile === 'spire' ? tiers - 1 : rng.int(0, tiers - 1);
    return { floor, q };
  });

  for (let i = 0; i < stem; i++) {
    const core = chamber(structuredClone(trunk), 42);
    core.windows = 'auto';
    const height = stem > 1 ? 3.4 : small ? 3.8 : sacred ? 5.5 : working ? 4.2 : 4.6;
    const parts = [core];
    // Horses and deliveries enter their own ground bay from the yard.
    if (!i && yard) parts.push(chamber(bower(3, r, neck, Math.min(available(3), r * 2.2), r * 0.96), 26, true));
    levels.push(level(parts, tenth(height * rng.range(0.92, 1.1))));
  }

  for (let i = 0; i < tiers; i++) {
    const broad = hall && !shiftHall && i === hallFloor;
    const span = r * rng.range(1.48, great || sacred ? 2.31 : 1.93);
    const rx = broad && (longX || !count) ? Math.min(width * 0.49, span) : r;
    const ry = broad && (!longX || !count) ? Math.min(depth * 0.49, span) : r;
    const core = chamber(broad ? bole(rx, neck, ry) : structuredClone(trunk), tower || sacred ? 54 : rng.int(34, 46), broad || (!tower && !sacred && rng.chance(0.47)));
    const parts = [core];
    for (const { q, floor } of assignments) {
      if (floor !== i) continue;
      const points = rng.fork('bay/' + q).pick([8, 10, 12]),
        length = Math.min(available(q), r * rng.range(1.14, 2.06) + wealth * 0.95),
        half = r * rng.range(0.68, 0.91),
        room = chamber(bower(q, r, neck, length, half, points), tower ? 48 : rng.int(28, 43), !tower && rng.chance(0.56));
      if (sacred && q === 3) room.extra = 1.25;
      parts.push(room);
    }
    const crown = level(parts, tenth((broad ? 4.65 : sacred ? 4.3 : great ? 3.6 : 3.05) * rng.range(0.94, 1.14)));
    crown.windows = 'more';
    levels.push(crown);
  }
  return { levels, entrance: { x: 0, y: r } };
}

// Find the actual shared chord, including a narrower opening on a long
// tower wall. A point touch or the extension of a wall is not a doorway.
export function coreThreshold(core: Part, wing: Part) {
  for (const [i, a] of core.outer.entries()) {
    const b = core.outer[(i + 1) % core.outer.length];
    const horizontal = a.y === b.y;
    if (!horizontal && a.x !== b.x) continue;
    const u = horizontal ? 'x' : 'y',
      v = horizontal ? 'y' : 'x';
    for (const [j, p] of wing.outer.entries()) {
      const q = wing.outer[(j + 1) % wing.outer.length];
      if (p[v] !== a[v] || q[v] !== a[v] || (p[u] - q[u]) * (a[u] - b[u]) >= 0) continue;
      const lo = Math.max(Math.min(a[u], b[u]), Math.min(p[u], q[u]));
      const hi = Math.min(Math.max(a[u], b[u]), Math.max(p[u], q[u]));
      if (hi - lo < 1.55) continue;
      const at = { ...a };
      at[u] = (lo + hi) / 2;
      return { at, along: norm(sub(b, a)), width: Math.min(1.25, hi - lo - 0.4) };
    }
  }
}

/** Keep the hollow core open and reserve its paired return flights before
 * assigning destinations. Custom drawings still go to MU's general solver. */
export function treeStoreys(d: Design, arcane = false): PlanStorey[] | undefined {
  if ((!arcane && d.culture !== 'elven') || d.basements || !d.entrance || d.levels.length < 2) return;
  const floors: PlanStorey[] = [],
    family = familyOf(d.role);
  let radius = Infinity;
  for (const [floor, l] of d.levels.entries()) {
    const [core, ...wings] = l.parts;
    if (!core || l.layout || l.fixed || l.extend || l.looseWalls?.length || l.parts.some(p => p.holes.length)) return;
    if (!arcane && (core.outer.length !== 12 || wings.some(p => ![8, 10, 12].includes(p.outer.length)))) return;
    const { minX, minY, maxX, maxY } = bbox(core.outer);
    if (Math.abs(minX + maxX) > 0.01 || Math.abs(minY + maxY) > 0.01 || !has(core, { x: 0, y: 0 })) return;
    radius = Math.min(radius, maxX, maxY);
    if (!floor && dist(d.entrance, { x: 0, y: maxY }) > 0.01) return;
    const s: PlanStorey = { checkedAccess: true, rooms: [], doors: [], windows: [], stairs: [], hearths: [] };
    const room = (p: Part, kind: PlanStorey['rooms'][number]['kind']) => {
      s.rooms.push({ kind, outline: structuredClone(p.outer), area: area(p), body: s.rooms.length });
    };
    const destination = floor === d.levels.length - 1 && !wings.length;
    room(core, !floor || destination ? 'hall' : 'landing');
    if (destination && family === 'baths') s.rooms[0].purpose = 'bath';
    if (!floor) s.doors.push({ at: { ...d.entrance }, along: { x: 1, y: 0 }, width: 1.25, rooms: [0, null], front: true });
    for (const p of wings) {
      const gate = coreThreshold(core, p);
      if (!gate) return;
      const index = s.rooms.length;
      s.doors.push({ ...gate, rooms: [0, index], front: false });
      if (family === 'baths') {
        room(p, 'hall');
        s.rooms[index].purpose = 'bath';
      } else if (!floor && (family === 'stable' || family === 'farm')) room(p, 'stable');
      else if (!floor && (family === 'works' || family === 'craft')) room(p, 'workshop');
      else room(p, 'hall');
      if (!floor) {
        const far = bbox(p.outer).minY;
        const edge = p.outer.filter(v => v.y === far);
        if (edge.length !== 2 || dist(edge[0], edge[1]) < 1.3) return;
        s.doors.push({ at: lerp(edge[0], edge[1], 0.5), along: { x: 1, y: 0 }, width: Math.min(2.1, dist(edge[0], edge[1]) - 0.3), rooms: [index, null], front: false });
      }
    }
    floors.push(s);
  }

  return stackFlights(d.levels, floors, radius);
}

/** Return flights for a single uninterrupted shaft. A ground-floor loading
 * bay can displace the shaft from the centre of its lot. */
export function stackFlights(levels: Level[], floors: PlanStorey[], radius: number, centre: Point = { x: 0, y: 0 }): PlanStorey[] | undefined {
  if (radius < 2.3) return;
  // Alternate left and right flights, with one continuous clear perimeter
  // around them. The 60 cm walker can reach every radial doorway and turn
  // between the arrival and departure at either end of the stair.
  for (let i = 1; i < floors.length; i++) {
    // MU identifies a shared flight by its two landings. Set successive
    // pairs back a little to avoid opening the slab over a flight that
    // only starts two floors higher.
    const half = Math.min(1.65, radius - 1.5) - 0.06 * (Math.floor((i - 1) / 2) % 2);
    const side = i % 2 ? 1 : -1;
    const x = centre.x + (floors.length === 2 ? 0 : side * 0.56);
    const y = centre.y;
    const flight = {
      outline: [
        { x: x - 0.45, y: y - half },
        { x: x + 0.45, y: y - half },
        { x: x + 0.45, y: y + half },
        { x: x - 0.45, y: y + half },
      ],
      foot: { x, y: y + side * (half + 0.49) },
      head: { x, y: y - side * (half + 0.49) },
    };
    for (const floor of [i - 1, i]) {
      if (![flight.foot, flight.head, ...flight.outline].every(p => has(levels[floor].parts[0], p))) return;
      floors[floor].stairs.push(structuredClone(flight));
    }
  }
  return floors;
}
