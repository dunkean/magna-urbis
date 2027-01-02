/** The walls and the openings of a building as the map draws them, for its floor plan (rust/crates/interiors/src/outside.rs).
 * They are read from what the builders draw, never worked out again: the shapes tell their rooms and openings while they are
 * built (ShapeSink), the other buildings have them in their mesh (facadeOpenings). Read when a house is opened. */
import type { PlacedBuilding, PlacementBatch } from '../../../../rust/bridge/urbanArchitecture';
import type { Vertex3 } from '../../../../rust/bridge/housesContract';
import { netPolygonArea, polygonArea } from '../../gen/core/geom';
import { orientedBox } from '../../render/city3d/roofGeometry';
import { hallBays, hallRing, openKind } from '../../render/city3d/openHall';
import { city3dScene, streetBuilding } from '../../render/city3d/scene';
import { pieceVolumes, readMassing } from '../../render/cityMassing';
import type { TreeDwelling } from '../../render/cityTrees';
import { craftedMageCity } from '../../render/craftedMageCity';
import { galleryHouse } from '../../render/craftedElvenTree';
import { FAN_RIM, fanShell, fungalForm } from '../../render/fungalForm';
import { facadeOpenings } from '../../render/houseFronts';
import { neighbourhoodOf } from '../../render/houseNeighbours';
import { typedHouse, walkArches } from '../../render/houseTypeFront';
import { houseLayout, houseRecord } from '../../render/houseTypes';
import { houseKey } from '../../render/buildingPalette';
import type { ShapeSink } from '../../render/shapes/shapeSink';
import { shapeSolid } from '../../render/shapes/solid';
import type { OverviewVolume } from '../../render/urbanBuildingGeometry';
import type { Shape } from '../atelier/types';
import type { InteriorCard, Outside, Point, SeenOpening } from './contract';
import { clip, ranges, shape } from './courtRanges';
import { massesOf, pieces, type Solid } from './masses';
import { insideRing } from './walls';

interface Room {
  shape: Shape;
  z: number;
  top: number;
  single: boolean;
  apart: boolean;
  /** Narrow as it is, it is one: an aisle on posts, a hut up a tree. */
  sure?: boolean;
}
export type { Solid };
interface Found {
  kind: SeenOpening['kind'];
  a: Point;
  b: Point;
  sill: number;
  head: number;
}
interface Read {
  rooms: Room[];
  openings: Found[];
  stacks: Point[];
  /** What stands against it and holds nobody: an oven, a tank, the earth of a burrow, the steps of a mound. */
  solids: Solid[];
  /** The open side of a public walk under the house: the wall of its ground floor stands behind it. */
  arches: Found[];
  /** It is drawn by a builder of shapes. */
  shaped: boolean;
}
export interface Seen {
  bodies: InteriorCard['bodies'];
  /** Height (m) of the walls of each body. */
  eaves: number[];
  outside: Outside;
  /** Walls too thin for a room: the curtain of a castle, the enclosure of a palace. */
  solids: Solid[];
}
/** A plan has no more storeys than this. */
const FLOORS = 40,
  /** How far (m) an opening may be drawn from the wall it belongs to: a lean, a jetty, a deep reveal. */
  REACH = 0.7;

