import { CLIMATE_ZONES, type ClimateZone } from '../../../../rust/bridge/terrainClimate';
import type { SeasonCalendar } from '../../../../rust/bridge/terrainRenderV2Zones';
import type { AppearanceInput, CartographyComponent, CityComponent, GroundComponent, RenderTarget, ResolveFlags, ResolvedAppearance, VegetationComponent } from '../appearanceRecipe';
import type { Ambience, BuildingLook, PresetId, ResolvedComposition, RoadLook, SemanticDepth, SemanticLook, VegetationLook } from '../composition';
import type { ContourDetail } from '../cityContours';
import type { CityPalette } from '../city/model/contract';
import type { RoofMode } from '../roofMode';
import type { RenderColors } from '../customColors';
import type { ResolvedDisplayQuality } from '../displayQuality';
import type { MapStyle, Palette } from '../styles';
import type { TerrainStyle, TerrainStyleDefinition } from '../terrainStyle';
import type { TextGroup, TextSettings } from '../textLayer';
import type { WaterStyle } from '../waterStyle';
import { UNDERDARK_CAVERN_LIMITS, type UnderdarkCavern3d } from '../underdarkCavern';
import { SURFACE_CALENDAR_FIELDS } from './styles/satellite';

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
  roof?: RoofMode;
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
  physical?: Exclude<PhysicalAppearance, { kind: 'paperWash' }> | Readonly<{ kind: 'zoned' | 'paperWash' }>;
  variantLabel?: readonly [en: string, fr: string];
  climateWaterTint?: number;
  groundWoods?: true;
  paperSymbols?: Readonly<{ density: number; fill?: string; ink?: string; drawing?: WoodDrawing }>;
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
  roadInk?: Pick<RenderColors, 'road' | 'roadEdge' | 'track'>;
  cityPalette?: CityPalette;
  paintedMap?: PaintedMapPaint;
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
type PaperCavern = Readonly<{ color: string; minerals: 'natural' | 'blue' | 'none' }>;
type WoodDrawing = 'scalloped';
type PaperSymbols = Readonly<{ fill: string; ink: string; wash: string; washOpacity: number; density: number; seasonal: boolean; season: MaterialSeason; drawing?: WoodDrawing }>;
type PhysicalDiagnostic = 'substrate' | 'moisture' | 'vegetation' | 'snow';

/** Values the source adapter combines with immutable world products and numeric climate. */
export type StyleMaterialRecipe =
  | Readonly<{
      kind: 'physical';
      land: 'zoned' | 'multiscale' | 'neural';
      diagnostic?: PhysicalDiagnostic;
      relief: boolean;
      season: MaterialSeason;
      forest: Readonly<{ floor: boolean; crowns: boolean; brushes: boolean; crownDetail?: ResolvedComposition['vegetation']['crownDetail'] }>;
      paper?: Paper;
      water?: MaterialWater;
      cavern?: string;
    }>
  | Readonly<{ kind: 'paper'; paper: Paper; hatchInk?: string; symbols?: PaperSymbols; cavern?: PaperCavern }>
  | Readonly<{ kind: 'illustration'; paper: string; wash?: Readonly<{ atlas: 'color' | 'ink'; season: MaterialSeason }> }>
  | Readonly<{ kind: 'paintedMap'; paint: PaintedMapPaint; forest: boolean; relief: boolean; season: MaterialSeason; water?: MaterialWater }>
  | Readonly<{ kind: 'elevation'; ramp: ColorRamp }>;

export type MaterialModule = 'relief' | 'hillshade' | 'hypsometry' | 'paper' | 'land' | 'climate' | 'occupation' | 'forest' | 'snow' | 'water' | 'symbols' | 'brushes' | 'cavern' | 'diagnostic' | 'neural' | 'multiscale' | 'painted-map';

export const MATERIAL_RECIPE_VERSION = 1;

