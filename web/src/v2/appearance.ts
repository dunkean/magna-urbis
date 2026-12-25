import { CITY_GROUND_STYLES } from '../render/cityGroundModes';
/** Display-only validation and export preferences. This module never loads a generation engine. */
import { isMapStyle } from '../render/styles';
import { isTerrainStyle } from '../render/terrainStyle';
import { DIAGNOSTICS } from '../render/displayDiagnostics';
import { POTENTIAL_IDS } from '../../../rust/bridge/resources';
import { CLIMATE_ZONES } from '../../../rust/bridge/terrainClimate';
import { displayBiomeName, displayTerrainSettings } from './displayBiome';
import { TREE_DISTANCE_MAX, TREE_DISTANCE_MIN } from '../render/terrain3dTrees';
import { setLanduseForestTone } from '../render/landuseForestTone';
import { RURAL_DETAIL_OPTIONS } from '../render/ruralDetails';
import { validateRenderColors } from '../render/customColors';
import type { CityLayers } from '../render/city/model/contract';
import type { DisplayOpts } from '../ui/protocol';
import type { VegetationStyle } from '../render/canopy';
import type { RenderOptions } from '../render/svg';
import type { SemanticLegendEntry } from '../render/legend';
import type { BrushSources } from '../render/brushes';
import type { StyleVersion, V2Appearance, V2Settings } from './contracts';
import { CIRCUMSTANCES } from './page/styleVersions';
import type { World } from '../gen/types';
import { type RenderTarget, type ResolveFlags, type ResolvedAppearance } from '../render/appearanceRecipe';
import { resolveStyle } from '../render/style/resolve';
import { getBuildingDetailPreference, getDisplayQuality } from '../render/displayQuality';
import type { RoofMode } from '../render/roofMode';
import { worldCapabilities } from './nativeProducts';
import { presetComposition, validateComposition, withoutHiddenStyle } from '../render/composition';
import { GROUND_STYLES, MAP_STYLES } from '../render/style';
import { machineDecision } from './machineTier';
import { machineViewDefaults } from './machineView';

