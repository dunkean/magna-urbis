/** A house opened at one storey, as triangles: the storeys below are whole, the one shown is cut at the height of a head. */
import { surfaceTriangles } from '../../render/urbanBuildingGeometry';
import { OPEN_HOUSE_STRIDE } from '../../render/world/openHousesLayer';
import { polygonArea } from '../../gen/core/geom';
import type { House } from './card';
import { PARTITION, type InteriorPlan, type Point } from './contract';
import { axisOf } from './draw';
import { FLOOR_LOOKS, floorOf } from './floors';
import { fittingLook, isLivedIn, pillow, shrunk } from './furniture';
import { layOf } from './sheet';
import { alongWall, insideRing, isArch, isPlanned, stretches, wallsOf, type Wall } from './walls';

/** Position, normal, colour, place on the floor (m), pattern of the floor. */
export const STRIDE = OPEN_HOUSE_STRIDE;
type Rgb = readonly [number, number, number];
type V3 = readonly [number, number, number];
/** The pattern of a fire (FLOOR_PATTERN_GLSL); those of the floors follow FLOOR_LOOKS from 1. */
const GLOW = 20;
/** Height (m) the shown storey is cut at, and the parts of a wall. */
const CUT = 2,
  SILL = 0.9,
  LINTEL = 2.05,
  SLAB = 0.12,
  /** What ends under a floor stops short of it: two surfaces at one height would flicker. */
  UNDER = 0.03;
export const rgb = (hex: string): Rgb => [1, 3, 5].map(i => (parseInt(hex.slice(i, i + 2), 16) / 255) ** 2.2) as unknown as Rgb;
const WALL_CUT = rgb('#3a2c22'),
  PLASTER = rgb('#efe4cc'),
  GLASS = rgb('#a9cdd8'),
  WOOD = rgb('#7a5030'),
  FRONT = rgb('#96401f'),
  TREAD = rgb('#a8794a'),
  STONE = rgb('#8a7464'),
  FIRE = rgb('#ff9a3c'),
  EARTH = rgb('#8f8a6a'),
  COVER = rgb('#8a6a4c'),
  BESIDE = rgb('#b8ab8e'),
  /** What the eaves covered. */
  FOOTING = rgb('#8d8064'),
  EAVES = 0.6;

export interface HouseModel {
  data: Float32Array;
  count: number;
  /** Map point at the origin, radius of the house, and the height of the floor shown. */
  centre: Point;
  radius: number;
  floor: number;
  /** Where the bottom of the plan is (radians): the two views are turned alike. */
  facing: number;
  /** The corners of the house on the map. */
  corners: readonly Point[];
}

/** A ring pushed outwards, or inwards. */
export function widened(ring: readonly Point[], by: number): Point[] {
  const turn = polygonArea(ring) > 0 ? 1 : -1,
    out = ring.map((a, i) => {
      const b = ring[(i + 1) % ring.length],
        l = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      return { x: ((b.y - a.y) / l) * turn, y: (-(b.x - a.x) / l) * turn };
    });
  return ring.map((p, i) => {
    const [m, n] = [out[(i + ring.length - 1) % ring.length], out[i]],
      k = by / Math.max(0.4, 1 + m.x * n.x + m.y * n.y);
    return { x: p.x + (m.x + n.x) * k, y: p.y + (m.y + n.y) * k };
  });
}

