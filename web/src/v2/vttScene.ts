/**
 * What a battle meets on the map: walls, doors, fences and lanterns inside a frame, in map metres. The table formats
 * (uvtt.ts, vttFormats.ts) and the painter of the picture read the same lists, so what is drawn and what blocks agree.
 */
import type { Point, Shape } from '../../../rust/bridge/urban';
import type { World } from '../gen/types';
import { polygonArea, polygonContains } from '../gen/core/geom';
import { difference, unionMany, type MultiPoly, type PolyH } from '../gen/geo/bool';
import { enclosureSightLines } from '../render/cityWalls';
import { blockLamps, hearthLit, parcelLamps, streetLamps } from '../render/cityNight';
import { buildCityScene } from '../render/city/model/scene';
import { buildYardEnclosures, type YardHouse } from '../render/cityLotEnclosures';
import { farmEnclosureKind } from '../render/farms';
import { farmId } from '../render/farmTrees';
import { traceYardRuns, type YardRun } from '../render/yardStyle';
import type { Rect4 } from '../render/view';
import type { ExportRect } from '../ui/exportCropGeometry';
import { activityScene } from './activitySites';
import { drawnNativeCities } from './nativeSceneEdits';

/** A closed door in a wall: its two jambs. */
export interface BattleDoor {
  a: Point;
  b: Point;
  building: string;
  width: number;
}
export interface BattleLight extends Point {
  kind: 'door' | 'gate' | 'street' | 'fire';
  /** Reach of its light (m). */
  radius: number;
}
/** The outline of a building, its wings in one piece; the holes are its courts. */
export interface BattleOutline extends PolyH {
  building: string;
}
export interface BattleLine {
  points: Point[];
  closed: boolean;
}
export interface BattleObjects {
  doors: BattleDoor[];
  lights: BattleLight[];
  outlines: BattleOutline[];
  /** Stops a step and not a look: fences, hedges, parapets, the edge of a quay. */
  low: BattleLine[];
  /** Yard walls taller than a man: they stop both. */
  high: BattleLine[];
}

/** Longest side (m) of a frame that figures walk in. A wider one is a map to travel: its houses are not obstacles. */
export const WALKED = 600;
/** What is read around the frame, so that an outline cut by its edge is whole. */
const MARGIN = 30;
const NARROW = 1.2,
  WIDE = 2.6;
const WIDE_USE = /^storage\.|^worship\.(parish|cathedral|temple|monastery|masjid|mosque|pagoda)|warehouse|barn|stable|cart|granary|gatehouse|boatshed/;
const LIT_USE = /^(worship|defence)\.|\b(inn|tavern|taberna|caravanserai|dharamshala|funduq|hotel|brewery|barracks|guard)\b/;
const RUINED = /\.(ruin|abandoned)$/;
const EYE_LEVEL = 1.7,
  DOORSTEP = 1.5;

export const rect4 = (r: ExportRect): Rect4 => ({ minX: r.x, minY: r.y, maxX: r.x + r.width, maxY: r.y + r.height });
export const samePoint = (a: Point, b: Point): boolean => Math.abs(a.x - b.x) < 1e-7 && Math.abs(a.y - b.y) < 1e-7;
export const inFrame = (p: Point, r: Rect4): boolean => p.x >= r.minX && p.x <= r.maxX && p.y >= r.minY && p.y <= r.maxY;
const dist = (a: Point, b: Point): number => Math.hypot(b.x - a.x, b.y - a.y);
const lerp = (a: Point, b: Point, t: number): Point => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
const boxNear = (points: readonly Point[], r: Rect4, pad: number): boolean => {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const p of points) ((x0 = Math.min(x0, p.x)), (y0 = Math.min(y0, p.y)), (x1 = Math.max(x1, p.x)), (y1 = Math.max(y1, p.y)));
  return x0 <= r.maxX + pad && x1 >= r.minX - pad && y0 <= r.maxY + pad && y1 >= r.minY - pad;
};
const covers = (shape: { outer: Point[]; holes?: Point[][] }, p: Point): boolean => polygonContains(shape.outer, p) && !shape.holes?.some(hole => polygonContains(hole, p));

