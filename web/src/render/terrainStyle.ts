import type { MapStyle, Palette } from './styles';
import type { WaterStyle } from './waterStyle';
import { GROUND_STYLES } from './style';
import { MAP_TRAITS } from './style/defaults';
import { applyRenderColors, type RenderColors } from './customColors';
import { seasonalWaterPalette } from './seasonPalette';

export type TerrainStyle = MapStyle | 'parchment-render' | 'render' | 'render3d' | 'render3d-brush' | 'fantasy-ink' | 'fantasy-color' | 'render-v2' | 'render-v2-substrate' | 'render-v2-moisture' | 'render-v2-vegetation' | 'render-v2-snow' | 'copernicus';
/**
 * Declared rendering properties of a style. Single source of truth: call sites read these instead of testing style ids.
 * Read them once per look change, never per pixel / segment.
 */
export interface StyleTraits {
  /** UI grouping: cartographic palette, physical/neural terrain material, painted brush map, diagnostic scale. */
  family: 'map' | 'material' | 'brush' | 'diagnostic';
  /** Variant shown under a parent entry in the terrain bench style list (e.g. render-v2-* under render-v2). */
  variantOf?: TerrainStyle;
  /** Set on the parent entry of a variant group: its label in the grouped style list. */
  variantGroupLabel?: string;
  /** Shaded 3D ground (multiscale material) instead of a flat 2D map. */
  ground3d: boolean;
  /** Flat neural-earth material (2D 'render'): mode-2 ground and painted water. */
  neuralEarth: boolean;
  /** Satellite shader variant (0 = none). */
  satelliteVariant: number;
  /** Forest clearing profile used when painting forests over this ground. */
  forestClearingProfile?: 'progressive';
  /** Forest drawn with painted brushes. */
  forestBrushes: boolean;
  /** Water is drawn even when the water layer toggle is off. */
  waterAlwaysDrawn: boolean;
  /** River width follows the physical channel width. */
  physicalRiverWidth: boolean;
  /** The sea is part of the material: no separate sea svg and no land colour extension. */
  seaInMaterial: boolean;
  /** The user may customise shore / deep / river colours. */
  customWaterColors: boolean;
  /** Brush painting kind (fantasy maps), undefined otherwise. */
  fantasy?: 'ink' | 'color';
  /** The physical ground and forests of the satellite render, repainted as an ink and wash map. */
  paperMap?: boolean;
  /** Elevation diagnostic scale. */
  elevation: boolean;
  /** Contour lines (and their colour) are meaningful. */
  contours: boolean;
  /** Custom ground / forest / meadow colours apply. */
  customGroundColors: boolean;
  /** The cartographic overlay draws forest / meadow / marsh / commons landuse. */
  cartographicVegetation: boolean;
  /** City is painted (render background) by default. */
  paintedCityByDefault: boolean;
}
export interface TerrainStyleDefinition {
  id: TerrainStyle;
  label: string;
  palette: Palette;
  water: WaterStyle;
  traits: StyleTraits;
}
export const TERRAIN_STYLE_LIST = Object.values(GROUND_STYLES)
  .map(style => style.definition)
  .filter(style => style.traits.family !== 'diagnostic');
const waterPalettes = new Map<TerrainStyle, Palette>();
/** One definition per style and palette object: renderers compare styles by identity. */
const derivedStyles = new Map<TerrainStyle, WeakMap<Palette, TerrainStyleDefinition>>();
export const terrainStyle = (id: TerrainStyle, colors?: RenderColors): TerrainStyleDefinition => {
  const base = GROUND_STYLES[id].definition;
  let authored = waterPalettes.get(id);
  if (!authored) waterPalettes.set(id, (authored = base.water === base.palette.water ? base.palette : { ...base.palette, water: base.water }));
  const palette = seasonalWaterPalette(colors && Object.keys(colors).length ? applyRenderColors(authored, colors) : authored);
  if (palette === base.palette) return base;
  let derived = derivedStyles.get(id);
  if (!derived) derivedStyles.set(id, (derived = new WeakMap()));
  let style = derived.get(palette);
  if (!style) derived.set(palette, (style = { ...base, palette, water: palette.water }));
  return style;
};
export const isTerrainStyle = (id: string | null | undefined): id is TerrainStyle => !!id && Object.hasOwn(GROUND_STYLES, id);
export const waterShoreColor = (id: TerrainStyle): string => terrainStyle(id).water.stops[0][1];
/** Cheap trait lookup (no allocation). Unknown ids behave as plain cartographic palettes. */
export const styleTraits = (id: string): StyleTraits => (isTerrainStyle(id) ? GROUND_STYLES[id].definition.traits : MAP_TRAITS);
