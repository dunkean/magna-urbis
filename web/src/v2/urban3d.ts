/**
 * What the volumes of the tilted map read (v2/display/worldVolumes.ts): the towns' retained native scenes as one scene,
 * their 3D appearance and the settings of the ground they stand on. No geometry is generated here.
 */
import { underdarkSceneLook } from '../render/underdarkLighting';
import { cityGroundSettings } from '../render/cityEnvironment';
import type { World } from '../gen/types';
import type { PlacementBatch } from '../../../rust/bridge/urbanArchitecture';
import type { CityGround } from '../render/cityGroundModes';
import type { Terrain3dGroundSettings } from '../render/terrain3dGround';
import { renderScene } from './renderScene';
import { nativeCitiesOf } from './nativeProducts';
import { resolveSettingsAppearance } from './appearance';
import { buildingDetailFor, getDisplayQuality } from '../render/displayQuality';
import type { RoofMode } from '../render/roofMode';
import { machineDecision } from './machineTier';
import type { ResolvedAppearance } from '../render/appearanceRecipe';
import { displayTerrainSettings } from './displayBiome';
import type { V2Settings } from './contracts';
import type { RustTownSnapshot } from './rustUrban';

const stageIndex = (stage: RustTownSnapshot['stage']) => ['layout', 'parcels', 'programme', 'buildings'].indexOf(stage);
export function v2NativeCities(world: World | undefined): readonly RustTownSnapshot[] {
  return nativeCitiesOf(world);
}
let resolution: { key: string; resolved: ResolvedAppearance } | undefined;
/** The resolved appearance of the volumes (target 'view3d'). Memoized on the inputs it reads, the browser's Quality,
 * building Detail and machine tier included (the resolver reads them besides the project): callable from draw callbacks. */
export function v2Resolved3d(settings: V2Settings, world?: World, houseDetail?: RoofMode): ResolvedAppearance {
  const o = settings.options,
    cities = world ? renderScene(world, settings).capabilities.nativeCities : false;
  const quality = getDisplayQuality();
  const key = JSON.stringify([settings.appearance, o.style, o.biome, o.contours, o.landuse, o.labels, o.legend, settings.terrain?.forest, cities, quality, buildingDetailFor(quality), machineDecision().tier, houseDetail]);
  if (resolution?.key !== key) resolution = { key, resolved: resolveSettingsAppearance(settings, world, 'view3d', houseDetail && { buildingDetail: houseDetail, fullTownAtLight: true }) };
  return resolution.resolved;
}
/** A union of the same retained native snapshots. Archive identities stay untouched. */
export function combineV2NativeScenes(cities: readonly RustTownSnapshot[]): PlacementBatch | undefined {
  const scenes = cities
    .filter(city => stageIndex(city.stage) >= 3)
    .map(city => city.scene)
    .filter((scene): scene is PlacementBatch => !!scene);
  if (!scenes.length) return undefined;
  if (scenes.length === 1) return scenes[0];
  const materials = new Map(scenes.flatMap(scene => scene.materials ?? []).map(material => [material.id, material]));
  return {
    schema_version: '1',
    generator_version: 'silhouette',
    materials: [...materials.values()],
    buildings: scenes.flatMap(scene => scene.buildings ?? []),
    refusals: scenes.flatMap(scene => scene.refusals ?? []),
    open_spaces: scenes.flatMap(scene => scene.open_spaces ?? []),
  };
}
/** The towns' scene plus the activity sites (farms, mills, chapels…) of the region, drawn from their massing. */
export function withV2ActivityScene(scene: PlacementBatch | undefined, activities: PlacementBatch | undefined): PlacementBatch | undefined {
  if (!activities?.buildings.length) return scene;
  if (!scene) return activities;
  const materials = new Map([...(scene.materials ?? []), ...(activities.materials ?? [])].map(material => [material.id, material]));
  return { ...scene, materials: [...materials.values()], buildings: [...scene.buildings, ...activities.buildings] };
}
/** Display settings for the material ground under the town meshes. */
export function v2Terrain3dGround(world: World, settings: V2Settings, ground: CityGround): Terrain3dGroundSettings | undefined {
  const config = displayTerrainSettings(settings, world.mapSize),
    r = v2Resolved3d(settings, world),
    native = renderScene(world, settings).nativeTerrain;
  return cityGroundSettings(r, ground, {
    seed: world.seed,
    climate: config.climateValues!,
    climateZone: config.climateZone,
    ...underdarkSceneLook(world.options.biome, r.composition.ambience, world.settlements),
    sourceCell: native ? native.width / (native.field?.n ?? native.resolution) : world.terrain.height.cell,
    relief: config.relief,
  });
}
/** Stage metadata can change without changing native geometry. Keep renderer
 * indexes when only progress/warnings/bookkeeping headers have changed. */
export function sameV2NativeInputs(before: readonly RustTownSnapshot[], after: readonly RustTownSnapshot[], part: 'layouts' | 'partitions' | 'scene'): boolean {
  if (before.length !== after.length) return false;
  const minimum = part === 'scene' ? 3 : part === 'partitions' ? 1 : 0;
  return after.every((city, i) => (stageIndex(city.stage) >= minimum ? city[part] : undefined) === (stageIndex(before[i].stage) >= minimum ? before[i][part] : undefined));
}