// ---------------------------------------------------------------- lines
/** Clip a line against the frame while preserving its original direction. */
function clipSegment(a: Point, b: Point, r: Rect4): [Point, Point] | undefined {
  let start = 0,
    end = 1;
  const dx = b.x - a.x,
    dy = b.y - a.y;
  for (const [origin, delta, min, max] of [
    [a.x, dx, r.minX, r.maxX],
    [a.y, dy, r.minY, r.maxY],
  ] as const) {
    if (delta === 0) {
      if (origin < min || origin > max) return;
      continue;
    }
    const near = (min - origin) / delta,
      far = (max - origin) / delta;
    start = Math.max(start, Math.min(near, far));
    end = Math.min(end, Math.max(near, far));
    if (start >= end) return;
  }
  const first = lerp(a, b, start),
    last = lerp(a, b, end);
  if (!samePoint(first, last)) return [first, last];
}

/** The parts of a line inside the frame. */
export function pathsInFrame({ points, closed }: BattleLine, frame: Rect4): Point[][] {
  if (points.length < 2) return [];
  const result: Point[][] = [];
  let current: Point[] | undefined;
  const edges = closed ? points.length : points.length - 1;
  for (let i = 0; i < edges; i++) {
    const a = points[i],
      b = points[(i + 1) % points.length];
    if (samePoint(a, b)) continue;
    const segment = clipSegment(a, b, frame);
    if (!segment) {
      current = undefined;
      continue;
    }
    if (current && inFrame(a, frame) && samePoint(current.at(-1)!, segment[0])) current.push(segment[1]);
    else result.push((current = segment));
  }
  return result;
}

/** The part of a doorway inside the frame: a wall opened at a door never stays open. */
export const doorInFrame = ([a, b]: readonly [Point, Point], frame: Rect4): [Point, Point][] => pathsInFrame({ points: [a, b], closed: false }, frame).map(line => [line[0], line[line.length - 1]]);

interface Spot {
  /** Arc length along the ring, distance to it. */
  s: number;
  d: number;
}
function ringSpot(ring: readonly Point[], p: Point): Spot {
  let best: Spot = { s: 0, d: Infinity },
    walked = 0;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i],
      b = ring[(i + 1) % ring.length],
      length = dist(a, b);
    if (length < 1e-9) continue;
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / length ** 2)),
      d = dist(lerp(a, b, t), p);
    if (d < best.d) best = { s: walked + t * length, d };
    walked += length;
  }
  return best;
}

/** A ring opened at its doors, given by their middle and width: the walls left, and the gap of each door. */
export function openRing(ring: readonly Point[], doors: readonly { at: Point; width: number }[]): { walls: BattleLine[]; gaps: [Point, Point][] } {
  const cum = [0];
  for (let i = 0; i < ring.length; i++) cum.push(cum[i] + dist(ring[i], ring[(i + 1) % ring.length]));
  const total = cum[ring.length],
    pointAt = (s: number): Point => {
      const at = ((s % total) + total) % total;
      let i = 0;
      while (i < ring.length - 1 && cum[i + 1] <= at) i++;
      return lerp(ring[i], ring[(i + 1) % ring.length], (at - cum[i]) / (cum[i + 1] - cum[i] || 1));
    };
  const cuts: { from: number; to: number }[] = [];
  // A door near a corner slides along its wall; one wider than its wall (a round hut) keeps its place.
  const onSide = (s: number, width: number): number => {
    let i = 0;
    while (i < ring.length - 1 && cum[i + 1] <= s) i++;
    const least = cum[i] + width / 2 + 0.05,
      most = cum[i + 1] - width / 2 - 0.05;
    return least > most ? s : Math.max(least, Math.min(most, s));
  };
  for (const { s, width } of doors.map(door => ({ s: onSide(ringSpot(ring, door.at).s, door.width), width: door.width })).sort((a, b) => a.s - b.s)) {
    const from = s - width / 2,
      to = s + width / 2,
      last = cuts.at(-1);
    // Two doors never share a jamb, and a wall is left between the last and the first.
    if ((last && from < last.to + 0.05) || to > (cuts[0]?.from ?? from) + total - 0.05) continue;
    cuts.push({ from, to });
  }
  if (!cuts.length) return { walls: [{ points: [...ring], closed: true }], gaps: [] };
  const walls = cuts.map(({ to }, i): BattleLine => {
    const end = i + 1 < cuts.length ? cuts[i + 1].from : cuts[0].from + total,
      points = [pointAt(to)];
    for (let turn = -1; turn <= 1; turn++)
      for (let k = 0; k < ring.length; k++) {
        const s = cum[k] + turn * total;
        if (s > to + 1e-6 && s < end - 1e-6) points.push(ring[k]);
      }
    points.push(pointAt(end));
    return { points, closed: false };
  });
  return { walls, gaps: cuts.map(({ from, to }) => [pointAt(from), pointAt(to)]) };
}