type Rgb = readonly [number, number, number];
const paintedMapColors = ['grass', 'moss', 'dryGrass', 'stone', 'town', 'sand', 'seaDeep', 'seaMiddle', 'seaShallow', 'waterLine', 'fieldInk', 'orchard', 'wood', 'crownInk', 'glaze'] as const;
const paintedMapScaleLimits = { beachWidth: [1, 200], shelfWidth: [10, 1000], crownSpacing: [4, 32], rowSpacing: [1, 64] } as const;
type ColorQuartet = readonly [Rgb, Rgb, Rgb, Rgb];
export type PaintedMapPaint = Readonly<Record<(typeof paintedMapColors)[number], Rgb> & Record<keyof typeof paintedMapScaleLimits, number> & { crops: ColorQuartet; crowns: ColorQuartet; grain: number }>;
type PhysicalAppearance = Readonly<{ kind: 'diagnostic'; channel: PhysicalDiagnostic }> | Readonly<{ kind: 'neural' }> | Readonly<{ kind: 'multiscale'; brushes: boolean }> | Readonly<{ kind: 'paperWash'; paper: Rgb; grain: number }>;
type ForestAppearance = Readonly<{ floor: boolean; crowns: boolean }>;
type ClimateRecipe = Readonly<{ temperature: number; rainfall: number; date: number }>;
type SurfaceCalendar = Omit<SeasonCalendar, `seaIce${string}`>;
type PhysicalTerrain = Readonly<{ kind: 'surface'; zone?: ClimateZone | null; calendar?: Readonly<SurfaceCalendar> }> | Readonly<{ kind: 'cavern' } & UnderdarkCavern3d>;
type WaterRampRecipe = Readonly<{ stops: readonly (readonly [number, Rgb])[]; bandFraction: number }>;
type RiverInksRecipe = Readonly<{ dry: Rgb; bed: Rgb; ice: Rgb; iceLine: Rgb }>;
type WaterLookRecipe = Readonly<{ kind: 'multiscale'; ramp: WaterRampRecipe; ink: RiverInksRecipe; lakeIce?: number | null }> | Readonly<{ kind: 'painted'; ramp: WaterRampRecipe; river: Rgb; ink: RiverInksRecipe }> | Readonly<{ kind: 'cave' }>;
export type WaterRecipe = Readonly<{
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
  seaInMaterial?: boolean;
  riverWidth?: MaterialWater['width'];
  look?: WaterLookRecipe | null;
}>;

type PaperPaint = Readonly<{
  seed: number;
  color: Rgb;
  ramp: readonly (readonly [number, Rgb])[];
  shade: number;
  grain: number;
  elevation: boolean;
  heightRange?: readonly [number, number] | null;
  hatch?: Readonly<{ amount: number; ink: Rgb }> | null;
  symbols?: Readonly<{ fill: Rgb; ink: Rgb; wash: Rgb; washOpacity: number; density: number; leaf: number; autumn: number; snow: number; spring: number; conifer: number; palm: number; larch: number; drawing?: WoodDrawing | null }> | null;
  cavern?: Readonly<{ color: Rgb; minerals: PaperCavern['minerals'] }> | null;
}>;

/** Wire recipe accepted by terrain/src/material/recipe.rs. World height encoding is sent separately. */
export type MaterialRecipe =
  | Readonly<{ schemaVersion: typeof MATERIAL_RECIPE_VERSION; kind: 'physical'; seed: number; climate: ClimateRecipe; water: WaterRecipe; terrain?: PhysicalTerrain | null; appearance?: PhysicalAppearance | null; forest?: ForestAppearance | null }>
  | Readonly<{ schemaVersion: typeof MATERIAL_RECIPE_VERSION; kind: 'flat'; albedo: Rgb; height: number }>
  | Readonly<{ schemaVersion: typeof MATERIAL_RECIPE_VERSION; kind: 'illustration'; seed: number; paper: Rgb; wash?: Readonly<{ atlas: 'color' | 'ink'; climate: Omit<ClimateRecipe, 'date'> }> | null }>
  | Readonly<{ schemaVersion: typeof MATERIAL_RECIPE_VERSION; kind: 'paintedMap'; paintedMap: Readonly<{ seed: number; climate: ClimateRecipe; water: WaterRecipe; forest: boolean; paint: PaintedMapPaint }> }>
  | Readonly<{ schemaVersion: typeof MATERIAL_RECIPE_VERSION; kind: 'paper'; paper: PaperPaint }>;

