import type { ClimateZone } from '../../../../rust/bridge/terrainClimate';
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
import type { WaterLining } from '../waterLining';
import type { WaterStyle } from '../waterStyle';
import type { UnderdarkCavern3d } from '../underdarkCavern';
import type { GroundParamOverrides } from '../ground/params';
import type { LayerKinds } from './layerKinds';

/** Defaults selected by a preset. The recipe can override these choices independently. */
export interface PresetSpec {
  label: readonly [en: string, fr: string];
  flatTown?: true;
  forestWashOnly?: true;
  hideInstallations?: true;
  volumesWithoutPlan?: true;
  /** Parcels stay drawn at the town overview, where the other plans drop them. */
  overviewParcels?: true;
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
  buildingDetail?: RoofMode;
  houseShadows?: Readonly<{ opacity: number; lengthScale: number }>;
  /** Houses cast shadows along the scene's sun (city/houseShadows.ts `solar`), instead of `houseShadows`. */
  solarHouseShadows?: true;
  /** Roof edge ink by default (the painted outline look). */
  edges?: true;
  text?: Partial<TextSettings>;
  textGroups?: readonly TextGroup[];
  roads?: RoadLook;
  water?: 'natural';
  simpleRivers?: true;
  town?: 'physical' | 'roads-only';
  blocks?: boolean;
  parcels?: boolean;
  dayOnly?: true;
  hidden?: true;
  /** What this style drops at Light quality, over LIGHT_DETAIL (resolve.ts). */
  light?: LightDetail;
}

/** The simplifications of the Light display quality: no baked crowns or engraved ground symbols, simple roads, box
 * buildings, flat land-use fills, no modelled 3D trees. */
export interface LightDetail {
  crowns?: false;
  groundSymbols?: false;
  simpleRoads?: boolean;
  boxes?: boolean;
  flatLanduse?: boolean;
  trees?: false;
}

/** The relief ink of one climate zone on a paper sheet: a rock tint on steep faces (share of the tint), the lee hatch (amount,
 * 0 none; its ink, else the sheet's) and ledge lines that follow the contours (bed height in metres). */
export type PaperMountain = Readonly<{ rock: string; share: number; hatch: number; hatchInk?: string; ledge?: Readonly<{ bed: number; ink: string; amount: number }> }>;
export type PaperMountains = Readonly<Record<ClimateZone, PaperMountain>>;

/** Choices made by the concrete ground variant, independently of its recipe's base look. */
export interface GroundSpec {
  definition: TerrainStyleDefinition;
  physical?: Exclude<PhysicalAppearance, { kind: 'paperWash' }> | Readonly<{ kind: 'zoned' | 'paperWash' }>;
  variantLabel?: readonly [en: string, fr: string];
  climateWaterTint?: number;
  groundWoods?: true;
  /** The woods drawn in the ground, tree by tree. `plan`: a construction drawing, without snow and with its crowns flat in the tilted view. */
  paperSymbols?: Readonly<{ density: number; fill?: string; ink?: string; drawing?: WoodDrawing; plan?: true }>;
  /** Mountains drawn per climate zone (paper grounds with relief): replaces the palette's single hatch. */
  paperMountains?: PaperMountains;
  paperCanopy?: true;
  surveyContours?: true;
  /** Contour steps of a survey sheet in metres, far, middle and close; each index line is five steps. Absent: 1 m, thinned by slope. */
  surveySteps?: readonly [far: number, middle: number, close: number];
  shadedLandBackdrop?: true;
  fieldStrips?: true;
  townMaterial?: TerrainStyle;
  thinnedRiverThreads?: true;
  naturalWaterDetail?: true;
  riverInk?: RiverInkSpec;
  /** Engraved lines along the shores of the sea and the lakes (render/waterLining.ts). */
  waterLining?: WaterLining;
  mapDrawing?: MapDrawingSpec;
  buildings2d?: 'flat';
  buildings3d?: 'flat';
  buildingInk?: Pick<RenderColors, 'building' | 'buildingEdge'>;
  roadInk?: Pick<RenderColors, 'road' | 'roadEdge' | 'track'>;
  cityPalette?: CityPalette;
  paintedMap?: PaintedMapPaint;
  /** Named ground parameters of the paper and Painted map modules (render/ground/paramRegistry.ts), by group then member;
   * validated when the style resolves. Omitted members keep their defaults (today's look). */
  groundParams?: GroundParamOverrides;
  /** A fixed season date (0..1, the map calendar's year fraction) for a paper or Painted map ground: its wood marks, flora
   * and grass follow it instead of the map's season. Water ice still follows the map season. */
  fixedSeason?: number;
  vegetation?: 'canopy';
  suppressPhysicalLanduse?: true;
  suppressTownFills?: true;
  suppressLotEnclosures?: true;
  town?: 'roads-only';
  exportFieldOutlines?: true;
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
  button: 'plan' | 'painted';
  progress: string;
  /** The embed draws this preset's ground (and everything but the town) under this style's town. */
  ground?: 'satellite';
  /** The embed shows this style at this display quality (a cold iframe cannot afford the full ground compile). */
  quality?: ResolvedDisplayQuality;
  /** The town keeps Full's building detail at that quality. */
  fullTown?: true;
}

