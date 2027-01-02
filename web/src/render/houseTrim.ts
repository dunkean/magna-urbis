/** What Extra and Ultra add to a house one stands next to: the trim of its street walls, and the rafters' ends and gutters under its
 * eaves. High keeps the plainer house of `houseTypeFront.ts`. */
import type { HouseFront } from './houseFrontKit';
import { arched, spring } from './houseTypeWall';
import { HIGH_FLOOR, planeOf } from './houseTypeWindow';
import { eaveEnds, verge } from './houseUltra';
import type { HouseLayout, Opening } from './houseTypes';
import type { BuildingTriangle, BuildingVector } from './urbanBuildingGeometry';

type Kit = Pick<HouseFront, 'box' | 'face' | 'wall' | 'seed'>;
const oak = 'city3d:wall:wood@4f3b2b',
  iron = 'city3d:detail:iron@3b3a39',
  zinc = 'city3d:detail:gutter@767b7b';

/** The trim of a street wall. It keeps the matter and the colour of the wall: it shows by its shadow. */
export function trim(g: Kit, h: HouseLayout, depth: number): void {
  const { record, style, levels, insets, openings, width, side } = h,
    half = width / 2,
    timber = /:(timber|wood|wattle|bamboo)/.test(g.wall),
    // The dated fronts of the last two centuries: a tall plinth, a flat arch of bricks on end over each opening.
    dated = !!style.joinery && /:(brick|stone|ashlar)/.test(g.wall),
    masonry = /:(brick|stone|ashlar|plaster|rubble)/.test(g.wall),
    means = record.means ?? 0.5,
    foot = -(insets[0] ?? 0);
  if (masonry && !record.walk) {
    // The footing stands a little proud of the wall, between its doors.
    const gaps = openings.filter(o => o.floor === 0 && o.bottom < 0.5).sort((a, b) => a.x - b.x);
    let x = -half;
    for (const o of [...gaps, undefined]) {
      const end = o ? o.x - o.width / 2 - 0.16 : half;
      if (end - x > 0.15) g.box(x, end, foot, foot + (dated ? 0.07 : 0.045), -0.05, dated ? 0.72 : 0.44, g.wall);
      if (o) x = o.x + o.width / 2 + 0.16;
    }
  }
  for (const o of openings) {
    if (o.floor > HIGH_FLOOR) continue;
    const d = planeOf(o, h),
      l = o.x - o.width / 2,
      r = o.x + o.width / 2;
    // What goes round these openings is drawn at every distance (`houseTypeScreen.ts`).
    if (style.surround) continue;
    if (o.kind === 'window' && o.behind === undefined && !o.out) {
      if (masonry) {
        // A thick sill, and over a flat head a lintel course that throws the rain off the glass: both are read by their shadow.
        g.box(l - 0.12, r + 0.12, d, d + 0.12, o.bottom - 0.2, o.bottom - 0.04, g.wall);
        if (dated) {
          g.box(l - 0.14, r + 0.14, d, d + 0.05, o.top, o.top + 0.24, g.wall);
          g.box(l - 0.14, r + 0.14, d, d + 0.14, o.bottom - 0.12, o.bottom - 0.04, g.wall);
        } else if (!arched(o, h) && means > 0.45 && !style.diele) g.box(l - 0.15, r + 0.15, d, d + 0.11, o.top + 0.15, o.top + 0.25, g.wall);
      } else if (timber) g.box(l - 0.1, r + 0.1, d, d + 0.11, o.top + 0.1, o.top + 0.135, oak);
    }
    if (o.kind === 'door') {
      const top = arched(o, h) ? spring(o) : o.top;
      if (!arched(o, h)) {
        // A frame round the door, and a hood over it in the better houses.
        const out = timber ? 0.075 : 0.05,
          matter = timber ? oak : g.wall;
        for (const x of [l - 0.15, r + 0.01]) g.box(x, x + 0.14, d, d + out, 0, top, matter);
        g.box(l - 0.15, r + 0.15, d, d + out, top, top + 0.15, matter);
        if (means > 0.55) g.box(l - 0.24, r + 0.24, d, d + 0.2, top + 0.15, top + 0.21, matter);
      }
    }
  }
  // A pipe takes the water of the gutter down to the street.
  if (style.gutter && !side && !record.rise) g.box(half - 0.22, half - 0.13, foot + 0.03, foot + 0.12, 0, levels[record.floors], zinc);
}

