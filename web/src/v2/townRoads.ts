/**
 * The roads a place set down by hand gets: where they should lead (the road network, the nearest towns, the edge of the
 * map) and their routing. The roads already there keep their course: a new road ends on the first one it meets.
 */
import type { Polyline, Settlement, Vec2, World } from '../gen/types';
import type { RoadClass } from '../../../rust/bridge/settlements';
import type { V2Settings } from './contracts';
import type { RoadGeometry } from './roadControlModel';
import { addRoad, nearestOnPolyline } from './networkEdits';
import { addRoadEntries } from './roadEditing';
import { townRoadSource } from './roadOverrides';
import { adoptUrbanRoad } from './urbanRoadEditing';
import { mapBounds } from './mapDimensions';
import { wasmWorkerOptions } from '../../../rust/bridge/wasmThreads';
import { runtimeWorkerOptions } from './platform';
import RoadRouteWorker from './roadRoute.worker?worker';

export interface RoadTarget {
  point: Vec2;
  leads: 'road' | 'town' | 'edge';
  /** Straight distance from the start (m). */
  distance: number;
}
export type RouteLeg = (world: World, points: Vec2[], cls: RoadClass) => Promise<RoadGeometry>;

/** Two roads leave the place in clearly different directions. */
const MIN_ANGLE = (75 * Math.PI) / 180;
/** A second road does not go round the map for a link much longer than the first. */
const FAR_LINK = 4;
const EDGE_SAMPLES = 24;
const MAX_ATTEMPTS = 6;
/** Targets routed for each road, and the least distance between two of them (m). */
const CANDIDATES = 4;
const MIN_APART = 200;
/** A road off the map weighs as much as one twice as long to a road or a town. */
const EDGE_COST = 2;
/** Built length over straight distance: from there a narrower road is tried, then the road is given up. */
const LONG_WAY = 1.5;
const TOO_LONG_WAY = 1.8;
interface BuiltRoad {
  target: RoadTarget;
  cls: RoadClass;
  geometry: RoadGeometry;
  path: Polyline;
  length: number;
  detour: number;
}
const lengthOf = (path: Polyline): number => path.reduce((sum, p, i) => (i ? sum + Math.hypot(p.x - path[i - 1].x, p.y - path[i - 1].y) : 0), 0);

const bearing = (from: Vec2, to: Vec2): number => Math.atan2(to.y - from.y, to.x - from.x);
const apart = (a: number, b: number): number => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));

function dry(world: World, p: Vec2): boolean {
  const { height, water } = world.terrain,
    x = Math.min(height.w - 1, Math.max(0, Math.floor(p.x / height.cell))),
    y = Math.min(height.h - 1, Math.max(0, Math.floor(p.y / height.cell)));
  return !water[y * height.w + x];
}

/** How many roads leave a place of that size. */
export const roadsOfPlace = (population: number): number => (population < 150 ? 1 : population < 5000 ? 2 : 3);

/** Every place a road from `place` can lead to: the network outside the other towns, the towns no road serves, the dry
 * edge of the map. Nearest first in each kind. */
export function roadTargets(world: World, place: Pick<Settlement, 'key' | 'center' | 'radius'>): RoadTarget[] {
  const others = (world.settlements ?? []).filter(town => town.key !== place.key),
    from = place.center,
    out: RoadTarget[] = [];
  const served = new Set<string>();
  for (const road of world.roads ?? []) {
    if (road.urban) continue;
    for (const town of others) if (road.path.some(p => Math.hypot(p.x - town.center.x, p.y - town.center.y) < town.radius)) served.add(town.key);
    for (const point of road.path) {
      const distance = Math.hypot(point.x - from.x, point.y - from.y);
      if (distance <= place.radius) continue;
      // Their streets stay as built.
      if (others.some(town => Math.hypot(point.x - town.center.x, point.y - town.center.y) < town.radius * 1.5)) continue;
      out.push({ point, leads: 'road', distance });
    }
  }
  for (const town of others) if (!served.has(town.key)) out.push({ point: town.center, leads: 'town', distance: Math.hypot(town.center.x - from.x, town.center.y - from.y) });
  const { minX, minY, maxX, maxY } = mapBounds(world);
  for (let k = 0; k < EDGE_SAMPLES; k++) {
    const u = (k + 0.5) / EDGE_SAMPLES,
      x = minX + (maxX - minX) * u,
      y = minY + (maxY - minY) * u;
    for (const point of [
      { x, y: minY },
      { x, y: maxY },
      { x: minX, y },
      { x: maxX, y },
    ])
      if (dry(world, point)) out.push({ point, leads: 'edge', distance: Math.hypot(point.x - from.x, point.y - from.y) });
  }
  return out.sort((a, b) => a.distance - b.distance);
}

