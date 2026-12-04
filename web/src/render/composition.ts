/**
 * Render composition: a preset fills the editable recipe, and the ground look determines how it draws roads,
 * water and the abstract town plan. Other passes can be adjusted independently.
 * Preset choices live in style/styles. Display quality and building detail are choices of the browser
 * (displayQuality.ts), never of the recipe: a saved or shared style looks the same everywhere.
 * Pure module: no DOM, no engine, no I/O.
 */
import { SEASON_CALENDAR_FIELDS, type SeasonCalendar } from '../../../rust/bridge/terrainRenderV2Zones';
import { TEXT_GROUPS, TEXT_AMOUNTS, NAME_LEVELS, defaultText, type TextGroup, type TextSettings } from './textLayer';
import type { LandKind } from '../gen/types';
import { isTerrainStyle, type TerrainStyle } from './terrainStyle';
import { GROUND_STYLES, STYLE_SPECS } from './style';
import { PRESET_DEFAULTS } from './style/defaults';
import { DEFAULT_TERRAIN_LIGHTING, type TerrainLighting } from './terrainLighting';
import type { LanduseForestTone } from './landuseForestTone';
import { UNDERDARK_CAVERN_DEFAULTS, UNDERDARK_CAVERN_LIMITS, type UnderdarkCavern3d } from './underdarkCavern';
import { GROUND_PARAMS, groundParamErrors } from './ground/paramRegistry';
import type { ContourDetail } from './cityContours';
import { CROWN_DETAILS, DEFAULT_CROWN_DETAIL, type CrownDetail } from './crownClumpAtlas';
import type { RoofMode } from './roofMode';
import type { GroundParamOverrides } from './ground/params';

import type { StyleId, PresetId } from './style';
export type { StyleId, PresetId } from './style';
export type VegetationLook = 'none' | 'symbols' | 'painted' | 'procedural-canopy';
export type SemanticLook = 'off' | 'subtle' | 'categorical' | 'outlines';
export type SemanticDepth = 'surface' | 'readable';
/** How a road network is drawn: `wash` is the translucent earth of the parchment map (groundBlend.ts), roads only;
 * `rendered` is the painted road surface of the satellite family (roadStyle.ts, `look: 'rendered'`). */
export type RoadLook = 'ink' | 'natural' | 'wash' | 'rendered';
/** Natural and rendered roads share the ground-following painters (roadStyle.ts); `rendered` only changes their marks. */
export const groundRoadLook = (look: RoadLook | undefined): boolean => look === 'natural' || look === 'rendered';
export type BuildingLook = 'footprints' | 'cartographic-roofs' | 'simple-volumes' | 'detailed-volumes';
export type Ambience = 'day' | 'night';

export const STYLE_IDS: readonly StyleId[] = Object.keys(STYLE_SPECS) as StyleId[];
export const PRESET_IDS: readonly PresetId[] = STYLE_IDS;
const VEGETATION_LOOKS: readonly VegetationLook[] = ['none', 'symbols', 'painted', 'procedural-canopy'];
/** Close-zoom detail of the procedural crowns: the leaf-clump relief of the elven town crowns (render/crownClumpAtlas.ts). */
export { DEFAULT_CROWN_DETAIL, type CrownDetail } from './crownClumpAtlas';
/** The crown detail every page draws: the recipe's, else the default. Presets leave it unset (the default). */
export const crownDetailOf = (c: Pick<CompositionRecipe, 'vegetation'> | undefined): CrownDetail => c?.vegetation.crownDetail ?? DEFAULT_CROWN_DETAIL;
const SEMANTIC_LOOKS: readonly SemanticLook[] = ['off', 'subtle', 'categorical', 'outlines'];
const SEMANTIC_DEPTHS: readonly SemanticDepth[] = ['surface', 'readable'];
const BUILDING_LOOKS: readonly BuildingLook[] = ['footprints', 'cartographic-roofs', 'simple-volumes', 'detailed-volumes'];
export const AMBIENCES: readonly Ambience[] = ['day', 'night'];
const CONTOUR_DETAILS: readonly ContourDetail[] = ['fixed', 'zoom'];
/** Contour behaviour of a recipe: the V1 fixed set unless the recipe asks for the per-zoom one. */
const contourDetailOf = (c: Pick<CompositionRecipe, 'ground'> | undefined): ContourDetail => c?.ground.contourDetail ?? 'fixed';
/** Topographic and parchment contours retain a fixed physical interval; a cadastre carries half the lines, fainter (a hint of relief, not a survey sheet). */
export function contourDrawOf(c: Pick<CompositionRecipe, 'ground'> | undefined): { detail: ContourDetail; sparse: boolean; opacity: number } {
  const spec = c && STYLE_SPECS[c.ground.look];
  return { detail: spec?.fixedContours ? 'fixed' : contourDetailOf(c), sparse: spec?.sparseContourOpacity !== undefined, opacity: spec?.sparseContourOpacity ?? 1 };
}
export const LAND_KINDS: readonly LandKind[] = ['field', 'meadow', 'pasture', 'forest', 'orchard', 'garden', 'marsh', 'commons'];
/** The first ground variant is the preset default. */
export const groundVariants = (look: StyleId): readonly [TerrainStyle, ...TerrainStyle[]] => STYLE_SPECS[look].variants;
export const lookOfVariant = (variant: TerrainStyle): StyleId => GROUND_STYLES[variant]?.selectAsNight ?? STYLE_IDS.find(look => groundVariants(look).includes(variant)) ?? 'parchment';

