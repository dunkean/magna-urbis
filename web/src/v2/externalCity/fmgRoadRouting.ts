import { ROAD_CLASSES, type RoadClass, type RoadSite } from '../../../../rust/bridge/settlements';
import type { Polyline, Vec2, World } from '../../gen/types';
import { Rng } from '../../gen/core/rng';
import type { RoadOverrides, RoadPiece } from '../roadOverrides';
import { nearestOnPolyline } from '../networkEdits';
import { clipFmgRoadOverrides } from './fmgBurgSite';

type Route = (points: Polyline, cls: RoadClass) => Promise<{ path: Polyline }>;
const distance = (a: Vec2, b: Vec2) => Math.hypot(a.x - b.x, a.y - b.y);
const onFrame = (p: Vec2, extent: number) => Math.min(p.x, p.y, extent - p.x, extent - p.y) < 0.01;

/** Below this a fort, an abbey or a village has one crossroads: its ways all meet there. */
const STAGGERED_FROM = 1500;

type Approach = { source: string; from: Vec2; entry: Vec2; piece: RoadPiece; serves: boolean };

/** Find a dry point on a routed street near where it leaves the town. */
function frontage(path: Polyline, center: Vec2, radius: number, world: World, joined: Set<Vec2>, mergeDistance: number) {
  const { height, water } = world.terrain;
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1],
      b = path[i];
    if (distance(center, a) >= radius || distance(center, b) < radius) continue;
    const dx = b.x - a.x,
      dy = b.y - a.y;
    const len2 = dx * dx + dy * dy;
    const dot = (a.x - center.x) * dx + (a.y - center.y) * dy;
    const t = (Math.sqrt(dot * dot + len2 * (radius * radius - distance(center, a) ** 2)) - dot) / len2;
    const point = t > 1 - 1e-8 ? b : { x: a.x + dx * t, y: a.y + dy * t };
    if (onFrame(point, world.mapSize) || (water && height && water[Math.floor(point.y / height.cell) * height.w + Math.floor(point.x / height.cell)])) continue;
    // Adjacent mouths on the same road share a junction; tiny links cannot hold frontage.
    if (joined.has(a) && distance(a, point) <= mergeDistance) return { point: a, index: i - 1 };
    if (joined.has(b) && distance(b, point) <= mergeDistance) return { point: b, index: i };
    return { point, index: i };
  }
}

/** Keep the FMG border entries and fit their town approaches to the generated terrain. */
export async function routeFmgRoadGuides(world: World, town: RoadSite, anchor: Vec2, edits: RoadOverrides | undefined, resolution: number, route: Route, seed = '') {
  const clipped = clipFmgRoadOverrides(world.terrain, edits);
  if (!clipped?.routes) return { edits: clipped, routed: 0, warnings: [] as string[] };
  const routes = { ...clipped.routes },
    warnings: string[] = [],
    approaches: Approach[] = [];
  let routed = 0;
  for (const [source, originals] of Object.entries(edits?.routes ?? {})) {
    if (!source.startsWith('draw:fmg-') || originals.some(p => p.controls)) continue;
    const dry = clipped.routes[source] ?? [];
    const serves = source.endsWith(':burg') || /^draw:fmg-\d+$/.test(source) || originals.some(p => p.path.length > 1 && nearestOnPolyline(p.path, anchor).distance <= (2 * world.mapSize) / resolution);
    routes[source] = [];
    const add = (from: Vec2, entry: Vec2, piece: RoadPiece) => approaches.push({ source, from, entry, piece, serves });
    if (serves) {
      const entries: Vec2[] = [];
      for (const piece of dry) {
        for (const point of [piece.path[0], piece.path.at(-1)!]) {
          if (!onFrame(point, world.mapSize) || entries.some(p => distance(p, point) < 0.01) || distance(point, town.center) < 0.01) continue;
          entries.push(point);
          add(town.center, point, piece);
        }
      }
      // Short source routes can finish inside this crop. Keep their dry remote end, rather than a
      // clipped shoreline endpoint, which would leave an approach terminating in the sea.
      if (!entries.length)
        for (const piece of dry) {
          const ends = [piece.path[0], piece.path.at(-1)!].filter(p => originals.some(o => distance(p, o.path[0]) < 0.01 || distance(p, o.path.at(-1)!) < 0.01));
          const far = ends.sort((a, b) => distance(b, anchor) - distance(a, anchor))[0];
          if (far && distance(far, anchor) > (2 * world.mapSize) / resolution) add(town.center, far, piece);
        }
    } else for (const piece of dry) if (piece.path.length > 1) add(piece.path[0], piece.path.at(-1)!, piece);
  }
  const fit = async (approach: Approach, from = approach.from) => {
    try {
      const { path } = await route([from, approach.entry], approach.piece.cls);
      if (path.length < 2) throw new Error('The road engine returned no route.');
      const fitted: RoadPiece = { ...approach.piece, path, sites: approach.serves ? [town.key, null] : undefined };
      routes[approach.source].push(fitted);
      routed++;
      return fitted;
    } catch (error) {
      if (!(error instanceof Error) || !/No road route could be found|road engine returned no route/.test(error.message)) throw error;
    }
  };

  const classRank = (a: Approach) => ROAD_CLASSES.indexOf(a.piece.cls);
  const serving = approaches.filter(a => a.serves).sort((a, b) => classRank(a) - classRank(b));
  const primary = serving[0];
  const opposite = (a: Vec2, b: Vec2) => ((a.x - town.center.x) * (b.x - town.center.x) + (a.y - town.center.y) * (b.y - town.center.y)) / (distance(a, town.center) * distance(b, town.center));
  // A strong approach can continue through the centre. Side roads meet it at staggered T-junctions.
  const through = serving.length <= 2 ? serving[1] : serving.slice(1).find(a => classRank(a) <= classRank(primary) + 1 && opposite(a.entry, primary.entry) <= -0.5);
  const ordered = [...serving.filter(a => a === primary || a === through), ...serving.filter(a => a !== primary && a !== through), ...approaches.filter(a => !a.serves)];
  const spines: RoadPiece[] = [];
  const joined = new Set<Vec2>();
  const rng = new Rng('fmg-road-junctions:' + seed);
  for (const [i, approach] of ordered.entries()) {
    const central = approach === primary || approach === through || !spines.length;
    const radius = town.radius * (0.72 + 0.1 * Math.min(3, classRank(approach)) + rng.fork(String(i)).range(0, 0.21));
    const junction =
      !approach.serves || central || serving.length < 3 || town.population < STAGGERED_FROM
        ? undefined
        : spines
            .flatMap(street => {
              const crossing = frontage(street.path, town.center, radius, world, joined, Math.max(10, street.width + approach.piece.width));
              return crossing ? [{ street, ...crossing }] : [];
            })
            .sort((a, b) => distance(a.point, approach.entry) - distance(b.point, approach.entry))[0];
    const branch = junction && distance(junction.point, approach.entry) > world.mapSize / resolution ? await fit(approach, junction.point) : undefined;
    if (branch && junction) {
      // Share a vertex so exit analysis and the city engine see the same connected road graph.
      if (junction.street.path[junction.index] !== junction.point) junction.street.path.splice(junction.index, 0, junction.point);
      joined.add(junction.point);
      continue;
    }
    const fitted = await fit(approach);
    if (fitted && approach.serves) spines.push(fitted);
    if (!fitted) warnings.push(`FMG route ${approach.source}: no dry route to its imported entry.`);
  }
  return { edits: { ...clipped, routes }, routed, warnings };
}