/** The stretches of a line whose every metre passes the test, asked at its middle with the direction of the line. */
function stretches({ points, closed }: BattleLine, keep: (middle: Point, along: Point) => boolean): BattleLine[] {
  const out: BattleLine[] = [];
  let run: Point[] | undefined;
  for (let i = 0; i < points.length - (closed ? 0 : 1); i++) {
    const a = points[i],
      b = points[(i + 1) % points.length],
      length = dist(a, b);
    if (length < 1e-6) continue;
    const along = { x: (b.x - a.x) / length, y: (b.y - a.y) / length },
      steps = Math.ceil(length);
    for (let k = 0; k < steps; k++) {
      const from = lerp(a, b, k / steps),
        to = lerp(a, b, (k + 1) / steps);
      if (!keep(lerp(from, to, 0.5), along)) {
        run = undefined;
        continue;
      }
      if (!run) out.push({ points: (run = [from, to]), closed: false });
      else if (k) run[run.length - 1] = to;
      else run.push(to);
    }
  }
  return out;
}

// ---------------------------------------------------------------- buildings
interface Built {
  id: string;
  outlines: BattleOutline[];
  /** Where people come from: the door is on the wall nearest to it. */
  entrances: Point[];
  wide: boolean;
  lit: boolean;
}

function builtOf(id: string, footprint: readonly Shape[], entrances: Point[], use: string): Built | undefined {
  const outlines = unionMany(footprint.filter(s => s.outer.length > 2).map(s => ({ outer: s.outer, holes: s.holes ?? [] }))).map(shape => ({ ...shape, building: id }));
  return outlines.length ? { id, outlines, entrances, wide: WIDE_USE.test(use), lit: LIT_USE.test(use) && !RUINED.test(use) } : undefined;
}

function buildingsNear(world: World, frame: Rect4): Built[] {
  const out: Built[] = [],
    add = (built: Built | undefined): void => void (built && out.push(built));
  for (const buildings of [...drawnNativeCities(world).map(town => town.scene?.buildings ?? []), activityScene(world)?.buildings ?? []])
    for (const building of buildings) {
      if (building.function === 'open_space' || !building.footprint.some(s => boxNear(s.outer, frame, MARGIN))) continue;
      const role = (building as { programme?: { role?: string | null } }).programme?.role ?? '';
      add(builtOf(building.id, building.footprint, building.entrance ? [building.entrance] : [], role || building.function));
    }
  // Imported and TypeScript towns have no native buildings.
  for (const town of drawnTowns(world))
    town.buildings.forEach((building, i) => {
      if (boxNear(building.poly, frame, MARGIN)) add(builtOf(`town:${i}`, [{ outer: building.poly, holes: building.courtyards ?? [] }], [], ''));
    });
  for (const farm of world.landuse?.farmsteads ?? []) {
    if (!boxNear(farm.lot ?? farm.yard, frame, MARGIN)) continue;
    const parts = farm.parts?.length ? farm.parts : farm.buildings.map(poly => ({ poly, use: 'house', passage: false })),
      yard = farm.entry ?? farm.pos;
    parts.forEach((part, i) => {
      if (part.poly.length > 2) add(builtOf(`${farmId(farm)}:${i}`, [{ outer: part.poly, holes: [] }], part.passage && farm.gate ? [farm.gate, yard] : [yard], part.use));
    });
  }
  return out;
}

