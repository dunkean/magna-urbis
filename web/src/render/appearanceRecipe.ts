import type { CityGround } from './cityGroundModes';
export type { CityGround } from './cityGroundModes';
/**
 * Appearance recipe: the user's visual intent split into typed components, resolved once per change
 * (never per frame) into a frozen, fully defaulted `ResolvedAppearance` for one target.
 * Authored looks are in style/styles. The pure resolver is in style/resolve.
 */
import type { SeasonCalendar } from '../../../rust/bridge/terrainRenderV2Zones';
import type { MapStyle } from './styles';
import type { StyleTraits, TerrainStyle } from './terrainStyle';
import type { TerrainLighting, TerrainLayers } from './terrainLighting';
import type { DiagnosticId } from './displayDiagnostics';
import type { RenderColors } from './customColors';
import type { CityView, CityPalette, CityLayers } from './city/model/contract';
import type { UrbanBuildingStyle, UrbanBuildingDiagnostic } from './urbanBuildingStyle';
import type { FantasyOptions } from '../../../rust/bridge/fantasyPainting';
import type { ForestSettings } from '../../../rust/bridge/terrainForest';
import { withGroundVariant, type CompositionRecipe, type ResolvedComposition } from './composition';
import type { ResolvedDisplayQuality } from './displayQuality';
import type { RoofMode } from './roofMode';
import type { RuralRenderOptions } from './ruralDetails';

export type RenderTarget = 'view2d' | 'view3d' | 'export';

interface CityInput {
  view?: CityView;
  palette?: CityPalette;
  buildingStyle?: UrbanBuildingStyle;
  diagnostic?: UrbanBuildingDiagnostic;
  layers?: Partial<CityLayers>;
  groundBlend?: 'classic' | 'blended';
  painted?: boolean;
  opacity?: number;
  width?: number;
  ground?: CityGround;
  plan?: boolean;
  colors?: 'materials' | 'uses';
  exaggeration?: number;
  refinement?: 'source' | 'noise';
  /** Modelled trees in the 3D view (off by default: the view opens on the painted canopy, trees on demand). */
  trees3d?: boolean;
  /** Render distance of the modelled 3D trees (m, 200..1500; 600 by default). */
  treeDistance?: number;
  /** 3D view: the modelled trees stand at every zoom of a tilted view, as far as the card allows (off by default). */
  treesLock?: boolean;
  /** 3D view, on by default: hillside lots levelled into the displayed ground (cut and fill under the lots, banks at
   * their edges, ui/urbanGroundShape.ts); everything seated on the ground reads that shaped ground. */
  groundShaping?: boolean;
  /** 3D view, on by default: the built terraces (slab and retaining wall) the generator sends under the hillside houses
   * of the terracing cultures. */
  terraces?: boolean;
  /** Off by default: at near and close zooms the kitchen gardens show their beds and the path from the house
   * (render/readableGardens.ts), on the grounds that draw a town plan. */
  readableGardens?: boolean;
}
/** The persisted recipe: every field optional, nothing expanded. */
export interface AppearanceInput {
  /** The pass-by-pass recipe. When present it drives the fields it covers (see applyComposition); the rest are advanced settings. */
  composition?: CompositionRecipe;
  colors?: RenderColors;
  roads?: boolean;
  buildings?: boolean;
  forest?: Partial<ForestSettings>;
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
  /** Potential id of the `res-potential` diagnostic. */ resourcePotential?: string;
  lakes?: boolean;
  oxbows?: boolean;
  /** Rural details over the farms and fields (render/ruralDetails.ts); absent = off. */
  rural?: RuralRenderOptions;
  fantasy?: FantasyOptions;
  city?: CityInput;
  /** Use the shared city and vegetation defaults for every render target. */
  unifiedDefaults?: boolean;
}
/** Defaults that come from the project, not from the appearance. */
export interface AppearanceBase {
  mapStyle: MapStyle;
  contours?: boolean;
  landuse?: boolean;
  labels?: boolean;
  legend?: boolean;
  forest?: Partial<ForestSettings>;
}
/** What the retained products can show. Absent means absent: nothing is approximated. */
export interface RenderCapabilities {
  biome?: string;
  nativeCities: boolean;
  paintedTextures?: boolean;
  nativeTerrain?: boolean;
  vectorWater?: boolean;
  hydrology?: boolean;
  parcels?: boolean;
  buildings?: boolean;
  ruralLanduse?: boolean;
  urbanLanduse?: boolean;
  limitations?: readonly import('./composition').Limitation[];
}
export interface ResolveFlags {
  /** Stage preview: a metre-scale field is invisible in a finished style, so inspect its elevation without changing the saved recipe. */
  preview?: boolean;
  /** Physical environment, independent of the selected day/night period. */
  biome?: string;
  /** Light quality keeps Full's building detail (the FMG embed's satellite: Light ground, detailed roofs). */
  fullTownAtLight?: true;
}