export const CITY_LAYER_NAMES = ['reserve', 'allocated', 'centers', 'domains', 'quarters', 'blocks', 'streets', 'enclosures', 'lotEnclosures', 'parcels', 'gardens', 'places', 'fronts', 'axes', 'access'] as const satisfies readonly (keyof CityLayers)[];
const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
function object(value: unknown, name: string): asserts value is Record<string, unknown> {
  if (!record(value)) throw new Error(`${name}: expected an object.`);
}
function enumeration(value: unknown, choices: readonly unknown[], name: string): void {
  if (value !== undefined && !choices.includes(value)) throw new Error(`${name}: unknown value.`);
}
function boolean(value: unknown, name: string, required = false): void {
  if ((required || value !== undefined) && typeof value !== 'boolean') throw new Error(`${name}: expected a boolean.`);
}
function number(value: unknown, name: string, min: number, max: number, required = false): void {
  if ((required || value !== undefined) && (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max)) throw new Error(`${name}: expected a number in ${min}–${max}.`);
}
export function validateVersions(value: unknown): asserts value is StyleVersion[] | undefined {
  if (value === undefined) return;
  if (!Array.isArray(value) || value.length > CIRCUMSTANCES.length) throw new Error('appearance.base.versions: expected a list.');
  for (const version of value) {
    object(version, 'appearance.base.versions');
    if (typeof version.when !== 'string' || !CIRCUMSTANCES.includes(version.when)) throw new Error('appearance.base.versions.when: unknown value.');
    validateAppearance(version.appearance, true);
  }
}
export function validateAppearance(value: unknown, nested = false): asserts value is V2Appearance {
  object(value, 'appearance');
  if (value.base !== undefined) {
    if (nested) throw new Error('appearance.base.appearance.base: a saved style has no base of its own.');
    object(value.base, 'appearance.base');
    if (typeof value.base.name !== 'string' || !value.base.name.trim() || value.base.name.length > 80) throw new Error('appearance.base.name: expected a style name.');
    validateAppearance(value.base.appearance, true);
    validateVersions(value.base.versions);
  }
  // Existing projects and saved styles keep the inked recipe under its current name.
  if (value.terrainStyle === 'painted-map-2') value.terrainStyle = 'painted-map';
  if (record(value.composition)) {
    if (value.composition.preset === 'painted-map-2') value.composition.preset = 'painted-map';
    const ground = value.composition.ground;
    if (record(ground)) {
      if (ground.look === 'painted-map-2') ground.look = 'painted-map';
      if (ground.variant === 'painted-map-2') ground.variant = 'painted-map';
    }
  }
  if (value.composition !== undefined) validateComposition(value.composition);
  if (!isMapStyle(value.style as string)) throw new Error('appearance.style: unknown map palette.');
  if (value.terrainStyle !== undefined && (typeof value.terrainStyle !== 'string' || !isTerrainStyle(value.terrainStyle))) throw new Error('appearance.terrainStyle: unknown terrain style.');
  enumeration(value.vegetation, ['classic', 'canopy'], 'appearance.vegetation');
  enumeration(
    value.diagnostic,
    DIAGNOSTICS.map(diagnostic => diagnostic.id),
    'appearance.diagnostic',
  );
  enumeration(value.resourcePotential, POTENTIAL_IDS, 'appearance.resourcePotential');
  enumeration(value.biome, CLIMATE_ZONES, 'appearance.biome');
  for (const key of ['contours', 'landuse', 'labels', 'legend', 'cartouche', 'textured', 'painted', 'lakes', 'oxbows', 'roads', 'buildings', 'unifiedDefaults']) boolean(value[key], `appearance.${key}`);
  if (value.colors !== undefined) validateRenderColors(value.colors);
  if (value.rural !== undefined) {
    object(value.rural, 'appearance.rural');
    for (const [key, entry] of Object.entries(value.rural)) {
      if (!(RURAL_DETAIL_OPTIONS as readonly string[]).includes(key)) throw new Error(`appearance.rural.${key}: unknown option.`);
      boolean(entry, `appearance.rural.${key}`, true);
    }
  }
  if (value.forest !== undefined) {
    object(value.forest, 'appearance.forest');
    boolean(value.forest.enabled, 'appearance.forest.enabled');
    number(value.forest.density, 'appearance.forest.density', 0, 2);
    number(value.forest.clearings, 'appearance.forest.clearings', 0, 1);
  }
  if (value.terrainLayers !== undefined) {
    object(value.terrainLayers, 'appearance.terrainLayers');
    for (const key of ['relief', 'hypsometry', 'frame'] as const) boolean(value.terrainLayers[key], `appearance.terrainLayers.${key}`, true);
    boolean(value.terrainLayers.water, 'appearance.terrainLayers.water');
  }
  if (value.fantasy !== undefined) {
    object(value.fantasy, 'appearance.fantasy');
    number(value.fantasy.density, 'appearance.fantasy.density', 0.3, 2, true);
    number(value.fantasy.size, 'appearance.fantasy.size', 0.1, 2, true);
    number(value.fantasy.spacing, 'appearance.fantasy.spacing', 0.3, 2, true);
    boolean(value.fantasy.followLanduse, 'appearance.fantasy.followLanduse');
  }
  if (value.city !== undefined) {
    object(value.city, 'appearance.city');
    enumeration(value.city.view, ['tissue', 'uses', 'parcels', 'buildings', 'roles'], 'appearance.city.view');
    enumeration(value.city.palette, ['growth', 'atlas', 'ink', 'terrain', 'parchment'], 'appearance.city.palette');
    enumeration(value.city.buildingStyle, ['geometric', 'cartographic', 'silhouette'], 'appearance.city.buildingStyle');
    enumeration(value.city.diagnostic, ['none', 'uses', 'height', 'access'], 'appearance.city.diagnostic');
    enumeration(value.city.groundBlend, ['classic', 'blended'], 'appearance.city.groundBlend');
    enumeration(value.city.ground, CITY_GROUND_STYLES, 'appearance.city.ground');
    enumeration(value.city.colors, ['materials', 'uses'], 'appearance.city.colors');
    enumeration(value.city.refinement, ['source', 'noise'], 'appearance.city.refinement');
    boolean(value.city.painted, 'appearance.city.painted');
    boolean(value.city.plan, 'appearance.city.plan');
    boolean(value.city.trees3d, 'appearance.city.trees3d');
    boolean(value.city.treesLock, 'appearance.city.treesLock');
    boolean(value.city.groundShaping, 'appearance.city.groundShaping');
    boolean(value.city.terraces, 'appearance.city.terraces');
    boolean(value.city.readableGardens, 'appearance.city.readableGardens');
    number(value.city.opacity, 'appearance.city.opacity', 0, 1);
    number(value.city.width, 'appearance.city.width', 0, 5);
    // New controls use .2–3; keep the former upper bound valid for retained projects.
    number(value.city.exaggeration, 'appearance.city.exaggeration', 0.2, 5);
    number(value.city.treeDistance, 'appearance.city.treeDistance', TREE_DISTANCE_MIN, TREE_DISTANCE_MAX);
    if (value.city.layers !== undefined) {
      object(value.city.layers, 'appearance.city.layers');
      for (const [key, entry] of Object.entries(value.city.layers)) {
        if (!(CITY_LAYER_NAMES as readonly string[]).includes(key)) throw new Error(`appearance.city.layers.${key}: unknown layer.`);
        boolean(entry, `appearance.city.layers.${key}`, true);
      }
    }
  }
}