/** The targets worth a route for the next road, nearest first: a few of the network and the towns, well apart, in the
 * directions still free; the edge of the map when a place already has its first road, or when nothing else is left. */
export function nextTargets(targets: readonly RoadTarget[], from: Vec2, taken: readonly number[], failed: readonly RoadTarget[], first: number): RoadTarget[] {
  const free = (t: RoadTarget): boolean => taken.every(angle => apart(angle, bearing(from, t.point)) >= MIN_ANGLE),
    away = (others: readonly RoadTarget[], t: RoadTarget): boolean => others.every(o => o.leads !== t.leads || Math.hypot(o.point.x - t.point.x, o.point.y - t.point.y) > Math.max(MIN_APART, o.distance * 0.25)),
    pick = (edge: boolean, count: number): RoadTarget[] => {
      const out: RoadTarget[] = [];
      for (const t of targets) {
        if (out.length === count || (!edge && taken.length && t.distance > first * FAR_LINK)) break;
        if ((t.leads === 'edge') === edge && free(t) && away(failed, t) && away(out, t)) out.push(t);
      }
      return out;
    };
  const inhabited = pick(false, CANDIDATES);
  return taken.length || !inhabited.length ? [...inhabited, ...pick(true, 2)] : inhabited;
}

/** The route up to the first existing road it meets once outside the place, which it joins there. */
export function endAtFirstRoad(world: World, place: Pick<Settlement, 'center' | 'radius'>, path: Polyline, reach: number): Polyline {
  const box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  for (const p of path) {
    box.x0 = Math.min(box.x0, p.x - reach);
    box.y0 = Math.min(box.y0, p.y - reach);
    box.x1 = Math.max(box.x1, p.x + reach);
    box.y1 = Math.max(box.y1, p.y + reach);
  }
  const roads = (world.roads ?? []).filter(
    road => !road.urban && road.path.some((p, i) => i > 0 && Math.max(p.x, road.path[i - 1].x) >= box.x0 && Math.min(p.x, road.path[i - 1].x) <= box.x1 && Math.max(p.y, road.path[i - 1].y) >= box.y0 && Math.min(p.y, road.path[i - 1].y) <= box.y1),
  );
  for (let i = 1; i < path.length - 1; i++) {
    if (Math.hypot(path[i].x - place.center.x, path[i].y - place.center.y) <= place.radius) continue;
    for (const road of roads) {
      const hit = nearestOnPolyline(road.path, path[i]);
      if (hit.distance <= reach) return [...path.slice(0, i), { x: hit.point.x, y: hit.point.y }];
    }
  }
  return path;
}

