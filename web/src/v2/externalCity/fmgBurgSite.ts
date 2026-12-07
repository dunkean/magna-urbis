import type { RoadOutput, RoadSite, SettlementConfig, SettlementOutput, SettlementSpec } from '../../../../rust/bridge/settlements';
import type { Polyline, Vec2, World } from '../../gen/types';
import type { V2Settings } from '../contracts';
import { nearestOnPolyline, replaceRoadPieces } from '../networkEdits';

/** Match only the original FMG pin. Later manual moves in the studio stay fixed. */
export function anchoredFmgBurg(settings: V2Settings, placement: SettlementConfig): SettlementSpec | undefined {
  const anchor = settings.region?.fmgAnchor;
  return anchor && placement.list.find(burg => burg.key === 'main' && burg.position?.x === anchor.x && burg.position.y === anchor.y);
}

export function fmgBurgNeedsRelocation(output: SettlementOutput, burg: SettlementSpec): boolean {
  const placed = output.settlements.find(s => s.key === burg.key);
  return !placed || output.warnings.some(warning => warning === `${burg.key}: no ${burg.siteType} — unsuitable shore` || warning === `${burg.key}: pinned site kept — terrain constraints`);
}

/** An imported access can share one or more road junctions on its way out of the map. */
export function fmgRoadLeavesTown(paths: Polyline[], town: RoadSite, extent: number): boolean {
  const touching = new Map<string, number[]>();
  const keyOf = ({ x, y }: Vec2) => `${x.toFixed(3)},${y.toFixed(3)}`;
  const edge = (p: Vec2) => Math.min(p.x, p.y, extent - p.x, extent - p.y) < 0.01;
  const pending: number[] = [];
  for (const [i, path] of paths.entries()) {
    if (nearestOnPolyline(path, town.center).distance <= town.radius * 0.5) pending.push(i);
    for (const p of path) {
      const key = keyOf(p);
      const linked = touching.get(key);
      if (linked) linked.push(i);
      else touching.set(key, [i]);
    }
  }
  const seen = new Set(pending);
  for (const i of pending) {
    const path = paths[i];
    if (path.some(edge)) return true;
    for (const p of path) {
      const key = keyOf(p);
      for (const other of touching.get(key) ?? []) {
        if (seen.has(other)) continue;
        seen.add(other);
        pending.push(other);
      }
      touching.delete(key);
    }
  }
  return false;
}

/** Ask the regional router for an approach to a reachable point on the fixed FMG paths. */
export async function connectFmgBurg(world: World, main: RoadSite, resolution: number, route: (sites: RoadSite[]) => Promise<RoadOutput | null>): Promise<World> {
  const roads = (world.roads ?? []).filter(road => road.editorSource?.startsWith('draw:fmg-') && road.path.length > 1);
  if (!roads.length) return world;
  const { height, water } = world.terrain;
  const width = world.mapSize, cell = width / resolution;
  const gap = (p: Vec2) => Math.hypot(p.x - main.center.x, p.y - main.center.y);
  const candidates = new Map<number, Vec2>();
  const offer = (p: Vec2) => {
    if (p.x <= 0 || p.y <= 0 || p.x >= width || p.y >= width) return;
    if (water[Math.floor(p.y / height.cell) * height.w + Math.floor(p.x / height.cell)]) return;
    const key = Math.floor(p.y / cell) * resolution + Math.floor(p.x / cell);
    const previous = candidates.get(key);
    if (!previous || gap(p) < gap(previous)) candidates.set(key, p);
  };
  for (const { path } of roads) {
    offer(nearestOnPolyline(path, main.center).point);
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1], b = path[i];
      const steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / (3 * cell)));
      for (let j = 0; j <= steps; j++) offer({ x: a.x + ((b.x - a.x) * j) / steps, y: a.y + ((b.y - a.y) * j) / steps });
    }
  }
  for (const point of [...candidates.values()].sort((a, b) => gap(a) - gap(b)).slice(0, 8)) {
    if (gap(point) < 1e-3) return world;
    const output = await route([main, { key: 'fmg-road-junction', center: point, culture: main.culture, population: 1, radius: 0 }]);
    if (!output || output.unreachable.length) continue;
    const source = 'draw:burg-access';
    const segments = output.segments;
    if (segments.length) {
      return replaceRoadPieces(world, [], segments.map(segment => ({
        path: segment.path,
        width: segment.width,
        cls: segment.class,
        source,
        sites: [output.junctions[segment.a]?.site === main.key ? main.key : null, output.junctions[segment.b]?.site === main.key ? main.key : null],
      })));
    }
    // Both endpoints can already be in the same routing cell.
    if (gap(point) <= cell) return replaceRoadPieces(world, [], [{ path: [main.center, point], width: 4, cls: 'local', source, sites: [main.key, null] }]);
  }
  throw new Error('The relocated burg cannot be connected to the FMG roads on this terrain.');
}