/** The town plans drawn without a native layout. */
export function drawnTowns(world: World): NonNullable<World['urban']>[] {
  const native = new Set(drawnNativeCities(world).flatMap(town => town.layouts.map(layout => layout.key))),
    towns = new Set((world.settlements ?? []).filter(place => !native.has(place.key)).flatMap(place => (place.urban ? [place.urban] : [])));
  if (!native.has('main') && world.urban) towns.add(world.urban);
  return [...towns];
}

/** The wall a door opens in: the nearest to where people come from that is long enough and free on its outer side. */
function doorOn(ring: readonly Point[], court: boolean, from: Point, width: number, taken: (p: Point) => boolean): { at: Point; along: Point; out: Point; width: number } | undefined {
  const side = (polygonArea(ring) > 0 ? 1 : -1) * (court ? -1 : 1),
    edges = ring.map((a, i) => ({ a, b: ring[(i + 1) % ring.length], length: dist(a, ring[(i + 1) % ring.length]) })),
    longest = Math.max(...edges.map(e => e.length));
  // A round hut has no long wall: its door takes a facet.
  const wanted = Math.min(width, longest * 0.8);
  if (wanted < 0.6) return undefined;
  let best: ReturnType<typeof doorOn>,
    nearest = Infinity;
  for (const { a, b, length } of edges) {
    if (length * 0.8 < wanted - 1e-9) continue;
    const along = { x: (b.x - a.x) / length, y: (b.y - a.y) / length },
      room = Math.min(0.5, (wanted / 2 + 0.15) / length),
      t = Math.max(room, Math.min(1 - room, ((from.x - a.x) * along.x + (from.y - a.y) * along.y) / length)),
      at = lerp(a, b, t),
      out = { x: along.y * side, y: -along.x * side },
      d = dist(at, from);
    if (d >= nearest || taken({ x: at.x + out.x * 0.4, y: at.y + out.y * 0.4 })) continue;
    nearest = d;
    best = { at, along, out, width: wanted };
  }
  return best;
}

// ---------------------------------------------------------------- the water and what borders it
function waterOf(world: World, frame: Rect4): (p: Point) => boolean {
  const { coastline = [], islands = [], lakes = [], rivers = [] } = world.terrain ?? {},
    sea = [...coastline, ...islands].filter(ring => ring.length > 2),
    still = lakes.filter(ring => boxNear(ring, frame, MARGIN)),
    canals = drawnNativeCities(world).flatMap(town => town.layouts.flatMap(layout => (layout.structure?.waterways ?? []).map(w => w.shape))),
    reaches: [Point, Point, number][] = [];
  for (const river of rivers)
    for (let i = 1; i < river.path.length; i++) {
      const half = Math.max(river.width[i - 1] ?? 0, river.width[i] ?? 0) / 2;
      if (boxNear([river.path[i - 1], river.path[i]], frame, MARGIN + half)) reaches.push([river.path[i - 1], river.path[i], half]);
    }
  return p => sea.reduce((inside, ring) => inside !== polygonContains(ring, p), false) || still.some(ring => polygonContains(ring, p)) || canals.some(shape => covers(shape, p)) || reaches.some(([a, b, half]) => ringSpot([a, b], p).d < half);
}
/** Half a metre away on both sides of a line. */
const beside = (p: Point, along: Point): Point[] => [0.5, -0.5].map(d => ({ x: p.x - along.y * d, y: p.y + along.x * d }));
const PLATFORM = new Set(['quay', 'landing', 'pier', 'mole', 'jetty']);

