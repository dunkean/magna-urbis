/**
 * Render scene: the retained products of a World exposed by reference (no copies), with explicit capabilities and
 * stable revisions. Memoized per World; call it when the appearance or the world changes, not per frame.
 */
import type { World, Settlement, NamesLayer, LandUseLayer } from '../gen/types';
import type { TerrainData } from '../../../rust/bridge/terrain';
import type { Decor } from '../ui/decor';
import type { RenderCapabilities } from '../render/appearanceRecipe';
import { terrainFromDecor } from '../render/decorTerrainTransfer';
import type { V2Settings } from './contracts';
import type { RustTownSnapshot } from './rustUrban';
import { nativeCityRecords, nativeCitiesOf, nativeTerrainOf, terrainWaterRevision, worldCapabilities } from './nativeProducts';
import { productOwner, productRevision } from '../render/displayProduct';
import { retainedDecorOf } from './decorTerrain';
import { v2WorldDecor } from './worldDecor';

export interface SceneRevisions {
  readonly terrain: number;
  readonly hydrology: number;
  readonly roads: number;
  readonly landuse: number;
  readonly settlements: number;
  readonly names: number;
  /** One revision per native city, by settlement key. */
  readonly cities: Readonly<Record<string, number>>;
}
export interface RenderScene {
  readonly world: World;
  /** The engine's own terrain when retained, else derived from the decor (memoized). */
  readonly terrain: TerrainData;
  /** Only the retained engine terrain; undefined when the world has none (never approximated). */
  readonly nativeTerrain: TerrainData | undefined;
  /** Native snapshots that have a plan to draw. */
  readonly cities: readonly RustTownSnapshot[];
  /** Every snapshot by settlement key (also those without a layout yet). */
  readonly cityByKey: Readonly<Record<string, RustTownSnapshot>>;
  readonly roads: World['roads'];
  readonly landuse: LandUseLayer | undefined;
  readonly settlements: readonly Settlement[] | undefined;
  readonly names: NamesLayer | undefined;
  readonly capabilities: Readonly<RenderCapabilities>;
  readonly revisions: SceneRevisions;
  /** Engine-specific data stays reachable here. */
  readonly extensions: Readonly<{ debug: World['debug'] }>;
}
interface Entry {
  scene: RenderScene;
  settings?: V2Settings;
}
const scenes = new WeakMap<World, Entry>();
// Local edits keep the decor. Keep its display terrain too, so the compositor can retain the baked ground.
const decorTerrains = new WeakMap<Decor, TerrainData>();
const projectedTerrains = new WeakMap<World['terrain'], { key: string; data: TerrainData }>();
const EMPTY: Readonly<Record<string, RustTownSnapshot>> = Object.freeze({});
const climateKey = (settings: V2Settings, extent: number): string =>
  JSON.stringify([extent, settings.options.biome, settings.appearance?.biome, settings.terrain?.climate, settings.terrain?.climateValues, settings.terrain?.motifSize, settings.terrain?.refine, settings.terrain?.relief]);

export function renderScene(world: World, settings?: V2Settings): RenderScene {
  let entry = scenes.get(world);
  if (entry) {
    if (settings) entry.settings = settings;
    return entry.scene;
  }
  const records = nativeCityRecords(world) ?? EMPTY,
    cities = nativeCitiesOf(world),
    native = nativeTerrainOf(world),
    decor = native || !world.terrain ? undefined : retainedDecorOf(world.terrain);
  const self: Entry = { scene: undefined as unknown as RenderScene, settings };
  const cityRevisions: Record<string, number> = {};
  for (const [key, city] of Object.entries(records)) cityRevisions[key] = productRevision(city);
  const scene: RenderScene = {
    world,
    nativeTerrain: native,
    cities,
    cityByKey: records,
    roads: world.roads,
    landuse: world.landuse,
    settlements: world.settlements,
    names: world.names,
    get terrain(): TerrainData {
      if (native) return native;
      if (decor) {
        let terrain = decorTerrains.get(decor);
        if (!terrain) {
          terrain = terrainFromDecor(decor);
          decorTerrains.set(decor, terrain);
        }
        return terrain;
      }
      const current = self.settings;
      if (!current) throw new Error('A scene without native terrain needs the V2 settings.');
      const owner = productOwner(world.terrain),
        key = climateKey(current, world.mapSize);
      let held = projectedTerrains.get(owner);
      if (held?.key !== key) {
        held = { key, data: terrainFromDecor(v2WorldDecor(world, current)) };
        projectedTerrains.set(owner, held);
      }
      return held.data;
    },
    capabilities: Object.freeze(worldCapabilities(world)),
    revisions: Object.freeze({
      terrain: productRevision(native ?? decor ?? world.terrain?.height),
      hydrology: terrainWaterRevision(native, world.terrain),
      roads: productRevision(world.roads),
      landuse: productRevision(world.landuse),
      settlements: productRevision(world.settlements),
      names: productRevision(world.names),
      cities: Object.freeze(cityRevisions),
    }),
    extensions: Object.freeze({ debug: world.debug }),
  };
  self.scene = scene;
  scenes.set(world, self);
  return scene;
}