export type MaterialWorldInputs =
  | Readonly<{
      kind: 'physical';
      seed: number;
      climate: Omit<ClimateRecipe, 'date'> & { zone?: ClimateZone };
      heightRange?: readonly [number, number];
      cave?: Readonly<UnderdarkCavern3d>;
      water: Omit<WaterRecipe, 'visible' | 'lakes' | 'waves' | 'seaInMaterial' | 'riverWidth' | 'look'> & { lakeIce?: number };
    }>
  | Readonly<{ kind: 'flat'; height: number }>;

const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
const fields = (value: Record<string, unknown>, required: readonly string[], optional: readonly string[] = []): boolean => required.every(key => Object.hasOwn(value, key)) && Object.keys(value).every(key => required.includes(key) || optional.includes(key));
const f32 = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(Math.fround(value));
const unit = (value: unknown): boolean => f32(value) && Math.fround(value) >= 0 && Math.fround(value) <= 1;
const units = (value: unknown, length: number): boolean => Array.isArray(value) && value.length === length && value.every(unit);

function physicalTerrain(value: unknown): boolean {
  if (!record(value)) return false;
  const inRange = (v: unknown, min: number, max: number) => f32(v) && Math.fround(v) >= min && Math.fround(v) <= max;
  if (value.kind === 'cavern') {
    return fields(value, ['kind', ...Object.keys(UNDERDARK_CAVERN_LIMITS)]) && Object.entries(UNDERDARK_CAVERN_LIMITS).every(([key, [min, max]]) => inRange(value[key], min, max));
  }
  if (value.kind !== 'surface' || !fields(value, ['kind'], ['zone', 'calendar']) || (value.zone != null && !CLIMATE_ZONES.some(zone => zone === value.zone))) return false;
  const { calendar } = value;
  return calendar === undefined || (
    record(calendar) &&
    fields(calendar, [], SURFACE_CALENDAR_FIELDS.map(({ key }) => key)) &&
    SURFACE_CALENDAR_FIELDS.every(({ key, min, max }) => calendar[key] == null || inRange(calendar[key], min, max))
  );
}

function physicalAppearance(value: unknown): boolean {
  if (!record(value)) return false;
  switch (value.kind) {
    case 'diagnostic':
      return fields(value, ['kind', 'channel']) && (value.channel === 'substrate' || value.channel === 'moisture' || value.channel === 'vegetation' || value.channel === 'snow');
    case 'neural':
      return fields(value, ['kind']);
    case 'multiscale':
      return fields(value, ['kind', 'brushes']) && typeof value.brushes === 'boolean';
    case 'paperWash':
      return fields(value, ['kind', 'paper', 'grain']) && units(value.paper, 3) && unit(value.grain);
    default:
      return false;
  }
}

function waterLook(value: unknown): boolean {
  if (!record(value)) return false;
  if (value.kind === 'cave') return fields(value, ['kind']);
  const { ramp, ink } = value;
  if (
    !record(ramp) ||
    !fields(ramp, ['bandFraction', 'stops']) ||
    !f32(ramp.bandFraction) ||
    Math.fround(ramp.bandFraction) <= 0 ||
    !Array.isArray(ramp.stops) ||
    ramp.stops.length < 2 ||
    ramp.stops.length > 8 ||
    !ramp.stops.every((stop, i, stops) => Array.isArray(stop) && stop.length === 2 && f32(stop[0]) && units(stop[1], 3) && (i === 0 || Math.fround(stop[0]) > Math.fround(stops[i - 1][0]))) ||
    !record(ink) ||
    !fields(ink, ['dry', 'bed', 'ice', 'iceLine']) ||
    !Object.values(ink).every(color => units(color, 3))
  )
    return false;
  if (value.kind === 'multiscale') return fields(value, ['kind', 'ramp', 'ink'], ['lakeIce']) && (value.lakeIce == null || unit(value.lakeIce));
  return value.kind === 'painted' && fields(value, ['kind', 'ramp', 'ink', 'river']) && units(value.river, 3);
}

