import type { RiverCreation, VectorWater } from '../ui/vectorWater';
/** Reproject an authored physical water network onto the retained map before replacing any live state. */
import type { World, Vec2 } from '../gen/types';
import type { ExecutionRuntime } from '../ui/executionProfile';
import type { V2Settings } from './contracts';
import { projectEngineTerrain, type V2TerrainLayer } from './terrainProjection';
import { refreshRiverCrossings, refreshNaturalForest, WATER_EDIT_REVISION, samePath, nearestOnPolyline } from './networkEdits';
import { createVectorRiver, rerouteVectorRiver, upsampleDelta } from '../../../rust/bridge/waterNative';
import { addGradient } from '../../../rust/bridge/terrainAdjust';
import { reliefStatistics } from '../../../rust/bridge/terrain';
import { chooseSiteRust } from '../../../rust/bridge/siteNative';
import { Rng } from '../gen/core/rng';
import { sizeForPop } from '../gen/options';
import { loopbackServer } from './platform';
import { reapplyManualEdits } from './riverManualEdits';

export function riverReachAnchors(world: World, index: number): Vec2[] {
  const river = world.terrain.rivers[index];
  const water = (world.terrain as V2TerrainLayer).v2NativeTerrain?.water;
  if (!water?.editSource || !river?.reachCells || river.reachCells.length < 2 || !water.rivers?.rivers.some(line => line.reachCells?.length === river.reachCells!.length && line.reachCells.every((cell, i) => cell === river.reachCells![i]))) return [];
  if (water.editSource.creations?.some(c => c.sourceCell === river.reachCells![0])) return [];
  const { n, width } = water.hydro;
  return river.reachCells.map(cell => ({ x: (((cell % n) + 0.5) * width) / n, y: ((Math.floor(cell / n) + 0.5) * width) / n }));
}

export function savedRiverWaypoints(world: World, index: number, reach: number): Vec2[] {
  const cells = world.terrain.rivers[index]?.reachCells;
  const source = (world.terrain as V2TerrainLayer).v2NativeTerrain?.water?.editSource;
  const saved = cells && source?.edits.find(e => e.reachIndex === reach && cells.length === e.reachCells.length && cells.every((cell, i) => cell === e.reachCells[i]));
  return saved ? saved.waypoints.map(p => ({ ...p })) : [];
}

/** Insert a waypoint where it falls along the reach course (fixed anchors `from` and `to` around the ordered waypoints), so
 * a click anywhere keeps the upstream-to-downstream order instead of appending at the mouth end. */
export function insertRiverWaypoint(from: Vec2, to: Vec2, points: readonly Vec2[], p: Vec2): { points: Vec2[]; index: number } {
  const segment = nearestOnPolyline([from, ...points, to], p).segment,
    next = points.map(q => ({ ...q }));
  next.splice(segment, 0, { ...p });
  return { points: next, index: segment };
}

/** Course the native reroute would give a reach with these waypoints, for the editor's preview: the bed is carved along
 * it and the water keeps flowing downhill to the same outlet. Nothing is committed. */
export async function previewRiverReach(world: World, index: number, reachIndex: number, waypoints: Vec2[], settings: V2Settings): Promise<Vec2[]> {
  const before = (world.terrain as V2TerrainLayer).v2NativeTerrain?.water;
  const cells = world.terrain.rivers[index]?.reachCells;
  if (!before?.editSource || !cells || !waypoints.length) return [];
  const water = await rerouteVectorRiver(before, { reachCells: [...cells], reachIndex, waypoints }, riverRuntime(settings));
  const line = water.rivers?.rivers.find(r => r.reachCells?.length === cells.length && r.reachCells.every((c, i) => c === cells[i]));
  const path: Vec2[] = [];
  for (let i = 0; line && i + 1 < line.points.length; i += 2) path.push({ x: line.points[i], y: line.points[i + 1] });
  return path;
}

const riverRuntime = (settings: V2Settings): ExecutionRuntime | undefined => (settings.runtime?.backend === 'native' ? { profile: 'local', server: loopbackServer(settings.runtime.localServer ?? 'http://127.0.0.1:8791') } : undefined);

export async function moveRiverReach(world: World, index: number, reachIndex: number, waypoints: Vec2[], settings: V2Settings): Promise<World> {
  const src = world.terrain as V2TerrainLayer;
  const native = src.v2NativeTerrain;
  const before = native?.water;
  const cells = world.terrain.rivers[index]?.reachCells;
  if (!native || !before?.editSource || !cells || !Number.isInteger(reachIndex) || reachIndex < 0 || reachIndex + 1 >= cells.length || !waypoints.length) throw new Error('Select an editable reach and add a waypoint.');
  const runtime = riverRuntime(settings);
  const water = reapplyManualEdits(await rerouteVectorRiver(before, { reachCells: [...cells], reachIndex, waypoints }, runtime), before);
  if (!water.rivers?.rivers.some(r => r.reachCells?.[0] === cells[0])) throw new Error('This course now drains into a deleted river. Keep the waypoints closer to the current bed.');
  return applyRiverWater(world, settings, water, runtime);
}