const flat = ({ x, y }: Point): Point => ({ x, y });
const between = (a: Point, b: Point, t: number): Point => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
const length = (a: Point, b: Point): number => Math.hypot(b.x - a.x, b.y - a.y);
const turned = (ring: Point[]): Point[] => (polygonArea(ring) < 0 ? [...ring].reverse() : ring);
const middle = (ring: readonly Point[]): Point => ({ x: ring.reduce((s, p) => s + p.x, 0) / ring.length, y: ring.reduce((s, p) => s + p.y, 0) / ring.length });
const size = (s: Shape): number => netPolygonArea(s.outer, s.holes);
const cover = (a: Shape, b: Shape): number => clip([a], [b], 'intersection').reduce((sum, s) => sum + size(s), 0);
const box = (ring: readonly Point[]): [number, number, number, number] => [Math.min(...ring.map(p => p.x)), Math.min(...ring.map(p => p.y)), Math.max(...ring.map(p => p.x)), Math.max(...ring.map(p => p.y))];
const apart = (a: Shape, b: Shape): boolean => {
  const [p, q] = [box(a.outer), box(b.outer)];
  return p[0] >= q[2] || q[0] >= p[2] || p[1] >= q[3] || q[1] >= p[3];
};
/** Where a point falls along a wall (0 to 1) and its distance to it. */
function onto(p: Point, a: Point, b: Point): [number, number] {
  const l = length(a, b) || 1,
    t = Math.max(0, Math.min(1, ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / (l * l)));
  return [t, length(p, between(a, b, t))];
}

