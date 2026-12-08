import type { RoadOutput, RoadSite, SettlementConfig, SettlementOutput, SettlementSpec } from '../../../../rust/bridge/settlements';
import type { Polyline, TerrainLayer, Vec2, World } from '../../gen/types';
import { pointInRing, segSegT } from '../../gen/geo/poly';
import type { V2Settings } from '../contracts';
import { nearestOnPolyline } from '../networkEdits';
import type { RoadOverrides, RoadPiece } from '../roadOverrides';

/** Match only the original FMG pin. Later manual moves in the studio stay fixed. */
export function anchoredFmgBurg(settings: V2Settings, placement: SettlementConfig): SettlementSpec | undefined {
  const anchor = settings.region?.fmgAnchor;
  return anchor && placement.list.find(burg => burg.key === 'main' && burg.position?.x === anchor.x && burg.position.y === anchor.y);
}

export function fmgBurgNeedsRelocation(output: SettlementOutput, burg: SettlementSpec): boolean {
  const placed = output.settlements.find(s => s.key === burg.key);
  // A retained pin is authoritative, as it is for a manual foundation. A capacity or archetype warning does not
  // justify moving the burg away from the FMG river and routes; the urban plan adapts on that ground.
  return !placed;
}

/** Fit imported land roads to the generated coastline before the roads can supply a town or an exit. */
export function clipFmgRoadOverrides(terrain: Pick<TerrainLayer, 'coastline' | 'islands'>, edits?: RoadOverrides): RoadOverrides | undefined {
  const { coastline, islands = [] } = terrain;
  if (!edits?.routes || !coastline.length) return edits;
  const shores = [...coastline, ...islands];
  const atSea = (point: Vec2) => coastline.some(ring => pointInRing(ring, point)) && !islands.some(ring => pointInRing(ring, point));
  const landPieces = (road: RoadPiece): RoadPiece[] => {
    const { path } = road;
    const parts: Polyline[] = [];
    let part: Polyline = [];
    const finish = () => {
      if (part.length > 1) parts.push(part);
      part = [];
    };
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1],
        b = path[i];
      const pointAt = (t: number) => (t === 0 ? a : t === 1 ? b : { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
      const cuts = [0, 1];
      for (const ring of shores) {
        for (let j = 0; j < ring.length; j++) {
          const hit = segSegT(a, b, ring[j], ring[(j + 1) % ring.length]);
          if (hit && hit.t > 1e-9 && hit.t < 1 - 1e-9) cuts.push(hit.t);
        }
      }
      cuts.sort((x, y) => x - y);
      for (let j = 1; j < cuts.length; j++) {
        const from = cuts[j - 1],
          to = cuts[j];
        if (to - from <= 1e-9) continue;
        if (atSea(pointAt((from + to) / 2))) {
          finish();
          continue;
        }
        if (!part.length) part.push(pointAt(from));
        part.push(pointAt(to));
      }
    }
    finish();
    if (parts.length === 1 && parts[0].length === path.length && parts[0].every((point, i) => point === path[i])) return [road];
    return parts.map(part => ({ ...road, path: part, controls: undefined }));
  };
  const routes = Object.fromEntries(Object.entries(edits.routes).map(([source, pieces]) => [source, source.startsWith('draw:fmg-') ? pieces.flatMap(landPieces) : pieces]));
  return { ...edits, routes };
}

function roadComponents(paths: Polyline[]): number[][] {
  const touching = new Map<string, number[]>();
  const keyOf = ({ x, y }: Vec2) => `${x.toFixed(3)},${y.toFixed(3)}`;
  for (const [i, path] of paths.entries()) {
    for (const p of path) {
      const key = keyOf(p);
      const linked = touching.get(key);
      if (linked) linked.push(i);
      else touching.set(key, [i]);
    }
  }
  const seen = new Set<number>(),
    result: number[][] = [];
  for (const [i] of paths.entries()) {
    if (seen.has(i)) continue;
    const component = [i];
    seen.add(i);
    for (const next of component) {
      for (const p of paths[next]) {
        const key = keyOf(p);
        for (const other of touching.get(key) ?? []) {
          if (seen.has(other)) continue;
          seen.add(other);
          component.push(other);
        }
        touching.delete(key);
      }
    }
    result.push(component);
  }
  return result;
}