function lowLines(world: World, frame: Rect4): { low: BattleLine[]; high: BattleLine[] } {
  const low: BattleLine[] = [],
    high: BattleLine[] = [],
    near = (points: readonly Point[]): boolean => boxNear(points, frame, 0),
    wet = waterOf(world, frame);
  for (const town of drawnNativeCities(world)) {
    const { runs } = yardsNear(town, frame);
    for (const { path, closed, source } of runs) if (near(path)) (source.material === 'wall' && (source.height ?? 0) >= EYE_LEVEL ? high : low).push({ points: path, closed });
    for (const { streets, structure } of town.layouts) {
      const bridges = streets.filter(street => street.role === 'bridge' && near(street.path)),
        crossings = [...(structure?.waterways ?? []).flatMap(w => w.crossings), ...(structure?.waterways ?? []).flatMap(w => w.locks ?? [])],
        onBridge = (p: Point): boolean => crossings.some(shape => covers(shape, p)) || bridges.some(({ path, widths }) => ringSpot([...path, ...path.slice(1, -1).reverse()], p).d < Math.max(...widths) / 2);
      // The parapets, over the water only: the banks stay open.
      for (const { path, widths } of bridges)
        for (const side of [1, -1]) {
          const half = (side * Math.max(...widths)) / 2,
            points = path.map((p, i) => {
              const a = path[Math.max(0, i - 1)],
                b = path[Math.min(path.length - 1, i + 1)],
                l = dist(a, b) || 1;
              return { x: p.x - ((b.y - a.y) / l) * half, y: p.y + ((b.x - a.x) / l) * half };
            });
          low.push(...stretches({ points, closed: false }, (p, along) => wet({ x: p.x - along.y * side * 0.5, y: p.y + along.x * side * 0.5 })));
        }
      // A pier stands over the water: only what lies beyond its edge counts. A canal is edged where it meets the ground.
      for (const deck of unionMany((structure?.quays ?? []).filter(q => PLATFORM.has(q.kind) && near(q.shape.outer)).map(q => q.shape)))
        for (const points of [deck.outer, ...deck.holes]) low.push(...stretches({ points, closed: true }, (p, along) => !onBridge(p) && beside(p, along).some(side => !covers(deck, side) && wet(side))));
      for (const { shape } of structure?.waterways ?? [])
        if (near(shape.outer))
          for (const points of [shape.outer, ...shape.holes])
            low.push(
              ...stretches({ points, closed: true }, (p, along) => {
                const [left, right] = beside(p, along);
                return !onBridge(p) && wet(left) !== wet(right);
              }),
            );
    }
  }
  for (const farm of world.landuse?.farmsteads ?? []) {
    if (!near(farm.lot ?? farm.yard)) continue;
    // An earth bank is stepped over.
    if (['wall', 'hedge', 'fence'].includes(farmEnclosureKind(farm))) for (const points of farm.walls ?? []) low.push({ points, closed: false });
    for (const { kind, poly } of farm.plots ?? []) if ((kind === 'pen' || kind === 'paddock') && poly.length > 2) low.push(...openRing(poly, [{ at: farm.entry ?? farm.pos, width: 2 }]).walls);
  }
  return { low, high };
}

type Town = ReturnType<typeof drawnNativeCities>[number];
const plans = new WeakMap<Town, ReturnType<typeof buildCityScene>>();
function planOf(town: Town): ReturnType<typeof buildCityScene> {
  let plan = plans.get(town);
  if (!plan) plans.set(town, (plan = buildCityScene(town.layouts, town.programmePartitions ?? town.partitions ?? [])));
  return plan;
}
/** The yard boundaries as the map draws them, worked out for the houses around the frame only. */
function yardsNear(town: Town, frame: Rect4): { runs: YardRun[] } {
  const houses = (town.scene?.buildings ?? []).filter(b => b.footprint.some(s => boxNear(s.outer, frame, 2 * MARGIN)));
  if (!houses.length && !(town.programmePartitions ?? town.partitions)?.some(p => p.lotEnclosures?.length)) return { runs: [] };
  const plan = planOf(town);
  return traceYardRuns([...(plan.fixedLotEnclosures ?? []), ...buildYardEnclosures(plan, houses as unknown as YardHouse[]).enclosures]);
}

// ---------------------------------------------------------------- town walls
/** The town walls, whole except at their gates, and the closed gates between their jambs. */
export function townWalls(world: World): { walls: BattleLine[]; gates: [Point, Point][] } {
  const walls: BattleLine[] = [],
    gates: [Point, Point][] = [];
  for (const town of drawnNativeCities(world))
    for (const layout of town.layouts)
      for (const enclosure of layout.enclosures ?? []) {
        const plan = enclosureSightLines(enclosure);
        for (const { water, points, closed } of plan.pieces) if (!water) walls.push({ points, closed });
        gates.push(...plan.gates);
      }
  for (const town of drawnTowns(world))
    for (const wall of town.walls ?? []) {
      if (wall.pieces) for (const points of wall.pieces) walls.push({ points, closed: false });
      else walls.push({ points: wall.path, closed: wall.closed });
    }
  return { walls, gates };
}