/** Coastal swell and surf of the satellite seas when a recipe does not say. */
export const COAST_WAVES_DEFAULT = true;

/** Global effects: they apply on top of any style. */
interface RenderEffects {
  ambience: Ambience;
  /** 0-1 annual cycle. */ season: number;
  relief: boolean;
  lighting: TerrainLighting;
  /** Edits of the zone's year; an absent field keeps the zone's value. */ calendar?: SeasonCalendar;
  /** 3D Underdark display (render/underdarkCavern.ts); an absent field keeps its default. */ underdark?: Partial<UnderdarkCavern3d>;
}

/** The persisted recipe. Every field is explicit: a preset writes all of them. */
export interface CompositionRecipe {
  /** The preset this recipe starts from: the style named in the menu. A change by hand, the ground included, adds a
   * star and never renames it. (A saved style of the user's is `appearance.base` in the V2.) */
  preset: PresetId;
  /** Named ground parameters over the ground's own (render/ground/paramRegistry.ts), by group then member. */
  groundParams?: GroundParamOverrides;
  ground: { look: StyleId; /** Concrete style, one of the ground variants of the look. */ variant: TerrainStyle; contours: boolean; /** `fixed` (absent): the V1 set, traced once, thin and dense from the start; `zoom`: re-selected per zoom band. */ contourDetail?: ContourDetail };
  vegetation: { look: VegetationLook; /** Forest class of the land-use plan: dark marked green or the ground colour. */ forestTone: LanduseForestTone; /** Close-zoom detail of the procedural crowns; absent means DEFAULT_CROWN_DETAIL. */ crownDetail?: CrownDetail };
  landuse: { rural: SemanticLook; urban: SemanticLook; /** 0–1, on the semantic layer only. */ opacity: number; depth: SemanticDepth; /** Rural classes shown by the semantic layer; absent = shown. */ classes?: Partial<Record<LandKind, boolean>> };
  networks: { roads: { visible: boolean; /** 0.5–1.5: contrast of the roads against their ground. */ emphasis: number }; water: { /** Swell crests and surf along exposed sea coasts on the satellite grounds; absent = COAST_WAVES_DEFAULT. */ waves?: boolean } };
  /** `edges`: ink along roof edges and pans (the painted outline look), at any detail level; the detail level itself is
   * the browser's Quality choice. */
  buildings: { visible: boolean; look: BuildingLook; edges?: boolean } & Partial<TownPlan>;
  text: TextSettings;
  annotations: { legend: boolean; cartouche: boolean };
  effects: RenderEffects;
}

/** Town plan layers, shown apart from roads and buildings: quarter outlines, blocks, parcels. */
export interface TownPlan {
  districts: boolean;
  blocks: boolean;
  parcels: boolean;
}
export const TOWN_PLAN_LAYERS: readonly (keyof TownPlan)[] = ['districts', 'blocks', 'parcels'];
/** The town plan switches a ground look honours: none on the plan-less grounds (Satellite and Atlas towns stay free of
 * plan graphics). */
