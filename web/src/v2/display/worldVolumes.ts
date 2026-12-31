/**
 * What stands on the terrain of the tilted map, as the page gives it to the volume layers of the compositor
 * (render/world/buildingsLayer.ts, treesLayer.ts): the town in volume and the inputs of the modelled trees.
 *
 * Owned by the composed view (composedView.ts), which makes the two layers with `buildings` and `trees` and calls
 * `refresh` when a tilted view comes to rest. The layers ask too, from the compositor's work slices, which run in the
 * top view as well: the volumes are prepared in the background as soon as a map is shown, so the first tilt finds
 * them. `refresh` never composes: it starts a composition that runs in idle slices of a few milliseconds (a few
 * buildings per step, city3dBuildingsSteps); the layers read what the last finished one left, the same objects while
 * the map does not change.
 *
 * The town uses the resolved 3D appearance and rests on the terrain shaped by its buildings, hillside lots and moats
 * (render/world/groundShape.ts). The display scene (render/city3d/display.ts) includes town and activity buildings,
 * bridges, walls, quays, boardwalks, lot boundaries, groves, Underdark ornaments, farms and stand-in houses.
 * The draped ground supplies the canal water surface.
 *
 * The trees are the near trees of the material looks (worldTreesAvailable), shown when the appearance's `trees3d` is
 * on, at its `treeDistance`: the "3D trees" switch and the distance of the map toolbar while the view is tilted
 * (v2/page/view3d.ts).
 */
import { ambienceLook } from '../../render/style/ambience';
import { cityPaletteLook } from '../../render/style/cityPalette';
import { STYLE_SPECS } from '../../render/style';
import { city3dWorldHeight, SeatedMeshes } from '../../render/city3d/seatedMeshes';
import type { World } from '../../gen/types';
import type { ResolvedAppearance } from '../../render/appearanceRecipe';
import { city3dBuildingsSteps, city3dFarmBuildings, city3dFarmSources, city3dPadSteps, city3dStructures, city3dWithExtras, type City3dReuse } from '../../render/city3d/display';
import type { City3dDisplayScene } from '../../render/city3d/scene';
import type { City3dHeight } from '../../render/city3d/types';
import { city3dLotEnclosureSteps } from '../../render/city3d/yards';
import { city3dStairs, stairColors, STAIR_RISER, STAIR_TREAD } from '../../render/city3dStairs';
import { moatMeshInputs, MOAT_WATER_DEFAULT, MOAT_WATER_MATERIAL, type MoatWaterPaint } from '../../render/city3dMoat';
import { moatWaterColour, type MoatFill } from '../../render/moatModel';
import { mixHex } from '../../render/cartography/geometry';
import { hexToRgb } from '../../render/styles';
import { stairStreetColor, type StairPaintOptions } from '../../render/city/streetLook';
import { roadGroundKey } from '../../render/roadStyle';
import { cityRegionalStreets } from '../../render/cityContract';
import { RIM_DEVICE_MPP, roofFrame, roofPansShown, type VolumeTownLook } from '../../render/city/buildingLook';
import { cityBuildingAppearance, city3dPlanOptions } from '../../render/cityDrawOptions';
import { mapLandSnowKey, roofSeasonKey } from '../../render/seasonPalette';
import { productOwner } from '../../render/displayProduct';
import { YARD_TREE_SCALE } from '../../render/style/defaults';
import { city3dCanopySteps, cityCanopy, paintGroveCrowns, type City3dCanopy, type CityCanopy } from '../../render/cityGrove';
import type { CityPalette } from '../../render/city/model/contract';
import { townTreeBrush, treeSeason } from '../../render/paintedTrees';
import { paintedFarmItems, placeholderPlacedBuildings } from '../../render/farmRoofs';
import { buildingPaints, farmPaints } from '../buildingPalettes';
import { city3dUnderdarkOrnaments, underdarkOrnaments } from '../../render/underdarkOrnaments';
import type { UrbanBuildingAppearance } from '../../render/urbanBuildingStyle';
import type { WorldBuildingsOptions } from '../../render/world/buildingsLayer';
import type { PlacedBuilding } from '../../../../rust/bridge/urbanArchitecture';
import { sameReliefFrame, type TerrainHeights } from '../../render/world/heights';
import { groundShapeRegionSteps, groundShapeSteps, type GroundShape } from '../../render/world/groundShape';
import { Terrain3dCollisions } from '../../render/world/terrain3dCollisions';
import type { WorldTreesOptions } from '../../render/world/treesLayer';
import type { WorldCave } from '../../render/world/cave';
import { UNDERDARK_CAVERN_DEFAULTS, type CavernField } from '../../render/underdarkCavern';
import { paintedTrees, SATELLITE_TREES, type TreePalette } from '../../render/world/treesShader';
import { treeInputsKey } from '../../render/world/treesBlocks';
import { UrbanGroundCuts } from '../../ui/urbanGroundCuts';
import { blockOutlines, groundShapeLots, groundShapeRegions } from '../../ui/urbanGroundShape';
import type { Building3dVisual } from '../../render/urbanBuildingGeometry';
import { clampTreeDistance, TREE_DISTANCE_DEFAULT, type TreeInputs } from '../../render/terrain3dTrees';
import { renderV2ZoneUniform } from '../../../../rust/bridge/terrainRenderV2Zones';
import { activityScene } from '../activitySites';
import { resolveSettingsAppearance } from '../appearance';
import type { V2Settings } from '../contracts';
import { v2BuildingOccupation, v2DisplayForest, v2ForestOccupation, v2VegetationWater } from '../displayForest';
import { rustSettlementRaster, townRoadStreets, type RustTownSnapshot } from '../rustUrban';
import { combineV2NativeScenes, sameV2NativeInputs, v2NativeCities, v2Resolved3d, v2Terrain3dGround, withV2ActivityScene } from '../urban3d';
import type { DisplayParts } from './contract';
import type { MapState } from './mapState';
import { countWork } from '../../render/workCount';
import { sameContent } from '../terrainIntern';
import type { NativeCityMap } from '../nativeCityMap';
import { localEditRegions, localOccupationRegions, localTownRegions, meetsRects, movedGround, type EditRect } from '../localEditRegion';
import { sameBuildingPads } from './localGroundShape';
import { changedRoadBoxes } from '../../render/steepRoads';
import { editedNativeCities } from '../nativeSceneEdits';
import { nativeCityRecords } from '../nativeProducts';
import { buildingOccupationSurfaces } from '../../ui/urbanBuildingProjection';
import { traceStyle } from '../../render/style/trace';
import { PaintedTreePlacement, TreeYards, type PaintedTreePalette } from '../../render/world/paintedTrees3d';
import { paintedTreeLook, treeMaterial, volumeGround, woodsLook } from '../treeLook';
import { townTreeLook } from '../../render/city/townTreeLook';
import { farmTreeIndex } from '../../render/farmTrees';