/** Roads from a new place, `count` at most. `reached` is empty when no route exists at all (an island). `leave`: a road may go off the map. */
export async function connectPlace(world: World, key: string, count: number, cls: RoadClass, route: RouteLeg, leave = true): Promise<{ world: World; reached: RoadTarget['leads'][] }> {
  const place = world.settlements?.find(town => town.key === key);
  if (!place) return { world, reached: [] };
  const targets = roadTargets(world, place).filter(target => leave || target.leads !== 'edge'),
    taken: number[] = [],
    failed: RoadTarget[] = [],
    reached: RoadTarget['leads'][] = [];
  let next = world,
    first = Infinity,
    spare: BuiltRoad | undefined;
  function build({ target, cls: as, geometry, path }: BuiltRoad): void {
    const whole = path === geometry.path,
      added = addRoad(next, path, { snap: 5, cls: as, editorSource: townRoadSource(key), ...(whole ? { controls: geometry.controls } : {}) }),
      edge = whole && target.leads === 'edge';
    next = adoptUrbanRoad(edge ? addRoadEntries(added.world, added.road!, [1]) : added.world, added.road!);
    reached.push(whole ? target.leads : 'road');
    first = Math.min(first, target.distance);
    // Where the road really leaves the place, not where its target lies.
    const leaves = path.find(p => Math.hypot(p.x - place!.center.x, p.y - place!.center.y) >= place!.radius) ?? path[path.length - 1];
    taken.push(bearing(place!.center, leaves), bearing(place!.center, target.point));
  }
  for (let attempt = 0; attempt < MAX_ATTEMPTS && reached.length < count; attempt++) {
    // The nearest road as the crow flies may lie below a cliff: the roads are compared as they would be built.
    const candidates = nextTargets(targets, place.center, taken, failed, first);
    if (!candidates.length) break;
    let best: BuiltRoad | undefined;
    const lay = async (target: RoadTarget, as: RoadClass): Promise<BuiltRoad | undefined> => {
      try {
        const geometry = await route(next, [place.center, target.point], as),
          path = endAtFirstRoad(next, place, geometry.path, 8),
          length = lengthOf(path),
          end = path[path.length - 1];
        return { target, cls: as, geometry, path, length, detour: length / Math.max(1, Math.hypot(end.x - place.center.x, end.y - place.center.y)) };
      } catch {
        return undefined;
      }
    };
    const cost = (road: BuiltRoad): number => road.length * (road.target.leads === 'edge' ? EDGE_COST : 1);
    for (const target of candidates) {
      if (best && target.distance * (target.leads === 'edge' ? EDGE_COST : 1) >= cost(best)) continue;
      const road = await lay(target, cls);
      if (!road) failed.push(target);
      else if (!best || cost(road) < cost(best)) best = road;
    }
    // Too steep for its class, the road would wind far out of its way: a narrower one climbs straighter.
    if (best && best.detour > LONG_WAY && cls !== 'track') {
      const track = await lay(best.target, 'track');
      if (track && track.length < best.length * 0.8) best = track;
    }
    if (!best) continue;
    // A second road that only winds is not worth building; the first one is all the place has, once nothing better is left.
    if (best.detour > TOO_LONG_WAY) {
      failed.push(...candidates.filter(target => !failed.includes(target)));
      if (!reached.length && (!spare || best.length < spare.length)) spare = best;
      continue;
    }
    // A straighter road to somewhere farther is no gain over a winding one that is shorter.
    build(!reached.length && spare && spare.length < best.length ? spare : best);
  }
  if (!reached.length && spare) build(spare);
  return { world: next, reached };
}

/** Routes over the current terrain with the road editor's engine worker, kept for the length of one edit. */
export async function withRoadRouter<T>(settings: V2Settings, run: (route: RouteLeg) => Promise<T>, shore = false): Promise<T> {
  const worker = new RoadRouteWorker(runtimeWorkerOptions(wasmWorkerOptions('v2-road-route'))),
    waiting = new Map<number, { resolve(geometry: RoadGeometry): void; reject(error: Error): void }>();
  let id = 0;
  worker.onmessage = ({ data }) => {
    if (data?.type === 'disposed') return worker.terminate();
    const call = waiting.get(data?.id);
    waiting.delete(data?.id);
    if (data?.error) call?.reject(new Error(data.error));
    else call?.resolve(data as RoadGeometry);
  };
  worker.onerror = event => {
    for (const call of waiting.values()) call.reject(new Error(event.message));
    waiting.clear();
  };
  try {
    return await run(
      (world, points, cls) =>
        new Promise((resolve, reject) => {
          waiting.set(++id, { resolve, reject });
          const snapshot = shore && id > 1 ? undefined : { terrain: world.terrain, mapSize: world.mapSize, seed: world.seed, options: world.options, stats: world.stats };
          worker.postMessage({ type: 'route', id, world: snapshot, settings, points, cls, terrainToken: 'edit', shore });
        }),
    );
  } finally {
    const timeout = setTimeout(() => worker.terminate(), 10000);
    worker.addEventListener('message', ({ data }) => data?.type === 'disposed' && clearTimeout(timeout));
    worker.postMessage({ type: 'dispose' });
  }
}
