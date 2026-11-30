import { DEFAULT_FANTASY_OPTIONS } from '../../../../rust/bridge/fantasyPainting';
import { DEFAULT_FOREST_SETTINGS } from '../../../../rust/bridge/terrainForest';
import {
  buildingsAndRoadsOnly,
  withoutUrbanPlan,
  URBAN_PLAN_LAYERS,
  type AppearanceBase,
  type AppearanceInput,
  type CartographyComponent,
  type CityComponent,
  type CityGround,
  type GroundComponent,
  type Incompatibility,
  type PaletteComponent,
  type PassKeys,
  type RenderCapabilities,
  type RenderPath,
  type RenderTarget,
  type ResolveFlags,
  type ResolvedAppearance,
  type VegetationComponent,
} from '../appearanceRecipe';
import type { CityLayers } from '../city/model/contract';
import { COAST_WAVES_DEFAULT, LAND_KINDS, contourDrawOf, crownDetailOf, presetComposition, townPlanOf, townPlanSwitches, type BuildingLook, type CompositionRecipe, type Limitation, type ResolvedComposition, type TownPlan, type VegetationLook } from '../composition';
import type { RenderColors } from '../customColors';
import type { DiagnosticId } from '../displayDiagnostics';
import { isMapStyle } from '../styles';
import { DEFAULT_TERRAIN_LIGHTING, DEFAULT_TERRAIN_LAYERS } from '../terrainLighting';
import { styleTraits, type StyleTraits, type TerrainStyle } from '../terrainStyle';
import { DEFAULT_ROOF_MODE } from '../roofMode';
import { GROUND_STYLES, STYLE_SPECS } from './index';
import { BUILDING_PRESENTATION, DEFAULT_CITY, DEFAULT_CITY_LAYERS, LEGACY_3D_CITY, LEGACY_3D_LAYERS, PRESET_DEFAULTS } from './defaults';
import type { LandKind } from '../../gen/types';

const townPlanLayers = (t: TownPlan): Pick<CityLayers, 'quarters' | 'blocks' | 'parcels' | 'parcelOverlay'> => ({ quarters: t.districts, blocks: t.blocks, parcels: t.parcels, parcelOverlay: t.parcels });

const effectiveVariant = (c: CompositionRecipe, underdark = false): TerrainStyle => (!underdark && !STYLE_SPECS[c.ground.look].dayOnly && c.effects.ambience === 'night' && styleTraits(c.ground.variant).family === 'map' ? 'night' : c.ground.variant);
/** `painted` on an Illustrated ground is the ground's own forest brushes, never the overlay's. */
const overlayPainted = (look: VegetationLook, traits: StyleTraits): boolean => look === 'painted' && !traits.fantasy;
const vectorVegetation = (look: VegetationLook, traits: StyleTraits): boolean => look === 'symbols' || overlayPainted(look, traits);

/** Whether a brush-enabled paper ground can take over the woods from the overlay. */
export function paperWoodsEnabled(r: ResolvedAppearance, landuse?: boolean): boolean {
  return !!GROUND_STYLES[r.ground.style].groundWoods && !r.underdark && r.vegetation.symbols === 'canopy' && r.composition.vegetation.look === 'symbols' && r.cartography.landuse && landuse !== false;
}