export interface V2ExportDisplay extends DisplayOpts {
  vegetation?: VegetationStyle;
  semanticLegend?: readonly SemanticLegendEntry[];
  raster?: boolean;
  fieldOutlines?: boolean;
}
/** All V2 entry points use the same recipe fallback for old projects and hidden styles. */
export function settingsComposition(settings: V2Settings) {
  return withoutHiddenStyle(settings.appearance?.composition) ?? presetComposition(MAP_STYLES[settings.options.style]?.defaultPreset ?? 'parchment');
}

/** The one place that turns settings + retained products into a resolved appearance (call per change, never per frame). */
export function resolveSettingsAppearance(settings: V2Settings, world: World | undefined, target: RenderTarget, flags?: ResolveFlags & { buildingDetail?: RoofMode }): ResolvedAppearance {
  const o = settings.options;
  // V2 always renders a composition; a project without one starts from the preset of its map style.
  const appearance = { style: o.style, ...settings.appearance, composition: settingsComposition(settings) };
  if (target !== 'export') {
    const { trees3d, treeDistance } = machineViewDefaults(machineDecision().tier);
    appearance.city = { trees3d, treeDistance, ...appearance.city };
  }
  // The land-use painters (2D canvas, SVG export, legend) read the shared value; the recipe is its source of truth.
  setLanduseForestTone(appearance.composition.vegetation.forestTone);
  const effectiveQuality = target === 'export' ? 'full' : getDisplayQuality();
  const resolved = resolveStyle(appearance, { mapStyle: o.style, contours: o.contours, landuse: o.landuse, labels: o.labels, legend: o.legend, forest: settings.terrain?.forest }, worldCapabilities(world), target, {
    buildingDetail: getBuildingDetailPreference(),
    ...flags,
    effectiveQuality,
    biome: displayBiomeName(settings, world),
  });
  return flags?.buildingDetail ? { ...resolved, houseDetail: flags.buildingDetail } : resolved;
}
/** Classic-renderer / export display options derived from the resolved cartography. */
export function resolvedDisplayOptions(r: ResolvedAppearance): V2ExportDisplay {
  const c = r.cartography,
    outlines = !!GROUND_STYLES[r.composition.variant].exportFieldOutlines;
  return {
    ...(r.palette.colors ? { colors: r.palette.colors } : {}),
    buildings: r.city.visible,
    layers: { roads: c.roads },
    style: r.palette.mapStyle,
    contours: r.ground.contours,
    text: r.composition.text,
    landuse: c.landuse,
    labels: c.labels,
    legend: c.legend,
    cartouche: c.cartouche,
    painted: c.painted,
    vegetation: r.vegetation.symbols,
    ...(outlines && !r.ground.layers.relief ? { raster: false } : {}),
    fieldOutlines: outlines && (c.landuse || r.composition.landuse.rural === 'outlines') && r.composition.landuse.classes.field,
  };
}
/** Export starts from the same persisted preferences as the viewer, including explicit false values. */
export function appearanceDisplayOptions(settings: V2Settings, world?: World): V2ExportDisplay {
  return resolvedDisplayOptions(resolveSettingsAppearance(settings, world, 'export'));
}
/** Apply the captured display options to an SVG export request. */
export function svgOptionsForDisplay(options: RenderOptions, display: Partial<V2ExportDisplay>, brushes?: BrushSources): RenderOptions {
  const result = { ...options };
  for (const key of ['text', 'style', 'colors', 'buildings', 'contours', 'landuse', 'labels', 'legend', 'cartouche', 'vegetation', 'semanticLegend', 'raster', 'fieldOutlines'] as const) if (display[key] !== undefined) Object.assign(result, { [key]: display[key] });
  result.layers = { ...display.layers, ...options.layers };
  if (display.painted !== undefined) {
    result.brushes = display.painted ? (brushes ?? options.brushes) : undefined;
    if (display.painted && !result.brushes) throw new Error('Painted textures are still loading.');
  }
  return result;
}
