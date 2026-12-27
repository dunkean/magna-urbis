/**
 * The parts of a town's display scene in volume: the buildings of the source scene as display meshes, the structures
 * that stand on the terrain (bridges, walls, quays and canals, boardwalks), the farm buildings and stand-in houses,
 * and the scene with those added. No state: each function is one derivation.
 *
 * The V2 volume layers use these products through v2/display/worldVolumes.ts.
 */
import type { Farmstead } from '../../gen/types';
import type { Layout, Street } from '../../../../rust/bridge/urban';
import type { PlacementBatch, PlacedBuilding } from '../../../../rust/bridge/urbanArchitecture';
import type { NativeBuildingProjectionScene } from '../../ui/urbanBuildingProjection';
import { city3dBoardwalks } from '../city3dBoardwalks';
import { city3dQuays, city3dWaterways } from '../city3dQuays';
import { cityBridgeStreets } from '../cityBridges';
import { farmPlacedBuildings } from '../farmRoofs';
import type { Building3dVisual } from '../urbanBuildingGeometry';
import { city3dBridges } from './bridges';
import { groundShapePads, type GroundShapePad } from '../../ui/urbanGroundShape';
import { buildingSeats, city3dProjectionScene, city3dScene, drawnKind, type City3dDisplayScene, type City3dKind, type City3dSceneOptions } from './scene';
import type { SeatGround } from './terrainSeat';
import type { City3dHeight } from './types';
import { moatMeshInputs, type MoatWaterPaint } from '../city3dMoat';
import { SeatedMeshes } from './seatedMeshes';
import { city3dWalls } from './walls';
import type { CityPaletteLook } from '../style/cityPalette';

/** The buildings of a source scene (a placement batch, or a projection of accepted plans) as display meshes, each on
 * the ground under it; `waterAt` lifts stilt houses over the water, `details` are the exact meshes already made. */
export function city3dBuildings(scene: PlacementBatch | NativeBuildingProjectionScene | undefined, options: City3dSceneOptions): City3dDisplayScene | undefined {
  return scene ? ('projection' in scene ? city3dProjectionScene(scene, { details: options.details }) : city3dScene(scene, options)) : undefined;
}

/** The ground the structures stand on and the water they cross or border. `height` is the undug ground: moat water
 * and gate bridges are not dug a second time. */
export interface City3dStructureGround {
  height?: City3dHeight;
  bridgeWater?: City3dHeight;
  /** The water causeways cross, where it is known apart from `bridgeWater`. */
  causewayWater?: City3dHeight;
  quayHeight?: City3dHeight;
  quayWater?: City3dHeight;
}
/** What stands on the terrain of a town besides its buildings: bridges of the town and regional streets, walls of
 * every circuit, quays and canals (`canalSurfaces`: the canals carry their own water surface), boardwalks. */
export function city3dStructures(
  layouts: readonly Layout[],
  regional: readonly Street[],
  ground: City3dStructureGround,
  waterColor: string | MoatWaterPaint | undefined,
  canalSurfaces: boolean,
  /** The town is drawn as a plan in ink: its moat water keeps the plan's wash. */
  engraved = false,
  wallReuse?: SeatedMeshes,
  stoneLook?: CityPaletteLook['stoneWall'],
): { bridges: PlacedBuilding[]; walls: PlacedBuilding[]; quays: PlacedBuilding[]; boardwalks: PlacedBuilding[] } {
  const bridgeStreets = cityBridgeStreets(layouts, regional);
  return {
    bridges: city3dBridges(bridgeStreets, ground.height, ground.bridgeWater, ground.causewayWater),
    walls: SeatedMeshes.compose(wallReuse, batch =>
      layouts.flatMap((layout, li) => {
        const circuits = layout.enclosures;
        if (!circuits?.length) return [];
        const inputs = wallReuse ? [layout.culture, waterColor, engraved, ...(stoneLook ? [stoneLook] : []), ...circuits.flatMap(e => [e, ...moatMeshInputs(e)])] : [];
        return batch(String(li), inputs, ground.height, (at, pieces) => city3dWalls(circuits, at, String(li), layout.culture, waterColor, engraved, stoneLook, pieces));
      }),
    ),
    quays: [...city3dQuays(layouts, ground.quayHeight, ground.quayWater), ...city3dWaterways(layouts, typeof waterColor === 'string' ? waterColor : undefined, canalSurfaces)],
    boardwalks: city3dBoardwalks(bridgeStreets, ground.height, ground.bridgeWater),
  };
}

/** Farm buildings and the stand-in houses of places still waiting for their plan, as placed buildings on the natural ground. */
export const city3dFarmSources = (farmsteads: readonly Farmstead[] | undefined, placeholders: readonly PlacedBuilding[] | undefined, naturalAt: City3dHeight | undefined, ground?: object): PlacedBuilding[] => [
  ...(farmsteads?.length ? farmPlacedBuildings(farmsteads, naturalAt ?? (() => 0), true, ground) : []),
  ...(placeholders ?? []),
];

/** Those buildings as meshes like every other one: the massing-to-mesh code, materials, classes, tint and snow of the
 * towns, each on the terrain under its own footprint. */
export function city3dFarmBuildings(buildings: PlacedBuilding[], options: City3dSceneOptions, reuse?: WeakMap<PlacedBuilding, Building3dVisual>): Building3dVisual[] {
  const fresh = reuse ? buildings.filter(b => !reuse.has(b)) : buildings,
    made = fresh.length ? city3dScene({ schema_version: '1', generator_version: 'silhouette', buildings: fresh, refusals: [], open_spaces: [] }, options).buildings : [];
  if (!reuse) return made;
  fresh.forEach((b, i) => reuse.set(b, made[i]));
  return buildings.map(b => reuse.get(b)!);
}