export interface GroundComponent {
  /** Effective ground style ('copernicus' under the elevation diagnostic). */
  style: TerrainStyle;
  traits: StyleTraits;
  lighting: TerrainLighting;
  season: number;
  calendar: SeasonCalendar;
  layers: TerrainLayers & { water: boolean };
  contours: boolean;
  lakes: boolean;
  oxbows: boolean;
}
export interface VegetationComponent {
  /** Who draws forests: the ground material, the cartographic canopy, or classic symbols. */
  representation: 'material' | 'canopy' | 'classic';
  /** The persisted vector vegetation choice (canopy by default). */
  symbols: 'classic' | 'canopy';
  /** Forest overrides as persisted (empty when none). */
  forest: Readonly<Partial<ForestSettings>>;
  /** Defaults + project forest + overrides. */
  forestSettings: Readonly<ForestSettings>;
  fantasy: Readonly<FantasyOptions>;
}
export interface PaletteComponent {
  mapStyle: MapStyle;
  colors: RenderColors | undefined;
  /** The unfiltered colour tokens read by terrain renderers. */
  terrainColors: RenderColors | undefined;
  /** The subset of `colors` the selected style actually honours. */
  applicableColors: RenderColors;
}
export interface CartographyComponent {
  roads: boolean;
  landuse: boolean;
  labels: boolean;
  legend: boolean;
  cartouche: boolean;
  painted: boolean;
  landuseForestTone: 'ground' | 'marked';
  /** Gated paddocks with livestock and byre bays; field boundaries as hedges, ditches and farm tracks. */
  rural: Readonly<Required<RuralRenderOptions>>;
}
export interface CityComponent {
  visible: boolean;
  textured: boolean;
  view: CityView;
  palette: CityPalette;
  buildingStyle: UrbanBuildingStyle;
  diagnostic: UrbanBuildingDiagnostic;
  layers: Readonly<CityLayers>;
  groundBlend: 'classic' | 'blended';
  painted: boolean;
  opacity: number;
  width: number;
  ground: CityGround;
  plan: boolean;
  colors: 'materials' | 'uses';
  exaggeration: number;
  refinement: 'source' | 'noise';
  trees3d: boolean;
  treeDistance: number;
  treesLock: boolean;
  groundShaping: boolean;
  terraces: boolean;
  readableGardens: boolean;
}
export interface Incompatibility {
  field: string;
  reason: string;
}
/** Per-pass cache keys: each is computed only from the fields its pass reads. */
export interface PassKeys {
  /** Uniform-level look of the terrain material (style, tokens, lighting, season, layers, contours). */
  terrainLook: string;
  /** What forces a CPU re-rasterization of the terrain (not a look uniform). */
  terrainBase: string;
  water: string;
  forest: string;
  /** Structure of the map overlay (palette, roads, land use, painted, vegetation): rebuilds the overlay renderer. */
  cartography: string;
  /** Labels, legend, cartouche: toggles on the existing overlay renderer. */
  overlays: string;
  /** Road emphasis: a repaint of the roads, read per frame; no pass rebuilds anything for it. */
  roads: string;
  /** Semantic land use (rural and urban): looks, classes, opacity. Never moves any other key. */
  semantic: string;
  city: string;
}
export interface ResolvedAppearance {
  readonly quality: ResolvedDisplayQuality;
  readonly target: RenderTarget;
  /** Detail of the houses asked for this picture alone, whatever the page draws with. */
  readonly houseDetail?: RoofMode;
  readonly underdark: boolean;
  /** Selected style (terrain style, else map style). */
  readonly styleId: TerrainStyle;
  readonly traits: StyleTraits;
  readonly ground: Readonly<GroundComponent>;
  readonly vegetation: Readonly<VegetationComponent>;
  readonly palette: Readonly<PaletteComponent>;
  readonly cartography: Readonly<CartographyComponent>;
  readonly city: Readonly<CityComponent>;
  /** What each pass draws, for this target. Read this rather than the style traits. */
  readonly composition: ResolvedComposition;
  readonly diagnostic: DiagnosticId | 'none';
  readonly resourcePotential: string;
  readonly incompatibilities: readonly Incompatibility[];
  readonly keys: Readonly<PassKeys>;
}

