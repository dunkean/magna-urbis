/** A house opened at one storey, as triangles: the storeys below are whole, the one shown is cut at the height of a head. */
import type { Surface } from '../../../../rust/bridge/housesContract';
import { surfaceTriangles } from '../../render/urbanBuildingGeometry';
import { runSteps } from '../../render/cityGlBuild';
import { OPEN_HOUSE_STRIDE } from '../../render/world/openHousesLayer';
import { polygonArea } from '../../gen/core/geom';
import type { House } from './card';
import { type InteriorPlan, type PlanStorey, type Point } from './contract';
import { axisOf } from './draw';
import { FLOOR_LOOKS, floorOf } from './floors';
import { fittingLook, isLivedIn, pillow, shrunk } from './furniture';
import { fittingMesh } from './fittingMesh';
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
  LOW = rgb('#a5906d'),
  FIRE = rgb('#ff9a3c'),
  EARTH = rgb('#8f8a6a'),
  COVER = rgb('#8a6a4c'),
  BESIDE = rgb('#b8ab8e'),
  /** What the eaves covered. */
  FOOTING = rgb('#8d8064'),
  EAVES = 0.6;

export interface HouseModel {
  /** Optional MU Extra surfaces. Negative pattern values encode their texture layer. */
  exposure?: number;
  /** Workshop lighting for contemporary materials and compacted earth. */
  studio?: 'modern' | 'medina';
  data: Float32Array;
  count: number;
  /** Map point at the origin, radius of the house, and the height of the floor shown. */
  centre: Point;
  radius: number;
  floor: number;
  /** Where the bottom of the plan is (radians): the two views are turned alike. */
  facing: number;
  /** Optional initial elevation in radians for a tall exterior. */
  pitch?: number;
  /** The corners of the house on the map. */
  corners: readonly Point[];
  /** Height range for framing a whole building, including its roof. */
  bounds?: readonly [low: number, high: number];
}

type Stair = PlanStorey['stairs'][number];

/** The part of the stair outline actually occupied by the treads. */
export function stairRun({ foot, head, outline }: Stair) {
  if (outline.length < 3) return;
  const length = Math.hypot(head.x - foot.x, head.y - foot.y);
  if (length <= 0.84 || !Number.isFinite(length)) return;
  const ux = (head.x - foot.x) / length,
    uy = (head.y - foot.y) / length,
    [a, b, c] = outline,
    half = Math.min(Math.hypot(b.x - a.x, b.y - a.y), Math.hypot(c.x - b.x, c.y - b.y)) / 2 - 0.03;
  if (half <= 0) return;
  const from = 0.42,
    to = length - 0.42,
    ring = (low: number, high: number): Point[] =>
      [
        [low, -half],
        [high, -half],
        [high, half],
        [low, half],
      ].map(([l, w]) => ({ x: foot.x + ux * l - uy * w, y: foot.y + uy * l + ux * w }));
  return { from, to, ring, ux, uy, half };
}

/** The lowest eaves of the bodies still standing give the height of each storey. */
export const storeyHeights = ({ card, eaves }: Pick<House, 'card' | 'eaves'>, plan: InteriorPlan): number[] => plan.storeys.map((_, s) => Math.max(2.3, Math.min(3.4, ...card.bodies.flatMap(({ floors }, i) => (floors > s ? [eaves[i] / floors] : [])))));
export const floorAt = (heights: number[], s: number): number => heights.slice(0, s).reduce((sum, h) => sum + h, 0.15);
export const treadCount = (height: number): number => Math.max(1, Math.ceil(height / 0.21));

interface BuiltStorey {
  selectedRoom?: number;
  facade?: Rgb;
  wallPattern?: number;
  lining?: Rgb;
  liningPattern?: number;
  height: number;
  slab: Surface;
  /** Enclosed walk view. The stairwell is cut through both ceiling and floor. */
  ceiling?: Surface;
  /** Floor away from the wells of the arriving stairs, by room. */
  floors: Surface[];
  climbs: ReadonlySet<Stair>;
}

