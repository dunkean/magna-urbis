import type { Layout } from '../../../rust/bridge/urban';
import { lerp, type Vec2 } from '../gen/core/geom';
import { MinHeap } from '../gen/core/pq';
import { GridIndex } from '../gen/geo/spatial';
import type { World } from '../gen/types';
import { cityBridgeStreets, cityRegionalNetwork } from '../render/cityBridges';
import type { CityGroundRaster } from '../render/cityGround';
import { enclosureSightLines } from '../render/curtainPlan';
import { project, routeGraph, type RouteEdge, type RouteNode } from './fmgRouteGraph';

export interface FmgRoadInk {
  roads: string;
  trails: string;
}

type Road = NonNullable<World['roads']>[number];
type Anchor = { node: RouteNode; distance: number };
type Step = { from: RouteNode; edge: RouteEdge };
const imported = (road: Road): boolean => !road.urban && (road.editorSource?.startsWith('draw:fmg-') ?? false);
const carried = new Set(['bridge', 'ford', 'causeway', 'boardwalk', 'walkway']);
const excluded = new Set(['pier', 'mole', 'landing', 'boundary', 'private']);

/** Search all final ways in the corridor. Displacement and street rank break ties in favour of the imported
 * itinerary while allowing a new bridge, gate or approach to pull it off the original axis. */
function follow(road: Road, starts: Anchor[], ends: Anchor[], reach: number): Step[] {
  if (!starts.length || !ends.length) return [];
  const guide = new GridIndex<{ a: Vec2; b: Vec2 }>(64);
  for (let i = 1; i < road.path.length; i++) {
    const a = road.path[i - 1],
      b = road.path[i];
    guide.insertSegThin(a, b, { a, b });
  }
  const snapCost = (distance: number): number => 8 * distance;
  const target = new Map(ends.map(({ node, distance }) => [node, snapCost(distance)]));
  const distance = new Map<RouteNode, number>();
  const cameFrom = new Map<RouteNode, Step>();
  const queue = new MinHeap<RouteNode>();
  for (const { node, distance: gap } of starts) {
    const cost = snapCost(gap);
    if (cost >= (distance.get(node) ?? Infinity)) continue;
    distance.set(node, cost);
    queue.push(node, cost);
  }
  let best = Infinity,
    finish: RouteNode | undefined;
  while (queue.size && queue.peekKey() < best) {
    const cost = queue.peekKey(),
      from = queue.pop()!;
    if (cost !== distance.get(from)) continue;
    const end = cost + (target.get(from) ?? Infinity);
    if (end < best) {
      best = end;
      finish = from;
    }
    for (const edge of from.edges) {
      const { to, length, line } = edge;
      let next = cost + length + 1e-5;
      if (line) {
        const { x, y } = lerp(from.point, to.point, 0.5);
        const off = guide.minOver(x - reach, y - reach, x + reach, y + reach, x, y, ({ a, b }) => project({ x, y }, a, b).distance);
        if (off > reach) continue;
        const rank = line.source === road.editorSource ? 0 : 0.18 * Math.max(1, line.rank);
        next += length * (rank + off / 70);
      }
      if (next >= (distance.get(to) ?? Infinity)) continue;
      cameFrom.set(to, { from, edge });
      distance.set(to, next);
      queue.push(to, next);
    }
  }
  const result: Step[] = [];
  for (let step = finish && cameFrom.get(finish); step; step = cameFrom.get(step.from)) result.push(step);
  return result.reverse();
}

/** Highlight each FMG itinerary on the same road pieces and bridge records as the map. The original FMG path
 * supplies the endpoints and preferences for the search. Every line of ink comes from a selected graph edge. */
export function fmgRoadInk(world: Pick<World, 'roads' | 'bridges' | 'terrain' | 'mapSize'>, layouts: readonly Layout[]): FmgRoadInk | undefined {
  const regional = world.roads?.some(r => r.urban) ? world.roads.filter(r => !r.urban) : world.roads;
  const routes = regional?.filter(road => imported(road) && road.path.length > 1);
  if (!routes?.length) return;
  const shown = cityRegionalNetwork(regional, world.bridges, layouts);
  const roads = (shown.roads ?? []).map(road => ({ path: road.path, source: road.editorSource, rank: road.kind === 'major' ? 1 : road.kind === 'minor' ? 2 : 4 }));
  const streets = cityBridgeStreets(layouts, [])
    .filter(street => !excluded.has(street.role))
    .map(street => ({ path: street.path, rank: street.rank, deck: carried.has(street.role) }));
  const decks = (shown.bridges ?? []).map(bridge => ({ path: [bridge.a, bridge.b], rank: 1, deck: true }));
  const walls = layouts.flatMap(layout => (layout.enclosures ?? []).flatMap(e => enclosureSightLines(e).pieces));
  const water = (world.terrain as World['terrain'] & { v2CityGround?: CityGroundRaster }).v2CityGround?.geometry?.water ?? [];
  const graph = routeGraph([...roads, ...streets, ...decks], walls, water);
  const snap = Math.max(16, Math.min(80, world.mapSize / 100));
  const reach = Math.max(300, Math.min(1200, world.mapSize / 10));
  const work = routes.map(road => ({ road, starts: graph.anchors(road.path[0], snap), ends: graph.anchors(road.path.at(-1)!, snap) }));
  graph.finish();

  const ink: Record<keyof FmgRoadInk, string[]> = { roads: [], trails: [] };
  const drawn = new Set<string>();
  const coordinate = ({ x, y }: Vec2): string => `${x.toFixed(2)},${y.toFixed(2)}`;
  const draw = (path: { a: Vec2; b: Vec2 }[], kind: Road['kind']): void => {
    const strokes = kind === 'major' ? ink.roads : ink.trails;
    let tail: string | undefined;
    for (const { a, b } of path) {
      const from = coordinate(a),
        to = coordinate(b),
        key = from < to ? from + ' ' + to : to + ' ' + from;
      if (from === to || drawn.has(key)) continue;
      drawn.add(key);
      strokes.push((from === tail ? '' : 'M' + from) + 'L' + to);
      tail = to;
    }
  };
  for (const { road, starts, ends } of work.sort((a, b) => Number(b.road.kind === 'major') - Number(a.road.kind === 'major'))) {
    const steps = follow(road, starts, ends, reach);
    if (steps.some(step => step.edge.line)) {
      draw(
        steps.flatMap(({ from, edge }) => (edge.line ? [{ a: from.point, b: edge.to.point }] : [])),
        road.kind,
      );
      continue;
    }
    // Disconnected itinerary: keep selected pieces of the import that still exist in the final network.
    for (const segment of graph.segments) {
      if (segment.line.source !== road.editorSource) continue;
      const { a, b } = segment;
      const mid = lerp(a, b, 0.5);
      if (road.path.some((q, i) => i > 0 && project(mid, road.path[i - 1], q).distance < 0.01)) draw([{ a, b }], road.kind);
    }
  }
  return drawn.size ? { roads: ink.roads.join(''), trails: ink.trails.join('') } : undefined;
}