/** Buildings seated between two steps of city3dPadSteps. */
const SEATS_PER_STEP = 48;
/** What the ground is shaped to under buildings (urbanGroundShape.ts): the seats of each one on the natural ground. */
export function* city3dPadSteps(buildings: readonly PlacedBuilding[], ground: SeatGround, waterAt?: City3dHeight): Generator<void, GroundShapePad[]> {
  const pads: GroundShapePad[] = [];
  for (let i = 0; i < buildings.length; i++) {
    for (const pad of groundShapePads(buildings[i].footprint, buildingSeats(buildings[i], ground, waterAt))) pads.push(pad);
    if (i % SEATS_PER_STEP === SEATS_PER_STEP - 1) yield;
  }
  return pads;
}

/** The display scene with `extra` meshes added to its buildings (and to those that clear the forest); a scene of
 * them alone when there is no display. */
export function city3dWithExtras(display: City3dDisplayScene | undefined, extra: Building3dVisual[], grove?: City3dDisplayScene['grove']): City3dDisplayScene | undefined {
  const instances = grove?.blocks.length ? { grove } : undefined;
  if (!extra.length && !instances) return display;
  return display
    ? { ...display, ...instances, buildings: [...display.buildings, ...extra], ...(display.occupationBuildings ? { occupationBuildings: [...display.occupationBuildings, ...extra] } : {}) }
    : { materials: city3dScene({ schema_version: '1', generator_version: '', buildings: [], refusals: [], open_spaces: [] }).materials, buildings: extra, ...instances, kinds: { silhouette: 0, compact: 0, detailed: 0 } };
}

/** Tree dwellings in a town beyond which city3dScene gives each one its light mesh (scene.ts LIGHT_TREES_FROM). */
const LIGHT_TREES_FROM = 400;
/** Buildings meshed per step of city3dBuildingsSteps. */
const BUILDINGS_PER_STEP = 24;
/** A building whose city massing holds a tree (scene.ts hasTreeDwelling: the rule that counts them). */
const isTreeDwelling = (b: PlacedBuilding): boolean => {
  const massing = (b as PlacedBuilding & { programme?: { massing?: { volumes?: { form?: string }[] }[] } }).programme?.massing;
  return Array.isArray(massing) && massing.some(m => m?.volumes?.some(v => v.form === 'tree'));
};

/** The display mesh a source building was last given, for a caller that composes the same buildings again on the same
 * ground (a local edit keeps the objects of the buildings it did not change, v2/localEditIntern.ts). */
export type City3dReuse = WeakMap<PlacedBuilding, { building: PlacedBuilding; kind: City3dKind; light: boolean }>;

/** city3dBuildings in steps of a few buildings, for a caller that spreads a large town over idle slices: the same
 * buildings, kinds and materials, in the same order. city3dScene decides light tree meshes from the number of tree
 * dwellings it is given; above the threshold the tree dwellings go in steps of more than it, so each step decides as
 * the whole town would. `reuse` (the caller's, valid for one ground and options) gives back the meshes of the source
 * buildings already made, and keeps those made here; light tree dwellings are always made again (their steps count them). */
export function* city3dBuildingsSteps(scene: PlacementBatch | NativeBuildingProjectionScene | undefined, options: City3dSceneOptions, reuse?: City3dReuse): Generator<void, City3dDisplayScene | undefined> {
  if (!scene || 'projection' in scene) return city3dBuildings(scene, options);
  const trees = scene.buildings.filter(isTreeDwelling),
    light = trees.length > LIGHT_TREES_FROM,
    order = new Map(scene.buildings.map((b, i) => [b, i]));
  const chunks: PlacedBuilding[][] = [];
  const made: { source: PlacedBuilding; building: PlacedBuilding }[] = [],
    kinds = { silhouette: 0, compact: 0, detailed: 0 };
  const reused = (b: PlacedBuilding): boolean => {
    const hit = reuse?.get(b);
    if (!hit || hit.light !== light || options.details?.has(b.id)) return false;
    made.push({ source: b, building: hit.building });
    kinds[hit.kind]++;
    return true;
  };
  const rest = (light ? scene.buildings.filter(b => !isTreeDwelling(b)) : scene.buildings).filter(b => !reused(b));
  for (let i = 0; i < rest.length; i += BUILDINGS_PER_STEP) chunks.push(rest.slice(i, i + BUILDINGS_PER_STEP));
  if (light) {
    const size = LIGHT_TREES_FROM + 1,
      steps = Math.floor(trees.length / size);
    for (let k = 0; k < steps; k++) chunks.push(trees.slice(k * size, k === steps - 1 ? trees.length : (k + 1) * size));
  }
  let materials: City3dDisplayScene['materials'];
  for (const chunk of chunks) {
    if (!chunk.length) continue;
    const part = city3dScene({ ...scene, buildings: chunk }, options);
    materials ??= part.materials;
    for (const kind of ['silhouette', 'compact', 'detailed'] as const) kinds[kind] += part.kinds[kind];
    part.buildings.forEach((building, i) => {
      made.push({ source: chunk[i], building });
      if (reuse && !options.details?.has(chunk[i].id)) reuse.set(chunk[i], { building, kind: drawnKind(chunk[i]), light });
    });
    yield;
  }
  made.sort((a, b) => order.get(a.source)! - order.get(b.source)!);
  return { ...scene, materials: materials ?? city3dScene({ ...scene, buildings: [] }).materials, buildings: made.map(m => m.building), kinds };
}