export const townPlanSwitches = (look: StyleId): readonly (keyof TownPlan)[] => (!STYLE_SPECS[look].town ? TOWN_PLAN_LAYERS : []);
/** The town plan a recipe shows: its switches (`buildings.districts|blocks|parcels`), else the ground look's own choice. */
export function townPlanOf(c: CompositionRecipe): TownPlan {
  const view = STYLE_SPECS[c.ground.look],
    allowed = townPlanSwitches(c.ground.look);
  const shown = (layer: keyof TownPlan, fallback: boolean): boolean => allowed.includes(layer) && (c.buildings[layer] ?? fallback);
  return { districts: shown('districts', false), blocks: shown('blocks', view.blocks ?? PRESET_DEFAULTS.blocks), parcels: shown('parcels', view.parcels ?? PRESET_DEFAULTS.parcels) };
}
export const isHiddenPreset = (id: PresetId): boolean => !!STYLE_SPECS[id]?.hidden;
/** A saved recipe that asks for a hidden style falls back to the default preset. */
export function withoutHiddenStyle(recipe: CompositionRecipe | undefined): CompositionRecipe | undefined {
  return recipe && (STYLE_SPECS[recipe.ground.look].hidden || isHiddenPreset(recipe.preset)) ? presetComposition('parchment') : recipe;
}

/** A fresh recipe filled by a preset. */
export function presetComposition(id: PresetId): CompositionRecipe {
  const look = id;
  const p = STYLE_SPECS[look],
    defaults = PRESET_DEFAULTS,
    groups = p.textGroups;
  const text = defaultText(groups ? { ...p.text, groups: Object.fromEntries(TEXT_GROUPS.map(g => [g, groups.includes(g)])) as Record<TextGroup, boolean> } : p.text);
  return {
    preset: id,
    ...(p.groundParams && { groundParams: structuredClone(p.groundParams) }),
    ground: { look, variant: p.variants[0], contours: p.contours ?? defaults.contours },
    vegetation: { look: p.vegetation ?? defaults.vegetation, forestTone: 'marked' },
    landuse: { rural: p.rural ?? defaults.rural, urban: p.urban ?? defaults.urban, opacity: 0.4, depth: p.depth ?? defaults.depth, ...(p.fieldsOnly ? { classes: Object.fromEntries(LAND_KINDS.map(kind => [kind, kind === 'field'])) } : {}) },
    networks: { roads: { visible: true, emphasis: 1 }, water: {} },
    buildings: { visible: true, look: p.building ?? defaults.building, ...(p.edges ? { edges: true } : {}) },
    text: structuredClone(text),
    annotations: { legend: false, cartouche: false },
    effects: { ambience: 'day', season: defaults.season, relief: p.relief ?? true, lighting: { ...DEFAULT_TERRAIN_LIGHTING } },
  };
}

/** The scene: season, time of day, lighting and the season's calendar. It is never part of a style. */
export const SCENE_EFFECTS = ['season', 'ambience', 'lighting', 'calendar'] as const;
/** The recipe as it draws, without its scene or its name: every optional member at its effective value, so an edit
 * returned to its default compares equal to a recipe that never set it. */