// ---------------------------------------------------------------- lights
const REACH: Record<BattleLight['kind'], number> = { door: 7.5, gate: 9, street: 9, fire: 12 };

/** Everything a battle meets in a frame. Empty for a frame too wide to be walked in. */
export function battleObjects(world: World, rect: ExportRect): BattleObjects {
  const frame = rect4(rect),
    objects: BattleObjects = { doors: [], lights: [], outlines: [], low: [], high: [] };
  if (Math.max(rect.width, rect.height) > WALKED) return objects;
  const built = buildingsNear(world, frame),
    masses = built.flatMap(b => b.outlines),
    inside = (p: Point): boolean => masses.some(shape => covers(shape, p)),
    light = (kind: BattleLight['kind'], p: Point): void => {
      // One lantern is enough for a corner of a street.
      if (inFrame(p, frame) && !inside(p) && objects.lights.every(other => dist(other, p) > 5)) objects.lights.push({ x: p.x, y: p.y, kind, radius: REACH[kind] });
    };
  for (const { id, outlines, entrances, wide, lit } of built)
    for (const shape of outlines) {
      objects.outlines.push(shape);
      const size = Math.abs(polygonArea(shape.outer)),
        // A shed has no cart door, whatever it keeps.
        width = wide && size > 40 ? WIDE : NARROW,
        froms = entrances.length ? entrances : [shape.outer[0]];
      froms.forEach((from, i) => {
        const door = doorOn(shape.outer, false, from, width, inside);
        if (!door) return;
        const put = ({ at, along, width }: typeof door): void => void objects.doors.push({ a: { x: at.x - (along.x * width) / 2, y: at.y - (along.y * width) / 2 }, b: { x: at.x + (along.x * width) / 2, y: at.y + (along.y * width) / 2 }, building: id, width });
        put(door);
        if (i) return;
        const beside = door.width / 2 + 0.35;
        if (lit && shape === outlines[0]) light('door', { x: door.at.x + door.along.x * beside + door.out.x * 0.5, y: door.at.y + door.along.y * beside + door.out.y * 0.5 });
        // A court is reached through the house.
        for (const court of shape.holes) {
          if (Math.abs(polygonArea(court)) < 9) continue;
          const back = doorOn(court, true, door.at, NARROW, inside);
          if (back) put(back);
        }
      });
    }
  objects.outlines = objects.outlines.filter(shape => boxNear(shape.outer, frame, 0));
  objects.doors = objects.doors.filter(door => inFrame(door.a, frame) && inFrame(door.b, frame));

  for (const [a, b] of townWalls(world).gates) {
    const l = dist(a, b) || 1,
      [nx, ny] = [((b.y - a.y) / l) * 2.2, (-(b.x - a.x) / l) * 2.2];
    light('gate', { x: a.x + nx, y: a.y + ny });
    light('gate', { x: b.x - nx, y: b.y - ny });
  }
  // The lanterns and fires the map shows at night.
  for (const town of drawnNativeCities(world)) {
    if (!town.layouts.some(layout => layout.streets.some(street => boxNear(street.path, frame, MARGIN)))) continue;
    const plan = planOf(town),
      camp = (layout: number): boolean => hearthLit(plan.layouts[layout]?.culture),
      lamps = (layout: number, fill: (camp: boolean, out: number[]) => void): void => {
        const out: number[] = [];
        fill(camp(layout), out);
        for (let i = 0; i < out.length; i += 4) light(camp(layout) ? 'fire' : 'street', { x: out[i], y: out[i + 1] });
      };
    for (const street of plan.streets) if (boxNear(street.street.path, frame, 5)) lamps(street.layout, (fires, out) => streetLamps(street, fires, out));
    for (const block of plan.blocks) if (boxNear(block.shape.outer, frame, 0)) lamps(block.layout, (fires, out) => blockLamps(block, fires, out));
    for (const parcel of plan.parcels) if (boxNear(parcel.shape.outer, frame, 0)) lamps(parcel.layout, (fires, out) => parcelLamps(parcel, fires, out));
  }
  const { low, high } = lowLines(world, frame),
    steps = objects.doors.map(({ a, b }) => lerp(a, b, 0.5)),
    // A hedge drawn across a doorstep has its gate there.
    gated = (lines: BattleLine[]): BattleLine[] =>
      lines.flatMap(line => {
        const near = steps.filter(step => boxNear(line.points, { minX: step.x, minY: step.y, maxX: step.x, maxY: step.y }, DOORSTEP));
        return near.length ? stretches(line, p => near.every(step => dist(step, p) > DOORSTEP)) : [line];
      });
  Object.assign(objects, { low: gated(low), high: gated(high) });
  return objects;
}