/** Compute a candidate world for the editor's guarded undoable commit. `moved`: the source cell of the created river that takes this source instead. */
export async function createRiverCourse(world: World, intent: RiverCreation, settings: V2Settings, moved?: number): Promise<World> {
  const before = (world.terrain as V2TerrainLayer).v2NativeTerrain?.water;
  if (!before?.editSource) throw new Error('This map has no editable river source.');
  const runtime = riverRuntime(settings);
  // Manual deletions and drawn channels are replayed over the native result, so earlier edits survive.
  const water = reapplyManualEdits(await createVectorRiver(before, intent, runtime, moved), before);
  if (!water.rivers?.rivers.some(r => r.reachCells?.[0] === intent.sourceCell)) throw new Error('This source drains into a deleted river. Choose a source that reaches existing water.');
  return applyRiverWater(world, settings, water, runtime, moved === undefined ? undefined : { from: moved, to: intent.sourceCell });
}

async function applyRiverWater(world: World, settings: V2Settings, water: VectorWater, runtime?: ExecutionRuntime, source?: { from: number; to: number }): Promise<World> {
  const src = world.terrain as V2TerrainLayer;
  const native = src.v2NativeTerrain!;
  const before = native.water!;
  water = reapplyManualEdits(water, before);
  const { n, width } = before.hydro;
  if (water.hydro.n !== n || water.hydro.width !== width || water.hydro.height.length !== n * n) throw new Error('Edited river returned a different terrain extent.');
  const delta = water.hydro.height.map((v, i) => v - before.hydro.height[i]);
  const scales = new Map<number, Float32Array>([[n, delta]]);
  for (const size of [native.resolution, native.field?.n, native.physical?.n]) {
    if (size && !scales.has(size)) scales.set(size, await upsampleDelta(delta, n, size, runtime));
  }
  function shifted(values: Float32Array, size: number): Float32Array {
    const change = scales.get(size)!;
    return values.map((v, i) => v + change[i]);
  }
  const data = {
    ...native,
    water,
    hydrology: undefined,
    waterSurface: undefined,
    height: shifted(native.height, native.resolution),
    normalX: native.normalX.slice(),
    normalY: native.normalY.slice(),
    normalZ: native.normalZ.slice(),
    field: native.field && { ...native.field, data: shifted(native.field.data, native.field.n) },
    physical: native.physical && { ...native.physical, height: shifted(native.physical.height, native.physical.n) },
  };
  addGradient(data, scales.get(native.resolution)!);
  data.globalMinHeight = data.minHeight;
  data.globalMaxHeight = data.maxHeight;
  data.relief = reliefStatistics(data);
  const terrain = projectEngineTerrain(data);
  terrain.v2ModificationBase = src.v2ModificationBase;
  terrain.v2NaturalForest = src.v2NaturalForest;
  terrain.v2ForestField = src.v2ForestField;
  terrain.v2EngineStats = src.v2EngineStats;
  let next = refreshRiverCrossings(world, terrain);
  const main = world.settlements?.[0];
  if (world.site) {
    const options = main ? { ...world.options, ...settings.local[main.key], center: main.center, population: main.population, culture: main.culture, size: sizeForPop(main.population), siteType: main.archetype } : { ...world.options, center: world.site.center };
    const site = await chooseSiteRust(terrain, options, world.mapSize, new Rng('magna-urbis:' + world.seed), runtime, !world.site.fields?.riverMask?.length);
    next.site = { ...site, center: world.site.center, archetype: world.site.archetype, reserveRadius: world.site.reserveRadius };
  }
  if (next.names) {
    const courses = new Map<string, (typeof terrain.rivers)[number]>();
    for (const river of terrain.rivers) if (river.reachCells) courses.set(river.reachCells.join(','), river);
    next.names = {
      ...next.names,
      entries: next.names.entries.map(entry => {
        if (entry.kind !== 'river' || !entry.path) return entry;
        const old = world.terrain.rivers.find(r => samePath(r.path, entry.path!) || (r.id !== undefined && entry.id === 'river:' + r.id));
        const moved = old?.reachCells && (source && old.reachCells[0] === source.from ? terrain.rivers.find(river => river.reachCells?.[0] === source.to) : courses.get(old.reachCells.join(',')));
        if (!moved) return entry;
        return { ...entry, path: moved.path, anchor: moved.path[Math.floor(moved.path.length / 2)] };
      }),
    };
  }
  next.stats = { ...next.stats, [WATER_EDIT_REVISION]: Number(world.stats[WATER_EDIT_REVISION] ?? 0) + 1 };
  return refreshNaturalForest(next, settings);
}
