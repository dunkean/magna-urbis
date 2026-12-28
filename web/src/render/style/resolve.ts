import { DEFAULT_FANTASY_OPTIONS } from '../../../../rust/bridge/fantasyPainting';
import { climateZoneOf } from '../../../../rust/bridge/terrainClimate';
import { DEFAULT_FOREST_SETTINGS } from '../../../../rust/bridge/terrainForest';
import { calendarSeason } from '../../../../rust/bridge/terrainRenderV2Zones';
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
  type RenderTarget,
  type ResolvedAppearance,
  type VegetationComponent,
} from '../appearanceRecipe';
import type { CityLayers } from '../city/model/contract';
import { climatePalette } from '../biomes';
import {
  COAST_WAVES_DEFAULT,
  LAND_KINDS,
  contourDrawOf,
  groundVariants,
  lookOfVariant,
  presetComposition,
  townPlanOf,
  townPlanSwitches,
  type BuildingLook,
  type CompositionRecipe,
  type Limitation,
  type ResolvedComposition,
  type TownPlan,
  type VegetationLook,
} from '../composition';
import { applyRenderColors, type RenderColors } from '../customColors';
import type { DiagnosticId } from '../displayDiagnostics';
import { forestLandPaint } from '../landuseForestTone';
import { seasonPaint, snowTerms } from '../seasonPalette';
import { hexToRgb, isMapStyle } from '../styles';
import { DEFAULT_TERRAIN_LIGHTING, DEFAULT_TERRAIN_LAYERS } from '../terrainLighting';
import { styleTraits, type StyleTraits, type TerrainStyle } from '../terrainStyle';
import { treeMix } from '../treeSpecies';
import { DEFAULT_ROOF_MODE, type RoofMode } from '../roofMode';
import type { LightDetail } from './spec';
import type { ResolvedDisplayQuality } from '../displayQuality';
import { GROUND_STYLES, MAP_STYLES, STYLE_SPECS } from './index';
import { BUILDING_PRESENTATION, DEFAULT_CITY, DEFAULT_CITY_LAYERS, DEFAULT_RIVER_INK, PRESET_DEFAULTS } from './defaults';
import { ambienceLook } from './ambience';
import { cityPaletteLook } from './cityPalette';
import { elevationRamp } from './styles/copernicus';
import { prepareSatelliteTerrain } from './styles/satellite';
import { isUnderdarkBiome } from '../../gen/biomes';
import { validateGroundParams } from '../ground/paramRegistry';
import type { GroundParamOverrides, GroundParamValue } from '../ground/params';
import { MATERIAL_RECIPE_VERSION, type ResolveStyleFlags, type ResolvedStyle, type ResolvedStyleStack, type StyleMaterialRecipe, type MaterialModule, type MaterialRecipe, type MaterialWorldInputs, type PassDraft } from './spec';
import { passKinds } from './layerKinds';
import type { LandKind } from '../../gen/types';

const townPlanLayers = (t: TownPlan): Pick<CityLayers, 'quarters' | 'blocks' | 'parcels' | 'parcelOverlay'> => ({ quarters: t.districts, blocks: t.blocks, parcels: t.parcels, parcelOverlay: t.parcels });

const effectiveVariant = (c: CompositionRecipe, underdark = false): TerrainStyle => (!underdark && !STYLE_SPECS[c.ground.look].dayOnly && c.effects.ambience === 'night' && styleTraits(c.ground.variant).family === 'map' ? 'night' : c.ground.variant);
/** `painted` on an Illustrated ground is the ground's own forest brushes, never the overlay's. */
const overlayPainted = (look: VegetationLook, traits: StyleTraits): boolean => look === 'painted' && !traits.fantasy;
const vectorVegetation = (look: VegetationLook, traits: StyleTraits): boolean => look === 'symbols' || overlayPainted(look, traits);