/** The building as the map draws it, among the neighbours that close its windows. */
function drawnBuilding(source: PlacedBuilding): PlacedBuilding {
  const shown = streetBuilding(source);
  if (shown) return shown;
  const copy = city3dScene({ buildings: [source] } as unknown as PlacementBatch).buildings[0] as PlacedBuilding;
  neighbourhoodOf(source)?.copy(copy, source);
  return copy;
}
/** The neighbours that may close a window of a building on the map, as a key: what is kept of its plan holds while this stays the same. */
export function besideKey(source: PlacedBuilding): string {
  const shown = streetBuilding(source) ?? source;
  return neighbourhoodOf(shown)?.beside(shown) ?? '';
}
/** The houses on the galleries of a tree, each a room of its own, and the trunk beside them. */
function treeHouses(tree: TreeDwelling, base: number, out: Read): void {
  for (const p of tree.platforms) {
    const { at, back, front, wall, eave, gate } = galleryHouse(tree, p),
      z = base + p.height + 0.08,
      on = (s: number, t: number): Point => flat(at(s, t, 0)),
      heart = on(0, 0),
      thick = tree.trunkRadius * 0.8,
      wide = front - back;
    out.rooms.push({ shape: { outer: turned([on(back, -wall), on(front, -wall), on(front, wall), on(back, wall)]), holes: [] }, z, top: z + eave, single: true, apart: true, sure: true });
    out.openings.push({ kind: 'door', a: on(front, -gate), b: on(front, gate), sill: z, head: z + eave * 0.94 });
    for (const t of [-wall, wall]) for (const s of [back + wide * 0.085, back + wide * 0.575]) out.openings.push({ kind: 'window', a: on(s, t), b: on(s + wide * 0.33, t), sill: z + eave * 0.24, head: z + eave * 0.7 });
    out.solids.push({ ring: Array.from({ length: 12 }, (_, i) => ({ x: heart.x + thick * Math.cos((i * Math.PI) / 6), y: heart.y + thick * Math.sin((i * Math.PI) / 6) })), height: eave });
  }
}
/** People live in the shade of a mushroom: its stalk is too thin for a room, its cap is a roof on one post. */
function underCap(v: OverviewVolume, out: Read): boolean {
  const form = fungalForm(v.id, v.footprint[0].outer, v.wall_height_m, v.roof_height_m),
    main = form.fans.find(fan => fan.main)!,
    rim = fanShell(form, main, 'standard').rings[FAN_RIM].filter((_, i) => i % 2 === 0),
    stalk = (v.levels[0]?.footprint[0] ?? v.footprint[0]).outer,
    top = v.z_m + Math.min(...rim.map(([, , z]) => z));
  if (top - v.z_m < 2) return false;
  const ring = turned(rim.map(([x, y]) => ({ x: form.cx + x, y: form.cy + y })));
  out.rooms.push({ shape: { outer: ring, holes: [] }, z: v.z_m, top, single: true, apart: true });
  ring.forEach((a, i) => out.openings.push({ kind: 'open', a, b: ring[(i + 1) % ring.length], sill: v.z_m, head: top }));
  out.solids.push({ ring: turned(stalk.map(flat)), height: v.wall_height_m });
  return true;
}
/** Blank masonry with a narrower building on its top, which has its own door or its own roof. */
function carries(v: OverviewVolume, all: readonly OverviewVolume[]): boolean {
  const top = v.z_m + v.wall_height_m;
  return (
    !facadeOpenings(v).length &&
    all.some(
      other =>
        other !== v &&
        other.role !== 'minor' &&
        other.z_m > top - 0.1 &&
        (other.roof_height_m > 0.5 || facadeOpenings(other).length > 0) &&
        !!other.footprint[0] &&
        Math.abs(polygonArea(other.footprint[0].outer)) < 0.7 * Math.abs(polygonArea(v.footprint[0].outer)) &&
        insideRing(v.footprint[0].outer, middle(other.footprint[0].outer)),
    )
  );
}
/** What the walls of a building show, in map metres and heights. */
function read(source: PlacedBuilding): Read {
  const stood = drawnBuilding(source),
    drawn = craftedMageCity(typedHouse(stood, 0)),
    steps: { shape: Shape; top: number }[] = [],
    out: Read = { rooms: [], openings: [], stacks: [], solids: [], arches: [], shaped: false },
    faces: Vertex3[][] = [],
    massing = readMassing((source as { programme?: unknown }).programme, source.footprint, source.id)?.map((piece, i) => pieceVolumes(source.footprint[i], piece).filter(v => !v.ofPlan));
  for (const v of drawn.volumes as OverviewVolume[]) {
    if (v.ruin) continue;
    if (v.shapePlan) {
      out.shaped = true;
      const up = v.z_m,
        sink: ShapeSink = {
          face: points => void faces.push(points.map(p => ({ ...p, z: p.z + up }))),
          opening: (kind, a, b, top) => void out.openings.push({ kind, a: flat(a), b: flat(b), sill: a.z + up, head: top + up }),
          room: (ring, floor, top, use) => void out.rooms.push({ shape: { outer: turned(ring.map(flat)), holes: use?.court ? [use.court.map(flat)] : [] }, z: floor + up, top: top + up, single: !!use?.single, apart: !!use?.apart }),
          stack: at => void out.stacks.push(flat(at)),
        };
      shapeSolid(sink, v.shapePlan, v.materials, 'ultra');
      continue;
    }
    const [i, j] = v.id.split(':').slice(-2).map(Number),
      plan = massing?.[i]?.[j],
      ring = v.levels?.[0]?.footprint?.[0] ?? v.footprint[0];
    if (!ring || ring.outer.length < 3) continue;
    if ((v.role === 'minor' || plan?.minor) && !(v.envelope === 'open' && plan && openKind(plan))) {
      const [x0, y0, x1, y1] = box(ring.outer);
      if (!v.roof_height_m && Math.max(x1 - x0, y1 - y0) < 1.8 && Math.min(x1 - x0, y1 - y0) > 0.25) out.stacks.push(middle(ring.outer));
      else if (v.z_m < source.ground_z_m + 0.5 && v.wall_height_m + v.roof_height_m > 0.9 && Math.min(x1 - x0, y1 - y0) > 1.2) out.solids.push({ ring: turned(ring.outer.map(flat)), height: v.wall_height_m + 0.5 * v.roof_height_m });
      continue;
    }
    if (v.displayTree) {
      treeHouses(v.displayTree, v.z_m, out);
      continue;
    }
    const hall = plan && v.envelope === 'open' ? openKind(plan) : undefined;
    // A flat top under which nobody stands is a step of a mound.
    if (!hall && v.roof_height_m < 0.1 && plan?.roof === 'flat' && (v.wall_height_m < 1.9 || carries(v, drawn.volumes as OverviewVolume[]))) {
      steps.push({ shape: { outer: turned(ring.outer.map(flat)), holes: ring.holes.map(hole => hole.map(flat)) }, top: v.z_m + v.wall_height_m });
      continue;
    }
    // A deck or a lean-to on posts is no room.
    if (v.envelope === 'open' && !hall && plan?.detail?.form !== 'battered') continue;
    // The low body that carries a gable over its gallery belongs to the roof.
    if (v.wall_height_m < 1 && v.z_m > source.ground_z_m + 1) continue;
    // The skins of a tent come down to the ground.
    if (v.wall_height_m + 0.6 * v.roof_height_m < 1.4) continue;
    if (v.fruiting && underCap(v, out)) continue;
    const floors = Math.max(1, Math.min(FLOORS, hall === 'posts' ? 1 : plan && plan.eave_m - (plan.base_m ?? 0) < 1.3 * v.wall_height_m ? plan.floors : Math.round(v.wall_height_m / 3))),
      storey = v.wall_height_m / floors;
    for (let f = 0; f < floors; f++)
      out.rooms.push({
        shape: { outer: hall ? hallRing(turned(ring.outer.map(flat))) : turned(ring.outer.map(flat)), holes: ring.holes.map(hole => hole.map(flat)) },
        z: v.z_m + f * storey,
        top: v.z_m + (f + 1) * storey,
        single: v.wall_height_m < 1.2,
        apart: false,
        sure: !!hall,
      });
    if (hall) {
      // Posts or piers between the bays, as they are drawn, and no wall.
      for (let f = 0; f < floors; f++)
        for (const side of [hallRing(turned(ring.outer.map(flat))), ...ring.holes])
          side.forEach((a, k) => {
            const b = side[(k + 1) % side.length],
              l = length(a, b),
              pier = hall === 'posts' ? 0.16 : 0.3;
            if (l < 4 * pier + 0.6) return;
            const bays = hallBays(hall, l, storey);
            for (let n = 0; n < bays; n++) out.openings.push({ kind: f ? 'window' : 'open', a: between(a, b, n / bays + pier / l), b: between(a, b, (n + 1) / bays - pier / l), sill: v.z_m + f * storey, head: v.z_m + (f + 1) * storey - 0.4 });
          });
      continue;
    }
    for (const o of facadeOpenings(v)) {
      const half = o.width / 2;
      out.openings.push({ kind: o.door ? 'door' : 'window', a: { x: o.x - o.ux * half, y: o.y - o.uy * half }, b: { x: o.x + o.ux * half, y: o.y + o.uy * half }, sill: o.bottom, head: o.top });
    }
  }
  // Nothing but steps: one goes down into it, or a fire burns on it.
  if (!out.rooms.length) for (const { shape: step, top } of steps.splice(0)) out.rooms.push({ shape: step, z: source.ground_z_m, top, single: true, apart: false });
  const foot = Math.min(...out.rooms.map(r => r.z));
  if (out.rooms.length) {
    if (faces.length)
      out.solids.push(
        ...massesOf(
          faces,
          source.ground_z_m,
          foot,
          out.rooms.filter(r => r.z < source.ground_z_m + 1.2).map(r => r.shape),
        ),
      );
    for (const { shape: step, top } of steps) out.solids.push(...pieces(step, Math.max(0.05, top - foot)));
  }
  const record = houseRecord(source)?.record;
  if (record?.walk && !out.shaped) {
    const layout = houseLayout(record, source.culture.culture, houseKey(source)),
      [ax, ay, bx, by] = record.edge,
      framed = (drawn.volumes as OverviewVolume[]).some(v => v.role !== 'minor' && /:(timber|wood)/.test(v.materials.coating)),
      on = (x: number): Point => between({ x: ax, y: ay }, { x: bx, y: by }, 0.5 + x / (layout?.width ?? 1)),
      low = foot;
    for (const [left, right] of layout ? walkArches(layout, framed) : []) out.arches.push({ kind: 'open', a: on(left), b: on(right), sill: low, head: low + layout!.levels[1] - 0.3 });
  }
  return out;
}

