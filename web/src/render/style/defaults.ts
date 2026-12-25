import type { CityLayers } from '../city/model/contract';
import type { BuildingLook } from '../composition';
import type { MapStyle, Palette } from '../styles';
import type { StyleTraits, TerrainStyle } from '../terrainStyle';
import type { ResolvedDisplayQuality } from '../displayQuality';
import type { UrbanBuildingStyle } from '../urbanBuildingStyle';
import { waterRamp, type WaterStyle } from '../waterStyle';
import type { GroundChoices, GroundSpec, MapGroundSpec, RiverInkSpec } from './spec';

type Nested = 'name' | 'label' | 'urban' | 'lab' | 'cart' | 'land' | 'tex';
type Override = Partial<Omit<Palette, Nested>> & { urban?: Partial<Palette['urban']>; lab?: Partial<Palette['lab']>; cart?: Partial<Palette['cart']>; land?: Partial<Palette['land']>; tex?: Partial<Palette['tex']> };

export const ALL_TEX: Palette['tex'] = { field: true, meadow: true, pasture: true, forest: true, orchard: true, garden: true, marsh: true, commons: true };

export function derivePalette(base: Palette, name: MapStyle, label: string, o: Override): Palette {
  const { urban, lab, cart, land, tex, ...rest } = o;
  const water = o.water ?? waterRamp(o.waterEdge ?? base.waterEdge, o.seaFill ?? base.seaFill);
  return {
    ...base,
    ...(rest as Partial<Palette>),
    name,
    label,
    water,
    seaFill: water.stops[water.stops.length - 1][1],
    lakeFill: water.stops[water.stops.length - 1][1],
    riverFill: water.stops[0][1],
    land: { ...base.land, ...land },
    tex: { ...base.tex, ...tex },
    urban: { ...base.urban, ...urban },
    lab: { ...base.lab, ...lab },
    cart: { ...base.cart, ...cart },
  };
}

export const SANS = "'Segoe UI', 'Helvetica Neue', Helvetica, Arial, 'Liberation Sans', sans-serif";
export const SERIF = "Georgia, 'Times New Roman', 'Liberation Serif', serif";
export const OLD_SERIF = "'Palatino Linotype', Palatino, 'Book Antiqua', 'URW Palladio L', Georgia, 'Times New Roman', serif";
/** Script-like hand: no generic `cursive` (it falls back to unreadable faces on some systems). */
export const SCRIPT = "'Segoe Script', 'Lucida Handwriting', 'Snell Roundhand', 'Apple Chancery', 'URW Chancery L', 'Z003', 'Palatino Linotype', Georgia, serif";

export const MAP_TRAITS: StyleTraits = {
  family: 'map',
  ground3d: false,
  neuralEarth: false,
  satelliteVariant: 0,
  forestBrushes: false,
  waterAlwaysDrawn: false,
  physicalRiverWidth: false,
  seaInMaterial: false,
  customWaterColors: true,
  elevation: false,
  contours: true,
  customGroundColors: true,
  cartographicVegetation: true,
  paintedCityByDefault: false,
};
export const MATERIAL_TRAITS: StyleTraits = { ...MAP_TRAITS, family: 'material', customGroundColors: false, cartographicVegetation: false, paintedCityByDefault: true };
export const V2_TRAITS: StyleTraits = { ...MATERIAL_TRAITS, ground3d: true, forestClearingProfile: 'progressive', waterAlwaysDrawn: true, physicalRiverWidth: true, seaInMaterial: true, customWaterColors: false };
export const BRUSH_TRAITS: StyleTraits = { ...MAP_TRAITS, family: 'brush', customGroundColors: false, contours: false, cartographicVegetation: false };
export const DIAGNOSTIC_TRAITS: StyleTraits = { ...MAP_TRAITS, family: 'diagnostic', elevation: true, contours: false, customGroundColors: false, cartographicVegetation: false };

export function mapGround(palette: Palette, choices: GroundChoices = {}): MapGroundSpec {
  return { definition: { id: palette.name, label: palette.label, palette, traits: MAP_TRAITS, water: palette.water }, ...choices };
}

export function materialGround(id: TerrainStyle, label: string, palette: Palette, traits: StyleTraits, water = palette.water): GroundSpec {
  return { definition: { id, label, palette, traits, water } };
}

// All physical sea ramps share the same shore band. The older materials also have a middle stop.
export const SATELLITE_WATER = waterRamp('#1a4d5c', '#051126');
export const MULTISCALE_WATER: WaterStyle = {
  ...SATELLITE_WATER,
  stops: [
    [0, '#1a4d5c'],
    [0.4, '#0b2945'],
    [1, '#051126'],
  ],
};

export const BUILDING_PRESENTATION: Readonly<Record<BuildingLook, { style: UrbanBuildingStyle; painted: boolean; meshes: 'none' | 'simple' | 'detailed' }>> = {
  footprints: { style: 'silhouette', painted: false, meshes: 'none' },
  'cartographic-roofs': { style: 'cartographic', painted: false, meshes: 'simple' },
  'simple-volumes': { style: 'geometric', painted: false, meshes: 'simple' },
  'detailed-volumes': { style: 'cartographic', painted: true, meshes: 'detailed' },
};
// Live presentation density. Captures and exports supply their own density.
export const LIVE_LOOK_QUALITY = { full: { pixelScale: 1, refineAtRest: true }, light: { pixelScale: 0.75, refineAtRest: false } } as const;
export const liveLookPixelRatio = (dpr: number, quality: ResolvedDisplayQuality = 'full'): number => Math.min(2, dpr) * LIVE_LOOK_QUALITY[quality].pixelScale;

/** Preset choices inherited by styles that omit them. */
export const PRESET_DEFAULTS = { contours: false, vegetation: 'none', rural: 'off', urban: 'off', depth: 'surface', building: 'detailed-volumes', roads: 'ink', water: 'ink', blocks: false, parcels: false, season: 0.5 } as const;

/** Town layers shared by 2D, perspective and export. */
export const DEFAULT_CITY_LAYERS: Readonly<CityLayers> = Object.freeze({
  reserve: false,
  allocated: false,
  centers: false,
  domains: true,
  quarters: false,
  blocks: true,
  streets: true,
  enclosures: true,
  lotEnclosures: true,
  parcels: true,
  gardens: true,
  places: true,
  fronts: false,
  axes: false,
  access: false,
});
export const DEFAULT_CITY = {
  view: 'buildings',
  palette: 'parchment',
  buildingStyle: 'cartographic',
  diagnostic: 'none',
  opacity: 0.8,
  width: 0.6,
  plan: true,
  colors: 'materials',
  exaggeration: 1,
  refinement: 'noise',
  groundBlend: 'classic',
  trees3d: false,
  treeDistance: 600,
  treesLock: false,
  groundShaping: true,
  terraces: true,
  readableGardens: false,
  perspective: { view: 'parcels', palette: 'terrain', opacity: 1, domains: false },
} as const;

// Dry beds: blue-grey stone banks over pale gravel, never the brown and sand of tracks.
export const DEFAULT_RIVER_INK: RiverInkSpec = { dry: '#6f8188', bed: '#d2d7d6', ice: '#d4e2eb', iceLine: '#8fb0c6' };

/** Growth of the town's yard, court, park and square crowns, one for every look that shows them: a look switch keeps the trees. */
export const YARD_TREE_SCALE = 1.7;