/** Buildings this far from a local edit are seated again for the lots it shapes (m): a levelled lot is at most
 * GROUND_SHAPE.maxArea (4000 m²), so its buildings stand within this of any of its points. */
const REGION_LOT_REACH = 128;
/** The box of a building's occupation, grown by `pad` metres. */
function buildingBounds(building: Parameters<typeof buildingOccupationSurfaces>[0], pad: number): EditRect {
  const box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  for (const surface of buildingOccupationSurfaces(building))
    for (const shape of surface)
      for (const p of shape.outer) {
        box.x0 = Math.min(box.x0, p.x - pad);
        box.y0 = Math.min(box.y0, p.y - pad);
        box.x1 = Math.max(box.x1, p.x + pad);
        box.y1 = Math.max(box.y1, p.y + pad);
      }
  return box;
}

type TreeSource = Omit<TreeInputs, 'height'>;
/** The section cut of an Underdark map (render/underdarkCavern.ts) and its heights before the cut, in metres. */
export interface CaveSection {
  field: CavernField;
  raw: TerrainHeights;
}
const NO_LAMPS = new Float32Array(0);
/** Radius (m) of the pool of light around an isolated farm of the Underdark. */
const FARM_LIGHT = 55;
/** Composed scenes kept for alternate geometry, such as a tilted view with lot boundaries. */
const LOOK_SCENES = 3;
const moatMaterial: MoatWaterPaint = fill => MOAT_WATER_MATERIAL + fill;
type StructurePaint = NonNullable<ReturnType<NonNullable<WorldBuildingsOptions['structurePaint']>>>;
interface TownGeometry {
  cities: readonly RustTownSnapshot[];
  world: World;
  heights: TerrainHeights;
  city?: NativeCityMap;
  /** The composition read `city`. */
  cityRead?: boolean;
  roads: ReturnType<typeof townRoadStreets>;
  farms?: NonNullable<World['landuse']>['farmsteads'];
  activities: ReturnType<typeof activityScene>;
  placeholders: ReturnType<typeof placeholderPlacedBuildings>;
  key: string;
}
const sameGroundInputs = (a: TownGeometry, b: TownGeometry): boolean => a.heights === b.heights && a.roads === b.roads && a.farms === b.farms && a.activities === b.activities && a.placeholders === b.placeholders;
const sameV2NativeTowns = (a: readonly RustTownSnapshot[], b: readonly RustTownSnapshot[]): boolean => sameV2NativeInputs(a, b, 'scene') && sameV2NativeInputs(a, b, 'layouts') && sameV2NativeInputs(a, b, 'partitions');
const sameGeometry = (a: TownGeometry | undefined, b: TownGeometry): boolean => !!a && sameGroundInputs(a, b) && a.city === b.city && a.key === b.key && sameV2NativeTowns(a.cities, b.cities);
/** Objects visited when the volumes of a new composition are compared with the previous ones (terrainIntern sameContent). */
const VOLUME_COMPARE_BUDGET = 16e6;
/** Water codes of the planning raster (gen/types.ts). */
const WATER_SEA = 1,
  WATER_LAKE = 2;
/** Whether the look of the map has modelled trees: the page offers the "3D trees" switch only then. */
export function worldTreesAvailable(world: World | undefined, settings: V2Settings | undefined): boolean {
  if (!world || !settings) return false;
  const resolved = resolveSettingsAppearance(settings, world, 'view2d');
  return !!treeMaterial(resolved) && !!v2Terrain3dGround(world, settings, volumeGround(resolved));
}
/** Time a composition slice may take (ms), and how long an idle callback may wait before it runs anyway. */
const SLICE_MS = 4,
  VISIBLE_SLICE_MS = 16,
  IDLE_TIMEOUT_MS = 300;

export class WorldVolumes {
  /** What the buildings layer and the trees layer read: the products of the last `refresh`. */
  readonly buildings: WorldBuildingsOptions;
  readonly trees: WorldTreesOptions;
  /** The Underdark of the map on display (render/world/cave.ts), for the ground, the town and the cave layer: the
   * same object while the map, the appearance and the relief do not change; undefined outside the Underdark and on
   * paper looks. */
  readonly cave = (): WorldCave | undefined => {
    this.refresh();
    return this.caveOf;
  };
  private caveOf?: WorldCave;

