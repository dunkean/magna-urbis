/** Regional roads on terrain whose shore has just changed. Distances are measured along the old road. */
import type { Polyline, TerrainLayer, Vec2, World } from '../../gen/types';
import { cellIndex } from '../../gen/core/field';
import { defaultRoadConfig, type RoadClass } from '../../../../rust/bridge/settlements';
import type { V2Settings } from '../contracts';
import { mapBounds } from '../mapDimensions';
import { effectiveRegion } from '../regionSettings';
import { deleteRoads, roadClassOf, setRoadPath, splitRoadWithGap, waterSampler } from '../networkEdits';
import { roadArcs, roadPieceGeometry, sameRoadPoint, sliceRoadPath } from '../roadControlModel';
import { refreshRoadExitConnections } from '../roadEditing';
import { NO_ROAD_ROUTE, traceRoad } from '../roadPath';
import type { RouteLeg } from '../townRoads';

type Span = { from: number; to: number };
const standing = (code: number) => code === 1 || code === 2;

/** Split even a long straight edge at every grid line. A river becoming a lake counts, a river alone never does. */
function submerged(terrain: TerrainLayer, path: Polyline, old?: Uint8Array): Span[] {
  const { height, water } = terrain,
    arcs = roadArcs(path),
    spans: Span[] = [];
  let newly = false;
  function visit(point: Vec2, from: number, to: number) {
    const cell = cellIndex(height, point);
    if (!standing(water[cell])) return;
    if (!old || !standing(old[cell])) newly = true;
    const last = spans.at(-1);
    if (last && from <= last.to + 1e-6) last.to = to;
    else spans.push({ from, to });
  }
  visit(path[0], 0, 0);
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1],
      b = path[i],
      cuts = [0, 1];
    for (const axis of ['x', 'y'] as const) {
      const start = a[axis] / height.cell,
        end = b[axis] / height.cell;
      for (let k = Math.floor(Math.min(start, end)) + 1; k < Math.max(start, end); k++) cuts.push((k - start) / (end - start));
    }
    cuts.sort((x, y) => x - y);
    const along = (t: number) => arcs[i - 1] + t * (arcs[i] - arcs[i - 1]);
    for (let j = 1; j < cuts.length; j++) {
      if (cuts[j] === cuts[j - 1]) continue;
      const t = (cuts[j] + cuts[j - 1]) / 2;
      visit({ x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) }, along(cuts[j - 1]), along(cuts[j]));
    }
    visit(b, arcs[i], arcs[i]);
  }
  return newly ? spans : [];
}

export function floodedRoads(before: World, after: World) {
  return (after.roads ?? []).flatMap((road, index) => {
    if (road.urban || road.path.length < 2) return [];
    const spans = submerged(after.terrain, road.path, before.terrain.water);
    return spans.length ? [{ index, spans }] : [];
  });
}

/** Worker side. Route on precisely the water grid used for crossings, without following an old causeway. */
export function traceShoreLeg(world: World, settings: V2Settings, points: Vec2[], cls: RoadClass) {
  const { height, water, filled } = world.terrain;
  const raster = { n: height.w, width: world.mapSize, height: height.data, water, waterLevel: filled, riverWidth: waterSampler(world.terrain).riverWidth };
  return traceRoad(raster, effectiveRegion(settings).roads ?? defaultRoadConfig(), cls, points, [], [], mapBounds(world), 0, path => !submerged(world.terrain, path).length);
}

export async function divertRoads(world: World, flooded: ReturnType<typeof floodedRoads>, route: RouteLeg) {
  const cell = world.terrain.height.cell,
    remove: number[] = [];
  let next = world,
    cut = false;
  for (const { index, spans } of flooded) {
    const { path, controls = [] } = world.roads![index],
      total = roadArcs(path).at(-1)!;
    // Leave room to turn at each bank. Keep the original course between separate bodies of water.
    const bends: Span[] = [];
    for (const span of spans) {
      const room = Math.max(4 * cell, (span.to - span.from) / 4),
        from = Math.max(0, span.from - room),
        to = Math.min(total, span.to + room);
      const last = bends.at(-1);
      if (last && from <= last.to + cell) last.to = Math.max(last.to, to);
      else bends.push({ from, to });
    }
    const cls = roadClassOf(world, index);
    async function detour(legs: Span[]): Promise<Polyline | undefined> {
      const result = [path[0]];
      let start = 0;
      const keep = (end: number) => {
        if (end > start) result.push(...sliceRoadPath(path, start, end).slice(1));
      };
      for (const { from, to } of legs) {
        keep(from);
        const a = result.at(-1)!,
          b = to === total ? path.at(-1)! : sliceRoadPath(path, to, to)[0];
        if (!sameRoadPoint(a, b)) {
          try {
            result.push(...(await route(world, [a, b], cls)).path.slice(1));
          } catch (error) {
            if (error instanceof Error && error.message === NO_ROAD_ROUTE) return;
            throw error;
          }
        }
        start = to;
      }
      keep(total);
      if (result.length > 1 && !submerged(world.terrain, result).length) return result;
    }
    if (!standing(world.terrain.water[cellIndex(world.terrain.height, path[0])]) && !standing(world.terrain.water[cellIndex(world.terrain.height, path.at(-1)!)])) {
      // Dry ground between two wet stretches may itself be an island.
      const result = (await detour(bends)) ?? (bends.length > 1 && (await detour([{ from: bends[0].from, to: bends.at(-1)!.to }])));
      if (result) {
        next = setRoadPath(next, index, result, roadPieceGeometry(result, controls)).world;
        continue;
      }
    }
    // A flooded junction must not move its other roads. Give each surviving approach its own free end.
    cut = true;
    const left = spans[0].from - cell / 2,
      right = spans.at(-1)!.to + cell / 2;
    const first = left >= cell ? roadPieceGeometry(sliceRoadPath(path, 0, left), controls) : undefined;
    const second = total - right >= cell ? roadPieceGeometry(sliceRoadPath(path, right, total), controls) : undefined;
    if (first && second) next = splitRoadWithGap(next, index, first, second);
    else if (first || second) {
      const piece = (first ?? second)!;
      next = setRoadPath(next, index, piece.path, piece).world;
    } else remove.push(index);
  }
  if (remove.length) next = deleteRoads(next, remove);
  return { world: cut ? refreshRoadExitConnections(next) : next, cut };
}