/** Whether the houses of a style can take other colours: a flat plan has the few tones of its own sheet. */
export const takesHouseColours = (look: CompositionRecipe['ground']['look']): boolean => !STYLE_SPECS[look].flatTown && STYLE_SPECS[look].town !== 'roads-only' && !cityPaletteLook(GROUND_STYLES[groundVariants(look)[0]].cityPalette).footprints;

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
    contours: c.ground.contours,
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
      ...(c.buildings.palette && takesHouseColours(c.ground.look) ? { palette: c.buildings.palette } : ground.cityPalette ? { palette: ground.cityPalette } : traits.family === 'material' && !traits.paperMap ? { palette: 'terrain' as const } : {}),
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
function resolveComposition(recipe: CompositionRecipe | undefined, traits: StyleTraits, target: RenderTarget, capabilities: RenderCapabilities, underdark: boolean, roof: RoofMode): ResolvedComposition {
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
      : // Styles with a flat 3D plan drape their footprints over the terrain.
        ground.buildings3d
        ? 'footprints'
        : c.buildings.look === 'footprints'
          ? 'detailed-volumes'
          : c.buildings.look;
  return Object.freeze({
    recipe: c,
    variant: recipe ? effectiveVariant(c, underdark) : c.ground.variant,
    vegetation: recipe
      ? { look, forestTone: c.vegetation.forestTone, procedural: look === 'procedural-canopy', cartographic: vectorVegetation(look, traits), painted: overlayPainted(look, traits), groundForests: look === 'painted' }
      : { look, forestTone: c.vegetation.forestTone, procedural: traits.ground3d, cartographic: traits.cartographicVegetation, painted: false, groundForests: true },
    landuse: { rural: recipe ? c.landuse.rural : 'off', urban: recipe && view.town !== 'roads-only' ? c.landuse.urban : 'off', opacity: c.landuse.opacity, depth: c.landuse.depth, classes },
    networks: { roads: { visible: c.networks.roads.visible, look: view.roads ?? PRESET_DEFAULTS.roads, emphasis: c.networks.roads.emphasis }, water: { visible: true, look: view.water ?? PRESET_DEFAULTS.water, waves: c.networks.water.waves ?? COAST_WAVES_DEFAULT } },
    buildings: { visible: c.buildings.visible, look: buildingLook, roof, edges: c.buildings.edges ?? false, meshes: recipe ? BUILDING_PRESENTATION[buildingLook].meshes : 'detailed', ...townPlanOf(c) },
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
export function resolveStyle(appearance: AppearanceInput | undefined, base: AppearanceBase, capabilities: RenderCapabilities, target: RenderTarget, flags: ResolveStyleFlags = {}): ResolvedStyle {
  const underdark = isUnderdarkBiome(flags.biome ?? capabilities.biome);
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

  // Global effects live in the recipe; a caller without one keeps the neutral defaults.
  const effects = appearance?.composition?.effects;
  const ground: GroundComponent = {
    style: groundStyle,
    traits: groundTraits,
    lighting: { ...DEFAULT_TERRAIN_LIGHTING, ...effects?.lighting },
    season: effects?.season ?? PRESET_DEFAULTS.season,
    calendar: { ...effects?.calendar },
    layers: { ...DEFAULT_TERRAIN_LAYERS, ...a?.terrainLayers, water: a?.terrainLayers?.water ?? true },
    contours: a?.contours ?? base.contours ?? true,
    lakes: a?.lakes ?? true,
    oxbows: a?.oxbows ?? true,
  };
  const unified = a?.unifiedDefaults === true;
  const symbols = a?.vegetation ?? (!unified && target === 'view2d' && !appearance?.composition && a?.terrainStyle === undefined && traits.family === 'map' && !capabilities.nativeCities ? 'classic' : 'canopy');
  const forest = { ...a?.forest };
  const quality = qualityOf(target, flags),
    preset = STYLE_SPECS[look ?? lookOfVariant(styleId)],
    roof = quality === 'light' && !flags.fullTownAtLight ? 'minimal' : (flags.buildingDetail ?? preset.buildingDetail ?? DEFAULT_ROOF_MODE);
  const composition = resolveComposition(appearance?.composition, traits, target, capabilities, underdark, roof);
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
  const houseColors = spec.roadInk ? { ...spec.roadInk, ...spec.buildingInk, ...a?.colors } : spec.buildingInk ? { ...a?.colors, ...spec.buildingInk } : a?.colors;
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
  const perspective = !unified && target === 'view3d' ? DEFAULT_CITY.perspective : undefined;
  const city: CityComponent = {
    visible: a?.buildings ?? true,
    textured: a?.textured ?? false,
    view: c?.view ?? perspective?.view ?? DEFAULT_CITY.view,
    palette: c?.palette ?? spec.cityPalette ?? perspective?.palette ?? DEFAULT_CITY.palette,
    buildingStyle: c?.buildingStyle ?? DEFAULT_CITY.buildingStyle,
    diagnostic: c?.diagnostic ?? DEFAULT_CITY.diagnostic,
    layers: { ...DEFAULT_CITY_LAYERS, domains: perspective?.domains ?? DEFAULT_CITY_LAYERS.domains, ...c?.layers },
    groundBlend: c?.groundBlend ?? DEFAULT_CITY.groundBlend,
    painted: c?.painted ?? (traits.paintedCityByDefault || styleTraits(c?.ground ?? '').paintedCityByDefault),
    opacity: c?.opacity ?? perspective?.opacity ?? DEFAULT_CITY.opacity,
    width: c?.width ?? DEFAULT_CITY.width,
    ground: c?.ground ?? (traits.ground3d ? (styleId as CityGround) : 'map'),
    plan: !roadsOnly && (c?.plan ?? DEFAULT_CITY.plan),
    colors: c?.colors ?? (c?.diagnostic === 'uses' ? 'uses' : DEFAULT_CITY.colors),
    exaggeration: c?.exaggeration ?? DEFAULT_CITY.exaggeration,
    refinement: c?.refinement ?? DEFAULT_CITY.refinement,
    // The Painted map's woods stand as atlas sprites in the tilted view (render/world/paintedTrees3d.ts), like the modelled trees.
    trees3d: c?.trees3d ?? DEFAULT_CITY.trees3d,
    treeDistance: c?.treeDistance ?? DEFAULT_CITY.treeDistance,
    treesLock: c?.treesLock ?? DEFAULT_CITY.treesLock,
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
  if (target === 'view3d') {
    if (diagnostic !== 'none') reject('diagnostic', 'Diagnostics are 2D overlays.');
  }

  const keys: PassKeys = {
    terrainLook: key(
      underdark,
      ground.style,
      pick(palette.applicableColors, ['paper', 'groundLow', 'groundHigh', 'waterShore', 'waterDeep', 'river']),
      ground.lighting,
      ground.season,
      ground.calendar,
      ground.layers.relief,
      ground.layers.hypsometry,
      composition.ambience,
      composition.networks.water.look,
      composition.networks.water.waves,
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
      cartography.rural,
    ),
    overlays: key(composition.text, cartography.labels, cartography.legend, cartography.cartouche),
    roads: key(composition.networks.roads.emphasis),
    semantic: key(composition.landuse),
    city: key(underdark, city, omit(houseColors, ['contour']), composition.ambience, composition.buildings.roof, composition.buildings.edges),
  };
  const result: ResolvedAppearance = {
    target,
    underdark,
    quality,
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
  return Object.freeze({ ...result, stack: resolveStack(result, appearance, capabilities, flags) });
}
function pick(colors: RenderColors, tokens: readonly string[]): unknown[] {
  return tokens.map(token => (colors as Record<string, string | undefined>)[token]);
}

function materialModules(recipe: StyleMaterialRecipe): MaterialModule[] {
  switch (recipe.kind) {
    case 'physical': {
      const modules: MaterialModule[] = ['relief', 'land', 'climate', 'occupation', 'snow'];
      if (recipe.diagnostic) modules.push('diagnostic');
      if (recipe.land !== 'zoned') modules.push(recipe.land);
      if (recipe.forest.floor || recipe.forest.crowns) modules.push('forest');
      if (recipe.forest.brushes) modules.push('brushes');
      if (recipe.paper) modules.push('paper');
      if (recipe.water) modules.push('water');
      if (recipe.cavern) modules.push('cavern');
      return modules;
    }
    case 'paper': {
      const modules: MaterialModule[] = ['paper'];
      if (recipe.paper.shade) modules.push('relief', 'hillshade');
      if (recipe.paper.ramp.length) modules.push('hypsometry');
      if (recipe.symbols) modules.push('symbols');
      if (recipe.cavern) modules.push('cavern');
      return modules;
    }
    case 'illustration':
      return recipe.wash ? ['relief', 'paper', 'climate', 'brushes'] : ['paper'];
    case 'paintedMap':
      return ['painted-map', 'relief', ...(recipe.relief ? (['hillshade'] as const) : []), 'occupation', ...(recipe.forest ? (['forest'] as const) : []), ...(recipe.water ? (['water'] as const) : [])];
    case 'elevation':
      return ['relief', 'hypsometry'];
  }
}

/** Light drops these everywhere; a style adds its own (PresetSpec.light). */
const LIGHT_DETAIL: LightDetail = { simpleRoads: true, boxes: true, trees: false };
/** The quality a target draws at: exports and captures always full. */
const qualityOf = (target: RenderTarget, flags: ResolveStyleFlags): ResolvedDisplayQuality => (target === 'export' ? 'full' : (flags.effectiveQuality ?? 'full'));

function resolveStack(r: ResolvedAppearance, a: AppearanceInput | undefined, capabilities: RenderCapabilities, flags: ResolveStyleFlags): ResolvedStyleStack {
  const { target, ground, vegetation, cartography, city } = r;
  const biome = flags.biome ?? capabilities.biome;
  const underdark = isUnderdarkBiome(biome);
  const configured = a?.composition;
  const requestedVariant = configured?.ground.variant ?? r.styleId;
  const nightSelection = GROUND_STYLES[requestedVariant].selectAsNight;
  const look = nightSelection ?? configured?.ground.look ?? lookOfVariant(requestedVariant);
  const preset = STYLE_SPECS[look];
  const fallback = configured ?? presetComposition(look);
  const requestedAmbience = nightSelection ? 'night' : fallback.effects.ambience;
  const ambience = preset.dayOnly && !underdark ? 'day' : requestedAmbience;
  const variant = nightSelection ? preset.variants[0] : requestedVariant;
  const effectiveVariant = r.diagnostic === 'elevation' ? ground.style : ambience === 'night' && !underdark && styleTraits(variant).family === 'map' ? 'night' : variant;
  const spec = GROUND_STYLES[effectiveVariant];
  const { traits } = spec.definition;
  const changedLook = !configured || look !== configured.ground.look;
  const c = changedLook ? resolveComposition({ ...fallback, ground: { ...fallback.ground, look, variant } }, traits, target, capabilities, underdark, r.composition.buildings.roof) : r.composition;
  const requested = flags.effectiveQuality ?? 'full',
    effective = r.quality;
  const detail = effective === 'light' ? { ...LIGHT_DETAIL, ...preset.light } : undefined;
  const grade = ambienceLook(ambience),
    moonlight = traits.family === 'material' && grade.moonlight && !underdark;
  const colors = applicable(a?.colors, traits);
  const authored = spec.definition;
  const groundPalette = applyRenderColors(authored.water === authored.palette.water ? authored.palette : { ...authored.palette, water: authored.water }, colors);
  const palette = traits.family === 'map' || traits.paperMap || spec.paintedMap ? groundPalette : applyRenderColors(MAP_STYLES[ambience === 'night' && !underdark ? 'night' : r.palette.mapStyle].definition.palette, r.palette.colors);
  const relief = configured ? ground.layers.relief : (a?.terrainLayers?.relief ?? preset.relief ?? ground.layers.relief);
  const season = Object.freeze({ ...(biome ? { biome } : {}), date: ground.season, calendar: Object.freeze({ ...ground.calendar }) });
  // A paper or Painted map style may fix its own season (GroundSpec.fixedSeason); every other ground follows the map's.
  if (spec.fixedSeason !== undefined && !(spec.fixedSeason >= 0 && spec.fixedSeason <= 1)) throw new Error(`styles/${spec.definition.id}.ts: fixedSeason must be a year fraction in 0..1`);
  const styleSeason = spec.fixedSeason === undefined ? season : Object.freeze({ ...season, date: spec.fixedSeason });
  const paper = Object.freeze({ color: groundPalette.paper, ramp: (relief || traits.paperMap) && ground.layers.hypsometry ? groundPalette.hypso : [], shade: relief ? groundPalette.shade : 0, grain: groundPalette.grain, hatch: relief ? groundPalette.hatch : 0 });

  const physical = spec.physical;
  const brushes = physical?.kind === 'multiscale' && physical.brushes;
  const forestVisible = (c.vegetation.procedural || brushes) && vegetation.forestSettings.enabled;
  const crowns = forestVisible && relief && detail?.crowns !== false;
  const paperSymbols = !underdark && cartography.landuse && c.landuse.classes.forest !== false && c.vegetation.look === 'symbols' && detail?.groundSymbols !== false ? spec.paperSymbols : undefined;
  const woods = c.vegetation.cartographic && !paperSymbols && !underdark && effectiveVariant !== 'night' && detail?.groundSymbols !== false;
  const water = c.networks.water;
  const waterVisible = (a?.terrainLayers?.water ?? ground.layers.water) || traits.waterAlwaysDrawn;
  const freshwaterInMaterial = waterVisible && traits.family === 'material' && water.look === 'natural';
  const seaInMaterial = freshwaterInMaterial && (traits.seaInMaterial || !traits.paperMap);
  const materialWater = freshwaterInMaterial
    ? Object.freeze({
        sea: seaInMaterial,
        lakes: ground.lakes,
        oxbows: ground.oxbows,
        width: traits.physicalRiverWidth ? ('physical' as const) : spec.thinnedRiverThreads ? ('thinned' as const) : ('cartographic' as const),
        waves: seaInMaterial && water.waves,
        ramp: groundPalette.water,
        ...(traits.customWaterColors || spec.paintedMap ? { river: groundPalette.riverFill } : {}),
        ...(traits.customWaterColors || spec.riverInk ? { ink: spec.riverInk ?? DEFAULT_RIVER_INK } : {}),
      })
    : undefined;

  const groundParams = mergedGroundParams(spec.groundParams, configured?.groundParams);
  let material: StyleMaterialRecipe;
  if (spec.paintedMap) {
    material = Object.freeze({ kind: 'paintedMap', paint: spec.paintedMap, forest: forestVisible, relief, season: styleSeason, water: materialWater, ...(groundParams && { params: validateGroundParams(spec.definition.id, 'paintedMap', groundParams) }) });
  } else if (traits.family === 'material') {
    material = Object.freeze({
      kind: 'physical',
      land: physical?.kind === 'neural' || physical?.kind === 'multiscale' ? physical.kind : 'zoned',
      ...(physical?.kind === 'diagnostic' ? { diagnostic: physical.channel } : {}),
      relief,
      season,
      forest: Object.freeze({ floor: forestVisible, crowns, brushes: crowns && brushes }),
      ...(physical?.kind === 'paperWash' ? { paper } : {}),
      ...(materialWater ? { water: materialWater } : {}),
      ...(underdark && biome ? { cavern: biome } : {}),
    });
  } else if (traits.fantasy) {
    // The wash and foreground artwork retain their pigments over the tinted paper.
    const tint = grade.illustrationTint && hexToRgb(grade.illustrationTint);
    const paper = tint
      ? `#${hexToRgb(groundPalette.paper)
          .map((channel, i) =>
            Math.round((channel * tint[i]) / 255)
              .toString(16)
              .padStart(2, '0'),
          )
          .join('')}`
      : groundPalette.paper;
    material = Object.freeze({ kind: 'illustration', paper, ...(relief ? { wash: Object.freeze({ atlas: traits.fantasy, season }) } : {}) });
  } else if (traits.elevation) {
    material = Object.freeze({ kind: 'elevation', ramp: elevationRamp });
  } else {
    const sheet = applyRenderColors(climatePalette(authored.palette, biome), colors);
    const wash = paperSymbols ? forestLandPaint(sheet, c.vegetation.forestTone) : undefined;
    const cavern = underdark ? (spec.mapDrawing?.cavernRock ?? { color: '#111116', minerals: 'natural' as const }) : undefined;
    material = Object.freeze({
      kind: 'paper',
      paper: Object.freeze({ ...paper, color: sheet.paper, ramp: paper.ramp.length ? sheet.hypso : [] }),
      ...(paper.hatch || (relief && !underdark && spec.paperMountains) ? { hatchInk: sheet.ink } : {}),
      ...(relief && !underdark && spec.paperMountains && { mountains: Object.freeze({ zones: spec.paperMountains, ...(biome ? { biome } : {}) }) }),
      ...(wash &&
        paperSymbols && {
          symbols: Object.freeze({
            fill: paperSymbols.fill ?? sheet.treeFill,
            ink: paperSymbols.ink ?? sheet.treeInk,
            wash: wash.color,
            washOpacity: wash.alpha,
            density: paperSymbols.density,
            seasonal: spec.mapDrawing?.plantInk !== 'monochrome',
            season: styleSeason,
            ...(paperSymbols.drawing && { drawing: paperSymbols.drawing }),
            ...(paperSymbols.plan && { plan: paperSymbols.plan }),
          }),
        }),
      ...(cavern && { cavern }),
      // The sheets that draw their woods in the ground also draw their winter there.
      ...(spec.paperSymbols && !spec.paperSymbols.plan && !underdark && { winter: Object.freeze({ season: styleSeason, ink: sheet.ink }) }),
      ...(groundParams && { params: validateGroundParams(spec.definition.id, 'paper', groundParams) }),
    });
  }

  const landusePass: PassDraft = {
    id: 'landuse',
    inputs: { visible: cartography.landuse, rural: cartography.rural, semantic: c.landuse, forestTone: c.vegetation.forestTone, woods, forestOnly: !!preset.forestWashOnly, simple: !!(spec.mapDrawing?.flatLanduse || detail?.flatLanduse) },
  };
  const waterPass: PassDraft = {
    id: 'water',
    inputs: {
      sea: waterVisible && !seaInMaterial,
      freshwater: waterVisible && !freshwaterInMaterial,
      lakes: ground.lakes,
      oxbows: ground.oxbows,
      look: water.look,
      ramp: groundPalette.water,
      river: groundPalette.riverFill,
      ink: spec.riverInk,
      ...(preset.simpleRivers && { simpleRivers: true }),
      climateTint: spec.climateWaterTint ?? 0,
      moonlight,
    },
  };
  const tilted = target === 'view3d',
    trees = tilted && city.trees3d && vegetation.forestSettings.enabled && detail?.trees !== false,
    night = ambience === 'night' || underdark,
    lamps = underdark ? grade.caveLamps : grade.moonlight,
    boxes = !!detail?.boxes && !flags.fullTownAtLight && c.buildings.meshes !== 'none';
  const town = preset.town === 'roads-only' ? { ...city, plan: false, layers: buildingsAndRoadsOnly(city.layers) } : city;
  const buildings = grade.buildingInk && !underdark ? { ...grade.buildingInk, ...r.palette.colors } : r.palette.colors;
  const passes: PassDraft[] = [
    { id: 'ground', inputs: { lighting: ground.lighting, moonlight } },
    ...(groundPalette.waterAboveLand || spec.shadedLandBackdrop ? [landusePass, waterPass] : [waterPass, landusePass]),
    {
      id: 'overlay',
      inputs: {
        roads: { ...c.networks.roads, visible: cartography.roads },
        simpleRoads: !!detail?.simpleRoads,
        night,
        contours: { ...contourDrawOf(c.recipe), visible: changedLook ? (a?.contours ?? preset.contours ?? ground.contours) : ground.contours },
        hideInstallations: !!preset.hideInstallations,
      },
    },
  ];
  if (traits.fantasy) {
    const { density, size, spacing, followLanduse, forestsOnly, lod } = vegetation.fantasy;
    passes.push({ id: 'stamps', inputs: { atlas: traits.fantasy, options: { density, size, spacing, followLanduse, forests: c.vegetation.groundForests && a?.fantasy?.forests !== false, forestsOnly: forestsOnly || !relief, lod } } });
  }
  passes.push(
    { id: 'city', inputs: { look: town, night, urbanLanduse: c.landuse.urban, townMaterial: spec.townMaterial, farSilhouette: !!preset.farTownSilhouette } },
    {
      id: 'buildings',
      inputs: {
        ...c.buildings,
        visible: city.visible,
        look: boxes ? 'simple-volumes' : c.buildings.look,
        meshes: boxes ? 'simple' : c.buildings.meshes,
        style: boxes ? 'geometric' : city.buildingStyle,
        colors: buildings,
        ...(!night && preset.houseShadows && { houseShadows: preset.houseShadows }),
        lighting: ground.lighting,
        season: ground.season,
        night,
        lamps,
      },
    },
    { id: 'trees', inputs: { enabled: trees, distance: city.treeDistance, locked: city.treesLock, forest: vegetation.forestSettings } },
    { id: 'banks', inputs: { enabled: trees && waterVisible && !underdark, distance: city.treeDistance } },
    { id: 'cave', inputs: { visible: tilted && underdark, lamps, settings: configured?.effects.underdark } },
    { id: 'text', inputs: { ...c.text, visible: cartography.labels } },
    { id: 'furniture', inputs: { frame: ground.layers.frame && palette.frameKind !== 'none', legend: cartography.legend, cartouche: cartography.cartouche } },
  );

  const modules = Object.freeze(materialModules(material));
  for (const pass of passes) Object.freeze(pass.inputs);

  return Object.freeze({
    look,
    preset: configured?.preset ?? look,
    requestedVariant,
    effectiveVariant,
    requestedAmbience,
    ambience,
    target,
    quality: Object.freeze({ requested, effective }),
    palette,
    mapDrawing: MAP_STYLES[palette.name].mapDrawing,
    material,
    modules,
    passes: Object.freeze(passes.map(pass => Object.freeze({ ...pass, ...passKinds(pass, modules, target) }))),
  });
}

/** Bind the resolved material to retained world inputs. The ground registry selects the family from the returned recipe. */
export function prepareMaterialRecipe(style: StyleMaterialRecipe, world: MaterialWorldInputs): MaterialRecipe | undefined {
  if (style.kind === 'paintedMap' && world.kind === 'physical') {
    const { temperature, rainfall } = world.climate;
    const terrain = prepareSatelliteTerrain(style, world);
    return {
      schemaVersion: MATERIAL_RECIPE_VERSION,
      kind: 'paintedMap',
      paintedMap: { seed: world.seed >>> 0, climate: { temperature, rainfall, date: style.season.date }, ...(terrain && { terrain }), water: prepareMaterialWater(style, world.water), forest: style.forest, paint: style.paint },
      ...(style.params && { params: style.params }),
    };
  }
  if (style.kind === 'illustration' && world.kind === 'physical') {
    const [r, g, b] = hexToRgb(style.paper);
    const { temperature, rainfall } = world.climate;
    return { schemaVersion: MATERIAL_RECIPE_VERSION, kind: 'illustration', seed: world.seed >>> 0, paper: [r / 255, g / 255, b / 255], ...(style.wash && { wash: { atlas: style.wash.atlas, climate: { temperature, rainfall } } }) };
  }
  if (style.kind === 'paper' && world.kind === 'flat' && !style.paper.ramp.length && !style.paper.shade && !style.paper.hatch && !style.paper.grain && !style.symbols && !style.cavern) {
    const [r, g, b] = hexToRgb(style.paper.color);
    return { schemaVersion: MATERIAL_RECIPE_VERSION, kind: 'flat', albedo: [r / 255, g / 255, b / 255], height: world.height };
  }
  if ((style.kind === 'paper' || style.kind === 'elevation') && world.kind === 'physical') return preparePaperMaterial(style, world);
  if (style.kind !== 'physical' || world.kind !== 'physical') return undefined;
  const { floor, crowns } = style.forest;
  const appearance = preparePhysicalAppearance(style);
  const terrain = prepareSatelliteTerrain(style, world);
  const trees = style.paintedTrees && prepareMaterialRecipe(style.paintedTrees, world);
  const paintedTrees = trees?.kind === 'paintedMap' ? { paintedMap: trees.paintedMap, ...(trees.params && { params: trees.params }) } : undefined;
  return {
    ...(paintedTrees && { paintedTrees }),
    schemaVersion: MATERIAL_RECIPE_VERSION,
    kind: 'physical',
    seed: world.seed,
    climate: { temperature: world.climate.temperature, rainfall: world.climate.rainfall, date: style.season.date },
    water: prepareMaterialWater(style, world.water),
    ...(terrain ? { terrain } : {}),
    ...(appearance ? { appearance } : {}),
    ...((!floor || !crowns) && !style.diagnostic ? { forest: { floor, crowns } } : {}),
  };
}

function preparePaperMaterial(style: Extract<StyleMaterialRecipe, { kind: 'paper' | 'elevation' }>, world: Extract<MaterialWorldInputs, { kind: 'physical' }>): Extract<MaterialRecipe, { kind: 'paper' }> {
  const rgb = (color: string) => {
    const [r, g, b] = hexToRgb(color);
    return [r / 255, g / 255, b / 255] as const;
  };
  const paper = style.kind === 'paper' ? style.paper : { color: style.ramp[0]?.[1] ?? '#000000', ramp: style.ramp, shade: 0, grain: 0, hatch: 0 };
  const symbols = style.kind === 'paper' ? style.symbols : undefined;
  const cavern = style.kind === 'paper' ? style.cavern : undefined;
  const zoneOf = (biome: string | undefined) => world.climate.zone ?? climateZoneOf(biome) ?? (biome === 'forest' ? 'nordic' : biome === 'tundra' ? 'arctic' : 'temperate');
  const prepareWinter = ({ season: { biome, calendar, date }, ink }: NonNullable<Extract<typeof style, { kind: 'paper' }>['winter']>) => {
    const zone = zoneOf(biome);
    const terms = snowTerms({ season: date, climateZone: zone, climate: { temperature: world.climate.temperature, precipitation: world.climate.rainfall }, calendar });
    return { terms, low: seasonPaint(date, zone, calendar).snow, ink: rgb(ink) };
  };
  const winter = style.kind === 'paper' && style.winter ? prepareWinter(style.winter) : undefined;
  // The zone's mountain drawing takes the place of the palette's hatch.
  const mountain = style.kind === 'paper' && style.mountains ? style.mountains.zones[zoneOf(style.mountains.biome)] : undefined;
  const hatchInk = style.kind === 'paper' ? (mountain?.hatchInk ?? style.hatchInk) : undefined;
  const hatch = mountain ? mountain.hatch : paper.hatch;
  const prepareSymbols = ({ fill, ink, wash, washOpacity, density, seasonal, season, drawing }: NonNullable<typeof symbols>) => {
    const { biome, calendar, date } = season;
    const zone = zoneOf(biome);
    const paint = seasonPaint(date, zone, calendar);
    return {
      fill: rgb(fill),
      ink: rgb(ink),
      wash: rgb(wash),
      washOpacity,
      density,
      ...(drawing && { drawing }),
      leaf: paint.leaf,
      autumn: seasonal ? paint.autumn * (1 - paint.evergreen) : 0,
      snow: seasonal ? Math.min(1, paint.snow * (calendar.crownSnow ?? 0.7) * 1.25) : 0,
      spring: seasonal ? paint.spring * (1 - paint.evergreen) : 0,
      ...treeMix(biome, { zone, larch: calendarSeason(zone, calendar).larch }),
      zone,
    };
  };
  return {
    schemaVersion: MATERIAL_RECIPE_VERSION,
    kind: 'paper',
    paper: {
      seed: world.seed,
      color: rgb(paper.color),
      ramp: paper.ramp.map(([at, color]) => [at, rgb(color)]),
      ...(paper.ramp.length && world.heightRange && { heightRange: world.heightRange }),
      shade: paper.shade,
      grain: paper.grain,
      elevation: style.kind === 'elevation',
      ...(hatch && hatchInk ? { hatch: { amount: hatch, ink: rgb(hatchInk) } } : {}),
      ...(mountain && { mount: { rock: rgb(mountain.rock), share: mountain.share, ledge: rgb(mountain.ledge?.ink ?? '#000000'), ledgeAmount: mountain.ledge?.amount ?? 0, bed: mountain.ledge?.bed ?? 0 } }),
      ...(symbols && { symbols: prepareSymbols(symbols) }),
      ...(cavern && { cavern: { color: rgb(cavern.color), minerals: cavern.minerals } }),
      ...(winter && { winter }),
    },
    ...(style.kind === 'paper' && style.params && { params: style.params }),
  };
}

function preparePhysicalAppearance(style: Extract<StyleMaterialRecipe, { kind: 'physical' }>): Extract<MaterialRecipe, { kind: 'physical' }>['appearance'] {
  if (style.diagnostic) return { kind: 'diagnostic', channel: style.diagnostic };
  // Only the cavern bakes the paper (cavern.ts): on the surface, painted satellite is Satellite washed at lighting time.
  if (style.paper && style.cavern) {
    const [r, g, b] = hexToRgb(style.paper.color);
    return { kind: 'paperWash', paper: [r / 255, g / 255, b / 255], grain: style.paper.grain };
  }
  if (style.land === 'neural') return { kind: 'neural' };
  if (style.land === 'multiscale') return { kind: 'multiscale', brushes: style.forest.brushes };
}

export function prepareMaterialWater(style: Extract<StyleMaterialRecipe, { kind: 'physical' | 'paintedMap' }>, world: Extract<MaterialWorldInputs, { kind: 'physical' }>['water']): Extract<MaterialRecipe, { kind: 'physical' }>['water'] {
  const { water } = style;
  const { lakeIce, ...inputs } = world;
  const base = { ...inputs, visible: !!water, lakes: water?.lakes ?? false, waves: Number(water?.waves ?? false) };
  if (!water) return base;
  const ownership = { ...(!water.sea ? { seaInMaterial: false } : {}), ...(water.width !== 'physical' ? { riverWidth: water.width } : {}) };
  if (style.kind === 'physical' && style.cavern) return { ...base, ...ownership, look: { kind: 'cave' } };
  // Painted satellite keeps Satellite's water: its paper washes the lit planes (materialLight.ts), not the bake.
  if (style.kind === 'physical' && style.land === 'zoned') return { ...base, ...ownership };
  const rgb = (color: string) => {
    const [r, g, b] = hexToRgb(color);
    return [r / 255, g / 255, b / 255] as const;
  };
  const ramp = { bandFraction: water.ramp.bandFraction, stops: water.ramp.stops.map(([at, color]) => [at, rgb(color)] as const) };
  const { dry, bed, ice, iceLine } = water.ink ?? DEFAULT_RIVER_INK;
  const ink = { dry: rgb(dry), bed: rgb(bed), ice: rgb(ice), iceLine: rgb(iceLine) };
  if (style.kind === 'paintedMap') return { ...base, ...ownership, look: { kind: 'painted', ramp, river: rgb(water.river ?? water.ramp.stops[0][1]), ink } };
  return { ...base, ...ownership, look: { kind: 'multiscale', ramp, ink, ...(water.lakes && lakeIce !== undefined ? { lakeIce } : {}) } };
}

/** The recipe's ground parameters over the ground style's own, member by member. */
function mergedGroundParams(own: GroundParamOverrides | undefined, recipe: GroundParamOverrides | undefined): GroundParamOverrides | undefined {
  if (!recipe || !Object.keys(recipe).length) return own;
  const merged: Record<string, Record<string, GroundParamValue>> = {};
  for (const source of [own, recipe]) for (const [group, members] of Object.entries(source ?? {})) merged[group] = { ...merged[group], ...members };
  return merged;
}