  private display?: City3dDisplayScene;
  private readonly collisions = new WeakMap<City3dDisplayScene, { terrain: TerrainHeights; index: Terrain3dCollisions }>();
  private appearance: UrbanBuildingAppearance = { style: 'cartographic', diagnostic: 'none' };
  private structurePaint?: StructurePaint;
  private structureLayouts?: RustTownSnapshot['layouts'];
  private grovePalette: CityPalette = 'terrain';
  private treeSource?: TreeSource;
  private pendingVegetation?: { request: number; field: ReturnType<typeof v2DisplayForest>; occupation: ReturnType<ReturnType<typeof v2BuildingOccupation>['read']> };
  private vegetationError?: unknown;
  private paintedTreePalette?: PaintedTreePalette;
  private updateTrees?: () => void;
  private treesDirty = false;
  /** The vector scene whose grass tufts the Parchment's 3D grass stands on (it arrives after the trees' inputs). */
  private tuftScene?: object;
  private distance = TREE_DISTANCE_DEFAULT;
  private treesOn = false;
  private treesLocked = false;
  private night = false;
  private yardMeshes = false;
  /** The towns' yard trees for the tree layer (composeTown). */
  private yardTrees?: TreeYards;
  /** The ground shaped for the town digs its moats (composeTown: a town shown in volume, out of the Underdark, on a relief that is not flattened). */
  private moatCuts = false;
  private readonly yardReuse = new SeatedMeshes();
  private readonly wallReuse = new SeatedMeshes();
  /** Reeds follow the ground wash independently of the physical forest. */
  bankPalette: TreePalette = SATELLITE_TREES;
  /** What the products were made for: the map (`content`: MapState.townContent, bumped by every set()), the relief. */
  private madeFor: { world?: World; content: number; resolved?: ResolvedAppearance; heights?: TerrainHeights; city?: NativeCityMap; tiltRequested?: boolean } = { content: -1 };
  private tilted?: boolean;
  private townOf?: TownGeometry;
  private requestedTown?: TownGeometry;
  /** Layout and source arrays shared by every look of the same town content. */
  private sourceOf?: { cities: readonly RustTownSnapshot[]; activities: ReturnType<typeof activityScene>; layouts: RustTownSnapshot['layouts']; source: ReturnType<typeof combineV2NativeScenes> };
  /** The towns' meshes (city3dBuildingsSteps), which no look changes, and the scenes composed from them per look (a few,
   * most recent last): a switch between looks of the same town publishes the scene it made before, whose blocks the
   * buildings layer keeps. Dropped with the town or the relief. */
  private townMeshes?: {
    inputs: TownGeometry;
    terraces: boolean;
    levelled: boolean;
    city?: NativeCityMap;
    /** The ground shaped for the towns, which their meshes stand on. */
    shape: GroundShape | undefined;
    display: City3dDisplayScene | undefined;
    farms: Building3dVisual[];
    grove?: { canopy: CityCanopy; geometry: City3dCanopy; painted?: { key: string; instances: City3dCanopy['instances'] } };
    scenes: Map<string, { display?: City3dDisplayScene }>;
  };
  /** The meshes made for the buildings on one relief and ground options, kept across compositions: a local edit gives
   * back the objects of the buildings it did not change (localEditIntern.ts), which keep their meshes, and the other
   * volumes can keep their previous objects too. The buildings layer adopts compatible blocks (buildingsCache.ts). */
  /** A private view of the relief that seats the next town while the viewer still draws the published ground: it shares
   * the immutable natural grid and its sampler, with its own shaped ground until the job publishes its scene. */
  private seating?: { source: TerrainHeights; relief: TerrainHeights };
  private meshReuse?: { heights: TerrainHeights; terraces: boolean; levelled: boolean; underdark: boolean; buildings: City3dReuse; farmMeshes: WeakMap<PlacedBuilding, Building3dVisual>; extras: Map<string, Building3dVisual>; farms: Map<string, Building3dVisual> };
  private reuseFor(heights: TerrainHeights, terraces: boolean, levelled: boolean, underdark: boolean, moved?: { from: TerrainHeights; buildings: readonly PlacedBuilding[] }): NonNullable<WorldVolumes['meshReuse']> {
    const held = this.meshReuse;
    // The relief brush moved the ground of these buildings only.
    if (held && moved && held.heights === moved.from && held.heights !== heights) {
      held.heights = heights;
      for (const building of moved.buildings) held.buildings.delete(building);
    }
    if (held && held.heights === heights && held.terraces === terraces && held.levelled === levelled && held.underdark === underdark) return held;
    return (this.meshReuse = { heights, terraces, levelled, underdark, buildings: new WeakMap(), farmMeshes: new WeakMap(), extras: new Map(), farms: new Map() });
  }
  /** Intern the extras against their last composition. The wall and yard producers give their meshes back while the ground
   * tiles they read are the same ones: only those made again are compared. Farms are composed in an earlier slice. */
  private compareVolumes(group: 'extras' | 'farms', reuse = this.meshReuse): (volume: Building3dVisual) => Building3dVisual {
    if (!reuse) return volume => volume;
    const previous = reuse[group],
      next = new Map<string, Building3dVisual>(),
      budget = { left: VOLUME_COMPARE_BUDGET };
    reuse[group] = next;
    return function compareVolume(volume) {
      const old = previous.get(volume.id);
      const kept = old && old !== volume && sameContent(old, volume, budget) ? old : volume;
      next.set(volume.id, kept);
      return kept;
    };
  }
  /** Displayed water cover of the map the trees keep off, one function per world (the trees compare it by identity). */
  /** The top view's town look the volumes take, and what it was made for (the town map, the look on screen, the
   * ground tones and the season its colours read, the roof frame input). */
  private lookOf?: { stamp: string; key: string; city: unknown; paints: unknown; resolved?: ResolvedAppearance; look?: VolumeTownLook };
  /** The composition in progress, and its idle callback. */
  private job?: Generator<void, void>;
  private jobStarted = 0;
  private jobActiveMs = 0;
  private idle?: number;
  private timer?: ReturnType<typeof setTimeout>;
  /** The posted task of a hidden page (schedule), and its port, opened at the first one. */
  private posted = false;
  private channel?: MessageChannel;