export function styleOf(c: CompositionRecipe): unknown {
  const text = defaultText();
  const params = Object.fromEntries(
    Object.entries(c.groundParams ?? {})
      .map(([group, members]) => [group, Object.fromEntries(Object.entries(members).filter(([member, value]) => !sameValue(value, GROUND_PARAMS.get(group)?.members[member]?.value)))] as const)
      .filter(([, members]) => Object.keys(members).length),
  );
  const { season: _s, ambience: _a, lighting: _l, calendar: _c, underdark, ...effects } = c.effects;
  return {
    ground: { ...c.ground, contourDetail: c.ground.contourDetail ?? 'fixed' },
    vegetation: { ...c.vegetation, crownDetail: crownDetailOf(c) },
    landuse: { ...c.landuse, classes: Object.fromEntries(LAND_KINDS.map(kind => [kind, c.landuse.classes?.[kind] !== false])) },
    networks: { ...c.networks, water: { ...c.networks.water, waves: c.networks.water.waves ?? COAST_WAVES_DEFAULT } },
    buildings: { visible: c.buildings.visible, look: c.buildings.look, edges: !!c.buildings.edges, ...townPlanOf(c) },
    text: { ...text, ...c.text, amount: c.text.amount ?? 'normal', groups: { ...text.groups, ...c.text.groups }, levels: { ...text.levels, ...c.text.levels } },
    annotations: c.annotations,
    effects: { ...effects, underdark: { ...UNDERDARK_CAVERN_DEFAULTS, ...Object.fromEntries(Object.entries(underdark ?? {}).filter(([, v]) => v !== undefined && v !== null)) } },
    groundParams: params,
  };
}
/** Whether two recipes draw different styles (the scene never counts). */
export const styleChanged = (c: CompositionRecipe, base: CompositionRecipe): boolean => !sameValue(styleOf(c), styleOf(base));
/** The ground parameter kind a ground variant bakes (paramRegistry.ts), as style resolution picks its material. */
export function groundParamKind(variant: TerrainStyle): 'paper' | 'paintedMap' | undefined {
  const spec = GROUND_STYLES[variant];
  if (!spec) return undefined;
  if (spec.paintedMap) return 'paintedMap';
  const { traits } = spec.definition;
  return traits.family === 'material' || traits.fantasy || traits.elevation ? undefined : 'paper';
}
/** Deep equality where an absent member equals an undefined one. */
export function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (!record(a) || !record(b)) return Array.isArray(a) && Array.isArray(b) ? a.length === b.length && a.every((v, i) => sameValue(v, b[i])) : false;
  // An absent member equals an undefined one.
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const key of keys) if (!sameValue(a[key], b[key])) return false;
  return true;
}

/** One choice the current backend cannot honour. The recipe keeps the choice; the UI shows the reason. */
export interface Limitation {
  pass: 'ground' | 'vegetation' | 'landuse' | 'networks' | 'buildings' | 'annotations' | 'text' | 'ambience';
  kind: 'backend' | 'data';
  reason: string;
  /** Optional precise control, relative to appearance. */ field?: string;
}
/** The composition as each pass reads it: concrete, for one target. */
export interface ResolvedComposition {
  readonly recipe: Readonly<CompositionRecipe>;
  /** Ground style actually drawn (the night palette under a night ambience on map grounds). */
  readonly variant: TerrainStyle;
  readonly vegetation: {
    readonly look: VegetationLook;
    readonly forestTone: LanduseForestTone;
    /** The procedural canopy shows: the GPU shader, or its raster on a CPU ground (Illustrated, relief hidden). */ readonly procedural: boolean;
    /** The vector overlay draws the vegetation classes (forest, meadow, marsh, commons). */ readonly cartographic: boolean;
    /** Painted brushes on the vector overlay. */ readonly painted: boolean;
    /** An Illustrated ground paints its forest brushes: its own form of the `painted` look. */ readonly groundForests: boolean;
    /** Close-zoom detail of the procedural broadleaf and orchard crowns (crownDetailOf: the default when unset). */ readonly crownDetail: CrownDetail;
  };
  readonly landuse: { readonly rural: SemanticLook; readonly urban: SemanticLook; readonly opacity: number; readonly depth: SemanticDepth; readonly classes: Readonly<Record<LandKind, boolean>> };
  readonly networks: { readonly roads: { readonly visible: boolean; readonly look: RoadLook; readonly emphasis: number }; readonly water: { readonly visible: boolean; readonly look: 'ink' | 'natural'; readonly waves: boolean } };
  readonly buildings: {
    readonly visible: boolean;
    readonly look: BuildingLook;
    /** Detail level of this draw: the browser's Quality choice (low in Light). */
    readonly roof: RoofMode;
    readonly edges: boolean;
    /** What the 3D view raises from the ground. */
    readonly meshes: 'none' | 'simple' | 'detailed';
    readonly parcels: boolean;
    readonly blocks: boolean;
    readonly districts: boolean;
  };
  readonly text: Readonly<TextSettings>;
  readonly ambience: Ambience;
  readonly limitations: readonly Limitation[];
}