/** `onMap`: stands on the map among its neighbours, instead of on a ground of its own. `bare`: a house too far to see its furniture. */
export function houseModel({ card, eaves }: House, plan: InteriorPlan, shown: number, facade: Rgb, onMap = false, bare = false): HouseModel {
  const out: number[] = [],
    lookOf = fittingLook(plan),
    all = card.bodies.flatMap(body => body.outline),
    [x0, y0, x1, y1] = [Math.min(...all.map(p => p.x)), Math.min(...all.map(p => p.y)), Math.max(...all.map(p => p.x)), Math.max(...all.map(p => p.y))],
    centre = { x: (x0 + x1) / 2, y: (y0 + y1) / 2 },
    radius = Math.hypot(x1 - x0, y1 - y0) / 2;
  const face = (points: readonly V3[], normal: V3, colour: Rgb, uv?: readonly (readonly [number, number])[], pattern = 0): void => {
    for (let i = 2; i < points.length; i++) for (const k of [0, i - 1, i]) out.push(points[k][0] - centre.x, points[k][1], points[k][2] - centre.y, ...normal, ...colour, uv?.[k][0] ?? 0, uv?.[k][1] ?? 0, pattern);
  };
  /** A block on a ring of the map, from one height to another. Without `ends`, a stretch of wall (`band`) has its two long sides only. */
  const block = (ring: readonly Point[], low: number, high: number, colour: Rgb, top: Rgb | null = colour, outside?: { towards: Point; colour: Rgb }, ends = true): void => {
    if (high - low < 1e-3) return;
    const turn = polygonArea(ring) > 0 ? 1 : -1;
    ring.forEach((a, i) => {
      const b = ring[(i + 1) % ring.length],
        l = Math.hypot(b.x - a.x, b.y - a.y);
      if (l < 1e-6 || (!ends && i % 2)) return;
      const n: V3 = [((b.y - a.y) / l) * turn, 0, (-(b.x - a.x) / l) * turn];
      face(
        [
          [a.x, low, a.y],
          [b.x, low, b.y],
          [b.x, high, b.y],
          [a.x, high, a.y],
        ],
        n,
        outside && n[0] * outside.towards.x + n[2] * outside.towards.y > 0.9 ? outside.colour : colour,
      );
    });
    if (!top) return;
    for (const points of surfaceTriangles([{ outer: [...ring], holes: [] }]))
      face(
        points.map((p): V3 => [p.x, high, p.y]),
        [0, 1, 0],
        top,
      );
  };
  const band = (wall: Wall, from: number, to: number, t0: number, t1: number): Point[] => [alongWall(wall, from, t0), alongWall(wall, to, t0), alongWall(wall, to, t1), alongWall(wall, from, t1)];

  /** Storeys stand on each other: the body with the lowest eaves gives the height of a floor. */
  const heights = plan.storeys.map((_, s) => Math.max(2.3, Math.min(3.4, ...card.bodies.flatMap(({ floors }, i) => (floors > s ? [eaves[i] / floors] : []))))),
    floorAt = (s: number): number => heights.slice(0, s).reduce((sum, h) => sum + h, 0.15);

  // The ground, and the neighbours up to the knee.
  const reach = radius + 7,
    disc = Array.from({ length: 48 }, (_, i): Point => ({ x: centre.x + Math.cos((i * Math.PI) / 24) * reach, y: centre.y + Math.sin((i * Math.PI) / 24) * reach }));
  if (onMap) for (const { outline } of card.bodies) block(widened(outline, EAVES), -4, 0.03, FOOTING);
  else block(disc, -0.4, 0, EARTH);
  if (!onMap) for (const ring of card.neighbours) if (ring.every(p => Math.hypot(p.x - centre.x, p.y - centre.y) < reach)) block(ring, 0, 0.5, BESIDE);

  // What has no rooms stays shut beside them.
  if (plan.storeys[0].wall !== 0) card.bodies.forEach(({ outline }, i) => isPlanned(outline, plan) || block(outline, 0, Math.min(eaves[i], floorAt(shown) + CUT), BESIDE, COVER));
  // A terrace ends a step under the floor it bears.
  for (const { kind, outline } of plan.storeys[0].grounds ?? []) {
    const { colour, height, inner } = lookOf(kind),
      high = kind === 'stage' || kind === 'altar' ? height : 0.12;
    block(outline, 0, high, STONE, rgb(colour));
    if (inner) block(shrunk(outline, inner[1]), high, high + 0.01, rgb(inner[0]));
  }
  for (let s = 0; s <= shown; s++) {
    const storey = plan.storeys[s],
      base = floorAt(s),
      open = s === shown,
      attic = plan.attic && s === plan.storeys.length - 1,
      top = base + (open ? (attic ? 1.5 : CUT) : heights[s] - UNDER),
      walls = wallsOf(storey);
    for (const { kind, outline } of storey.rooms) {
      const [colour, look] = floorOf(plan.culture, kind),
        u = axisOf(outline),
        hue = rgb(colour);
      if (open)
        for (const points of surfaceTriangles([{ outer: outline, holes: [] }]))
          face(
            points.map((p): V3 => [p.x, base, p.y]),
            [0, 1, 0],
            hue,
            points.map(p => [(p.x - centre.x) * u.x + (p.y - centre.y) * u.y, (p.y - centre.y) * u.x - (p.x - centre.x) * u.y] as const),
            FLOOR_LOOKS.indexOf(look) + 1,
          );
    }
    for (const wall of walls) {
      // Nobody sees the rooms of a closed storey.
      if (!open && !wall.outer) continue;
      const [t0, t1] = wall.outer ? [0, wall.thick] : [-PARTITION / 2, PARTITION / 2],
        outside = wall.outer ? { towards: { x: -wall.inward.x, y: -wall.inward.y }, colour: facade } : undefined,
        // Under a storey the head of a wall is out of sight.
        cut = open ? WALL_CUT : null,
        low = s ? base - SLAB : 0,
        part = (from: number, to: number, y0: number, y1: number, head = cut): void => block(band(wall, from, to, t0, t1), y0, Math.min(y1, top), PLASTER, head, outside, false);
      for (const [from, to] of stretches(wall, () => true)) part(from, to, low, top);
      for (const { from, to, door } of wall.openings) {
        // The ends of a stretch of wall show in its openings alone: elsewhere they would shine through the joints.
        const foot = base + (door ? UNDER : SILL),
          high = Math.min(top, base + LINTEL);
        part(from, to, low, foot, door ? cut : PLASTER);
        if (high > foot) {
          for (const [s, way] of [
            [from, 1],
            [to, -1],
          ]) {
            const [p, q] = [alongWall(wall, s, t0), alongWall(wall, s, t1)];
            face(
              [
                [p.x, foot, p.y],
                [q.x, foot, q.y],
                [q.x, high, q.y],
                [p.x, high, p.y],
              ],
              [wall.along.x * way, 0, wall.along.y * way],
              PLASTER,
            );
          }
          if (!door) block(band(wall, from, to, (t0 + t1) / 2 - 0.02, (t0 + t1) / 2 + 0.02), foot, high, GLASS, GLASS, undefined, false);
        }
        if (top > base + LINTEL) part(from, to, base + LINTEL, top);
        if (!door || isArch(door)) continue;
        const colour = door.front ? FRONT : WOOD;
        if (!open) {
          block(band(wall, from, to, 0.1, 0.15), base, base + LINTEL, colour);
          continue;
        }
        // Ajar, into the room it opens on.
        const into = insideRing(storey.rooms[door.rooms[0]].outline, alongWall(wall, (from + to) / 2, 0.45)) ? 1 : -1,
          hinge = alongWall(wall, from + 0.03, wall.outer ? t1 : 0),
          width = to - from - 0.06,
          angle = 1.2,
          leaf = { x: wall.along.x * Math.cos(angle) + wall.inward.x * into * Math.sin(angle), y: wall.along.y * Math.cos(angle) + wall.inward.y * into * Math.sin(angle) },
          thick = { x: -leaf.y * 0.05, y: leaf.x * 0.05 },
          tip = { x: hinge.x + leaf.x * width, y: hinge.y + leaf.y * width };
        block([hinge, tip, { x: tip.x + thick.x, y: tip.y + thick.y }, { x: hinge.x + thick.x, y: hinge.y + thick.y }], base + 0.02, Math.min(top, base + 1.95), colour);
      }
    }
    if (!open) {
      // A lower wing keeps its ceiling, under a roof that is not drawn.
      for (const { body, outline } of storey.rooms) if (!plan.storeys[s + 1].rooms.some(room => room.body === body)) block(outline, top, top + 0.1, COVER);
      continue;
    }
    for (const { outline } of storey.hearths) {
      block(outline, base, top, STONE, WALL_CUT);
      if (s) continue;
      // The fire, on the side of the room.
      const turn = polygonArea(outline) > 0 ? 1 : -1,
        fronts = outline.map((a, i) => {
          const b = outline[(i + 1) % outline.length],
            l = Math.hypot(b.x - a.x, b.y - a.y) || 1,
            n = { x: ((b.y - a.y) / l) * turn, y: (-(b.x - a.x) / l) * turn },
            m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
          // Not the side that leans on a wall.
          const leans = walls.some(w => {
            const s = (m.x - w.a.x) * w.along.x + (m.y - w.a.y) * w.along.y;
            return s > 0 && s < w.length && Math.abs(n.x * w.inward.x + n.y * w.inward.y) > 0.9 && Math.abs((m.x + n.x * 0.12 - w.a.x) * w.inward.x + (m.y + n.y * 0.12 - w.a.y) * w.inward.y) < 0.33;
          });
          return { a, b, l, n, leans };
        }),
        front = fronts.filter(f => !f.leans).sort((p, q) => q.l - p.l)[0];
      if (!front) continue;
      const { a, b, n } = front,
        spot = (t: number, y: number): V3 => [a.x + (b.x - a.x) * t + n.x * 0.01, base + y, a.y + (b.y - a.y) * t + n.y * 0.01];
      face([spot(0.18, 0.05), spot(0.82, 0.05), spot(0.82, 0.85), spot(0.18, 0.85)], [n.x, 0, n.y], FIRE, undefined, GLOW);
    }
    for (const { kind, outline } of (bare && isLivedIn(plan) ? [] : storey.furniture) ?? []) {
      const { colour, height, inner } = lookOf(kind),
        high = Math.min(top, base + height),
        hue = rgb(colour),
        lid = kind === 'bed' ? pillow(outline) : inner && shrunk(outline, inner[1]);
      // A stall is a manger and its two sides; what is round is wider at its foot.
      if (kind === 'tree') {
        block(shrunk(outline, 0.19), base, base + 1.6, WOOD);
        block(outline, base + 1.18, base + 2.42, hue);
        block(shrunk(outline, 0.72), base + 2.42, base + height, rgb(inner![0]));
        continue;
      }
      if (kind === 'rail') {
        const [a, b, , d] = outline;
        const across = Math.hypot(b.x - a.x, b.y - a.y) > Math.hypot(d.x - a.x, d.y - a.y);
        for (const y of [0.35, 0.74]) block(outline, base + y, base + y + 0.1, hue);
        for (const end of [0, 1]) {
          const side = across ? [a, d] : [a, b],
            to = across ? b : d;
          const post = (p: Point, t: number) => ({ x: p.x + (to.x - a.x) * t, y: p.y + (to.y - a.y) * t });
          const u = end ? 0.94 : 0;
          block([post(side[0], u), post(side[0], u + 0.06), post(side[1], u + 0.06), post(side[1], u)], base, base + height, hue);
        }
        continue;
      }
      if (kind === 'stall') {
        const [a, b, c, d] = outline,
          side = (p: Point, q: Point): Point[] => {
            const l = Math.hypot(q.x - p.x, q.y - p.y),
              n = { x: (-(q.y - p.y) / l) * 0.04, y: ((q.x - p.x) / l) * 0.04 };
            return [
              { x: p.x - n.x, y: p.y - n.y },
              { x: q.x - n.x, y: q.y - n.y },
              { x: q.x + n.x, y: q.y + n.y },
              { x: p.x + n.x, y: p.y + n.y },
            ];
          };
        const [first, second] = Math.hypot(b.x - a.x, b.y - a.y) > Math.hypot(d.x - a.x, d.y - a.y) ? [side(a, b), side(d, c)] : [side(a, d), side(b, c)];
        for (const ring of [first, second]) block(ring, base, high, WOOD);
        block(shrunk(outline, 0.8), base, base + 0.06, hue);
        continue;
      }
      block(outline, base, high, hue, kind === 'pillar' ? WALL_CUT : hue);
      if (lid && inner) block(lid, high, high + 0.03, rgb(inner[0]), kind === 'fire' ? FIRE : rgb(inner[0]));
    }
    for (const { foot, head, outline } of storey.stairs) {
      const length = Math.hypot(head.x - foot.x, head.y - foot.y),
        u = { x: (head.x - foot.x) / length, y: (head.y - foot.y) / length },
        half = Math.min(Math.hypot(outline[1].x - outline[0].x, outline[1].y - outline[0].y), Math.hypot(outline[2].x - outline[1].x, outline[2].y - outline[1].y)) / 2 - 0.03,
        steps = 13,
        climbs = s + 1 < plan.storeys.length,
        step = (from: number, to: number): Point[] =>
          [
            [from, -half],
            [to, -half],
            [to, half],
            [from, half],
          ].map(([l, w]) => ({ x: foot.x + u.x * l - u.y * w, y: foot.y + u.y * l + u.x * w })),
        // The box stops short of the points one climbs from and arrives at.
        [from, to] = [0.42, length - 0.42];
      for (let k = 0; k < steps; k++) {
        const ring = step(from + ((to - from) * k) / steps, from + ((to - from) * (k + 1)) / steps);
        if (climbs) block(ring, base, base + (heights[s] * (k + 1)) / steps, TREAD);
        // Seen from the floor they arrive at, the steps sink into the dark.
        else block(ring, base, base + UNDER, TREAD.map(c => c * (0.12 + (0.88 * (k + 1)) / steps)) as unknown as Rgb);
      }
    }
  }
  return { data: new Float32Array(out), count: out.length / STRIDE, centre, radius, floor: floorAt(shown), facing: layOf(card, plan).angle, corners: all };
}