  constructor(
    private readonly map: MapState,
    private readonly parts: Pick<DisplayParts, 'town' | 'water' | 'cartography'>,
    private readonly relief: () => TerrainHeights | undefined,
    topView: () => boolean = () => false,
    private readonly section: () => CaveSection | undefined = () => undefined,
    private readonly visibleWork = () => false,
    /** The page is hidden and its preparation may go on (a computer: ComposedView). */
    private readonly backgroundWork = () => false,
  ) {
    this.buildings = {
      scene: () => {
        this.refresh();
        return this.display;
      },
      composing: () => this.pending(),
      appearance: () => this.appearance,
      look: () => this.townLook(),
      structurePaint: () => this.structurePaint,
      terrain: () => this.townOf?.heights ?? relief()?.unscaled ?? relief(),
      displayTerrain: () => this.townTerrain(),
      cave: this.cave,
      topView,
      // The fast looks draw the town as boxes.
      boxed: () => map.resolved?.quality === 'light',
      invalidate: map.compose,
    };
    this.trees = {
      inputs: () => {
        this.refreshTreeSource();
        return this.treeSource;
      },
      terrain: relief,
      terrainSource: () => productOwner(map.world?.terrain),
      // The town's footprints: no modelled tree stands on a building.
      buildings: () => this.display,
      // The looks whose towns show these trees flat (townLayer.ts) stand them.
      yardTrees: () => (map.resolved?.city.view === 'buildings' && cityPaletteLook(this.grovePalette).townTrees ? this.yardTrees : undefined),
      distance: () => this.distance,
      locked: () => this.treesLocked,
      shown: () => {
        this.refreshTreeSource();
        return this.treesOn && !!this.treeSource;
      },
      night: () => this.night,
      palette: () => SATELLITE_TREES,
      paintedPalette: () => this.paintedTreePalette,
      invalidate: map.compose,
    };
  }

  yardsShown(): boolean {
    this.refresh();
    return this.yardMeshes;
  }
  setTilted(tilted: boolean): void {
    this.tilted = tilted;
  }
  /** The relief of the tilted view has the moats dug. */
  moatsDug(): boolean {
    this.refresh();
    return this.moatCuts;
  }

  /** Keep an old town on its old terrain during publication, but follow a
   * change of display scale immediately when it still has the same grid. */
  private townTerrain(): TerrainHeights | undefined {
    const drawn = this.relief(),
      held = this.townOf?.heights;
    return held && held !== (drawn?.unscaled ?? drawn) ? held : drawn;
  }

  /** Walking uses a separate spatial index of the drawn geometry. Build it on the first walk in this scene. */
  walkCollisions(): Terrain3dCollisions | undefined {
    this.refresh();
    const scene = this.display,
      heights = this.townTerrain();
    if (!scene || !heights) return undefined;
    const held = this.collisions.get(scene);
    if (held?.terrain === heights) return held.index;
    const index = new Terrain3dCollisions(scene, heights, heights.exaggeration);
    this.collisions.set(scene, { terrain: heights, index });
    return index;
  }

  /** The town and the trees of the map on display are made again, in the background, when the map, the appearance or
   * the relief changed. Cheap when nothing did: called by the layers in every work slice. */
  refresh(): void {
    const map = this.map,
      world = map.world,
      settings = map.settings,
      resolved = map.resolved,
      drawn = this.relief(),
      heights = drawn?.unscaled ?? drawn,
      city = this.parts.town.city,
      made = this.madeFor,
      sameInputs = world === made.world && map.townContent === made.content && resolved === made.resolved && heights === made.heights && city === made.city,
      sameTerrain = productOwner(world?.terrain) === productOwner(made.world?.terrain),
      tiltRequested = this.tilted !== false || (!!made.tiltRequested && sameTerrain);
    if (sameInputs && tiltRequested === made.tiltRequested) return;
    this.madeFor = { world, content: map.townContent, resolved, heights, city, tiltRequested };
    if (made.content !== map.townContent) this.vegetationError = undefined;
    if (!sameTerrain) this.treeSource = undefined;
    if (!world || !settings || !resolved || !heights) {
      this.job = undefined;
      this.display = this.treeSource = undefined;
      this.updateTrees = undefined;
      this.caveOf = undefined;
      this.townOf = this.requestedTown = undefined;
      this.structurePaint = undefined;
      this.structureLayouts = undefined;
      this.sourceOf = undefined;
      this.townMeshes = undefined;
      this.wallReuse.clear();
      this.yardReuse.clear();
      this.yardMeshes = this.moatCuts = false;
      return;
    }
    // The appearance of the volumes is the 3D resolution of the settings; the ground they stand on is the look on screen.
    const r = v2Resolved3d(settings, world, resolved.houseDetail),
      ground = v2Terrain3dGround(world, settings, volumeGround(resolved)),
      buildingsOnly = !!STYLE_SPECS[r.composition.recipe.ground.look].volumesWithoutPlan,
      shown = r.city.buildingStyle !== 'silhouette' && r.composition.buildings.visible && r.composition.buildings.meshes !== 'none';
    // A view that starts overhead draws fences as plan strokes until its first tilt.
    // Keep seating their meshes through subsequent edits on the same terrain.
    this.yardMeshes = tiltRequested && !!city && shown && !buildingsOnly && r.city.layers.lotEnclosures !== false;
    this.moatCuts = shown && !r.underdark && heights.exaggeration > 0;
    // Light quality draws no modelled trees (resolve.ts LIGHT_DETAIL), whatever the switch says.
    this.treesOn = r.city.trees3d && r.quality !== 'light';
    this.night = ambienceLook(r.composition.ambience).moonlight;
    // Keep the wash off the trees: a paper tree palette also disables billboard and plan projections.
    const washed = ground?.paperMap ? treeMaterial(resolved) : undefined;
    this.bankPalette = washed?.kind === 'physical' && washed.paper ? paintedTrees(hexToRgb(washed.paper.color).map(v => v / 255) as [number, number, number]) : SATELLITE_TREES;
    const section = ground?.underdark && !ground.paperMap ? this.section() : undefined;
    this.caveOf = section && {
      field: section.field,
      settings: ground!.cavern ?? UNDERDARK_CAVERN_DEFAULTS,
      lamps: ground!.townSites ?? ground!.townGlow ?? NO_LAMPS,
      sparks: Float32Array.from((world.landuse?.farmsteads ?? []).flatMap(farm => [farm.pos.x, farm.pos.y, FARM_LIGHT])),
      lightsOn: !!ground!.townGlow,
      craftedBeds: ground!.craftedBeds,
      // Read when a mushroom stream starts, in a tilted view only: the ways and lots no wild mushroom grows on.
      get occupation() {
        return v2ForestOccupation(world);
      },
      seed: ground!.seed >>> 0,
      raw: (x, y) => section.raw.heightAt(x, y),
      water: v2VegetationWater(world, this.parts.water.streetWater),
    };
    this.updateTrees = () => this.refreshTrees(world, r, resolved, ground);
    this.treesDirty = true;

    const plan = city3dPlanOptions(r),
      look = plan.appearance,
      // The scenes show the building edits of the displayed towns (moved, deleted, copied, reinstated houses):
      // a changed edit gives a new scene object, which composes the town again.
      cities = editedNativeCities(world, v2NativeCities(world), nativeCityRecords(world)),
      source = this.townSource(world, cities),
      roads = townRoadStreets(world),
      regional = cityRegionalStreets(r, roads),
      farms = world.landuse?.farmsteads,
      placeholders = placeholderPlacedBuildings(world),
      enclosures = shown && !buildingsOnly ? source.layouts.flatMap(layout => layout.enclosures ?? []) : [];
    this.appearance = {
      ...look,
      edges: resolved.composition.buildings.edges,
      diagnostic: look.diagnostic === 'uses' ? 'none' : look.diagnostic,
      roofSnow: ground?.renderV2 === 1 ? { season: ground.v2Season ?? 0.5, climateZone: ground.climateZone, climate: ground.climate, calendar: ground.v2Calendar } : undefined,
    };
    this.grovePalette = townTreeLook(r).treePalette;
    this.paintGrove();
    this.updateStructurePaint(plan, source.layouts, r.composition.networks.water.look === 'ink');
    const key = JSON.stringify([shown, this.yardMeshes, buildingsOnly, r.underdark, r.city.terraces, r.city.groundShaping, !!regional.length, enclosures.filter(e => e.moat).map(e => moatMeshInputs(e).filter((_, i) => i !== 1))]);
    const next = { cities, world, heights, city, roads, farms, activities: source.activities, placeholders, key };
    if (sameGeometry(this.requestedTown, next)) return;
    // The town's plan arrives after its buildings: the composition under way takes it when it comes to the yards.
    if (this.job && this.requestedTown && !this.requestedTown.cityRead && sameGeometry({ ...this.requestedTown, city }, next)) {
      this.requestedTown.city = city;
      return;
    }
    this.requestedTown = next;
    if (sameGeometry(this.townOf, next)) {
      this.job = undefined;
      heights.shape = shown && this.townMeshes?.inputs.heights === heights ? this.townMeshes.shape : undefined;
      return;
    }
    if (!shown || !(roads.length || farms?.length || placeholders?.length || source.layouts.length || source.source?.buildings.length)) {
      this.job = undefined;
      this.townOf = next;
      this.display = undefined;
      heights.shape = undefined;
      return;
    }
    this.job = this.composeTown(next, r, buildingsOnly, this.yardMeshes, regional);
    this.jobStarted = performance.now();
    this.jobActiveMs = 0;
    if (traceStyle) performance.mark('v2work:volumes-start', { detail: { content: map.townContent, tiltRequested } });
    this.schedule();
  }