/** The low-level appearance a recipe stands for. Advanced fields not driven by the recipe stay as they are. */
export function applyComposition(a: AppearanceInput, c: CompositionRecipe, underdark = false): AppearanceInput {
  const variant = effectiveVariant(c, underdark),
    traits = styleTraits(variant),
    building = BUILDING_PRESENTATION[c.buildings.look];
  const look = STYLE_SPECS[c.ground.look],
    ground = GROUND_STYLES[variant];
  const { enabled: _enabled, ...forest } = a.forest ?? {};
  const { ground: _ground, ...city } = a.city ?? {};
  // The map overlay follows the ambience on any ground: day-coloured fields on a night ground would float above it.
  // Parchment woods are dense hand-drawn crowns (canopy.ts) over a soft wash, in the ink of the sheet.
  const groundVegetation = ground.vegetation ? { vegetation: ground.vegetation } : {};
  return {
    ...a,
    ...groundVegetation,
    style: isMapStyle(variant) ? variant : !underdark && c.effects.ambience === 'night' ? 'night' : traits.paperMap ? 'parchment' : a.style,
    terrainStyle: variant,
    renderer: 'bench',
    contours: look.town !== 'roads-only' && c.ground.contours,
    terrainLayers: { ...DEFAULT_TERRAIN_LAYERS, ...a.terrainLayers, relief: c.effects.relief, water: true },
    // The land-use painter is the physical look of the fields on a map ground: the semantic layer never switches it off.
    landuse: !ground.suppressPhysicalLanduse,
    painted: overlayPainted(c.vegetation.look, traits),
    forest: c.vegetation.look === 'procedural-canopy' ? forest : { ...forest, enabled: false },
    roads: c.networks.roads.visible,
    buildings: c.buildings.visible,
    labels: c.text.visible,
    legend: c.annotations.legend,
    cartouche: c.annotations.cartouche,
    // A physical ground takes physical stone, earth and roofs: parchment inks would float over it.
    city: {
      ...city,
      ...(traits.family === 'material' && !traits.paperMap ? { palette: 'terrain' as const } : {}),
      buildingStyle: building.style,
      painted: building.painted,
      groundBlend: (look.roads ?? PRESET_DEFAULTS.roads) === 'ink' ? 'classic' : 'blended',
      plan: !look.town,
      layers: { ...city.layers, ...(ground.suppressTownFills ? { domains: false, gardens: false, places: false } : {}), lotEnclosures: c.buildings.visible && !ground.suppressLotEnclosures && city.layers?.lotEnclosures !== false, ...townPlanLayers(townPlanOf(c)) },
    },
  };
}

function limitationsOf(c: CompositionRecipe, capabilities: RenderCapabilities): Limitation[] {
  const out: Limitation[] = [];
  if (STYLE_SPECS[c.ground.look].parcels && capabilities.parcels === false) out.push({ pass: 'buildings', kind: 'data', reason: 'No parcels in the retained products.' });
  if (capabilities.ruralLanduse === false) out.push({ pass: 'landuse', kind: 'data', field: 'composition.landuse.rural', reason: 'No rural land-use polygons in the retained products.' });
  if (capabilities.urbanLanduse === false) out.push({ pass: 'landuse', kind: 'data', field: 'composition.landuse.urban', reason: 'No urban land-use polygons in the retained products.' });
  if (capabilities.buildings === false) out.push({ pass: 'buildings', kind: 'data', reason: 'No buildings in the retained products.' });
  out.push(...(capabilities.limitations ?? []));
  return out;
}

/** The composition of one target. Callers without a recipe retain the neutral pass configuration. */
function resolveComposition(recipe: CompositionRecipe | undefined, traits: StyleTraits, target: RenderTarget, capabilities: RenderCapabilities, underdark: boolean): ResolvedComposition {
  const c = recipe ?? presetComposition('parchment'),
    classes = Object.fromEntries(LAND_KINDS.map(kind => [kind, c.landuse.classes?.[kind] !== false])) as Record<LandKind, boolean>;
  const look = c.vegetation.look;
  const view = STYLE_SPECS[c.ground.look],
    ground = GROUND_STYLES[c.ground.variant];
  const buildingLook: BuildingLook =
    target !== 'view3d'
      ? ground.buildings2d
        ? 'footprints'
        : 'detailed-volumes'
      : // Cadastre is a ground diagram in perspective too; other map tiers retain their 3D architecture.
        ground.buildings3d
        ? 'footprints'
        : c.buildings.look === 'footprints'
          ? 'detailed-volumes'
          : c.buildings.look;
  return Object.freeze({
    recipe: c,
    variant: recipe ? effectiveVariant(c, underdark) : c.ground.variant,
    vegetation: recipe
      ? { look, forestTone: c.vegetation.forestTone, procedural: look === 'procedural-canopy', cartographic: vectorVegetation(look, traits), painted: overlayPainted(look, traits), groundForests: look === 'painted', crownDetail: crownDetailOf(c) }
      : { look, forestTone: c.vegetation.forestTone, procedural: traits.ground3d, cartographic: traits.cartographicVegetation, painted: false, groundForests: true, crownDetail: crownDetailOf(c) },
    landuse: { rural: recipe ? c.landuse.rural : 'off', urban: recipe && view.town !== 'roads-only' ? c.landuse.urban : 'off', opacity: c.landuse.opacity, depth: c.landuse.depth, classes },
    networks: { roads: { visible: c.networks.roads.visible, look: view.roads ?? PRESET_DEFAULTS.roads, emphasis: c.networks.roads.emphasis }, water: { visible: true, look: view.water ?? PRESET_DEFAULTS.water, waves: c.networks.water.waves ?? COAST_WAVES_DEFAULT } },
    buildings: { visible: c.buildings.visible, look: buildingLook, roof: c.buildings.roof ?? DEFAULT_ROOF_MODE, meshes: recipe ? BUILDING_PRESENTATION[buildingLook].meshes : 'detailed', ...townPlanOf(c) },
    text: c.text,
    ambience: !underdark && STYLE_SPECS[c.ground.look].dayOnly ? 'day' : c.effects.ambience,
    limitations: Object.freeze(recipe ? limitationsOf(c, capabilities) : []),
  });
}

