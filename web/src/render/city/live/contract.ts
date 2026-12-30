/**
 * The live town layer: public types of render/city/live — what the owner of the towns (v2/nativeCityMap.ts) gives the
 * layer, and which appearances the layer covers.
 */
import type { ResolvedAppearance } from '../../appearanceRecipe';
import type { ExportLayers } from '../../exportLayers';
import type { Box, CityBuildings, CityLayers, CityScene } from '../model/contract';
import type { YardBoundary } from '../../cityLotEnclosures';
import type { CityCanopy } from '../../cityGrove';
import type { BuildingSet } from '../gl/buildingSet';
import type { LiveLayer } from '../../live/contract';

/** What the owner of the towns (v2/nativeCityMap.ts) gives the layer. */
export interface LiveCityTowns {
  /** Local snapshot transition; the renderer checks it against the currently uploaded content. */
  uploadOptions?: import('../gl/contract').CityGlSetOptions;
  /** Every town's plan and buildings merged as one GL scene (the GL path's plan; buildings of every town, those of the
   * native house renderer as their city volumes), in resumable steps. Run at rest, once per town content. */
  sceneSteps(planOnly?: boolean, view?: { viewport: Box; metresPerPixel: number }, includeLots?: boolean): Generator<void, { plan: CityScene; buildings?: BuildingSet }>;
  /** Merged buildings for a view when a town is prepared in tiers (more than LARGE_TOWN_BUILDINGS): the same object
   * while the tiers of that view do not change. Undefined: no tiered town. */
  buildingsFor?(viewport: Box, mpp: number): BuildingSet | undefined;
  /** Layers selected by this appearance and visibility. */
  layers(appearance: ResolvedAppearance, visibility: Partial<ExportLayers>): CityLayers;
  /** Towns drawn as a far raster on satellite grounds, with the whole town's buildings (drawFarTown's key). */
  farTowns(): readonly { plan: CityScene; buildings: CityBuildings }[];
  /** Each town's whole buildings (a tiered town's base), in entry order, for their night lights in the drape (also when
   * the buildings stand as volumes): the same array while the towns do not change. */
  houses(): readonly CityBuildings[];
  /** Every town's defensive walls: they cast the sun's shadow with the houses. */
  walls?(): readonly import('../../../../../rust/bridge/urban').Enclosure[];
  /** Buildings at isolated sites can lie outside both the town plan and the site's painted ground. */
  isolatedBounds?(): readonly Box[];
  /** Each town's retained lot enclosures, in entry order. */
  enclosures(): readonly (readonly YardBoundary[] | undefined)[];
  /** Each town's trees, dwellings and walkways, in entry order. */
  canopies(): readonly CityCanopy[];
  /** Each town's yard, park and square trees (cityGrove.ts yardCanopySteps), crowns `yardScale` times larger, one
   * canopy per town with its altitude, in resumable steps: the same array for a scale while the towns do not change. */
  yardTreeSteps(yardScale: number): Generator<void, readonly CityCanopy[]>;
  /** The map's biome (gen/biomes.ts), where the painted tree families grow. */
  biome(): string | undefined;
  /** Refused parcels of every town (access diagnostic). */
  refused(): ReadonlySet<string>;
}

/** The live town layer. `retarget` hands it the towns of the next map of the same world (a local edit): it keeps its
 * programs, its GPU data and the far rasters of the unchanged towns, draws the previous towns until the new scene is
 * uploaded, and triangulates only the polygons the edit changed. Without towns it is parked: it keeps drawing what it
 * holds and prepares nothing new (its map was disposed before the next one adopted it). */
export interface LiveCityLayer extends LiveLayer {
  readonly disposed: boolean;
  presented(tilted: boolean): boolean;
  retarget(towns: LiveCityTowns | undefined): void;
}