function paperPaint(value: unknown): boolean {
  if (!record(value) || !fields(value, ['seed', 'color', 'ramp', 'shade', 'grain', 'elevation'], ['heightRange', 'hatch', 'symbols', 'cavern'])) return false;
  const { seed, color, ramp, shade, grain, elevation, heightRange, hatch, symbols, cavern } = value;
  const symbolColors = ['fill', 'ink', 'wash'];
  const symbolAmounts = ['washOpacity', 'density', 'leaf', 'autumn', 'snow', 'spring', 'conifer', 'palm', 'larch'];
  return (
    typeof seed === 'number' &&
    Number.isInteger(seed) &&
    seed >= 0 &&
    seed <= 0xffffffff &&
    units(color, 3) &&
    f32(shade) &&
    Math.fround(shade) >= 0 &&
    Math.fround(shade) <= 2 &&
    unit(grain) &&
    typeof elevation === 'boolean' &&
    (heightRange == null || (Array.isArray(heightRange) && heightRange.length === 2 && heightRange.every(f32) && Math.fround(heightRange[0]) <= Math.fround(heightRange[1]))) &&
    Array.isArray(ramp) &&
    ramp.length <= 8 &&
    ramp.every((stop, i) => Array.isArray(stop) && stop.length === 2 && unit(stop[0]) && units(stop[1], 3) && (i === 0 || Math.fround(stop[0]) > Math.fround(ramp[i - 1][0]))) &&
    (hatch == null || (record(hatch) && fields(hatch, ['amount', 'ink']) && unit(hatch.amount) && units(hatch.ink, 3))) &&
    (symbols == null ||
      (record(symbols) &&
        fields(symbols, [...symbolColors, ...symbolAmounts], ['drawing']) &&
        symbolColors.every(key => units(symbols[key], 3)) &&
        symbolAmounts.every(key => unit(symbols[key])) &&
        (symbols.drawing == null || symbols.drawing === 'scalloped'))) &&
    (cavern == null || (record(cavern) && fields(cavern, ['color', 'minerals']) && units(cavern.color, 3) && (cavern.minerals === 'natural' || cavern.minerals === 'blue' || cavern.minerals === 'none')))
  );
}

