import type { RoadClass, RoadSite } from '../../../../rust/bridge/settlements';
import type { Polyline, Vec2, World } from '../../gen/types';
import type { RoadOverrides, RoadPiece } from '../roadOverrides';
import { nearestOnPolyline } from '../networkEdits';
import { clipFmgRoadOverrides } from './fmgBurgSite';

type Route = (points: Polyline, cls: RoadClass) => Promise<{ path: Polyline }>;
const distance = (a: Vec2, b: Vec2) => Math.hypot(a.x - b.x, a.y - b.y);
const onFrame = (p: Vec2, extent: number) => Math.min(p.x, p.y, extent - p.x, extent - p.y) < 0.01;

/** FMG supplies the regional entries, not finished local roads. Fit every serving entry to the actual
 * foundation, including both arms of a through-route when a coastal burg had to move onto dry land. */
export async function routeFmgRoadGuides(world: World, town: RoadSite, anchor: Vec2, edits: RoadOverrides | undefined, resolution: number, route: Route) {
  const clipped = clipFmgRoadOverrides(world.terrain, edits);
  if (!clipped?.routes) return { edits: clipped, routed: 0, warnings: [] as string[] };
  const routes = { ...clipped.routes },
    warnings: string[] = [];
  let routed = 0;
  for (const [source, originals] of Object.entries(edits?.routes ?? {})) {
    if (!source.startsWith('draw:fmg-') || originals.some(p => p.controls)) continue;
    const dry = clipped.routes[source] ?? [];
    const serves = source.endsWith(':burg') || /^draw:fmg-\d+$/.test(source) || originals.some(p => p.path.length > 1 && nearestOnPolyline(p.path, anchor).distance <= (2 * world.mapSize) / resolution);
    const tasks: { points: Polyline; piece: RoadPiece }[] = [];
    if (serves) {
      const entries: Vec2[] = [];
      for (const piece of dry) {
        for (const point of [piece.path[0], piece.path.at(-1)!]) {
          if (!onFrame(point, world.mapSize) || entries.some(p => distance(p, point) < 0.01) || distance(point, town.center) < 0.01) continue;
          entries.push(point);
          tasks.push({ points: [town.center, point], piece });
        }
      }
      // Short source routes can finish inside this crop. Keep their dry remote end, rather than a
      // clipped shoreline endpoint, which would leave an approach terminating in the sea.
      if (!entries.length)
        for (const piece of dry) {
          const ends = [piece.path[0], piece.path.at(-1)!].filter(p => originals.some(o => distance(p, o.path[0]) < 0.01 || distance(p, o.path.at(-1)!) < 0.01));
          const far = ends.sort((a, b) => distance(b, anchor) - distance(a, anchor))[0];
          if (far && distance(far, anchor) > (2 * world.mapSize) / resolution) tasks.push({ points: [town.center, far], piece });
        }
    } else for (const piece of dry) if (piece.path.length > 1) tasks.push({ points: [piece.path[0], piece.path.at(-1)!], piece });
    const fitted: RoadPiece[] = [];
    for (const { points, piece } of tasks) {
      try {
        const result = await route(points, piece.cls);
        if (result.path.length < 2) throw new Error('The road engine returned no route.');
        fitted.push({ ...piece, path: result.path, sites: serves ? [town.key, null] : undefined });
        routed++;
      } catch (error) {
        if (!(error instanceof Error) || !/No road route could be found|road engine returned no route/.test(error.message)) throw error;
        warnings.push(`FMG route ${source}: no dry route to its imported entry.`);
      }
    }
    // Never paint a straight source guide as a substitute for an unreachable road.
    routes[source] = fitted;
  }
  return { edits: { ...clipped, routes }, routed, warnings };
}
