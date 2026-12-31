import type { Options, World } from '../gen/types';
import type { LayoutConfig, ParcelConfig } from '../../../rust/bridge/urbanConfig';
import type { PlacementBatchSettings } from '../../../rust/bridge/urbanArchitecture';
import type { WasmThreadsInfo } from '../../../rust/bridge/wasmThreads';
import type { MapStyle } from '../render/styles';
import type { TerrainStyle } from '../render/terrainStyle';
import type { TerrainLayers } from '../render/terrainLighting';
import type { FantasyOptions } from '../../../rust/bridge/fantasyPainting';
import type { CityView, CityPalette, CityLayers } from '../render/city/model/contract';
import type { UrbanBuildingStyle, UrbanBuildingDiagnostic } from '../render/urbanBuildingStyle';
import type { DiagnosticId } from '../render/displayDiagnostics';
import type { V2TerrainSettings } from './terrainSettings';
import type { V2RegionSettings } from './regionSettings';
import type { RenderColors } from '../render/customColors';
import type { ForestSettings } from '../../../rust/bridge/terrainForest';
import type { LabelTypography } from '../render/labelStyles';
export type { V2TerrainSettings } from './terrainSettings';

export type V2TownStage = 'layout' | 'parcels' | 'programme' | 'buildings';
export interface MapPin {
  x: number;
  y: number;
  text?: string;
  showText?: boolean;
  typography?: LabelTypography;
  note?: string;
  /** For the author alone, until the seal is broken (gameNotes.ts). */
  secret?: string;
  unsealed?: boolean;
  /** The whole note is kept out of what is shared. */
  hidden?: boolean;
}
export type UrbanSeedStage = 'composition' | 'streets' | 'parcels' | 'programme' | 'buildings' | 'houses';
export type TownEvent = { leg: number; population: number } & (
  { kind: 'weather'; exposure: number } | { kind: 'culture'; culture: string } | { kind: 'wall'; remove?: string; path?: { x: number; y: number }[] } | { kind: 'use'; parcelId: string; x: number; y: number; role: string }
);
export interface TownGrowth {
  from: number;
  target: number;
  /** Active project population while the two history endpoints remain unchanged. */
  at?: number;
  /** Endpoints after the first journey. The same population can recur. */
  legs?: number[];
  leg?: number;
  events?: TownEvent[];
  /** Computed from project mods for the worker request only. */
  protectedBuildings?: string[];
}
export interface V2UrbanControls {
  /** Legacy imports only. New variation choices are encoded in options.seed. */
  seed?: string;
  seeds?: Partial<Record<UrbanSeedStage, string>>;
  through?: V2TownStage;
  layout?: Partial<LayoutConfig>;
  parcels?: Partial<ParcelConfig>;
  houses?: PlacementBatchSettings;
}
export interface V2UrbanSettings extends V2UrbanControls {
  /** Absent = follows the terrain engine (`runtime.backend`). */
  backend?: 'typescript' | 'rust' | 'native';
  local?: Record<string, V2UrbanControls & { growth?: TownGrowth; streetSurface?: 'earth' | 'asphalt'; pavilion?: import('./culturePavilion').CulturePavilion }>;
  /** `${settlementKey}/${nativeRequestId}` (shown by the inspector); bare request ids are a global fallback. */
  buildings?: Record<string, import('../../../rust/bridge/urbanHouseEdits').HouseEditConfig>;
}