const URBAN_PLAN_LAYER_NAMES: ReadonlySet<string> = new Set(URBAN_PLAN_LAYERS);
const TERRAIN_COLOR_KEYS = ['paper', 'groundLow', 'groundHigh', 'contour', 'waterShore', 'waterDeep', 'river'] as const;
const WATER_COLOR_KEYS = new Set<string>(['waterShore', 'waterDeep', 'river']);
const GROUND_COLOR_KEYS = new Set<string>(['groundLow', 'groundHigh']);
/** Tokens the map overlay never reads once water, ground and contours belong to other passes (the legend swatches and classic urban water do read them). */
const OVERLAY_FOREIGN_COLORS = ['waterShore', 'waterDeep', 'river', 'groundLow', 'groundHigh', 'contour'];
const omit = (colors: RenderColors | undefined, tokens: readonly string[]): unknown => {
  const kept = Object.entries(colors ?? {}).filter(([token, value]) => value !== undefined && !tokens.includes(token));
  return kept.length ? Object.fromEntries(kept) : undefined;
};
const key = (...parts: unknown[]): string => JSON.stringify(parts);

function applicable(colors: RenderColors | undefined, traits: StyleTraits): RenderColors {
  if (!colors) return {};
  const out: Record<string, string> = {};
  for (const [token, value] of Object.entries(colors)) {
    if (value === undefined || (WATER_COLOR_KEYS.has(token) && !traits.customWaterColors) || (GROUND_COLOR_KEYS.has(token) && !traits.customGroundColors)) continue;
    out[token] = value;
  }
  return out;
}

