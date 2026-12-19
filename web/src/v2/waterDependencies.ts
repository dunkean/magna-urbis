/**
 * E25 dependency review for water edits: what a river, a lake, a bridge or a quay holds before the author changes it.
 *
 * Pure reads of the displayed world. A river lists the regional crossings over it (bridge, ford, causeway) with the
 * treatment its context suggests, the town bridges, its tributaries (confluences in), the river or water it flows into,
 * the lakes at its ends, the quays on its banks and the settlements beside it. A lake lists its inflows and outflow,
 * causeways, quays and shore settlements. A bridge lists its road crossing and the water under it. Invalid crossings
 * (a bridge over dry ground, a ford on a main road or on wide water) are flagged so the sheet can offer a fix.
 */
import type { Polyline, Vec2, World } from '../gen/types';
import { distToPolyline } from '../gen/core/geom';
import { pointInRing } from '../gen/geo/poly';
import type { RoadCrossing } from '../../../rust/bridge/settlements';
import { townUrban } from './edits';
import { crossingMid, roadClassOf, roadCrossings, roadCrossingsOf, ROAD_CLASS_ORDER, type CrossingKind, type RoadClass } from './networkEdits';

export type CrossingChoice = 'bridge' | 'ford' | 'end';
export interface CrossingProposal {
  /** Suggested treatment of the wet run. */
  choice: CrossingChoice | 'causeway';
  /** English message key (French registered by the sheet). */
  reason: string;
  /** Treatments the author may apply here. */
  options: CrossingChoice[];
}
export type WaterDependencyKind = 'bridge' | 'ford' | 'causeway' | 'missing' | 'town-bridge' | 'tributary' | 'receiving' | 'mouth' | 'river' | 'lake' | 'quay' | 'settlement';
export interface WaterDependency {
  kind: WaterDependencyKind;
  point: Vec2;
  /** Regional road and the index of the crossing in `roadCrossingsOf(world, road)`. */
  road?: number;
  crossing?: number;
  river?: number;
  lake?: number;
  town?: string;
  /** Mouth of the river: 'sea' | 'lake' | 'edge'. */
  mouth?: string;
  proposal?: CrossingProposal;
  /** English message key when the crossing is invalid as it stands. */
  invalid?: string;
}
export interface WaterReview {
  subject: 'river' | 'lake' | 'bridge' | 'harbour';
  items: WaterDependency[];
  /** Items with an `invalid` reason. */
  invalid: number;
}

export const CROSSING_REASON = {
  causeway: 'Lake causeway: keep it, or stop the road at the shore.',
  narrowMinor: 'Narrow stream on a minor way: a ford is enough.',
  wideMinor: 'Water too wide for a minor way: stop the road at the bank (landing).',
  bridge: 'Permanent water on this road: a bridge.',
} as const;
export const CROSSING_INVALID = { dry: 'Crossing over dry ground: the water moved or was removed.', fordMain: 'Ford on a main road or highway.', fordWide: 'Ford over wide water.', missing: 'The road runs through water without a bridge or ford. Repair the crossings.' } as const;

/** Narrowest river width (m) at which a ford still works, as in the Rust router. */
export const FORD_MAX_WIDTH = 3.5;
/** Water wider than this (m) is not bridged by a track or a trail. */
export const MINOR_BRIDGE_MAX_WIDTH = 60;

/** Widest projected river within `reach` of the point (0 when none). */
export function riverWidthAt(world: World, p: Vec2, reach: number): number {
  let widest = 0;
  for (const river of world.terrain.rivers) {
    if (river.path.length < 2) continue;
    const w = Math.max(...river.width, 0);
    if (distToPolyline(p, river.path) <= reach + w / 2) widest = Math.max(widest, w);
  }
  return widest;
}
function wetAlong(world: World, path: Polyline): boolean {
  const { w, h, cell } = world.terrain.height,
    water = world.terrain.water;
  for (let i = 0; i < path.length; i++) {
    const a = path[Math.max(0, i - 1)],
      b = path[i],
      steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / (cell * 0.5)));
    for (let k = 0; k <= steps; k++) {
      const x = Math.min(w - 1, Math.max(0, Math.floor((a.x + ((b.x - a.x) * k) / steps) / cell))),
        y = Math.min(h - 1, Math.max(0, Math.floor((a.y + ((b.y - a.y) * k) / steps) / cell)));
      if (water[y * w + x] === 2 || water[y * w + x] === 3) return true;
    }
  }
  return false;
}