  pending(): boolean {
    return !!this.job;
  }

  private townSource(world: World, cities: readonly RustTownSnapshot[]): NonNullable<WorldVolumes['sourceOf']> {
    const activities = activityScene(world),
      held = this.sourceOf;
    if (held && held.activities === activities && sameV2NativeInputs(held.cities, cities, 'scene') && sameV2NativeInputs(held.cities, cities, 'layouts')) return held;
    return (this.sourceOf = { cities, activities, layouts: cities.length === 1 ? cities[0].layouts : cities.flatMap(city => city.layouts), source: withV2ActivityScene(combineV2NativeScenes(cities), activities) });
  }

  /** Steps, flooded moat reaches and yard faces keep the same material slots when their map colours change. */
  private updateStructurePaint(plan: ReturnType<typeof city3dPlanOptions>, layouts: RustTownSnapshot['layouts'], engraved: boolean): void {
    const stairPaint: StairPaintOptions = {
      palette: plan.palette,
      roadLook: plan.roadLook,
      roadEmphasis: plan.roadEmphasis,
      streetPalette: plan.streetPalette,
      colors: plan.colors,
      groundBlend: plan.groundBlend,
      night: plan.night,
      appearance: { colors: plan.appearance.colors, ambience: plan.appearance.ambience },
    };
    const key = JSON.stringify([stairPaint, roadGroundKey(), mapLandSnowKey(), plan.waterColor, engraved]);
    if (this.structurePaint?.key === key && this.structureLayouts === layouts) return;
    this.structureLayouts = layouts;
    const stairs = new Map<string, [string, string] | undefined>();
    this.structurePaint = {
      key,
      color(id, material) {
        if (material.startsWith(MOAT_WATER_MATERIAL)) return moatWaterColour(material.slice(MOAT_WATER_MATERIAL.length) as MoatFill, plan.waterColor ?? MOAT_WATER_DEFAULT, engraved);
        if (material === STAIR_TREAD || material === STAIR_RISER) {
          if (!stairs.has(id)) {
            const [, li, si] = id.split(':'),
              street = layouts[Number(li)]?.streets[Number(si)];
            stairs.set(id, street && stairColors(stairStreetColor(street, stairPaint)));
          }
          return stairs.get(id)?.[material === STAIR_RISER ? 1 : 0];
        }
        if ((plan.palette === 'parchment' || plan.palette === 'ink') && id.startsWith('yard:')) {
          const tint = /@([0-9a-f]{6})$/.exec(material)?.[1];
          if (tint) return mixHex('#' + tint, '#6b5236', 0.2);
        }
        return undefined;
      },
    };
  }

  private paintGrove(): void {
    const meshes = this.townMeshes,
      grove = meshes?.grove;
    if (!grove || !this.display?.grove || !this.townOf || !sameGroundInputs(this.townOf, meshes.inputs)) return;
    const palette = cityPaletteLook(this.grovePalette);
    // The natural look's grove keeps its own crowns, which the top view shows too (canopyDiscs.ts).
    if (!palette.townTrees || palette.naturalMaterials) {
      this.display.grove = grove.geometry.instances;
      return;
    }
    const season = treeSeason(grove.canopy.altitude),
      value = palette.buildingValue ?? 1,
      key = `${season.key}|${value}`;
    if (grove.painted?.key !== key) {
      const biome = meshes.inputs.world.options.biome;
      grove.painted = { key, instances: paintGroveCrowns(grove.canopy, grove.geometry.instances, tree => townTreeBrush(tree, biome, season, value).tint.reduce((rgb, c) => (rgb << 8) | Math.round(c * 255), 0)) };
    }
    this.display.grove = grove.painted.instances;
  }