/** One manual change: the variant follows the look, the other passes and the preset stay. */
export function withGroundVariant(c: CompositionRecipe, variant: TerrainStyle, look = groundVariants(c.ground.look).includes(variant) ? c.ground.look : lookOfVariant(variant)): CompositionRecipe {
  const night = GROUND_STYLES[variant]?.selectAsNight;
  // Ground parameters stay when the new ground bakes the same kind; the preset keeps naming the style being edited.
  const { groundParams, ...rest } = c;
  const keep = groundParams && groundParamKind(c.ground.variant) === groundParamKind(night ? groundVariants(night)[0] : variant);
  return { ...rest, ...(keep ? { groundParams } : {}), ground: { ...c.ground, look: night ?? look, variant: night ? groundVariants(night)[0] : variant }, effects: { ...c.effects, ambience: night ? 'night' : c.effects.ambience } };
}

const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
const oneOf = (value: unknown, choices: readonly unknown[], name: string): void => {
  if (!choices.includes(value)) throw new Error(`appearance.composition.${name}: unknown value.`);
};
const flags = (value: unknown, keys: readonly string[], name: string): void => {
  if (!record(value)) throw new Error(`appearance.composition.${name}: expected an object.`);
  for (const key of keys) if (typeof value[key] !== 'boolean') throw new Error(`appearance.composition.${name}.${key}: expected a boolean.`);
};
const inRange = (value: unknown, min: number, max: number, name: string): void => {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) throw new Error(`appearance.composition.${name}: expected a number in ${min}–${max}.`);
};
function validateEffects(value: unknown): void {
  if (!record(value)) throw new Error('appearance.composition.effects: expected an object.');
  oneOf(value.ambience, AMBIENCES, 'effects.ambience');
  inRange(value.season, 0, 1, 'effects.season');
  if (typeof value.relief !== 'boolean') throw new Error('appearance.composition.effects.relief: expected a boolean.');
  const lighting = value.lighting;
  if (!record(lighting)) throw new Error('appearance.composition.effects.lighting: expected an object.');
  if (typeof lighting.enabled !== 'boolean') throw new Error('appearance.composition.effects.lighting.enabled: expected a boolean.');
  for (const [key, min, max] of [
    ['azimuth', 0, 360],
    ['elevation', 5, 90],
    ['strength', 0, 3],
    ['exaggeration', 0, 10],
  ] as const)
    inRange(lighting[key], min, max, `effects.lighting.${key}`);
  if (value.underdark !== undefined) {
    if (!record(value.underdark)) throw new Error('appearance.composition.effects.underdark: expected an object.');
    for (const [key, v] of Object.entries(value.underdark)) {
      const range = UNDERDARK_CAVERN_LIMITS[key as keyof typeof UNDERDARK_CAVERN_LIMITS];
      if (!range) throw new Error(`appearance.composition.effects.underdark.${key}: unknown field.`);
      if (v !== undefined && v !== null) inRange(v, range[0], range[1], `effects.underdark.${key}`);
    }
  }
  if (value.calendar === undefined) return;
  if (!record(value.calendar)) throw new Error('appearance.composition.effects.calendar: expected an object.');
  const calendar = value.calendar;
  for (const key of Object.keys(calendar)) {
    const field = SEASON_CALENDAR_FIELDS.find(entry => entry.key === key);
    if (!field) throw new Error(`appearance.composition.effects.calendar.${key}: unknown field.`);
    if (calendar[key] !== undefined && calendar[key] !== null) inRange(calendar[key], field.min, field.max, `effects.calendar.${key}`);
  }
}
export function validateComposition(value: unknown): asserts value is CompositionRecipe {
  if (!record(value)) throw new Error('appearance.composition: expected an object.');
  oneOf(value.preset, PRESET_IDS, 'preset');
  if (value.groundParams !== undefined) {
    if (!record(value.groundParams) || !Object.values(value.groundParams).every(record)) throw new Error('appearance.composition.groundParams: expected groups of members.');
    // Members and ranges too, before the recipe is accepted: style resolution would otherwise throw mid-redraw.
    const variant = (value.ground as Record<string, unknown> | undefined)?.variant;
    const errors = groundParamErrors('composition', String(isTerrainStyle(String(variant)) ? groundParamKind(variant as TerrainStyle) : undefined), value.groundParams as GroundParamOverrides);
    if (errors.length) throw new Error(`appearance.composition.groundParams: ${errors.join('; ')}`);
  }
  const { effects, ground, vegetation, landuse, networks, buildings, annotations, text } = value as Record<string, Record<string, unknown>>;
  validateEffects(effects);
  flags(ground, ['contours'], 'ground');
  oneOf(ground.look, STYLE_IDS, 'ground.look');
  if (ground.contourDetail !== undefined) oneOf(ground.contourDetail, CONTOUR_DETAILS, 'ground.contourDetail');
  if (typeof ground.variant !== 'string' || !isTerrainStyle(ground.variant)) throw new Error('appearance.composition.ground.variant: unknown style.');
  if (!record(vegetation)) throw new Error('appearance.composition.vegetation: expected an object.');
  oneOf(vegetation.look, VEGETATION_LOOKS, 'vegetation.look');
  oneOf(vegetation.forestTone, ['ground', 'marked'], 'vegetation.forestTone');
  if (vegetation.crownDetail !== undefined) oneOf(vegetation.crownDetail, CROWN_DETAILS, 'vegetation.crownDetail');
  if (!record(landuse)) throw new Error('appearance.composition.landuse: expected an object.');
  oneOf(landuse.rural, SEMANTIC_LOOKS, 'landuse.rural');
  oneOf(landuse.urban, SEMANTIC_LOOKS, 'landuse.urban');
  oneOf(landuse.depth, SEMANTIC_DEPTHS, 'landuse.depth');
  if (typeof landuse.opacity !== 'number' || !(landuse.opacity >= 0 && landuse.opacity <= 1)) throw new Error('appearance.composition.landuse.opacity: expected a number in 0–1.');
  if (!record(networks)) throw new Error('appearance.composition.networks: expected an object.');
  flags(networks.roads, ['visible'], 'networks.roads');
  if (!record(networks.water)) throw new Error('appearance.composition.networks.water: expected an object.');
  const waves = networks.water.waves;
  if (waves !== undefined && typeof waves !== 'boolean') throw new Error('appearance.composition.networks.water.waves: expected a boolean.');
  const emphasis = (networks.roads as Record<string, unknown>).emphasis;
  if (typeof emphasis !== 'number' || !(emphasis >= 0.5 && emphasis <= 1.5)) throw new Error('appearance.composition.networks.roads.emphasis: expected a number in 0.5–1.5.');
  flags(buildings, ['visible'], 'buildings');
  for (const layer of TOWN_PLAN_LAYERS) if (buildings[layer] !== undefined && typeof buildings[layer] !== 'boolean') throw new Error(`appearance.composition.buildings.${layer}: expected a boolean.`);
  oneOf(buildings.look, BUILDING_LOOKS, 'buildings.look');
  if (buildings.edges !== undefined && typeof buildings.edges !== 'boolean') throw new Error('appearance.composition.buildings.edges: expected a boolean.');
  flags(annotations, ['legend', 'cartouche'], 'annotations');
  flags(text, ['visible'], 'text');
  flags(text.groups, TEXT_GROUPS, 'text.groups');
  oneOf(text.look, ['inherit', 'serif', 'sans'], 'text.look');
  oneOf(text.density, ['low', 'normal', 'high'], 'text.density');
  oneOf(text.halo, ['inherit', 'strong'], 'text.halo');
  if (text.amount !== undefined) oneOf(text.amount, TEXT_AMOUNTS, 'text.amount');
  if (typeof text.size !== 'number' || !(text.size >= 0.6 && text.size <= 1.8)) throw new Error('appearance.composition.text.size: expected a number in 0.6–1.8.');
  if (text.levels !== undefined) {
    if (!record(text.levels)) throw new Error('appearance.composition.text.levels: expected an object.');
    for (const [key, level] of Object.entries(text.levels)) if (!(NAME_LEVELS as readonly string[]).includes(key) || typeof level !== 'number' || !Number.isFinite(level) || level < 0 || level > 100) throw new Error('appearance.composition.text.levels: expected values in 0–100.');
  }
}