/** Suggested treatment of a crossing for a road class over water of a given width. */
export function proposeCrossing(cls: RoadClass, kind: CrossingKind, width: number): CrossingProposal {
  if (kind === 'causeway') return { choice: 'causeway', reason: CROSSING_REASON.causeway, options: ['end'] };
  const minor = ROAD_CLASS_ORDER.indexOf(cls) >= 3;
  if (minor && width > 0 && width < FORD_MAX_WIDTH) return { choice: 'ford', reason: CROSSING_REASON.narrowMinor, options: ['bridge', 'ford', 'end'] };
  if (minor && width > MINOR_BRIDGE_MAX_WIDTH) return { choice: 'end', reason: CROSSING_REASON.wideMinor, options: ['bridge', 'ford', 'end'] };
  return { choice: 'bridge', reason: CROSSING_REASON.bridge, options: ['bridge', 'ford', 'end'] };
}
/** Why a crossing is invalid as it stands, if it is. */
export function crossingProblem(world: World, cls: RoadClass, crossing: RoadCrossing, width: number): string | undefined {
  if (!wetAlong(world, crossing.path) && riverWidthAt(world, crossingMid(crossing), world.terrain.height.cell) === 0) return CROSSING_INVALID.dry;
  if (crossing.kind !== 'ford') return undefined;
  if (ROAD_CLASS_ORDER.indexOf(cls) < 2) return CROSSING_INVALID.fordMain;
  if (width >= 3 * FORD_MAX_WIDTH) return CROSSING_INVALID.fordWide;
  return undefined;
}

/** Every regional crossing whose middle lies within `reach(mid)`. */
function regionalCrossings(world: World, near: (mid: Vec2, roadWidth: number) => boolean): WaterDependency[] {
  const out: WaterDependency[] = [],
    cell = world.terrain.height.cell;
  (world.roads ?? []).forEach((road, index) => {
    if (road.path.length < 2) return;
    let crossings: RoadCrossing[];
    try {
      crossings = roadCrossingsOf(world, index);
    } catch {
      return;
    }
    const cls = roadClassOf(world, index);
    crossings.forEach((crossing, k) => {
      if (crossing.path.length < 2) return;
      const mid = crossingMid(crossing);
      if (!near(mid, road.width)) return;
      const width = riverWidthAt(world, mid, cell),
        invalid = crossingProblem(world, cls, crossing, width);
      out.push({ kind: crossing.kind, point: mid, road: index, crossing: k, proposal: proposeCrossing(cls, crossing.kind, width), ...(invalid ? { invalid } : {}) });
    });
    // Water now under the road with no crossing recorded there (a drawn or moved river): the road runs through it.
    for (const wet of roadCrossings(world.terrain, road.path, cls)) {
      const mid = crossingMid(wet);
      if (wet.path.length < 2 || !near(mid, road.width) || crossings.some(c => c.path.length > 1 && distToPolyline(mid, c.path) <= road.width + cell)) continue;
      out.push({ kind: 'missing', point: mid, road: index, invalid: CROSSING_INVALID.missing });
    }
  });
  return out;
}
function townBridges(world: World, near: (mid: Vec2, width: number) => boolean): WaterDependency[] {
  const groups = world.debug?.v2TownBridges as Record<string, { a: Vec2; b: Vec2; width: number }[]> | undefined;
  return Object.keys(groups ?? {})
    .sort()
    .flatMap(town =>
      groups![town].flatMap(b => {
        const mid = { x: (b.a.x + b.b.x) / 2, y: (b.a.y + b.b.y) / 2 };
        return near(mid, b.width) ? [{ kind: 'town-bridge' as const, point: mid, town, ...(wetAlong(world, [b.a, b.b]) ? {} : { invalid: CROSSING_INVALID.dry }) }] : [];
      }),
    );
}
const ringDistance = (p: Vec2, ring: readonly Vec2[]): number => (ring.length >= 3 && pointInRing([...ring], p) ? 0 : distToPolyline(p, [...ring, ring[0]]));
function quaysNear(world: World, near: (p: Vec2) => boolean): WaterDependency[] {
  return (world.settlements ?? []).flatMap(s =>
    (townUrban(world, s.key)?.quays ?? []).flatMap(ring => {
      const hit = ring.find(near);
      return hit ? [{ kind: 'quay' as const, point: { x: hit.x, y: hit.y }, town: s.key }] : [];
    }),
  );
}
function settlementsNear(world: World, distance: (p: Vec2) => number, reach: number): WaterDependency[] {
  return (world.settlements ?? []).flatMap(s => (distance(s.center) <= reach + ((s as { radius?: number }).radius ?? 0) ? [{ kind: 'settlement' as const, point: s.center, town: s.key }] : []));
}
function lakesNear(world: World, points: Vec2[], reach: number): WaterDependency[] {
  return world.terrain.lakes.flatMap((ring, lake) => {
    const hit = points.find(p => ringDistance(p, ring) <= reach);
    return hit ? [{ kind: 'lake' as const, point: hit, lake }] : [];
  });
}
function riversTouching(world: World, ring: readonly Vec2[], reach: number): WaterDependency[] {
  return world.terrain.rivers.flatMap((river, index) => {
    if (river.path.length < 2) return [];
    const start = river.path[0],
      end = river.path[river.path.length - 1];
    const hit = ringDistance(end, ring) <= reach ? end : ringDistance(start, ring) <= reach ? start : undefined;
    return hit ? [{ kind: 'river' as const, point: hit, river: index }] : [];
  });
}

