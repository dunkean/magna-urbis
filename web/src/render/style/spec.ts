import type { SeasonCalendar } from '../../../../rust/bridge/terrainRenderV2Zones';
import type { AppearanceInput, CartographyComponent, CityComponent, GroundComponent, RenderTarget, ResolveFlags, ResolvedAppearance, VegetationComponent } from '../appearanceRecipe';
import type { Ambience, BuildingLook, PresetId, ResolvedComposition, RoadLook, SemanticDepth, SemanticLook, VegetationLook } from '../composition';
import type { ContourDetail } from '../cityContours';
import type { RenderColors } from '../customColors';
import type { ResolvedDisplayQuality } from '../displayQuality';
import type { MapStyle, Palette } from '../styles';
import type { TerrainStyle, TerrainStyleDefinition } from '../terrainStyle';
import type { TextGroup, TextSettings } from '../textLayer';
import type { WaterStyle } from '../waterStyle';

/** Defaults selected by a preset. The recipe can override these choices independently. */
export interface PresetSpec {
  label: readonly [en: string, fr: string];
  flatTown?: true;
  forestWashOnly?: true;
  hideInstallations?: true;
  fixedTownRaster?: true;
  volumesWithoutPlan?: true;
  farTownSilhouette?: true;
  machineFallback?: true;
  embed?: EmbedStyleSpec;
  variants: readonly [TerrainStyle, ...TerrainStyle[]];
  contours?: boolean;
  fixedContours?: boolean;
  sparseContourOpacity?: number;
  relief?: false;
  vegetation?: VegetationLook;
  rural?: SemanticLook;
  urban?: SemanticLook;
  depth?: SemanticDepth;
  fieldsOnly?: true;
  building?: BuildingLook;
  text?: Partial<TextSettings>;
  textGroups?: readonly TextGroup[];
  roads?: RoadLook;
  water?: 'natural';
  town?: 'physical' | 'roads-only';
  blocks?: boolean;
  parcels?: boolean;
  dayOnly?: true;
  hidden?: true;
  lightPreset?: string;
}

export interface LightPresetSpec {
  look: string;
  label: readonly [en: string, fr: string];
  quality: ResolvedDisplayQuality;
  detail: { crowns?: false; groundSymbols?: false; simpleRoads?: true; boxes?: true; flatLanduse?: true };
  embed?: EmbedStyleSpec;
}

/** Choices made by the concrete ground variant, independently of its recipe's base look. */
export interface GroundSpec {
  definition: TerrainStyleDefinition;
  variantLabel?: readonly [en: string, fr: string];
  climateWaterTint?: number;
  groundWoods?: true;
  paperCanopy?: true;
  surveyContours?: true;
  shadedLandBackdrop?: true;
  fieldStrips?: true;
  townMaterial?: TerrainStyle;
  thinnedRiverThreads?: true;
  naturalWaterDetail?: true;
  riverInk?: RiverInkSpec;
  mapDrawing?: MapDrawingSpec;
  buildings2d?: 'flat';
  buildings3d?: 'flat';
  buildingInk?: Pick<RenderColors, 'building' | 'buildingEdge'>;
  vegetation?: 'canopy';
  suppressPhysicalLanduse?: true;
  suppressTownFills?: true;
  suppressLotEnclosures?: true;
  town?: 'roads-only';
  exportFieldOutlines?: true;
  path?: 'minimal';
  /** V2's preset for an older project whose only setting is its map palette. */
  defaultPreset?: 'atlas';
  /** Selecting the night ground sets ambience on this base look. */
  selectAsNight?: 'atlas';
}

export interface MapGroundSpec extends GroundSpec {
  definition: TerrainStyleDefinition & { id: MapStyle };
}

export type GroundChoices = Omit<GroundSpec, 'definition'>;

export interface EmbedStyleSpec {
  button: 'plan' | 'detail' | 'painted';
  progress: string;
  studio?: true;
  sharedTown?: { preset?: 'satellite-2' };
  ground?: TerrainStyle;
  preferCanvas?: true;
}

export interface MapDrawingSpec {
  terrainTint?: 'fixed' | 'twilight';
  plantInk?: 'monochrome' | 'twilight';
  labelInk?: { color: string; halo: string; haloOpacity: number };
  engravedVegetation?: true;
  fixedOverlayRaster?: true;
  cavernRock?: { color: string; minerals: 'blue' | 'none' };
  singleInkFungi?: true;
}

export interface RiverInkSpec {
  intermittent?: string;
  dry: string;
  bed: string;
  bedClimate?: false;
  ice: string;
  iceLine: string;
}