type RouteToTown = (sites: RoadSite[]) => Promise<RoadOutput | null>;
const onFrame = (p: Vec2, extent: number) => Math.min(p.x, p.y, extent - p.x, extent - p.y) < 0.01;
const servesBurg = (source: string) => source.endsWith(':burg') || /^draw:fmg-\d+$/.test(source);

/** Use FMG's own road graph where it can serve the town, before requesting a generated exit. */
export async function planFmgBurgAccess(world: World, town: RoadSite, overrides: Record<string, RoadPiece[]>, resolution: number, walled: boolean, moved: boolean, route: RouteToTown) {
  const roads = Object.entries(overrides).flatMap(([source, pieces]) => (source.startsWith('draw:fmg-') ? pieces.filter(p => p.path.length > 1).map(p => ({ ...p, servesBurg: servesBurg(source) })) : []));
  const paths = roads.map(road => road.path);
  const extent = world.mapSize;
  const components = roadComponents(paths)
    .map(indices => {
      const lines = indices.map(i => paths[i]);
      const gap = Math.min(...lines.map(path => nearestOnPolyline(path, town.center).distance));
      return { lines, gap, boundary: lines.some(path => path.some(p => onFrame(p, extent))), servesBurg: indices.some(i => roads[i].servesBurg), connected: gap <= Math.min(town.radius * 0.5, (2 * extent) / resolution) };
    })
    .sort((a, b) => a.gap - b.gap);
  const pieces: RoadPiece[] = [];
  const connect = async (component: (typeof components)[number]) => {
    if (component.connected) return;
    const access = await routeBurgApproach(world, town, component.lines, resolution, route);
    if (!access.length) return;
    pieces.push(...access);
    component.connected = true;
  };
  for (const component of components) if (component.servesBurg) await connect(component);
  if (walled && !components.some(c => c.boundary && c.connected)) {
    for (const component of components) {
      if (!component.boundary || component.servesBurg) continue;
      await connect(component);
      if (component.connected) break;
    }
  }
  if (moved && !components.some(c => c.connected)) {
    for (const component of components) {
      if (component.servesBurg) continue;
      await connect(component);
      if (component.connected) break;
    }
  }
  return { pieces, reachesFrame: components.some(c => c.boundary && c.connected) };
}

/** Ask the regional router for an approach to a reachable point on the fixed FMG paths. */
async function routeBurgApproach(world: World, main: RoadSite, paths: Polyline[], resolution: number, route: RouteToTown): Promise<RoadPiece[]> {
  const { height, water } = world.terrain;
  const width = world.mapSize,
    cell = width / resolution;
  const gap = (p: Vec2) => Math.hypot(p.x - main.center.x, p.y - main.center.y);
  const candidates = new Map<number, Vec2>();
  const offer = (p: Vec2) => {
    if (p.x <= 0 || p.y <= 0 || p.x >= width || p.y >= width) return;
    if (water[Math.floor(p.y / height.cell) * height.w + Math.floor(p.x / height.cell)]) return;
    const key = Math.floor(p.y / cell) * resolution + Math.floor(p.x / cell);
    const previous = candidates.get(key);
    if (!previous || gap(p) < gap(previous)) candidates.set(key, p);
  };
  for (const path of paths) {
    offer(nearestOnPolyline(path, main.center).point);
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1],
        b = path[i];
      const steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / (3 * cell)));
      for (let j = 0; j <= steps; j++) offer({ x: a.x + ((b.x - a.x) * j) / steps, y: a.y + ((b.y - a.y) * j) / steps });
    }
  }
  for (const point of [...candidates.values()].sort((a, b) => gap(a) - gap(b)).slice(0, 8)) {
    const output = await route([main, { key: 'fmg-road-junction', center: point, culture: main.culture, population: 1, radius: 0 }]);
    if (!output || output.unreachable.length) continue;
    const segments = output.segments;
    if (segments.length) {
      return segments.map(segment => ({ path: segment.path, width: segment.width, cls: segment.class, sites: [output.junctions[segment.a]?.site === main.key ? main.key : null, output.junctions[segment.b]?.site === main.key ? main.key : null] }));
    }
    // Both endpoints can already be in the same routing cell.
    if (gap(point) <= cell) return [{ path: [main.center, point], width: 4, cls: 'local', sites: [main.key, null] }];
  }
  return [];
}