interface Stack {
  rooms: Room[];
}
/** The rooms that stand on one another, each pile a body of the plan. */
function piles(rooms: readonly Room[]): Stack[] {
  const out: Stack[] = [];
  for (const room of [...rooms].sort((a, b) => a.z - b.z || size(b.shape) - size(a.shape))) {
    let best: Stack | undefined,
      most = 0.5 * size(room.shape);
    for (const stack of out) {
      const last = stack.rooms[stack.rooms.length - 1];
      if (last.apart !== room.apart || Math.abs(last.top - room.z) > 0.9 || apart(last.shape, room.shape)) continue;
      const shared = cover(last.shape, room.shape);
      if (shared > Math.min(most, 0.5 * size(last.shape))) [best, most] = [stack, shared];
    }
    if (best && best.rooms.length < FLOORS) best.rooms.push(room);
    else if (!best) out.push({ rooms: [room] });
  }
  return out;
}
/** Room for somebody: no well, no buttress, no curtain wall. */
function roomy(s: Shape, sure = false): boolean {
  const box = orientedBox(s.outer);
  return !!box && size(s) > (sure ? 1.2 : 2) && box.halfWidth > (sure ? 0.4 : box.half > 4 ? 1.1 : 0.6);
}
/** What is left of a room beside those that are there already. */
function beside(room: Shape, others: readonly Shape[], sure = false): Shape | undefined {
  const near = others.filter(other => !apart(other, room) && cover(other, room) > 0.05);
  if (!near.length) return roomy(room, sure) ? room : undefined;
  const left = clip([room], near, 'difference').sort((a, b) => size(b) - size(a))[0];
  return left && roomy(left, sure) ? { outer: turned(left.outer), holes: left.holes } : undefined;
}
/** A round wall has a flat where it holds a door: no opening of a plan goes round a corner. */
function flattened(ring: Point[], openings: readonly Found[]): Point[] {
  let out = ring;
  for (const o of openings) {
    const n = out.length,
      m = between(o.a, o.b, 0.5),
      edge = out.reduce((best, p, i) => (onto(m, p, out[(i + 1) % n])[1] < onto(m, out[best], out[(best + 1) % n])[1] ? i : best), 0),
      [p, q] = [out[edge], out[(edge + 1) % n]],
      l = length(p, q) || 1,
      way = { x: (q.x - p.x) / l, y: (q.y - p.y) / l },
      along = (at: Point): number => (at.x - m.x) * way.x + (at.y - m.y) * way.y,
      half = length(o.a, o.b) / 2 + 0.03,
      // Only corners a little out of line are those of a curve.
      off = (at: Point): number => Math.abs((at.x - m.x) * way.y - (at.y - m.y) * way.x),
      gone = out.filter(at => Math.abs(along(at)) < half && off(at) < 0.35 * half + 0.05);
    if (!gone.length || gone.length > n - 3 || (gone.length < 2 && off(gone[0]) < 0.02 && n < 7)) continue;
    const [a, b] = [-half, half].map(s => ({ x: m.x + way.x * s, y: m.y + way.y * s })),
      first = out.findIndex((at, i) => gone.includes(at) && !gone.includes(out[(i + n - 1) % n]));
    // The corner of a straight wall is not rounded off.
    const before = out[(first + n - 1) % n],
      after = out[(first + gone.length) % n];
    if (length(before, a) < 0.02 || length(b, after) < 0.02 || !gone.every((_, k) => gone.includes(out[(first + k) % n]))) continue;
    if (n < 7) continue;
    out = [a, b, ...Array.from({ length: n - gone.length }, (_, k) => out[(first + gone.length + k) % n])];
  }
  return out;
}