function riverReview(world: World, index: number, tolerance: number): WaterReview {
  const river = world.terrain.rivers[index];
  if (!river || river.path.length < 2) throw new Error('Unknown river.');
  const path = river.path,
    half = Math.max(...river.width, 1) / 2,
    reach = half + tolerance,
    start = path[0],
    end = path[path.length - 1];
  const items: WaterDependency[] = [...regionalCrossings(world, (mid, width) => distToPolyline(mid, path) <= reach + width), ...townBridges(world, (mid, width) => distToPolyline(mid, path) <= reach + width)];
  world.terrain.rivers.forEach((other, j) => {
    if (j === index || other.path.length < 2) return;
    const mouth = other.path[other.path.length - 1];
    if ((river.id !== undefined && other.host === river.id) || (other.host === undefined && distToPolyline(mouth, path) <= reach && Math.hypot(mouth.x - end.x, mouth.y - end.y) > reach)) items.push({ kind: 'tributary', point: mouth, river: j });
  });
  const receiving = river.host !== undefined ? world.terrain.rivers.findIndex((r, j) => j !== index && r.id === river.host) : -1;
  if (receiving >= 0) items.push({ kind: 'receiving', point: end, river: receiving });
  else if (river.mouth && river.mouth !== 'river') items.push({ kind: 'mouth', point: end, mouth: river.mouth });
  items.push(...lakesNear(world, [start, end], reach), ...quaysNear(world, p => distToPolyline(p, path) <= reach + 30), ...settlementsNear(world, p => distToPolyline(p, path), reach));
  return { subject: 'river', items, invalid: items.filter(i => i.invalid).length };
}
function lakeReview(world: World, index: number, tolerance: number): WaterReview {
  const ring = world.terrain.lakes[index];
  if (!ring || ring.length < 3) throw new Error('Unknown lake.');
  const reach = tolerance + world.terrain.height.cell,
    items: WaterDependency[] = [
      ...riversTouching(world, ring, reach),
      ...regionalCrossings(world, (mid, width) => ringDistance(mid, ring) <= reach + width),
      ...townBridges(world, (mid, width) => ringDistance(mid, ring) <= reach + width),
      ...quaysNear(world, p => ringDistance(p, ring) <= reach + 30),
      ...settlementsNear(world, p => ringDistance(p, ring), reach),
    ];
  return { subject: 'lake', items, invalid: items.filter(i => i.invalid).length };
}
function bridgeReview(world: World, index: number, tolerance: number): WaterReview {
  const bridge = world.bridges?.[index];
  if (!bridge) throw new Error('Unknown bridge.');
  const mid = { x: (bridge.a.x + bridge.b.x) / 2, y: (bridge.a.y + bridge.b.y) / 2 },
    reach = bridge.width + tolerance + world.terrain.height.cell;
  const span: Polyline = [bridge.a, bridge.b];
  const items: WaterDependency[] = regionalCrossings(world, m => distToPolyline(m, span) <= reach);
  if (!items.length) items.push(...townBridges(world, m => Math.hypot(m.x - mid.x, m.y - mid.y) <= reach));
  world.terrain.rivers.forEach((river, j) => {
    if (river.path.length >= 2 && distToPolyline(mid, river.path) <= Math.max(...river.width, 1) / 2 + reach) items.push({ kind: 'river', point: mid, river: j });
  });
  items.push(...lakesNear(world, [mid], reach));
  if (!items.some(i => i.kind === 'river' || i.kind === 'lake') && !wetAlong(world, span) && !items.some(i => i.invalid)) items.unshift({ kind: 'bridge', point: mid, invalid: CROSSING_INVALID.dry });
  return { subject: 'bridge', items, invalid: items.filter(i => i.invalid).length };
}
function harbourReview(world: World, ring: readonly Vec2[], town: string | undefined, tolerance: number): WaterReview {
  if (ring.length < 3) throw new Error('Unknown quay.');
  const reach = tolerance + 30,
    items: WaterDependency[] = [];
  world.terrain.rivers.forEach((river, j) => {
    if (river.path.length >= 2 && ring.some(p => distToPolyline(p, river.path) <= Math.max(...river.width, 1) / 2 + reach)) items.push({ kind: 'river', point: ring[0], river: j });
  });
  world.terrain.lakes.forEach((lake, j) => {
    if (ring.some(p => ringDistance(p, lake) <= reach)) items.push({ kind: 'lake', point: ring[0], lake: j });
  });
  if (town) {
    const place = world.settlements?.find(s => s.key === town);
    if (place) items.push({ kind: 'settlement', point: place.center, town });
  }
  return { subject: 'harbour', items, invalid: 0 };
}

/** The dependency review of a picked water entity, or undefined for other kinds. `tolerance` in metres. */
export function waterDependencies(world: World, entity: { kind: string; index: number; town?: string; rings?: Vec2[][] }, tolerance = 10): WaterReview | undefined {
  try {
    if (entity.kind === 'river') return riverReview(world, entity.index, tolerance);
    if (entity.kind === 'lake') return lakeReview(world, entity.index, tolerance);
    if (entity.kind === 'bridge') return bridgeReview(world, entity.index, tolerance);
    if (entity.kind === 'harbour') return harbourReview(world, entity.rings?.[0] ?? [], entity.town, tolerance);
  } catch {
    return undefined;
  }
  return undefined;
}