  /** Runs the composition in slices; a newer one replaces it. The layers are told when it is done. */
  private schedule(): void {
    if (this.idle !== undefined || this.timer !== undefined || this.posted) return;
    const run = (): void => {
      this.idle = this.timer = undefined;
      this.posted = false;
      if (this.map.disposed) {
        this.job = undefined;
        return;
      }
      const job = this.job;
      if (!job) return;
      const started = performance.now(),
        budget = this.visibleWork() || this.backgroundWork() ? VISIBLE_SLICE_MS : SLICE_MS;
      while (performance.now() - started < budget)
        if (job.next().done) {
          if (this.job === job) {
            this.job = undefined;
            performance.measure('v2work:volumes', { start: this.jobStarted, detail: { activeMs: this.jobActiveMs + performance.now() - started } });
          }
          this.map.compose();
          return;
        }
      this.jobActiveMs += performance.now() - started;
      this.schedule();
    };
    // A hidden page has no frame to protect, and its timers and idle periods are held to about one a second: the
    // composition goes on in posted tasks, which are not.
    if (this.backgroundWork() && typeof MessageChannel === 'function') {
      this.channel ??= new MessageChannel();
      this.channel.port1.onmessage = run;
      this.posted = true;
      this.channel.port2.postMessage(0);
    }
    // Visible composition needs a slice even when the GPU and other display
    // jobs keep the browser's idle periods short. Yield between tasks for input
    // and painting, and return to idle scheduling as soon as the view moves.
    else if (this.visibleWork()) this.timer = setTimeout(run, 0);
    else if (typeof requestIdleCallback === 'function') this.idle = requestIdleCallback(run, { timeout: IDLE_TIMEOUT_MS });
    else this.timer = setTimeout(run, 16);
  }

  /** The look of the town as the top view paints it (render/city/buildingLook.ts): its palette, colours and ambience,
   * no rims (the parapets stand in volume); undefined where that view draws no roof pans. Called in every work slice
   * of the buildings layer: the same object while nothing it reads changes. */
  private townLook(): VolumeTownLook | undefined {
    const city = this.parts.town.city,
      world = this.map.world,
      settings = this.map.settings?.palettes,
      paints = world && buildingPaints(world, settings),
      resolved = this.map.resolved,
      stamp = roofSeasonKey(),
      of = this.lookOf;
    if (of && of.city === city && of.paints === paints && of.resolved === resolved && of.stamp === stamp) return of.look;
    let input: Parameters<typeof roofFrame>[0] | undefined;
    if ((city || paints?.size) && resolved) {
      const a = cityBuildingAppearance(resolved),
        view = resolved.city.view;
      // Volumes over a plan of coloured footprints take the plan's role colours.
      if ((a.style !== 'silhouette' || cityPaletteLook(resolved.city.palette).footprints) && roofPansShown({ view, footprint: false, diagnostic: a.diagnostic ?? 'none' }))
        input = {
          palette: resolved.city.palette,
          mpp: 2 * RIM_DEVICE_MPP,
          dpr: 1,
          night: !!resolved.underdark || ambienceLook(resolved.composition.ambience).moonlight,
          cave: !!resolved.underdark,
          diagnostic: a.diagnostic ?? 'none',
          colors: a.colors,
          textured: resolved.city.textured,
          rendered: resolved.composition.networks.roads.look === 'rendered',
        };
    }
    // Another style with the same roof frame keeps the look object: the buildings layer keeps its meshes.
    const key = JSON.stringify(input ?? null);
    const item = (id: string) => {
      if (!id.startsWith('farm:')) return city?.building(id);
      if (!world || !paints?.has(id)) return;
      const farms = farmPaints(world, settings);
      if (!farms) return;
      const buildings = paintedFarmItems(world, farms.paints),
        index = buildings.byId.get(id);
      return index === undefined ? undefined : buildings.items[index];
    };
    const look = of && of.city === city && of.paints === paints && of.stamp === stamp && of.key === key ? of.look : input ? { frame: roofFrame(input), item, paints } : undefined;
    this.lookOf = { stamp, key, city, paints, resolved, look };
    return look;
  }