/** Abstract plan graphics: lot, block and square outlines (`planLines`), the
 * translucent block and lot washes (`blocks`, `parcels`), quarters, domains, reserve and allocation tints, centres,
 * and the frontage / axis / access diagrams. */
export const URBAN_PLAN_LAYERS = ['reserve', 'allocated', 'centers', 'domains', 'quarters', 'blocks', 'parcels', 'planLines', 'fronts', 'axes', 'access'] as const satisfies readonly (keyof CityLayers)[];
/** Physical objects include streets, town walls, lot fences, hedges, walls and gates
 * with their yard ground, gardens and paved squares (as ground, unoutlined), waterways; buildings, trees, water,
 * bridges and lights are not city layers at all. */
export const URBAN_PHYSICAL_LAYERS = ['streets', 'enclosures', 'lotEnclosures', 'parcelOverlay', 'gardens', 'places', 'waterways'] as const satisfies readonly (keyof CityLayers)[];
export const withoutUrbanPlan = <L extends CityLayers>(layers: L): L => ({ ...layers, ...Object.fromEntries(URBAN_PLAN_LAYERS.map(key => [key, false])) });
/** Atlas towns sit directly on the terrain: roofs and roads only, with no plan fills, yard ground or fortifications. */
export const buildingsAndRoadsOnly = <L extends CityLayers>(layers: L): L => ({ ...withoutUrbanPlan(layers), gardens: false, places: false, enclosures: false, lotEnclosures: false, parcelOverlay: false, waterways: false });

/** The fully defaulted values as persisted-appearance shape (what the controls display). */
export function resolvedValues(r: ResolvedAppearance): AppearanceInput {
  return {
    // The town plan switches show what is drawn: the recipe's choice, else the ground look's.
    composition: { ...r.composition.recipe, buildings: { ...r.composition.recipe.buildings, districts: r.composition.buildings.districts, blocks: r.composition.buildings.blocks, parcels: r.composition.buildings.parcels } },
    style: r.palette.mapStyle,
    terrainStyle: r.styleId,
    colors: r.palette.colors,
    contours: r.ground.contours,
    landuse: r.cartography.landuse,
    labels: r.cartography.labels,
    legend: r.cartography.legend,
    cartouche: r.cartography.cartouche,
    painted: r.cartography.painted,
    textured: r.city.textured,
    vegetation: r.vegetation.symbols,
    diagnostic: r.diagnostic === 'none' ? ('none' as DiagnosticId) : r.diagnostic,
    resourcePotential: r.resourcePotential,
    lakes: r.ground.lakes,
    oxbows: r.ground.oxbows,
    rural: { ...r.cartography.rural },
    roads: r.cartography.roads,
    buildings: r.city.visible,
    terrainLayers: { ...r.ground.layers },
    fantasy: { ...r.vegetation.fantasy },
    forest: { ...r.vegetation.forestSettings },
    city: {
      view: r.city.view,
      palette: r.city.palette,
      buildingStyle: r.city.buildingStyle,
      diagnostic: r.city.diagnostic,
      opacity: r.city.opacity,
      width: r.city.width,
      plan: r.city.plan,
      colors: r.city.colors,
      exaggeration: r.city.exaggeration,
      refinement: r.city.refinement,
      trees3d: r.city.trees3d,
      treeDistance: r.city.treeDistance,
      treesLock: r.city.treesLock,
      groundShaping: r.city.groundShaping,
      terraces: r.city.terraces,
      readableGardens: r.city.readableGardens,
      groundBlend: r.city.groundBlend,
      painted: r.city.painted,
      ground: r.city.ground,
      layers: { ...r.city.layers },
    },
  };
}

/** An interaction's request to change the recipe. Views emit patches; the orchestration applies them. */
export interface AppearancePatch {
  terrainStyle?: TerrainStyle;
  city?: Partial<CityInput>;
}
export function applyAppearancePatch(appearance: AppearanceInput | undefined, mapStyle: MapStyle, patch: AppearancePatch): AppearanceInput {
  const next: AppearanceInput = { style: mapStyle, ...appearance };
  if (patch.city) next.city = { ...appearance?.city, ...patch.city };
  if (patch.terrainStyle !== undefined) next.terrainStyle = patch.terrainStyle;
  if (patch.terrainStyle !== undefined && next.composition) next.composition = withGroundVariant(next.composition, patch.terrainStyle);
  return next;
}