export interface HouseConstruction {
  /** Reuse the walk-through fittings on one exposed workshop floor only. */
  detailedFloor?: number;
  /** Partial cellars must not lower the courtyard under adjacent wings. */
  street?: { level: number; outside: (disc: Point[]) => Surface };
  storeys: BuiltStorey[];
  facing: number;
  ground: Rgb;
  frame: Rgb;
  front: Rgb;
  glass: Rgb;
  slab: Rgb;
  wallPattern: number;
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
export function houseModel(...args: Parameters<typeof houseModelSteps>): HouseModel {
  return runSteps(houseModelSteps(...args));
}

/** A walking visit builds all storeys. Let the camera advance during construction. */
export function* houseModelSteps({ card, eaves, solids = [] }: House, plan: InteriorPlan, shown: number, facade: Rgb, onMap = false, bare = false, built?: HouseConstruction): Generator<void, HouseModel> {
  const out: number[] = [],
    lookOf = fittingLook(plan),
    all = card.bodies.flatMap(body => body.outline),
    [x0, y0, x1, y1] = [Math.min(...all.map(p => p.x)), Math.min(...all.map(p => p.y)), Math.max(...all.map(p => p.x)), Math.max(...all.map(p => p.y))],
    centre = all.length ? { x: (x0 + x1) / 2, y: (y0 + y1) / 2 } : { x: 0, y: 0 },
    radius = all.length ? Math.hypot(x1 - x0, y1 - y0) / 2 : 0;
  const face = (points: readonly V3[], normal: V3, colour: Rgb, uv?: readonly (readonly [number, number])[], pattern = 0): void => {
    for (let i = 2; i < points.length; i++) for (const k of [0, i - 1, i]) out.push(points[k][0] - centre.x, points[k][1], points[k][2] - centre.y, ...normal, ...colour, uv?.[k][0] ?? 0, uv?.[k][1] ?? 0, pattern);
  };
  /** A block on a ring of the map, from one height to another. Without `ends`, a stretch of wall (`band`) has its two long sides only. */
  const block = (ring: readonly Point[], low: number, high: number, colour: Rgb, top: Rgb | null = colour, outside?: { towards: Point; colour: Rgb; pattern?: number }, ends = true, inner = false, recess = 0, liningPattern = 0): void => {
    if (high - low < 1e-3) return;
    const turn = (polygonArea(ring) > 0 ? 1 : -1) * (inner ? -1 : 1);
    ring.forEach((a, i) => {
      const b = ring[(i + 1) % ring.length],
        l = Math.hypot(b.x - a.x, b.y - a.y);
      if (l < 1e-6 || (!ends && i % 2)) return;
      const n: V3 = [((b.y - a.y) / l) * turn, 0, (-(b.x - a.x) / l) * turn];
      const point = (p: Point, height: number): V3 => [p.x - n[0] * recess, height, p.y - n[2] * recess],
        points = [point(a, low), point(b, low), point(b, high), point(a, high)],
        exterior = outside && n[0] * outside.towards.x + n[2] * outside.towards.y > 0.9 ? outside : undefined,
        pattern = exterior ? exterior.pattern : liningPattern,
        uv = pattern ? points.map(([x, h, z]) => [x * -n[2] + z * n[0], h] as const) : undefined;
      face(points, n, exterior?.colour ?? colour, uv, pattern);
    });
    if (!top) return;
    for (const points of surfaceTriangles([{ outer: [...ring], holes: [] }]))
      face(
        points.map((p): V3 => [p.x, high, p.y]),
        [0, 1, 0],
        top,
      );
  };
  // A single walking visit or the building window. Keep the whole-map cutaway and workshop lightweight.
  const fittings = built?.storeys[0]?.ceiling || built?.detailedFloor !== undefined || (!built && !onMap) ? fittingMesh(block, face, rgb, GLOW) : undefined;
  const band = (wall: Wall, from: number, to: number, t0: number, t1: number): Point[] => [alongWall(wall, from, t0), alongWall(wall, to, t0), alongWall(wall, to, t1), alongWall(wall, from, t1)];

  const heights = built?.storeys.map(({ height }) => height) ?? storeyHeights({ card, eaves }, plan),
    last = built && shown === -1 ? heights.length - 1 : shown;

  // The ground, and the neighbours up to the knee.
  const reach = radius + 7,
    disc = Array.from({ length: 48 }, (_, i): Point => ({ x: centre.x + Math.cos((i * Math.PI) / 24) * reach, y: centre.y + Math.sin((i * Math.PI) / 24) * reach }));
  if (onMap) {
    const footing = built?.storeys[0]?.slab.map(s => s.outer) ?? card.bodies.map(body => body.outline);
    for (const outline of footing) block(widened(outline, EAVES), -4, built ? -0.01 : 0.03, FOOTING);
  } else {
    block(disc, -0.4, 0, built?.ground ?? EARTH);
    if (built?.street) {
      // The foundation occupies the ground footprint. Keep its stairwells
      // open down to the actual steps instead of capping them with earth.
      const grade = floorAt(heights, built.street.level) - 0.15;
      for (const triangle of surfaceTriangles(built.street.outside(disc)))
        face(
          triangle.map((p): V3 => [p.x, grade, p.y]),
          [0, 1, 0],
          built.ground,
        );
    }
  }
  if (!onMap) for (const ring of card.neighbours) if (ring.every(p => Math.hypot(p.x - centre.x, p.y - centre.y) < reach)) block(ring, 0, 0.5, BESIDE);

  // What has no rooms stays shut beside them.
  if (!built && plan.storeys[0].wall !== 0) card.bodies.forEach(({ outline }, i) => isPlanned(outline, plan) || block(outline, 0, Math.min(eaves[i], floorAt(heights, shown) + CUT), BESIDE, COVER));
  if (!built) for (const { ring, height } of solids) block(ring, 0, Math.min(height, floorAt(heights, shown) + CUT), BESIDE, COVER);
  // A terrace ends a step under the floor it bears.
  const putGrounds = (storey: PlanStorey | undefined, low: number, onFloor = false): void => {
    for (const { kind, outline } of storey?.grounds ?? []) {
      const { colour, height, inner } = lookOf(kind),
        high = low + (kind === 'stage' || kind === 'altar' ? height : onFloor ? Math.min(height, 0.12) : 0.12);
      block(outline, low, high, STONE, rgb(colour));
      if (inner) block(shrunk(outline, inner[1]), high, high + 0.01, rgb(inner[0]));
    }
  };
  if (!built) putGrounds(plan.storeys[0], 0);
  for (let s = 0; s <= last; s++) {
    const storey = plan.storeys[s],
      level = built?.storeys[s],
      base = floorAt(heights, s),
      open = s === shown,
      detailedCut = built?.detailedFloor === s,
      detail = built?.detailedFloor === undefined || detailedCut ? fittings : undefined,
      attic = s >= plan.storeys.length - (plan.attic || 0),
      top = base + (level ? (open ? Math.min(heights[s], CUT) : heights[s]) : open ? (attic ? 1.5 : CUT) : heights[s] - UNDER),
      walls = wallsOf(storey);
    if (level) putGrounds(storey, storey.wall === 0 || s ? base : 0, storey.wall === 0);
    if (level && built) {
      if (level.ceiling) yield;
      if (level.ceiling)
        for (const triangle of surfaceTriangles(level.ceiling))
          face(
            triangle.map(p => [p.x, top - SLAB, p.y]),
            [0, -1, 0],
            PLASTER,
          );
      const low = built.street?.level === s ? base - 0.15 : s ? base - SLAB : 0,
        high = base - 0.008;
      for (const { outer, holes } of level.slab) {
        // Where a slab stacks on a lower facade, the smaller offset avoids coplanar faces.
        block(outer, low, high, built.slab, null, undefined, true, false, 0.002);
        for (const hole of holes) block(hole, low, high, built.slab, null, undefined, true, true, 0.002);
      }
      for (const triangle of surfaceTriangles(level.slab)) {
        face(
          triangle.map(p => [p.x, high, p.y]),
          [0, 1, 0],
          built.slab,
        );
        if (s && !level.ceiling)
          face(
            triangle.map(p => [p.x, low, p.y]),
            [0, -1, 0],
            built.slab,
          );
      }
    }
    for (const [i, { kind, outline, floor }] of storey.rooms.entries()) {
      const [colour, look] = floorOf(plan.culture, kind, floor),
        u = axisOf(outline),
        baseHue = rgb(colour),
        hue: Rgb = open && level?.selectedRoom === i ? [baseHue[0] * 0.35, baseHue[1] * 0.35 + 0.45, baseHue[2] * 0.35 + 0.4] : baseHue;
      if (open || level)
        for (const points of surfaceTriangles(level?.floors[i] ?? [{ outer: outline, holes: [] }]))
          face(
            points.map((p): V3 => [p.x, base, p.y]),
            [0, 1, 0],
            hue,
            points.map(p => [(p.x - centre.x) * u.x + (p.y - centre.y) * u.y, (p.y - centre.y) * u.x - (p.x - centre.x) * u.y] as const),
            FLOOR_LOOKS.indexOf(look) + 1,
          );
    }
    if (open)
      for (const ring of storey.low ?? [])
        for (const points of surfaceTriangles([{ outer: ring, holes: [] }]))
          face(
            points.map((p): V3 => [p.x, base + 0.006, p.y]),
            [0, 1, 0],
            LOW,
          );
    for (const wall of walls) {
      if (level?.ceiling) yield;
      // Nobody sees the rooms of a closed storey.
      if (!level && !open && !wall.outer) continue;
      const [t0, t1] = wall.outer ? [0, wall.thick] : [-wall.thick / 2, wall.thick / 2],
        outside = wall.outer ? { towards: { x: -wall.inward.x, y: -wall.inward.y }, colour: level?.facade ?? facade, pattern: level?.wallPattern ?? built?.wallPattern } : undefined,
        // Under a storey the head of a wall is out of sight.
        cut = open || level ? WALL_CUT : null,
        low = level ? base : s ? base - SLAB : 0,
        lining = level?.lining ?? PLASTER,
        part = (from: number, to: number, y0: number, y1: number, head = cut): void => block(band(wall, from, to, t0, t1), y0, Math.min(y1, top), lining, head, outside, !!wall.loose, false, 0, level?.liningPattern);
      for (const [from, to] of stretches(wall, () => true)) part(from, to, low, top);
      if (level?.ceiling || detailedCut) {
        // A timber skirting shows where a pale wall meets the floor, especially along a landing.
        for (const [a, b] of stretches(wall, opening => !!opening.door)) block(band(wall, a, b, t0 - 0.012, t1 + 0.012), base, base + 0.095, WOOD, WOOD, undefined, false);
      }
      for (const { from, to, door, window } of wall.openings) {
        // The ends of a stretch of wall show in its openings alone: elsewhere they would shine through the joints.
        // Inside, a window is as high as it is from the street; a cut house shows them all at one height.
        const real = level?.ceiling && window?.head !== undefined ? window : undefined,
          foot = base + (door ? UNDER : (real?.sill ?? SILL)),
          high = door?.open ? top : Math.min(top, base + (real ? Math.max(real.head!, (real.sill ?? 0) + 0.2) : LINTEL));
        // Between two posts the floor goes on.
        if (!door?.open) part(from, to, low, foot, door ? cut : lining);
        if (high > foot && to > from) {
          for (const [s, way] of [
            [from, 1],
            [to, -1],
          ]) {
            // A side open from corner to corner has no post of its own.
            if (door?.open && (s < 0.05 || s > wall.length - 0.05)) continue;
            const [p, q] = [alongWall(wall, s, t0), alongWall(wall, s, t1)];
            face(
              [
                [p.x, foot, p.y],
                [q.x, foot, q.y],
                [q.x, high, q.y],
                [p.x, high, p.y],
              ],
              [wall.along.x * way, 0, wall.along.y * way],
              lining,
            );
          }
          // In Walk the existing depth buffer already contains the town behind this wall.
          // Leave the panes open between the solid jambs, sill and mullion.
          if (!door && !level?.ceiling) {
            const glass = built?.glass ?? GLASS;
            block(band(wall, from, to, (t0 + t1) / 2 - 0.02, (t0 + t1) / 2 + 0.02), foot, high, glass, glass, undefined, false);
          }
          if (built && !door?.arch && !door?.open && (wall.outer || level?.ceiling || detailedCut)) {
            const edge = Math.min(0.055, (to - from) / 5),
              frame = (a: number, b: number, y0: number, y1: number): void => block(band(wall, a, b, t0 - 0.035, t1 + 0.025), y0, Math.min(y1, top), built.frame);
            if (level?.ceiling)
              face(
                band(wall, from, to, t0 - 0.035, t1 + 0.025).map(p => [p.x, high - edge, p.y]),
                [0, -1, 0],
                built.frame,
              );
            frame(from, from + edge, foot, high);
            frame(to - edge, to, foot, high);
            if (detailedCut || top >= base + LINTEL) frame(from + edge, to - edge, high - edge, high);
            if (!door) {
              frame(from, to, foot - edge, foot + edge);
              if (detailedCut) {
                frame(from, to, foot - 0.08, foot - 0.02);
                frame(from, to, foot + (high - foot) * 0.58, foot + (high - foot) * 0.58 + 0.035);
              }
              if (to - from >= 0.55) frame((from + to - edge) / 2, (from + to + edge) / 2, foot, high);
            }
          }
        }
        if (top > high) part(from, to, high, top);
        if (!door || door.arch || door.open || (level?.ceiling ? !wall.outer || (!s && door.front) : isArch(door)) || to - from < 0.07) continue;
        const colour = door.front ? (built?.front ?? FRONT) : WOOD;
        if (!open && (!built || shown < 0)) {
          const mid = level ? (t0 + t1) / 2 : 0.125;
          block(band(wall, from, to, mid - 0.025, mid + 0.025), base, Math.min(top, base + LINTEL), colour);
          continue;
        }
        // Ajar, into the room it opens on.
        const into = insideRing(storey.rooms[door.rooms[0]]?.outline ?? [], alongWall(wall, (from + to) / 2, 0.45)) ? 1 : -1,
          hinge = alongWall(wall, from + 0.03, wall.outer ? t1 : 0),
          width = to - from - 0.06,
          angle = 1.2,
          leaf = { x: wall.along.x * Math.cos(angle) + wall.inward.x * into * Math.sin(angle), y: wall.along.y * Math.cos(angle) + wall.inward.y * into * Math.sin(angle) },
          thick = { x: -leaf.y * 0.05, y: leaf.x * 0.05 },
          tip = { x: hinge.x + leaf.x * width, y: hinge.y + leaf.y * width };
        block([hinge, tip, { x: tip.x + thick.x, y: tip.y + thick.y }, { x: hinge.x + thick.x, y: hinge.y + thick.y }], base + 0.02, Math.min(top, base + 1.95), colour);
      }
    }
    if (!open && !level) {
      // A lower wing keeps its ceiling, under a roof that is not drawn.
      for (const { body, outline } of storey.rooms) if (!plan.storeys[s + 1].rooms.some(room => room.body === body)) block(outline, top, top + 0.1, COVER);
      continue;
    }
    for (const { outline } of storey.hearths) {
      if (s || !detail || outline.length !== 4) block(outline, base, top, STONE, WALL_CUT);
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
      if (!front) {
        if (detail && outline.length === 4) block(outline, base, top, STONE, WALL_CUT);
        continue;
      }
      if (detail && outline.length === 4) {
        detail.hearth(outline, front, base, top);
        continue;
      }
      const { a, b, n } = front,
        spot = (t: number, y: number): V3 => [a.x + (b.x - a.x) * t + n.x * 0.01, base + y, a.y + (b.y - a.y) * t + n.y * 0.01];
      face([spot(0.18, 0.05), spot(0.82, 0.05), spot(0.82, 0.85), spot(0.18, 0.85)], [n.x, 0, n.y], FIRE, undefined, GLOW);
    }
    for (const { kind, outline } of (bare && isLivedIn(plan) ? [] : storey.furniture) ?? []) {
      if (level?.ceiling) yield;
      const { colour, height, inner } = lookOf(kind),
        high = Math.min(top, base + height),
        hue = rgb(colour);
      if (detail?.piece(kind, outline, base, high - base, hue)) continue;
      const lid = kind === 'bed' ? pillow(outline) : inner && shrunk(outline, inner[1]);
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
    for (const stair of storey.stairs) {
      if (level?.ceiling) yield;
      const run = stairRun(stair);
      if (!run) continue;
      const climbs = level ? level.climbs.has(stair) : s + 1 < plan.storeys.length;
      if (level && !climbs) continue;
      const { from, to, ring } = run,
        steps = level ? treadCount(heights[s]) : 13;
      for (let k = 0; k < steps; k++) {
        const tread = ring(from + ((to - from) * k) / steps, from + ((to - from) * (k + 1)) / steps),
          rise = (heights[s] * (k + 1)) / steps;
        if (level && open && rise > top - base + 1e-6) break;
        if (climbs) {
          // Stacked flights need headroom beneath the next flight.
          const low = level?.ceiling && s ? base + rise - heights[s] / steps - 0.035 : base;
          block(tread, low, base + rise, TREAD);
          if (level?.ceiling) {
            if (s)
              face(
                tread.map(p => [p.x, low, p.y]),
                [0, -1, 0],
                WOOD,
              );
            const edge = ring(from + ((to - from) * k) / steps, from + ((to - from) * (k + 0.12)) / steps);
            face(
              edge.map(p => [p.x, base + rise + 0.002, p.y]),
              [0, 1, 0],
              WOOD,
            );
          }
        }
        // Seen from the floor they arrive at, the steps sink into the dark.
        else block(tread, base, base + UNDER, TREAD.map(c => c * (0.12 + (0.88 * (k + 1)) / steps)) as unknown as Rgb);
      }
    }
  }
  return { data: new Float32Array(out), count: out.length / STRIDE, centre, radius, floor: shown < 0 ? 0 : floorAt(heights, shown), facing: built?.facing ?? layOf(card, plan).angle, corners: all };
}