/** `typed`: the card of a documented house, whose plan keeps the walls of its record. */
export function outsideOf(source: PlacedBuilding, typed?: InteriorCard): Seen | undefined {
  const { rooms, openings, stacks, arches, shaped, solids } = read(source);
  if (!rooms.length) return undefined;
  const stood = piles(rooms),
    // The largest first: the others stand against it.
    order = [...stood].sort((a, b) => size(b.rooms[0].shape) - size(a.rooms[0].shape)),
    low = Math.min(...rooms.map(r => r.z)),
    placed: { shape: Shape; stack: Stack; upper: (Shape | undefined)[] }[] = [];
  for (const stack of order) {
    const [foot] = stack.rooms;
    if (!roomy(foot.shape, foot.sure)) {
      if (foot.z < low + 0.5 && size(foot.shape) > 1) solids.push({ ring: foot.shape.outer, height: stack.rooms[stack.rooms.length - 1].top - low });
      continue;
    }
    const ground = beside(
      stack.rooms[0].shape,
      placed.map(p => p.shape),
      foot.sure,
    );
    if (!ground) continue;
    const upper = stack.rooms.slice(1).map((room, f) =>
      beside(
        room.shape,
        placed.flatMap(p => p.upper[f] ?? []),
      ),
    );
    const end = upper.indexOf(undefined);
    placed.push({ shape: ground, stack, upper: end < 0 ? upper : upper.slice(0, end) });
  }
  // Each opening goes to the storey whose wall it is drawn on.
  const held = new Map<Found, { at: number; floor: number; z: number }>();
  let attic = false;
  for (const o of openings) {
    const m = between(o.a, o.b, 0.5),
      z = (o.sill + o.head) / 2;
    let best: { at: number; floor: number; z: number } | undefined,
      least = REACH;
    placed.forEach(({ shape: ground, stack, upper }, at) => {
      [ground, ...upper].forEach((s, floor) => {
        const room = stack.rooms[floor];
        if (!s || z < room.z || z >= room.top + (floor === upper.length ? 0.2 : 0)) return;
        for (const ring of [s.outer, ...s.holes])
          ring.forEach((p, i) => {
            const q = ring[(i + 1) % ring.length],
              l = length(p, q) || 1;
            if (Math.abs((q.x - p.x) * (o.b.x - o.a.x) + (q.y - p.y) * (o.b.y - o.a.y)) < 0.75 * l * length(o.a, o.b)) return;
            const d = onto(m, p, q)[1];
            if (d < least) [best, least] = [{ at, floor, z: room.z }, d];
          });
      });
    });
    if (best) held.set(o, best);
    else if (o.sill > Math.max(...placed.map(p => p.stack.rooms[p.upper.length].top)) - 0.3) attic = true;
  }
  // The blank tiers over a shrine, each narrower than the one below, are masonry.
  if (/^(worship|funerary)/.test((source as { programme?: { role?: string } }).programme?.role ?? ''))
    placed.forEach(({ shape: ground, upper }, at) => {
      const lit = Math.max(0, ...[...held.values()].filter(h => h.at === at).map(h => h.floor));
      if (upper.length > lit && size(upper[upper.length - 1]!) < 0.9 * size(lit ? upper[lit - 1]! : ground)) upper.length = lit;
    });
  const seen: SeenOpening[] = [];
  const walls = (at: number, floor: number): Shape => (floor ? placed[at].upper[floor - 1]! : placed[at].shape);
  const sides = [...held].map(([o, { at, floor, z }]) => {
    const m = between(o.a, o.b, 0.5),
      l = length(o.a, o.b) || 1,
      n = { x: (o.b.y - o.a.y) / l, y: -(o.b.x - o.a.x) / l },
      step = (d: number): Point => ({ x: m.x + n.x * d, y: m.y + n.y * d }),
      own = walls(at, floor),
      within = (s: Shape, p: Point): boolean => insideRing(s.outer, p) && !s.holes.some(hole => insideRing(hole, p)),
      // The rooms are on the left.
      way = [0.25, 0.5, 0.8].reduce((w, d) => w || Number(within(own, step(-d))) - Number(within(own, step(d))), 0) || 1,
      out = step(0.35 * way);
    // The other bodies that stand against that stretch of wall.
    const before = placed.flatMap((p, k) => (k !== at && p.stack.rooms.some((room, f) => f <= p.upper.length && room.z < (o.sill + o.head) / 2 && room.top > (o.sill + o.head) / 2 && within(walls(k, f), out)) ? [k] : []));
    return { o, at, floor, z, way, before };
  });
  // People walk under a gallery on posts or arches: a door behind it still lets them in.
  const galleries = new Set(sides.filter(({ o, floor, before }) => o.kind === 'open' && !floor && !before.length).map(({ at }) => at));
  for (const { o, floor, z, way, before } of sides) {
    if (before.length && !(o.kind === 'door' && before.every(k => galleries.has(k)))) {
      held.delete(o);
      continue;
    }
    const [a, b] = way > 0 ? [o.a, o.b] : [o.b, o.a];
    seen.push({ kind: o.kind, floor, a, b, sill: Math.max(0, o.sill - z), head: o.head - z });
  }
  if (typed?.front && !shaped) {
    // The glass of a shop comes down to the pavement and lets nobody in.
    const { edge, openings: known } = typed.front,
      wide = length(...edge);
    for (const { kind, floor, x } of known) {
      const at = between(...edge, 0.5 + x / wide),
        own = kind === 'shop' && seen.find(o => o.floor === floor && length(between(o.a, o.b, 0.5), at) < 0.4);
      if (own) own.kind = 'window';
    }
    seen.push(...arches.map(({ kind, a, b, sill, head }) => ({ kind, floor: 0, a, b, sill: sill - low, head: head - low })));
    // A well or a stack in the yard is no part of the house.
    return { bodies: typed.bodies.filter(body => roomy(shape(body.outline))), eaves: [], outside: { openings: seen, stacks, attic }, solids: [] };
  }
  entered(seen, source.entrance);
  const own = (at: number, floor: number): Found[] => [...held].filter(([, h]) => h.at === at && h.floor === floor).map(([o]) => o),
    made: Seen = { bodies: [], eaves: [], outside: { openings: seen, stacks, attic }, solids };
  placed.forEach(({ shape: ground, stack, upper }, at) => {
    const parts = ranges({ outer: flattened(ground.outer, own(at, 0)), holes: ground.holes }),
      top = stack.rooms[upper.length].top;
    for (const part of parts) {
      const above = upper.map((s, f) => {
        const same = Math.abs(size(s!) - size(ground)) < 0.02 * size(ground) && cover(s!, ground) > 0.98 * size(ground);
        if (same) return [];
        const room = { outer: flattened(s!.outer, own(at, f + 1)), holes: s!.holes };
        return parts.length < 2 ? room.outer : (clip([room], [part], 'intersection').sort((a, b) => size(b) - size(a))[0]?.outer ?? []);
      });
      made.bodies.push({ outline: part.outer, floors: upper.length + 1, eave: top - low, ...(above.some(ring => ring.length) && { upper: above }), ...(stack.rooms.every(room => room.single) && { single: true }) });
      made.eaves.push(top - stack.rooms[0].z);
    }
  });
  return made.bodies.length ? made : undefined;
}
/** Where the walls are screens that slide, one enters by the one before the street. */
function entered(seen: SeenOpening[], entrance?: Point): void {
  const ground = seen.filter(o => !o.floor);
  if (ground.some(o => o.kind !== 'window')) return;
  const far = (o: SeenOpening): number => (entrance ? length(between(o.a, o.b, 0.5), entrance) : 0),
    door = ground.filter(o => o.sill < 0.25 && o.head > 1.5).sort((a, b) => far(a) - far(b))[0];
  if (door) door.kind = 'door';
}