export interface ResolveStyleFlags extends ResolveFlags {
  /** The live machine or URL policy's effective tier. Full-map exports always resolve at full quality. */
  effectiveQuality?: ResolvedDisplayQuality;
}

type ColorRamp = WaterStyle['stops'];
type MaterialWater = Readonly<{ sea: boolean; lakes: boolean; oxbows: boolean; width: 'physical' | 'cartographic' | 'thinned'; waves: boolean; ramp: WaterStyle; river?: string; ink?: RiverInkSpec }>;
type MaterialSeason = Readonly<{ biome?: string; date: number; calendar: Readonly<SeasonCalendar> }>;
type Paper = Readonly<{ color: string; ramp: ColorRamp; shade: number; grain: number; hatch: number }>;

/** Values the source adapter combines with immutable world products and numeric climate. */
export type StyleMaterialRecipe =
  | Readonly<{
      kind: 'physical';
      land: 'zoned' | 'multiscale' | 'neural';
      diagnostic?: 'substrate' | 'moisture' | 'vegetation' | 'snow';
      relief: boolean;
      season: MaterialSeason;
      forest: Readonly<{ floor: boolean; crowns: boolean; brushes: boolean; crownDetail?: ResolvedComposition['vegetation']['crownDetail'] }>;
      paper?: Paper;
      water?: MaterialWater;
      cavern?: string;
    }>
  | Readonly<{ kind: 'paper'; paper: Paper; symbols?: Readonly<{ fill: string; ink: string; season: MaterialSeason }>; cavern?: string }>
  | Readonly<{ kind: 'illustration'; paper: string; wash?: Readonly<{ atlas: 'color' | 'ink'; season: MaterialSeason }> }>
  | Readonly<{ kind: 'elevation'; ramp: ColorRamp }>;

export type MaterialModule = 'relief' | 'hillshade' | 'hypsometry' | 'paper' | 'land' | 'climate' | 'occupation' | 'forest' | 'snow' | 'water' | 'symbols' | 'brushes' | 'cavern';

export const MATERIAL_RECIPE_VERSION = 1;

type Rgb = readonly [number, number, number];
type ClimateRecipe = Readonly<{ temperature: number; rainfall: number; date: number }>;
type WaterRecipe = Readonly<{
  visible: boolean;
  lakes: boolean;
  waves: number;
  coldOffset: number;
  thaw: number;
  seaIce?: number | null;
  lakeDrawdown: number;
  riverMouths: boolean;
  proceduralLakeShore: boolean;
  fresh: readonly [number, number, number, number];
  reach: Rgb;
  bed: Rgb;
}>;

/** Wire recipe accepted by terrain/src/material/recipe.rs. World height encoding is sent separately. */
export type MaterialRecipe = Readonly<{ schemaVersion: typeof MATERIAL_RECIPE_VERSION; kind: 'physical'; seed: number; climate: ClimateRecipe; water: WaterRecipe }> | Readonly<{ schemaVersion: typeof MATERIAL_RECIPE_VERSION; kind: 'flat'; albedo: Rgb; height: number }>;

export type MaterialWorldInputs = Readonly<{ kind: 'physical'; seed: number; climate: Omit<ClimateRecipe, 'date'>; water: Omit<WaterRecipe, 'visible' | 'lakes' | 'waves'> }> | Readonly<{ kind: 'flat'; height: number }>;

const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
const fields = (value: Record<string, unknown>, required: readonly string[], optional: readonly string[] = []): boolean => required.every(key => Object.hasOwn(value, key)) && Object.keys(value).every(key => required.includes(key) || optional.includes(key));
const f32 = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(Math.fround(value));
const unit = (value: unknown): boolean => f32(value) && Math.fround(value) >= 0 && Math.fround(value) <= 1;
const units = (value: unknown, length: number): boolean => Array.isArray(value) && value.length === length && value.every(unit);