  private *composeTown(next: TownGeometry, r: ResolvedAppearance, buildingsOnly: boolean, yards: boolean, regional: ReturnType<typeof cityRegionalStreets>): Generator<void, void> {
    const { cities, world, heights, key } = next;
    let meshes = this.townMeshes;
    // The caves keep their own floors.
    const levelled = r.city.groundShaping && !r.underdark,
      steepRoads = next.roads;
    const sameTown = !!meshes && sameGroundInputs(meshes.inputs, next) && meshes.terraces === r.city.terraces && meshes.levelled === levelled && sameV2NativeTowns(meshes.inputs.cities, cities);
    if (sameTown && meshes!.city !== next.city) {
      meshes!.city = next.city;
      meshes!.scenes.clear();
    }
    const kept = sameTown ? meshes!.scenes.get(key) : undefined;
    if (kept) {
      meshes!.scenes.delete(key);
      meshes!.scenes.set(key, kept);
      this.townOf = next;
      heights.shape = meshes!.shape;
      this.display = kept.display;
      this.paintGrove();
      return;
    }
    if (this.seating?.source !== heights) this.seating = { source: heights, relief: Object.create(heights) as TerrainHeights };
    const seating = this.seating.relief;
    seating.shape = sameTown ? meshes!.shape : undefined;
    // The scene holds real heights; the layer seats it on the relief as drawn.
    const unit = heights.exaggeration > 0 ? 1 / heights.exaggeration : 1,
      naturalAt = (x: number, y: number): number => heights.naturalAt(x, y) * unit,
      heightAt = city3dWorldHeight(seating);
    const { layouts, source } = this.townSource(world, cities);
    if (!sameTown) {
      countWork('volumes.compose');
      // The buildings' floors are set on the natural ground, and the ground is shaped to them. The caves keep their own.
      const ground = { at: naturalAt, cut: !r.underdark, blockAt: blockOutlines(layouts) },
        farms = city3dFarmSources(next.farms, next.placeholders, naturalAt, heights);
      yield;
      let shape: GroundShape | undefined;
      // A local edit of the town, the relief or the roads, on the same ground options, shapes the ground again only where it changed.
      const held = meshes && sameReliefFrame(meshes.inputs.heights, heights) && meshes.terraces === r.city.terraces && meshes.levelled === levelled && meshes.inputs.activities === next.activities ? meshes : undefined,
        regionalRoads = steepRoads.filter(road => road.role === 'regional'),
        roadBoxes =
          held && held.inputs.roads !== steepRoads
            ? changedRoadBoxes(
                held.inputs.roads.filter(road => road.role === 'regional'),
                regionalRoads,
              )
            : [],
        // Local scopes already include old and new footprints, including hand edits. Recreated records with
        // unchanged content add no work. Keep the 128 m search margin for candidate seats only.
        local = held && !r.underdark ? (localEditRegions(held.inputs.world, world) ?? (sameV2NativeTowns(held.inputs.cities, cities) ? movedGround : localTownRegions)(held.inputs.world, world)) : undefined,
        keepPads =
          held &&
          local?.length &&
          sameGroundInputs(held.inputs, next) &&
          sameV2NativeInputs(held.inputs.cities, cities, 'layouts') &&
          sameV2NativeInputs(held.inputs.cities, cities, 'partitions') &&
          localOccupationRegions(held.inputs.world, world)?.length === 0 &&
          sameBuildingPads(held.inputs.cities, cities, ground),
        partitions = levelled && !keepPads && !(source && 'projection' in source) ? cities.flatMap(city => city.partitions ?? []) : [],
        lotsChanged = keepPads ? [] : local && held?.shape ? groundShapeRegions(local, partitions) : local,
        region = lotsChanged && [...lotsChanged, ...roadBoxes],
        brushed = held && region && held.inputs.heights !== heights;
      if (held && region && !region.length) {
        countWork('volumes.shapeRetained');
        shape = held.shape;
      } else if (!r.underdark) {
        // Projections of accepted plans keep their recorded heights: nothing is shaped to them.
        const native = source && !('projection' in source) ? source.buildings : undefined,
          // A regional update seats only the buildings near the edit: the lots it shapes again hold no other.
          near = region && held?.shape ? (building: (typeof farms)[number]) => meetsRects(buildingBounds(building, REGION_LOT_REACH), region) : undefined,
          seated = [...(native ?? []), ...farms],
          targets = near ? seated.filter(near) : seated;
        countWork('volumes.shapeSeats', targets.length);
        if (near) countWork('volumes.shapeRegions', region!.length);
        else countWork('volumes.shapeFull');
        const pads = yield* city3dPadSteps(targets, ground),
          lots = groundShapeLots(partitions, pads, levelled),
          // The streets are levelled across their width with the lots.
          streets = levelled && !(source && !native) ? layouts.flatMap(l => l.streets) : [],
          cuts = new UrbanGroundCuts(
            layouts.flatMap(l => l.enclosures ?? []),
            p => naturalAt(p.x, p.y),
          );
        yield;
        // The regional roads keep their width where they cross steep slopes: the terrain draws the map squeezed there.
        shape =
          near && held?.shape
            ? yield* groundShapeRegionSteps(held.shape, region!, heights.width, [{ lots, streets }], cuts, naturalAt, brushed || roadBoxes.length ? regionalRoads : undefined)
            : yield* groundShapeSteps(heights.width, [{ lots, streets }], cuts, naturalAt, regionalRoads);
      }
      // Everything below stands on this ground; the terrain mesh takes it when the scene is published.
      seating.shape = shape;
      const moved = brushed ? { from: held.inputs.heights, buildings: (source && !('projection' in source) ? source.buildings : []).filter(b => meetsRects(buildingBounds(b, REGION_LOT_REACH), region)) } : undefined;
      const reuse = this.reuseFor(heights, r.city.terraces, levelled, !!r.underdark, moved);
      const display = yield* city3dBuildingsSteps(source, { heightAt, ground, terraces: r.city.terraces }, reuse.buildings);
      meshes = { inputs: next, terraces: r.city.terraces, levelled, city: next.city, shape, display, farms: city3dFarmBuildings(farms, { heightAt, ground }, reuse.farmMeshes).map(this.compareVolumes('farms', reuse)), scenes: new Map() };
    }
    const display = meshes!.display;
    yield;
    const structures = buildingsOnly ? undefined : city3dStructures(layouts, regional, { height: heightAt, quayHeight: heightAt, causewayWater: this.stillWater(world, heightAt) }, moatMaterial, false, false, this.wallReuse);
    yield;
    // Stepped streets stand as flights of steps on the relief (city3dStairs.ts).
    const stairs = buildingsOnly ? [] : city3dStairs(layouts, heightAt);
    yield;
    const city = next.city;
    next.cityRead = true;
    if (meshes!.city !== city) {
      meshes!.city = city;
      meshes!.scenes.clear();
    }
    const enclosures = yards && city ? yield* city3dLotEnclosureSteps(yield* city.lotEnclosureSteps(), heightAt, 'terrain', this.yardReuse) : [];
    yield;
    if (!buildingsOnly && !meshes!.grove) {
      const canopy = cityCanopy(layouts, source?.buildings);
      meshes!.grove = { canopy, geometry: yield* city3dCanopySteps(canopy, heightAt) };
    }
    const grove = buildingsOnly ? undefined : meshes!.grove?.geometry;
    // The yard, court, park and square trees, which the tree layer stands in 3D. Made whatever the look: a switch to another
    // look of the same scene composes nothing, and left the trees of a town first shown on Parchment flat for good.
    const groves = city ? yield* city.yardTreeSteps(YARD_TREE_SCALE) : undefined;
    if (groves !== this.yardTrees?.groves) this.yardTrees = groves && new TreeYards(groves, meshes!.inputs.world.options.biome);
    yield;
    const ornaments = buildingsOnly ? [] : city3dUnderdarkOrnaments(underdarkOrnaments(layouts, source?.buildings), heightAt, display?.buildings);
    yield;
    // Published whole, once made: the buildings layer starts its blocks again for a new scene object.
    this.townOf = next;
    this.townMeshes = meshes;
    heights.shape = meshes!.shape;
    const compare = this.compareVolumes('extras');
    const extras = [...(structures?.bridges.map(compare) ?? []), ...(structures?.walls.map(compare) ?? []), ...(structures?.quays.map(compare) ?? []), ...(structures?.boardwalks.map(compare) ?? []), ...stairs.map(compare), ...enclosures.map(compare), ...ornaments.map(compare)];
    this.display = city3dWithExtras(display, [...extras, ...(grove?.buildings ?? []), ...meshes!.farms], grove?.instances);
    this.paintGrove();
    meshes!.scenes.set(key, { display: this.display });
    if (meshes!.scenes.size > LOOK_SCENES) meshes!.scenes.delete(meshes!.scenes.keys().next().value!);
  }