/** Resolve a style and its recipe for one render target. The input carries the map palette and any ground variant or recipe overrides. */
export function resolveStyle(appearance: AppearanceInput | undefined, base: AppearanceBase, capabilities: RenderCapabilities, target: RenderTarget, flags: ResolveFlags = {}): ResolvedAppearance {
  const underdark = (flags.biome ?? capabilities.biome) === 'underdark';
  // A composition owns its plan drawing. Keep only physical layer overrides from the saved project.
  const configured = appearance?.composition && appearance.city?.layers ? { ...appearance, city: { ...appearance.city, layers: Object.fromEntries(Object.entries(appearance.city.layers).filter(([layer]) => !URBAN_PLAN_LAYER_NAMES.has(layer))) } } : appearance;
  const a = configured?.composition ? applyComposition(configured, configured.composition, underdark) : configured,
    preview = !!flags.preview;
  const mapStyle = a?.style ?? base.mapStyle,
    styleId = a?.terrainStyle ?? mapStyle,
    traits = styleTraits(styleId);
  const spec = GROUND_STYLES[styleId],
    look = appearance?.composition?.ground.look,
    roadsOnly = spec.town === 'roads-only' || (look !== undefined && STYLE_SPECS[look].town === 'roads-only');
  const diagnostic: DiagnosticId | 'none' = preview ? 'elevation' : (a?.diagnostic ?? 'none');
  const groundStyle: TerrainStyle = diagnostic === 'elevation' ? 'copernicus' : styleId,
    groundTraits = styleTraits(groundStyle);
  const path: RenderPath = spec.path
    ? spec.path
    : preview
      ? 'composite'
      : a?.renderer === 'classic'
        ? 'classic'
        : a?.renderer === 'bench'
          ? 'composite'
          : // A style picked in the terrain look selector (terrainStyle) is drawn by the composite renderer, map palettes included.
            a?.terrainStyle !== undefined || traits.family !== 'map' || diagnostic !== 'none' || capabilities.nativeCities
            ? 'composite'
            : 'classic';

  // Global effects live in the recipe; a caller without one keeps the neutral defaults.
  const effects = appearance?.composition?.effects;
  const ground: GroundComponent = {
    style: groundStyle,
    traits: groundTraits,
    lighting: { ...DEFAULT_TERRAIN_LIGHTING, ...effects?.lighting },
    season: effects?.season ?? PRESET_DEFAULTS.season,
    calendar: { ...effects?.calendar },
    layers: { ...DEFAULT_TERRAIN_LAYERS, ...a?.terrainLayers, water: a?.terrainLayers?.water ?? true },
    contours: !roadsOnly && (a?.contours ?? base.contours ?? true),
    lakes: a?.lakes ?? true,
    oxbows: a?.oxbows ?? true,
  };
  const unified = a?.unifiedDefaults === true,
    legacy3d = !unified && target === 'view3d';
  // Previously the classic 2D canvas drew classic vegetation symbols by default; export and composite used the canopy.
  const symbols = a?.vegetation ?? (!unified && target === 'view2d' && path === 'classic' ? 'classic' : 'canopy');
  const forest = { ...a?.forest };
  const composition = resolveComposition(appearance?.composition, traits, target, capabilities, underdark);
  const vegetation: VegetationComponent = {
    representation: composition.vegetation.procedural ? 'material' : symbols,
    symbols,
    forest,
    forestSettings: { ...DEFAULT_FOREST_SETTINGS, ...base.forest, ...forest },
    fantasy: { ...DEFAULT_FANTASY_OPTIONS, followLanduse: false, ...a?.fantasy, forests: composition.vegetation.groundForests },
  };
  const terrainColors = a?.colors && (Object.fromEntries(TERRAIN_COLOR_KEYS.map(token => [token, a.colors![token]])) as RenderColors);
  // The flat map styles own their building ink; material colours remain per house.
  const flatBuildings = spec.buildings2d === 'flat';
  const houseColors = spec.buildingInk ? { ...a?.colors, ...spec.buildingInk } : a?.colors;
  const palette: PaletteComponent = { mapStyle, colors: houseColors, terrainColors, applicableColors: applicable(a?.colors, groundTraits) };
  const cartography: CartographyComponent = {
    landuseForestTone: composition.vegetation.forestTone,
    roads: a?.roads ?? true,
    landuse: a?.landuse ?? base.landuse ?? true,
    labels: preview ? false : (a?.labels ?? base.labels ?? true),
    legend: a?.legend ?? base.legend ?? false,
    cartouche: a?.cartouche ?? false,
    painted: a?.painted ?? false,
    rural: Object.freeze({ visiblePaddocks: a?.rural?.visiblePaddocks ?? false, concreteFieldBoundaries: a?.rural?.concreteFieldBoundaries ?? false }),
  };
  const c = a?.city;
  const city: CityComponent = {
    visible: a?.buildings ?? true,
    textured: a?.textured ?? false,
    view: c?.view ?? (legacy3d ? LEGACY_3D_CITY.view : DEFAULT_CITY.view),
    palette: c?.palette ?? (legacy3d ? LEGACY_3D_CITY.palette : DEFAULT_CITY.palette),
    buildingStyle: c?.buildingStyle ?? DEFAULT_CITY.buildingStyle,
    diagnostic: c?.diagnostic ?? DEFAULT_CITY.diagnostic,
    layers: { ...(legacy3d ? LEGACY_3D_LAYERS : DEFAULT_CITY_LAYERS), ...c?.layers },
    groundBlend: c?.groundBlend ?? DEFAULT_CITY.groundBlend,
    painted: c?.painted ?? (traits.paintedCityByDefault || styleTraits(c?.ground ?? '').paintedCityByDefault),
    opacity: c?.opacity ?? (legacy3d ? LEGACY_3D_CITY.opacity : DEFAULT_CITY.opacity),
    width: c?.width ?? DEFAULT_CITY.width,
    ground: c?.ground ?? (traits.ground3d ? (styleId as CityGround) : 'map'),
    plan: !roadsOnly && (c?.plan ?? DEFAULT_CITY.plan),
    colors: c?.colors ?? (c?.diagnostic === 'uses' ? 'uses' : DEFAULT_CITY.colors),
    exaggeration: c?.exaggeration ?? DEFAULT_CITY.exaggeration,
    refinement: c?.refinement ?? DEFAULT_CITY.refinement,
    trees3d: c?.trees3d ?? DEFAULT_CITY.trees3d,
    treeDistance: c?.treeDistance ?? DEFAULT_CITY.treeDistance,
    groundShaping: c?.groundShaping ?? DEFAULT_CITY.groundShaping,
    terraces: c?.terraces ?? DEFAULT_CITY.terraces,
    readableGardens: (c?.readableGardens ?? DEFAULT_CITY.readableGardens) && townPlanSwitches(composition.recipe.ground.look).includes('parcels'),
  };

  if (roadsOnly) city.layers = buildingsAndRoadsOnly(city.layers);
  else if (!city.plan) city.layers = withoutUrbanPlan(city.layers);

  if (target !== 'view3d') {
    city.buildingStyle = flatBuildings ? 'silhouette' : 'cartographic';
    city.painted = !flatBuildings;
  } else if (composition.buildings.meshes === 'none') {
    city.buildingStyle = 'silhouette';
    city.painted = false;
    city.view = 'buildings';
  } else if (appearance?.composition?.buildings.look === 'footprints') {
    city.buildingStyle = 'cartographic';
  }

  const incompatibilities: Incompatibility[] = [];
  const reject = (field: string, reason: string): void => {
    incompatibilities.push({ field, reason });
  };
  for (const token of Object.keys(a?.colors ?? {})) {
    if (WATER_COLOR_KEYS.has(token) && !groundTraits.customWaterColors) reject(`colors.${token}`, 'This ground draws its water from its own material.');
    else if (GROUND_COLOR_KEYS.has(token) && !groundTraits.customGroundColors) reject(`colors.${token}`, 'This ground colours itself from its material.');
  }
  if (cartography.painted && capabilities.paintedTextures === false) reject('painted', 'Painted textures are not available.');
  if (diagnostic !== 'none' && path === 'classic') reject('diagnostic', 'Diagnostics need the composite renderer.');
  if (target === 'view3d') {
    if (diagnostic !== 'none') reject('diagnostic', 'Diagnostics are 2D overlays.');
  }

  const keys: PassKeys = {
    terrainLook: key(
      underdark,
      ground.style,
      pick(palette.applicableColors, ['paper', 'contour', 'groundLow', 'groundHigh', 'waterShore', 'waterDeep', 'river']),
      ground.lighting,
      ground.season,
      ground.calendar,
      ground.layers.relief,
      ground.layers.hypsometry,
      ground.layers.frame,
      ground.contours,
      composition.ambience,
      composition.networks.water.look,
      composition.networks.water.waves,
      composition.vegetation.crownDetail,
    ),
    terrainBase: key(ground.style, ground.layers.relief, groundTraits.fantasy ? vegetation.fantasy : 0),
    // The date reaches the water pass through its drawn regime only (passKeys, waterRegime.ts drawnWaterKey).
    water: key(ground.style, pick(palette.applicableColors, ['waterShore', 'waterDeep', 'river']), ground.layers.water, ground.lakes, ground.oxbows, composition.networks.water, diagnostic, diagnostic === 'res-potential' ? (a?.resourcePotential ?? 'arable') : null),
    forest: key(vegetation.forest, groundTraits.forestClearingProfile, groundTraits.forestBrushes, ground.layers.water),
    cartography: key(
      mapStyle,
      capabilities.nativeCities && !cartography.legend ? omit(a?.colors, OVERLAY_FOREIGN_COLORS) : a?.colors,
      ground.style,
      cartography.roads,
      composition.networks.roads.look,
      cartography.landuse,
      cartography.painted,
      vegetation.symbols,
      composition.vegetation.cartographic,
      city.visible,
      cartography.landuseForestTone,
      contourDrawOf(composition.recipe),
      cartography.rural,
    ),
    overlays: key(composition.text, cartography.labels, cartography.legend, cartography.cartouche),
    roads: key(composition.networks.roads.emphasis),
    semantic: key(composition.landuse),
    city: key(underdark, city, houseColors, composition.ambience, composition.buildings.roof),
  };
  const result: ResolvedAppearance = {
    target,
    underdark,
    quality: target === 'export' ? 'full' : (appearance?.composition?.quality ?? 'full'),
    path,
    styleId,
    traits,
    ground: Object.freeze(ground),
    vegetation: Object.freeze(vegetation),
    palette: Object.freeze(palette),
    cartography: Object.freeze(cartography),
    city: Object.freeze(city),
    composition,
    diagnostic,
    resourcePotential: a?.resourcePotential ?? 'arable',
    incompatibilities: Object.freeze(incompatibilities),
    keys: Object.freeze(keys),
  };
  return Object.freeze(result);
}
function pick(colors: RenderColors, tokens: readonly string[]): unknown[] {
  return tokens.map(token => (colors as Record<string, string | undefined>)[token]);
}