// ---------------------------------------------------------------- the line of sight under the eaves
/** A band around an edge, longer than it so that two bands meet at every corner. */
const band = (a: Point, b: Point, r: number, longer: number): Point[] => {
  const l = dist(a, b) || 1,
    [ux, uy] = [(b.x - a.x) / l, (b.y - a.y) / l],
    corner = (along: number, side: number): Point => ({ x: (along < 0 ? a.x : b.x) + ux * along * longer - uy * side * r, y: (along < 0 ? a.y : b.y) + uy * along * longer + ux * side * r });
  return [corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)];
};
const bands = (shape: PolyH, r: number, longer: number, wanted: (edge: [Point, Point]) => boolean = () => true): Point[][] =>
  [shape.outer, ...shape.holes].flatMap(ring =>
    ring.flatMap((a, i) => {
      const b = ring[(i + 1) % ring.length];
      return dist(a, b) > 1e-6 && wanted([a, b]) ? [band(a, b, r, longer)] : [];
    }),
  );

/**
 * The outlines pulled in by `depth`, for the formats whose walls have no sides: the edge of a roof stays in sight. Houses
 * wall to wall are pulled in as one, so that no gap opens between them; a hut too small to be pulled in keeps its outline.
 */
export function underEaves(outlines: readonly PolyH[], depth: number): MultiPoly {
  return rows(outlines).flatMap(row => {
    // The walls the houses of a row share, thick enough to weld them.
    const welds = row.flatMap((shape, i) => bands(shape, 0.06, 0, edge => row.some((other, j) => j !== i && boxNear(edge, boxOf(other.outer), 0.1))));
    return (row.length > 1 ? unionMany([...row, ...welds]) : row).flatMap(shape => {
      const inner = difference(shape, ...bands(shape, depth, depth)).filter(piece => Math.abs(polygonArea(piece.outer)) > 1);
      return inner.length ? inner : [shape];
    });
  });
}
/** Outlines that touch, together. */
function rows(outlines: readonly PolyH[]): PolyH[][] {
  const left = outlines.map(shape => ({ shape, box: boxOf(shape.outer) })),
    out: PolyH[][] = [];
  while (left.length) {
    const row = [left.pop()!];
    for (const { box } of row) for (let i = left.length - 1; i >= 0; i--) if (boxNear(left[i].shape.outer, box, 0.1)) row.push(...left.splice(i, 1));
    out.push(row.map(item => item.shape));
  }
  return out;
}
const boxOf = (ring: readonly Point[]): Rect4 => ({ minX: Math.min(...ring.map(p => p.x)), minY: Math.min(...ring.map(p => p.y)), maxX: Math.max(...ring.map(p => p.x)), maxY: Math.max(...ring.map(p => p.y)) });

/** Pulled-in outlines opened at the doors, each door moved in with its wall. */
export function eavesWalls(objects: Pick<BattleObjects, 'outlines' | 'doors'>, depth: number): { walls: BattleLine[]; gaps: [Point, Point][] } {
  const rings = underEaves(objects.outlines, depth).flatMap(shape => [shape.outer, ...shape.holes]),
    doors = rings.map((): { at: Point; width: number }[] => []);
  for (const { a, b, width } of objects.doors) {
    const at = lerp(a, b, 0.5),
      spots = rings.map(ring => ringSpot(ring, at).d),
      nearest = spots.indexOf(Math.min(...spots));
    if (nearest >= 0 && spots[nearest] < depth * 2 + 0.2) doors[nearest].push({ at, width });
  }
  const opened = rings.map((ring, i) => openRing(ring, doors[i]));
  return { walls: opened.flatMap(o => o.walls), gaps: opened.flatMap(o => o.gaps) };
}