export interface MapDrawingSpec {
  terrainTint?: 'fixed' | 'twilight';
  flatLanduse?: true;
  plantInk?: 'monochrome' | 'twilight';
  labelInk?: { color: string; halo: string; haloOpacity: number };
  engravedVegetation?: true;
  /** The sheet's broadleaf symbols are the drawn crowns its tilted view stands (vegetation/drawnCrown.ts), in this hand. */
  drawnCrowns?: 'parchment' | 'engraved';
  cavernRock?: { color: string; minerals: 'blue' | 'none' };
  singleInkFungi?: true;
}

export interface RiverInkSpec {
  /** Open rivers and lakes take the shallows of the style's water ramp (its second stop); the shore ink stays as their bank line. */ banks?: true;
  intermittent?: string;
  dry: string;
  bed: string;
  bedClimate?: false;
  ice: string;
  iceLine: string;
}

export interface ResolveStyleFlags extends ResolveFlags {
  /** The browser's Quality choice (displayQuality.ts). Full-map exports always resolve at full quality. */
  effectiveQuality?: ResolvedDisplayQuality;
  /** The building detail chosen for Full quality; Light always draws low. */
  buildingDetail?: RoofMode;
}

type ColorRamp = WaterStyle['stops'];
type MaterialWater = Readonly<{ sea: boolean; lakes: boolean; oxbows: boolean; width: 'physical' | 'cartographic' | 'thinned'; waves: boolean; ramp: WaterStyle; river?: string; ink?: RiverInkSpec }>;
type MaterialSeason = Readonly<{ biome?: string; date: number; calendar: Readonly<SeasonCalendar> }>;
type Paper = Readonly<{ color: string; ramp: ColorRamp; shade: number; grain: number; hatch: number }>;
type PaperCavern = Readonly<{ color: string; minerals: 'natural' | 'blue' | 'none' }>;
type WoodDrawing = 'scalloped';
type PaperSymbols = Readonly<{ fill: string; ink: string; wash: string; washOpacity: number; density: number; seasonal: boolean; season: MaterialSeason; drawing?: WoodDrawing; plan?: true }>;
type PhysicalDiagnostic = 'substrate' | 'moisture' | 'vegetation' | 'snow';

/** Values the source adapter combines with immutable world products and numeric climate. */
export type StyleMaterialRecipe =
  | Readonly<{
      kind: 'physical';
      land: 'zoned' | 'multiscale' | 'neural';
      diagnostic?: PhysicalDiagnostic;
      relief: boolean;
      season: MaterialSeason;
      forest: Readonly<{ floor: boolean; crowns: boolean; brushes: boolean }>;
      paper?: Paper;
      water?: MaterialWater;
      cavern?: string;
      /** The Painted map's tree passes over this ground (the FMG embed's detailed view): that style's own material recipe. */
      paintedTrees?: PaintedMapStyleMaterial;
    }>
  | Readonly<{ kind: 'paper'; paper: Paper; hatchInk?: string; mountains?: Readonly<{ zones: PaperMountains; biome?: string }>; symbols?: PaperSymbols; winter?: Readonly<{ season: MaterialSeason; ink: string }>; cavern?: PaperCavern; params?: GroundParamOverrides }>
  | Readonly<{ kind: 'illustration'; paper: string; wash?: Readonly<{ atlas: 'color' | 'ink'; season: MaterialSeason }> }>
  | PaintedMapStyleMaterial
  | Readonly<{ kind: 'elevation'; ramp: ColorRamp }>;

type PaintedMapStyleMaterial = Readonly<{ kind: 'paintedMap'; paint: PaintedMapPaint; forest: boolean; relief: boolean; season: MaterialSeason; water?: MaterialWater; params?: GroundParamOverrides }>;

export type MaterialModule = 'relief' | 'hillshade' | 'hypsometry' | 'paper' | 'land' | 'climate' | 'occupation' | 'forest' | 'snow' | 'water' | 'symbols' | 'brushes' | 'cavern' | 'diagnostic' | 'neural' | 'multiscale' | 'painted-map';

export const MATERIAL_RECIPE_VERSION = 1;