/** Rendering preferences never change the retained terrain or settlement generation recipe. */
interface V2CityAppearance {
  view?: CityView;
  palette?: CityPalette;
  buildingStyle?: UrbanBuildingStyle;
  diagnostic?: UrbanBuildingDiagnostic;
  layers?: Partial<CityLayers>;
  groundBlend?: 'classic' | 'blended';
  painted?: boolean;
  opacity?: number;
  width?: number;
  ground?: import('../render/cityGroundModes').CityGround;
  plan?: boolean;
  colors?: 'materials' | 'uses';
  exaggeration?: number;
  refinement?: 'source' | 'noise';
  /** Modelled near trees and their display distance, saved independently of machine defaults. */
  trees3d?: boolean;
  treeDistance?: number;
  /** "Always 3D trees": they stand at every zoom of the tilted view. */
  treesLock?: boolean;
  /** Hillside lots levelled into the 3D ground and built terraces under hillside houses (appearanceRecipe.ts CityInput). */
  groundShaping?: boolean;
  terraces?: boolean;
  /** Kitchen gardens drawn with their beds at close zooms (appearanceRecipe.ts CityInput). */
  readableGardens?: boolean;
}
export interface V2Appearance {
  /** Pass-by-pass recipe (render/composition.ts): the source of truth of every field it covers. */
  composition?: import('../render/composition').CompositionRecipe;
  colors?: RenderColors;
  roads?: boolean;
  buildings?: boolean;
  forest?: Partial<ForestSettings>;
  /** Display biome (a surface climate zone, displayBiome.ts): repaints the kept relief without regenerating it. */
  biome?: import('../../../rust/bridge/terrainClimate').ClimateZone;
  /** The original cartographic palette remains valid for all historical V2 projects. */
  style: MapStyle;
  terrainStyle?: TerrainStyle;
  contours?: boolean;
  landuse?: boolean;
  labels?: boolean;
  legend?: boolean;
  cartouche?: boolean;
  textured?: boolean;
  painted?: boolean;
  vegetation?: 'classic' | 'canopy';
  terrainLayers?: TerrainLayers;
  diagnostic?: DiagnosticId;
  /** Resource shown by the `res-potential` diagnostic (rust/bridge/resources.ts POTENTIAL_IDS). */
  resourcePotential?: string;
  lakes?: boolean;
  oxbows?: boolean;
  /** Paddocks, livestock and byres of the farms; materialised field boundaries (render/ruralDetails.ts). Absent = off. */
  rural?: import('../render/ruralDetails').RuralRenderOptions;
  fantasy?: FantasyOptions;
  city?: V2CityAppearance;
  /** Use the shared city and vegetation defaults for every render target. */
  unifiedDefaults?: boolean;
  /** The user's saved style this look was applied from, as published (v2/page/savedStyles.ts): the menu names it and
   * the star and Reset compare with it, whatever this browser's library holds. Absent: the composition's preset. */
  base?: { name: string; appearance: Omit<V2Appearance, 'base'>; versions?: StyleVersion[]; version?: string };
}
/** The look a saved style takes by itself for one circumstance (`season:winter`, `relief:mountains`, `biome:desert`:
 * v2/page/styleVersions.ts). In `V2Appearance.base`, `version` names the one in use; absent, its main look. */
export interface StyleVersion {
  when: string;
  appearance: Omit<V2Appearance, 'base'>;
}

/** V2 owns orchestration, while geometry is still produced by the existing engines. */
export interface V2Settings {
  /** Display-only calendar and apparent solar time; absent preserves historical manual lighting. */
  scene?: import('./sceneClock').SceneClock;
  /** The picture laid on the map to draw over (beta/tracing). Its picture itself is only in a project file. */
  tracing?: import('./beta/tracing/model').TracingSheet;
  /** The floor plan chosen for a building, when it is not its first one: how many times another was asked (interiors/). */
  interiors?: Record<string, number>;
  /** Authored buildings keyed by town and native building, independent of automatic rolls. */
  workshopBuildings?: Record<string, { source: string; center: { x: number; y: number }; angle: number; parcel: string }>;
  /** The user's roof and wall palettes and where they are applied (buildingPalettes.ts). Display only: kept out of `urban`, whose changes mean a town to build again. */
  palettes?: import('./buildingPalettes').PaletteSettings;
  options: Options;
  extent: 'auto' | number;
  /** Legacy recipe field. Regional demography now owns population and settlement counts. */
  settlementCount: number;
  /** A stable settlement key, not its display name or array position. */
  local: Record<string, Partial<Options>>;
  generation: 'procedural' | 'neural';
  /** Terrain recipe. Options supply settlement and biome defaults. */
  terrain?: V2TerrainSettings;
  region?: V2RegionSettings;
  roadOverrides?: import('./roadOverrides').RoadOverrides;
  /** Fields, woods, marshes… changed by hand, applied over the generated land use (landEdits.ts). */
  landEdits?: import('./landEdits').LandEdit[];
  /** A saved decor opened as the whole world (relief, sea, lakes, rivers): `bytes` = the gzip file web/decors/<id>.decor. */
  decor?: { id: string; bytes: Uint8Array };
  urban?: V2UrbanSettings;
  appearance?: V2Appearance;
  /** Cartographic names can be edited without regenerating terrain or buildings. */
  naming?: import('../gen/names/types').NamingSettings;
  /** Map pins in integer world metres. The place, text and display preferences of the open ones also travel in the share code. */
  pins?: MapPin[];
  runtime?: {
    compute: 'auto' | 'cpu' | 'gpu';
    backend: 'typescript' | 'rust' | 'native';
    /** Automatic engine (default): `backend` is re-resolved for the page origin (native on loopback/desktop, else browser Rust). */
    autoBackend?: boolean;
    source: 'procedural' | 'procedural-phasor' | 'neural-wasm' | 'neural-python' | 'neural';
    localServer?: string;
    pythonServer?: string;
    neuralServer?: string;
    neuralAssets?: string;
    resolution?: number;
    erosion?: number;
    /** Run-only stamp (never saved in a recipe): the engine builds the page resolved for this run, so the
     * worker records its results under the identities the page compares (`engineIdentity.ts`). */
    engineBuilds?: import('../../../rust/bridge/engineIdentity').EngineBuilds;
  };
}