/** Decode the configure payload at a JSON boundary. Rust remains the authority for configuration and identity. */
export function decodeMaterialRecipe(json: string): MaterialRecipe {
  const recipe: unknown = JSON.parse(json);
  if (!record(recipe) || recipe.schemaVersion !== MATERIAL_RECIPE_VERSION) throw new Error('Unsupported material recipe schema');
  const { kind } = recipe;
  const { climate, water, seed } = kind === 'paintedMap' && record(recipe.paintedMap) ? recipe.paintedMap : recipe;
  const { terrain, appearance, forest } = recipe;
  if (kind === 'flat' && fields(recipe, ['schemaVersion', 'kind', 'albedo', 'height']) && units(recipe.albedo, 3) && f32(recipe.height)) return recipe as MaterialRecipe;
  if (kind === 'illustration' && fields(recipe, ['schemaVersion', 'kind', 'seed', 'paper'], ['wash']) && typeof seed === 'number' && Number.isInteger(seed) && seed >= 0 && seed <= 0xffffffff && units(recipe.paper, 3)) {
    const wash = recipe.wash;
    if (
      wash == null ||
      (record(wash) &&
        fields(wash, ['atlas', 'climate']) &&
        (wash.atlas === 'color' || wash.atlas === 'ink') &&
        record(wash.climate) &&
        fields(wash.climate, ['temperature', 'rainfall']) &&
        f32(wash.climate.temperature) &&
        f32(wash.climate.rainfall) &&
        Math.fround(wash.climate.rainfall) >= 0)
    )
      return recipe as MaterialRecipe;
  }
  if (kind === 'paper' && fields(recipe, ['schemaVersion', 'kind', 'paper']) && paperPaint(recipe.paper)) return recipe as MaterialRecipe;
  if (
    ((kind === 'physical' &&
      fields(recipe, ['schemaVersion', 'kind', 'seed', 'climate', 'water'], ['terrain', 'appearance', 'forest']) &&
      (terrain == null || physicalTerrain(terrain)) &&
      (appearance == null || physicalAppearance(appearance)) &&
      (forest == null || (record(forest) && fields(forest, ['floor', 'crowns']) && typeof forest.floor === 'boolean' && typeof forest.crowns === 'boolean' && (!forest.crowns || forest.floor)))) ||
      (kind === 'paintedMap' && fields(recipe, ['schemaVersion', 'kind', 'paintedMap']) && paintedMapPaint(recipe.paintedMap))) &&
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
    fields(water, ['visible', 'lakes', 'waves', 'coldOffset', 'thaw', 'lakeDrawdown', 'riverMouths', 'proceduralLakeShore', 'fresh', 'reach', 'bed'], ['seaIce', 'seaInMaterial', 'riverWidth', 'look']) &&
    (['visible', 'lakes', 'riverMouths', 'proceduralLakeShore'] as const).every(key => typeof water[key] === 'boolean') &&
    unit(water.waves) &&
    f32(water.coldOffset) &&
    f32(water.thaw) &&
    (water.seaIce == null || unit(water.seaIce)) &&
    unit(water.lakeDrawdown) &&
    units(water.fresh, 4) &&
    units(water.reach, 3) &&
    units(water.bed, 3) &&
    (!Object.hasOwn(water, 'seaInMaterial') || typeof water.seaInMaterial === 'boolean') &&
    (!Object.hasOwn(water, 'riverWidth') || water.riverWidth === 'physical' || water.riverWidth === 'cartographic' || water.riverWidth === 'thinned') &&
    (water.look == null || waterLook(water.look))
  )
    return recipe as MaterialRecipe;
  throw new Error('Invalid material recipe');
}

function paintedMapPaint(value: unknown): boolean {
  if (!record(value) || !fields(value, ['seed', 'climate', 'water', 'forest', 'paint']) || typeof value.forest !== 'boolean') return false;
  const { paint } = value;
  const quartet = (colors: unknown): boolean => Array.isArray(colors) && colors.length === 4 && colors.every(color => units(color, 3));
  return (
    record(paint) &&
    fields(paint, [...paintedMapColors, ...Object.keys(paintedMapScaleLimits), 'grain', 'crops', 'crowns']) &&
    paintedMapColors.every(key => units(paint[key], 3)) &&
    Object.entries(paintedMapScaleLimits).every(([key, [min, max]]) => {
      const scale = paint[key];
      return f32(scale) && Math.fround(scale) >= min && Math.fround(scale) <= max;
    }) &&
    unit(paint.grain) &&
    quartet(paint.crops) &&
    quartet(paint.crowns)
  );
}

type PassInputs = {
  ground: { lighting: GroundComponent['lighting']; moonlight: boolean };
  water: { sea: boolean; freshwater: boolean; lakes: boolean; oxbows: boolean; look: ResolvedComposition['networks']['water']['look']; ramp: WaterStyle; river: string; ink?: RiverInkSpec; climateTint: number; moonlight: boolean };
  landuse: { visible: boolean; semantic: ResolvedComposition['landuse']; forestTone: ResolvedComposition['vegetation']['forestTone']; woods: boolean; forestOnly: boolean; simple: boolean; rural: CartographyComponent['rural'] };
  overlay: { roads: ResolvedComposition['networks']['roads']; simpleRoads: boolean; night: boolean; contours: { visible: boolean; detail: ContourDetail; sparse: boolean; opacity: number }; hideInstallations: boolean };
  stamps: { atlas: 'color' | 'ink'; options: Readonly<Pick<VegetationComponent['fantasy'], 'density' | 'size' | 'spacing' | 'followLanduse' | 'forests' | 'forestsOnly' | 'lod'>> };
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