/** Decode the configure payload at a JSON boundary. Rust remains the authority for configuration and identity. */
export function decodeMaterialRecipe(json: string): MaterialRecipe {
  const recipe: unknown = JSON.parse(json);
  if (!record(recipe) || recipe.schemaVersion !== MATERIAL_RECIPE_VERSION) throw new Error('Unsupported material recipe schema');
  const { kind, climate, water, seed } = recipe;
  if (kind === 'flat' && fields(recipe, ['schemaVersion', 'kind', 'albedo', 'height']) && units(recipe.albedo, 3) && f32(recipe.height)) return recipe as MaterialRecipe;
  if (
    kind === 'physical' &&
    fields(recipe, ['schemaVersion', 'kind', 'seed', 'climate', 'water']) &&
    typeof seed === 'number' &&
    Number.isInteger(seed) &&
    seed >= 0 &&
    seed <= 0xffffffff &&
    record(climate) &&
    fields(climate, ['temperature', 'rainfall', 'date']) &&
    f32(climate.temperature) &&
    f32(climate.rainfall) &&
    Math.fround(climate.rainfall) >= 0 &&
    unit(climate.date) &&
    record(water) &&
    fields(water, ['visible', 'lakes', 'waves', 'coldOffset', 'thaw', 'lakeDrawdown', 'riverMouths', 'proceduralLakeShore', 'fresh', 'reach', 'bed'], ['seaIce']) &&
    (['visible', 'lakes', 'riverMouths', 'proceduralLakeShore'] as const).every(key => typeof water[key] === 'boolean') &&
    unit(water.waves) &&
    f32(water.coldOffset) &&
    f32(water.thaw) &&
    (water.seaIce == null || unit(water.seaIce)) &&
    unit(water.lakeDrawdown) &&
    units(water.fresh, 4) &&
    units(water.reach, 3) &&
    units(water.bed, 3)
  )
    return recipe as MaterialRecipe;
  throw new Error('Invalid material recipe');
}

type PassInputs = {
  ground: { lighting: GroundComponent['lighting']; moonlight: boolean; tint?: string };
  water: { sea: boolean; freshwater: boolean; lakes: boolean; oxbows: boolean; look: ResolvedComposition['networks']['water']['look']; ramp: WaterStyle; river: string; ink?: RiverInkSpec; climateTint: number; moonlight: boolean };
  landuse: { visible: boolean; semantic: ResolvedComposition['landuse']; forestTone: ResolvedComposition['vegetation']['forestTone']; woods: boolean; forestOnly: boolean; simple: boolean; rural: CartographyComponent['rural'] };
  overlay: { roads: ResolvedComposition['networks']['roads']; simpleRoads: boolean; night: boolean; contours: { visible: boolean; detail: ContourDetail; sparse: boolean; opacity: number }; hideInstallations: boolean };
  stamps: { atlas: 'color' | 'ink'; options: Readonly<Pick<VegetationComponent['fantasy'], 'density' | 'size' | 'spacing' | 'followLanduse' | 'forests' | 'forestsOnly' | 'lod'>>; tint?: string };
  city: { look: Readonly<CityComponent>; night: boolean; urbanLanduse: SemanticLook; townMaterial?: TerrainStyle; farSilhouette: boolean };
  buildings: ResolvedComposition['buildings'] & { style: CityComponent['buildingStyle']; colors?: RenderColors; lighting: GroundComponent['lighting']; season: number; night: boolean; lamps: boolean };
  trees: { enabled: boolean; distance: number; forest: VegetationComponent['forestSettings']; crownDetail: ResolvedComposition['vegetation']['crownDetail'] };
  banks: { enabled: boolean; distance: number };
  cave: { visible: boolean; lamps: boolean; settings: NonNullable<AppearanceInput['composition']>['effects']['underdark'] };
  text: Readonly<TextSettings>;
  furniture: { frame: boolean; legend: boolean; cartouche: boolean };
};

/** Ordered by paint order. The pass ID narrows its inputs. */
export type StylePass = { [Id in keyof PassInputs]: Readonly<{ id: Id; inputs: Readonly<PassInputs[Id]> }> }[keyof PassInputs];

export interface ResolvedStyleStack {
  readonly look: ResolvedComposition['recipe']['ground']['look'];
  readonly preset: PresetId | 'custom';
  readonly requestedVariant: TerrainStyle;
  readonly effectiveVariant: TerrainStyle;
  readonly requestedAmbience: Ambience;
  readonly ambience: Ambience;
  readonly target: RenderTarget;
  readonly quality: Readonly<{ requested: ResolvedDisplayQuality; effective: ResolvedDisplayQuality }>;
  readonly palette: Readonly<Palette>;
  readonly mapDrawing?: Readonly<MapDrawingSpec>;
  readonly material: StyleMaterialRecipe;
  readonly modules: readonly MaterialModule[];
  readonly passes: readonly StylePass[];
}

export interface ResolvedStyle extends ResolvedAppearance {
  readonly stack: ResolvedStyleStack;
}

/** Shared callers can consume a stack through their existing base appearance type. */
export const styleStack = (r?: ResolvedAppearance): ResolvedStyleStack | undefined => (r as ResolvedStyle | undefined)?.stack;