export interface V2Progress {
  stage: string;
  label: string;
  completed: number;
  total: number;
  /** Actual backend/work context. Omit totals for work that has no measurable completion fraction. */
  detail?: string;
  cache?: 'memory' | 'disk' | 'miss';
  /** Town run: the settlement this event belongs to (1-based). The counters above restart with each settlement. */
  settlement?: { index: number; total: number; name: string };
}
export type ProgressCallback = (progress: V2Progress) => void;
export type V2Action = 'terrain' | 'region' | 'roads' | 'towns' | 'town' | 'settlements' | 'all';
export interface V2WorkerRequest {
  id: number;
  action: V2Action;
  settings: V2Settings;
  world?: World;
  retainedWorldId?: number;
  key?: string;
  keys?: string[];
  townStage?: V2TownStage;
  terrainStage?: string;
  cityOutput?: string;
  /** Culture of each place on the page: a choice made since the map was sent reaches the towns built next. */
  cultures?: Record<string, string>;
  assetBase?: string;
  /** Scheduling only: one background pass reuses its bounded urban sessions across batches. */
  keepUrbanLanes?: boolean;
  /** Direct road edits retain placement and update only the selected built towns. */
  roadEdit?: 'access' | 'rebuild';
  /** An edit inside one built town (outline, quarter, block, parcel, building): that town alone is rebuilt, without
   * its neighbours or the countryside. */
  localEdit?: boolean;
  /** The test hook asks for the worker clock of this local edit. */
  traceLocalEdit?: true;
  /** Test API (`__v2Test.captureRequests`): keep the engine requests of this run and send them back (requestCapture.ts). */
  captureRequests?: boolean;
}
/** Lazy fetch of the resource payload of a world's terrain; never a generation (id shares the client's counter). */
export interface V2ResourceRequest {
  type: 'resources';
  id: number;
  settings: V2Settings;
  world?: World;
  retainedWorldId?: number;
}
export interface V2TownPreviewRequest extends Omit<V2ResourceRequest, 'type'> {
  type: 'town-preview';
  key: string;
}
/** The buildings of one lot as an edit of its town would leave them; the map is not changed. */
export interface V2HousePreviewRequest extends Omit<V2ResourceRequest, 'type'> {
  type: 'house-preview';
  key: string;
  parcel: string;
}
/** A rename on the page: the worker's retained snapshot takes the new names and keeps its geometry addressable. */
export interface V2RetainedNamesRequest {
  type: 'retained-names';
  id: number;
  names: World['names'];
}
/** Before the first run: load what it would wait for (no `id`, never a generation). */
export interface V2PrepareRequest {
  type: 'prepare';
  gpu: boolean;
  /** Address of the neural engine whose saved weights go to the graphics card. */
  neuralAssets?: string;
}
export type V2WorkerResponse =
  /** The neural weights of this identity are verified and loaded. */
  | { id: -1; type: 'prepared'; neural: string }
  | { id: number; type: 'town-preview'; payload: import('./townPreview').TownSketch }
  | { id: number; type: 'house-preview'; payload: import('../../../rust/bridge/urbanArchitecture').PlacementBatch }
  | { id: number; type: 'progress'; progress: V2Progress }
  | { id: number; type: 'resources'; payload?: import('../../../rust/bridge/resources').ResourcePayload }
  /** `heavy`: the town packs moved with the result exceed HEAVY_RESULT_BYTES (urbanPack.ts); the page replaces this worker
   * before unpacking, so the tab's shared JS heap never holds the worker's copy of the town and the page's at once. */
  | { id: number; type: 'result'; world: World; reusedTerrain?: string[]; wasm?: WasmThreadsInfo; heavy?: boolean }
  | { id: number; type: 'town-batch'; batch: import('./worldResult').TownBatch }
  | { id: number; type: 'local-result'; delta: import('./localEditIntern').LocalEditDelta; wasm?: WasmThreadsInfo; heavy?: boolean; trace?: import('./localEditTrace').LocalEditWorkerTrace }
  | { id: number; type: 'error'; error: string; expiredWorldId?: number; wasm?: WasmThreadsInfo; trace?: import('./localEditTrace').LocalEditWorkerTrace }
  /** The engine requests of the run (V2WorkerRequest.captureRequests), sent before its result or error. */
  | { id: number; type: 'capture'; requests: import('./requestCapture').CapturedRequest[] };

export interface V2Project {
  format: 'magna-urbis-v2';
  version: 1;
  engine: string;
  settings: V2Settings;
  world?: World;
  mods: unknown[];
}