type Rgb = readonly [number, number, number];
const paintedMapColors = ['grass', 'moss', 'dryGrass', 'stone', 'strata', 'town', 'sand', 'seaDeep', 'seaMiddle', 'seaShallow', 'waterLine', 'fieldInk', 'orchard', 'wood', 'crownInk'] as const;
const paintedMapScaleLimits = { beachWidth: [1, 200], shelfWidth: [10, 1000], crownSpacing: [4, 32], rowSpacing: [1, 64] } as const;
type ColorQuartet = readonly [Rgb, Rgb, Rgb, Rgb];
export type PaintedMapPaint = Readonly<Record<(typeof paintedMapColors)[number], Rgb> & Record<keyof typeof paintedMapScaleLimits, number> & { crops: ColorQuartet; crowns: ColorQuartet; grain: number; crownAtlas?: 'inked' }>;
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
  /** The zone's mountain drawing (GroundSpec.paperMountains): rock tint and share on steep faces, ledge ink and amount, bed (m, 0 none). */
  mount?: Readonly<{ rock: Rgb; share: number; ledge: Rgb; ledgeAmount: number; bed: number }> | null;
  symbols?: Readonly<{ fill: Rgb; ink: Rgb; wash: Rgb; washOpacity: number; density: number; leaf: number; autumn: number; snow: number; spring: number; conifer: number; palm: number; larch: number; zone: ClimateZone; drawing?: WoodDrawing | null }> | null;
  cavern?: Readonly<{ color: Rgb; minerals: PaperCavern['minerals'] }> | null;
  /** The winter sheet: seasonPalette.ts snowTerms of the date, the calendar's low-ground snow and the hatching ink. */
  winter?: Readonly<{ terms: readonly [number, number, number, number]; low: number; ink: Rgb }> | null;
}>;

type PaintedMapMaterial = Readonly<{ seed: number; climate: ClimateRecipe; terrain?: PhysicalTerrain | null; water: WaterRecipe; forest: boolean; paint: PaintedMapPaint }>;

/** The ground recipe the bake modules read (render/ground). The world's height encoding is sent separately. */
export type MaterialRecipe =
  | Readonly<{
      schemaVersion: typeof MATERIAL_RECIPE_VERSION;
      kind: 'physical';
      seed: number;
      climate: ClimateRecipe;
      water: WaterRecipe;
      terrain?: PhysicalTerrain | null;
      appearance?: PhysicalAppearance | null;
      forest?: ForestAppearance | null;
      paintedTrees?: Readonly<{ paintedMap: PaintedMapMaterial; params?: GroundParamOverrides | null }> | null;
    }>
  | Readonly<{ schemaVersion: typeof MATERIAL_RECIPE_VERSION; kind: 'flat'; albedo: Rgb; height: number }>
  | Readonly<{ schemaVersion: typeof MATERIAL_RECIPE_VERSION; kind: 'illustration'; seed: number; paper: Rgb; wash?: Readonly<{ atlas: 'color' | 'ink'; climate: Omit<ClimateRecipe, 'date'> }> | null }>
  | Readonly<{ schemaVersion: typeof MATERIAL_RECIPE_VERSION; kind: 'paintedMap'; paintedMap: PaintedMapMaterial; params?: GroundParamOverrides | null }>
  | Readonly<{ schemaVersion: typeof MATERIAL_RECIPE_VERSION; kind: 'paper'; paper: PaperPaint; params?: GroundParamOverrides | null }>;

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

type PassInputs = {
  ground: { lighting: GroundComponent['lighting']; moonlight: boolean };
  water: { sea: boolean; freshwater: boolean; lakes: boolean; oxbows: boolean; look: ResolvedComposition['networks']['water']['look']; ramp: WaterStyle; river: string; ink?: RiverInkSpec; simpleRivers?: true; climateTint: number; moonlight: boolean };
  landuse: { visible: boolean; semantic: ResolvedComposition['landuse']; forestTone: ResolvedComposition['vegetation']['forestTone']; woods: boolean; forestOnly: boolean; simple: boolean; rural: CartographyComponent['rural'] };
  overlay: { roads: ResolvedComposition['networks']['roads']; simpleRoads: boolean; night: boolean; contours: { visible: boolean; detail: ContourDetail; sparse: boolean; opacity: number }; hideInstallations: boolean };
  stamps: { atlas: 'color' | 'ink'; options: Readonly<Pick<VegetationComponent['fantasy'], 'density' | 'size' | 'spacing' | 'followLanduse' | 'forests' | 'forestsOnly' | 'lod'>> };
  city: { look: Readonly<CityComponent>; night: boolean; urbanLanduse: SemanticLook; townMaterial?: TerrainStyle; farSilhouette: boolean };
  buildings: ResolvedComposition['buildings'] & { style: CityComponent['buildingStyle']; colors?: RenderColors; houseShadows?: PresetSpec['houseShadows']; lighting: GroundComponent['lighting']; season: number; night: boolean; lamps: boolean };
  trees: { enabled: boolean; distance: number; locked: boolean; forest: VegetationComponent['forestSettings'] };
  banks: { enabled: boolean; distance: number };
  cave: { visible: boolean; lamps: boolean; settings: NonNullable<AppearanceInput['composition']>['effects']['underdark'] };
  text: Readonly<TextSettings>;
  furniture: { frame: boolean; legend: boolean; cartouche: boolean };
};

/** A pass before its layer kinds are attached. The pass ID narrows its inputs. */
export type PassDraft = { [Id in keyof PassInputs]: Readonly<{ id: Id; inputs: Readonly<PassInputs[Id]> }> }[keyof PassInputs];
/** Ordered by paint order, with what the layer reads and draws (`layerKinds.ts`). */
export type StylePass = PassDraft & LayerKinds;

export interface ResolvedStyleStack {
  readonly look: ResolvedComposition['recipe']['ground']['look'];
  readonly preset: PresetId;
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