  private refreshTrees(world: World, r: ResolvedAppearance, resolved: ResolvedAppearance, ground: ReturnType<typeof v2Terrain3dGround>): void {
    // Light quality draws no modelled trees (resolve.ts LIGHT_DETAIL), whatever the switch says.
    this.treesOn = r.city.trees3d && r.quality !== 'light';
    this.distance = clampTreeDistance(r.city.treeDistance);
    this.treesLocked = r.city.treesLock;
    const material = treeMaterial(resolved);
    const woodland = ground && !ground.underdark && material;
    const field = woodland ? v2DisplayForest(world, this.map.settings!, woodsLook(resolved)) : undefined;
    const occupation = field ? v2BuildingOccupation(world).read() : undefined;
    if (field instanceof Promise || occupation instanceof Promise) {
      const request = this.map.townContent;
      if (request !== this.pendingVegetation?.request || field !== this.pendingVegetation?.field || occupation !== this.pendingVegetation?.occupation) {
        const pending = (this.pendingVegetation = { request, field, occupation });
        void Promise.all([field, occupation]).then(
          () => {
            if (this.pendingVegetation === pending && this.map.townContent === request) this.forestReady();
          },
          error => {
            if (this.pendingVegetation !== pending || this.map.townContent !== request) return;
            this.pendingVegetation = undefined;
            this.vegetationError = error;
            this.map.compose();
          },
        );
      }
      // The visible trees stay in place until the field and the clearings for the requested view are ready.
      return;
    }
    this.pendingVegetation = undefined;
    if (!ground || !field || !(Number.isInteger(field.n) && field.n > 0 && Number.isFinite(field.width) && field.width > 0 && field.rgba instanceof Uint8Array && field.rgba.length === field.n ** 2 * 4)) {
      this.treeSource = undefined;
      this.paintedTreePalette = undefined;
      return;
    }
    // The billboard trees: the Painted map's woods, or the parchment's wood marks. Their season is the palette's (draw uniforms).
    const scene = (this.tuftScene = this.parts.cartography.renderer?.scene),
      climate = { temperature: ground.climate.temperature, rainfall: ground.climate.precipitation },
      look = paintedTreeLook(world, resolved, ground, scene);
    const next: TreeSource = {
      field,
      occupation,
      seed: ground.seed >>> 0,
      climate: ground.climate,
      // The physical looks share the Satellite tree placement and seasonal shading.
      renderV2: look ? 0 : 1,
      zone: renderV2ZoneUniform(ground.climateZone),
      season: ground.v2Season ?? 0.5,
      crownSnow: ground.v2Calendar?.crownSnow,
      climateZone: ground.climateZone,
      calendar: ground.v2Calendar,
      water: v2VegetationWater(world, this.parts.water.streetWater),
      painted: look && new PaintedTreePlacement({ ...look, seed: ground.seed >>> 0, climate, zone: ground.climateZone }),
      farms: farmTreeIndex(world.landuse?.farmsteads),
    };
    this.paintedTreePalette = next.painted?.palette;
    // Another style with the same trees keeps the inputs object: the trees layer keeps its blocks without checking them.
    const held = this.treeSource;
    if (!held || held.field !== next.field || held.occupation !== next.occupation || held.water !== next.water || treeInputsKey(held) !== treeInputsKey(next)) this.treeSource = next;
    else {
      // The season is no part of the key (it only recolours, treesLayer seasonOf): the held inputs take the new date.
      held.season = next.season;
      held.crownSnow = next.crownSnow;
      held.calendar = next.calendar;
    }
  }
  vegetationPending(): boolean {
    return this.treesOn && this.pendingVegetation?.request === this.map.townContent;
  }
  vegetationFailure(): unknown {
    return this.treesOn && this.madeFor.content === this.map.townContent ? this.vegetationError : undefined;
  }
  private refreshTreeSource(): void {
    this.refresh();
    if (this.parts.cartography.renderer?.scene !== this.tuftScene) this.treesDirty = true;
    if (this.treesDirty) {
      this.treesDirty = false;
      this.updateTrees?.();
    }
  }
  /** The forest field of the look arrived: the trees are made at the next tilted frame at rest. */
  private forestReady = (): void => {
    this.treesDirty = true;
    this.map.compose();
  };
  /** Height of the sea and lakes, the only water a causeway crosses (a river has a bridge); NaN on land. */
  private stillWater(world: World, heightAt: City3dHeight): City3dHeight {
    const raster = rustSettlementRaster(world),
      n = raster.n,
      cells = n / raster.width;
    return (x, y) => {
      const i = Math.max(0, Math.min(n - 1, Math.floor(y * cells))) * n + Math.max(0, Math.min(n - 1, Math.floor(x * cells))),
        code = raster.rock?.[i] ? 0 : raster.water[i];
      return code === WATER_SEA || code === WATER_LAKE ? heightAt(x, y) : NaN;
    };
  }
}