/** Whether a window has its shutters open on the wall. */
export const hasShutters = (g: { wall: string; seed: number }, h: HouseLayout, o: Opening): boolean =>
  o.kind === 'window' && !o.closed && !g.wall.includes(':timber') && o.behind === undefined && !arched(o, h) && !h.style.diele && !h.style.joinery && o.floor > 0 && (g.seed >>> 4) % 5 < 2;

const near = (p: BuildingVector): string => p.map(n => Math.round(n * 100)).join(',');
/** How far the end of a rafter reaches back under its roof, its height and its width (m). */
const TAIL = 0.5,
  HIGH = 0.11,
  WIDE = 0.085;
/** The rafters' ends under the lowest edges of a roof, and its gutters. `drawn`: the ways the eaves look that have theirs already. `full`:
 * with the ends of the lowest tiles and the thickness of the roof over its gables. */
export function underEaves(triangles: BuildingTriangle[], gutter: boolean, drawn: readonly (readonly [number, number])[], full = false): void {
  const edges = new Map<string, { a: BuildingVector; b: BuildingVector; out: [number, number]; slope: number; materials: BuildingTriangle['materials'] }>(),
    verges = new Map<string, { a: BuildingVector; b: BuildingVector; out: [number, number]; materials: BuildingTriangle['materials'] }>(),
    seen = new Set<string>();
  for (const { surface, normal, material, materials, points } of triangles) {
    if (surface !== 'roof' || (material ?? materials.cladding) !== materials.cladding || normal[2] < 0.24 || normal[2] > 0.985) continue;
    const flat = Math.sqrt(normal[0] * normal[0] + normal[1] * normal[1]);
    for (let i = 0; i < 3; i++) {
      const a = points[i],
        b = points[(i + 1) % 3],
        [ka, kb] = [near(a), near(b)],
        key = ka < kb ? ka + '|' + kb : kb + '|' + ka;
      if (seen.has(key)) {
        edges.delete(key);
        verges.delete(key);
        continue;
      }
      seen.add(key);
      const c = points[(i + 2) % 3],
        long = Math.sqrt((b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2);
      if (full && long > 0.6 && Math.abs(a[2] - b[2]) > 0.25) {
        const way = (c[0] - a[0]) * (b[1] - a[1]) - (c[1] - a[1]) * (b[0] - a[0]) > 0 ? -1 : 1;
        verges.set(key, { a, b, out: [(way * (b[1] - a[1])) / long, (way * (a[0] - b[0])) / long], materials });
      }
      if (long < 0.9 || Math.abs(a[2] - b[2]) > 0.03 || c[2] < a[2] + 0.05) continue;
      edges.set(key, { a, b, out: [normal[0] / flat, normal[1] / flat], slope: flat / normal[2], materials });
    }
  }
  // An eave inside another roof, or under one, shows nothing: whatever hung from it would come out through the tiles.
  const pans: { points: BuildingTriangle['points']; x0: number; x1: number; y0: number; y1: number; top: number }[] = [];
  for (const { surface, normal, points } of triangles) {
    if (surface !== 'roof' || normal[2] <= 0.1) continue;
    const [p, q, r] = points;
    pans.push({ points, x0: Math.min(p[0], q[0], r[0]), x1: Math.max(p[0], q[0], r[0]), y0: Math.min(p[1], q[1], r[1]), y1: Math.max(p[1], q[1], r[1]), top: Math.max(p[2], q[2], r[2]) });
  }
  const covered = (x: number, y: number, z: number): boolean => {
    for (const { points, x0, x1, y0, y1, top } of pans) {
      if (x < x0 || x > x1 || y < y0 || y > y1 || top <= z - 0.2) continue;
      const [p, q, r] = points,
        d = (q[1] - r[1]) * (p[0] - r[0]) + (r[0] - q[0]) * (p[1] - r[1]);
      if (Math.abs(d) < 1e-6) continue;
      const u = ((q[1] - r[1]) * (x - r[0]) + (r[0] - q[0]) * (y - r[1])) / d,
        v = ((r[1] - p[1]) * (x - r[0]) + (p[0] - r[0]) * (y - r[1])) / d;
      if (u >= 0 && v >= 0 && u + v <= 1 && u * p[2] + v * q[2] + (1 - u - v) * r[2] > z - 0.2) return true;
    }
    return false;
  };
  const put = (materials: BuildingTriangle['materials'], material: string, normal: BuildingVector, p: BuildingVector[]) => {
    for (let i = 2; i < p.length; i++) triangles.push({ points: [p[0], p[i - 1], p[i]], normal, material, materials, surface: 'wall' });
  };
  for (const { a, b, out, materials } of verges.values()) {
    const [x, y, z] = [0, 1, 2].map(k => (a[k] + b[k]) / 2);
    // A slope that runs on under another roof has no verge.
    if (!covered(x + out[0] * 0.1, y + out[1] * 0.1, z - 0.1)) verge(a, b, out, materials.cladding, (material, normal, p) => put(materials, material, normal, p));
  }
  // Where two eaves meet at a hip, the lower of the two slopes covers the rafters next to the corner.
  const meeting = new Map<string, number[]>();
  for (const { a, b, slope } of edges.values()) for (const p of [near(a), near(b)]) meeting.set(p, [...(meeting.get(p) ?? []), slope]);
  for (const edge of edges.values()) {
    const { a, b, out, slope, materials } = edge,
      long = Math.hypot(b[0] - a[0], b[1] - a[1]),
      [ux, uy] = [(b[0] - a[0]) / long, (b[1] - a[1]) / long],
      // `s` along the edge, `d` back under the roof, `z` from the edge.
      at = (s: number, d: number, z: number): BuildingVector => [a[0] + ux * s - out[0] * d, a[1] + uy * s - out[1] * d, a[2] + z];
    if ([0.08, 0.5, 0.92].some(t => covered(a[0] + (b[0] - a[0]) * t + out[0] * 0.14, a[1] + (b[1] - a[1]) * t + out[1] * 0.14, a[2]))) continue;
    if (full) eaveEnds(a, b, out, slope, materials.cladding, (material, normal, p) => put(materials, material, normal, p));
    if (gutter) {
      const ring: [number, number][] = [
        [-0.02, -0.02],
        [-0.13, -0.02],
        [-0.11, -0.1],
        [-0.04, -0.12],
      ];
      for (let i = 1; i < ring.length; i++) {
        const [p, q] = [ring[i - 1], ring[i]],
          [d, z] = [q[0] - p[0], q[1] - p[1]],
          l = Math.hypot(d, z) || 1;
        put(materials, zinc, i === 1 ? [0, 0, 1] : [(out[0] * -z) / l, (out[1] * -z) / l, -Math.abs(d) / l], [at(0, p[0], p[1]), at(long, p[0], p[1]), at(long, q[0], q[1]), at(0, q[0], q[1])]);
      }
      continue;
    }
    if (drawn.some(([x, y]) => x * out[0] + y * out[1] > 0.95)) continue;
    const count = Math.min(40, Math.max(2, Math.round(long / 0.62))),
      room = [a, b].map(p => {
        const slopes = meeting.get(near(p))!;
        return slopes.length > 1 ? Math.min(...slopes) / slope : Infinity;
      }),
      [first, last] = room.map(r => (r < Infinity ? 0.35 : 0.1));
    for (let i = 0; i < count; i++) {
      const s = first + (i * (long - first - last)) / (count - 1),
        [l, r] = [s - WIDE / 2, s + WIDE / 2],
        tail = Math.max(0.1, Math.min(TAIL, l * room[0], (long - r) * room[1])),
        top = (d: number) => slope * d - 0.05,
        down = Math.hypot(slope, 1);
      put(materials, oak, [out[0], out[1], 0], [at(l, 0.05, top(0.05)), at(r, 0.05, top(0.05)), at(r, 0.05, top(0.05) - HIGH), at(l, 0.05, top(0.05) - HIGH)]);
      put(materials, oak, [(-out[0] * slope) / down, (-out[1] * slope) / down, -1 / down], [at(l, 0.05, top(0.05) - HIGH), at(r, 0.05, top(0.05) - HIGH), at(r, tail, top(tail) - HIGH), at(l, tail, top(tail) - HIGH)]);
      for (const [x, way] of [
        [l, -1],
        [r, 1],
      ])
        put(materials, oak, [ux * way, uy * way, 0], [at(x, 0.05, top(0.05)), at(x, tail, top(tail)), at(x, tail, top(tail) - HIGH), at(x, 0.05, top(0.05) - HIGH)]);
    }
  }
}
