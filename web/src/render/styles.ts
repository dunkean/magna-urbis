/**
 * Map style system. A style is a `Palette`: a flat bag of design tokens for every layer (paper, ink, water,
 * land use fills and textures, roads, street space, building roof / outline / shadow, landmarks, walls, labels,
 * fonts, hillshade, contours, frame and cartouche). Both renderers (SVG in svg.ts, Canvas in canvas.ts) and the
 * label / legend modules read only from here, so switching style is a pure re-render of the same World.
 *
 * `StyleName` (gen/options.ts) only knows the first two styles; `MapStyle` is the full list used by the UI.
 */
import type { StyleName } from '../gen/options';
import type { WaterStyle } from './waterStyle';
import type { LandClassStyle } from './style/landClasses';
import { MAP_STYLES } from './style';

export type MapStyle = StyleName | 'minimal' | 'watabou' | 'engraving' | 'cadastre' | 'blueprint' | 'illuminated' | 'topographic' | 'night';
type LandKindKey = 'field' | 'meadow' | 'pasture' | 'forest' | 'orchard' | 'garden' | 'marsh' | 'commons';
type FrameKind = 'double' | 'thin' | 'ticks' | 'blueprint' | 'illuminated' | 'none';

/** State of the trees of a seasonal palette (seasonPalette.ts): its `treeFill` and `treeInk` carry the mean deciduous
 * tone of the moment, this what one tree symbol needs besides. */
interface PaletteSeason {
  /** Foliage and ink as authored: conifers and palms keep them all year. */
  fill: string;
  ink: string;
  /** Share of the deciduous trees in leaf. */
  leaf: number;
  /** Turned foliage of the deciduous trees, 0-1. */
  autumn: number;
  spring: number;
  /** Snow on the crowns, 0-1. */
  snow: number;
}

export interface Palette {
  name: MapStyle;
  label: string;
  paper: string;
  /** Pale land washes: the tint the grass leans to when the herbs lie dry, and the woods in autumn; absent: the calendar's own ratios multiply them. */
  paleSeasons?: Readonly<{ grass: string; autumn: string }>;
  ink: string;
  inkSoft: string;
  /** hypsometric stops: [t in 0..1 of relative land height, hex] */
  hypso: [number, string][];
  /** hillshade strength multiplier (0 = flat terrain) */
  shade: number;
  /** ink hatching on the shadow side of slopes (0 = none, 1 = strong); used by the engraving look */
  hatch: number;
  grain: number;
  seaFill: string;
  /** Single material for seas, lakes and their shallow river connections. */
  water: WaterStyle;
  lakeFill: string;
  waterEdge: string;
  ripple: string;
  rippleOpacity: number[];
  riverFill: string;
  riverEdge: string;
  /** Horizontal engraved lines over sea and lakes (spacing/width in meters). */
  waterLines: { color: string; opacity: number; gap: number; width: number } | null;
  contour: string;
  contourOpacity: number;
  /** Index contour width multiplier (thin ones stay at 1). */
  contourIndexW: number;
  frame: string;
  frameKind: FrameKind;
  /** Accent (gold) used by the illuminated frame / cartouche and the blueprint ticks. */
  accent: string;
  /** Drawing grid (blueprint, topographic). */
  grid: { color: string; opacity: number; step: number } | null;
  fontFamily: string;
  /** Land-use base fills. */
  land: Record<LandKindKey, string>;
  landOpacity: number;
  /** Woodland alpha of a palette that tints forests in its own `land.forest` (seasonal) instead of the shared forest tone. */
  forestTint?: number;
  /** Thin contour width multiplier (index ones use `contourIndexW`). */
  contourThinW?: number;
  /** Field strip edges and furlong lines (0 = a flat crop tint only). */
  furlongAlpha?: number;
  /** V2: the ink water raster cuts the land-use overlay above it, so rivers and lakes read over the tints. */
  waterAboveLand?: boolean;
  /** `multiply` keeps the hillshade visible through the tint (light maps); dark maps use `normal`. */
  landBlend: 'multiply' | 'normal';
  /** Refined land-use classes drawn with their own look (style/landClasses.ts); the others keep their parent's. */
  landClasses: LandClassStyle;
  /** Which land kinds carry a drawn texture (tree crowns, tufts, reeds...). */
  tex: Record<LandKindKey, boolean>;
  treeShape: 'blob' | 'crown' | 'dot';
  stripA: string;
  stripB: string;
  stripAlpha: [number, number];
  furrow: string;
  furrowAlpha: number;
  hedge: string;
  hedgeOn: boolean;
  treeFill: string;
  treeInk: string;
  /** Absent: no calendar (the trees as authored, in leaf). */
  season?: PaletteSeason;
  grass: string;
  reed: string;
  orchardDot: string;
  roadEdge: string;
  roadFill: string;
  trackFill: string;
  /**
   * Rural network (visual hierarchy below the cased roads): tracks, field ways and headlands are thin, earth-toned and
   * translucent, never paper-white. `ink` defaults to `trackFill`; alphas are stroke opacities.
   */
  rural: { ink?: string; track: number; way: number; headland: number };
  bridgeDeck: string;
  bridgeInk: string;
  farmRoof: string;
  farmInk: string;
  farmYard: string;
  marker: string;
  /** Urban layer. */
  urban: {
    street: string;
    streetEdge: string;
    yard: string;
    garden: string;
    gardenInk: string;
    /** Building roof fill / outline (+ outline width in meters). */
    mass: string;
    massEdge: string;
    massEdgeW: number;
    plotLine: string;
    plotAlpha: number;
    plotLightAlpha: number;
    plotW: number;
    place: string;
    placeInk: string;
    wall: string;
    wallFill: string;
    wallScale: number;
    towerScale: number;
    blockEdge: string;
    blockEdgeW: number;
    landmark: string;
    landmarkEdge: string;
    /** Cast shadow of the masses (solid, with hatching when zoomed in). */
    shadow: { color: string; alpha: number; dx: number; dy: number; hatch: boolean } | null;
    /** Lit windows (night): deterministic speckles on a share of the buildings. */
    lit: { color: string; density: number } | null;
  };
  /** Labels. */
  lab: {
    water: string;
    wood: string;
    town: string;
    halo: string;
    haloOp: number;
    /** Area labels (forests, quarters, town): spaced small caps or full caps. */
    areaCaps: 'small' | 'upper';
    /** Italic water labels (seas, lakes, rivers). */
    waterItalic: boolean;
    /** Lot numbers and block letters of the town plan, close up (cartography/surveyLabels.ts); absent: not drawn. */
    lots?: string;
    /** Spot heights and the heights written on the index contours (cartography/surveyLabels.ts); absent: not drawn. */
    heights?: string;
    contourHeights?: string;
  };
  /** Cartouche / legend panel. */
  cart: { fill: string; stroke: string; accent: string; ornate: boolean; op: number };
}

export const hexToRgb = (hex: string): [number, number, number] => {
  const v = parseInt(hex.slice(1), 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
};

export const PALETTES = Object.fromEntries(Object.values(MAP_STYLES).map(({ definition }) => [definition.id, definition.palette])) as Record<MapStyle, Palette>;

/** Display order for the UI. */
export const STYLE_LIST: { id: MapStyle; label: string }[] = (Object.values(PALETTES) as Palette[]).map(p => ({ id: p.name, label: p.label }));
export const isMapStyle = (v: string | null | undefined): v is MapStyle => !!v && Object.hasOwn(MAP_STYLES, v);

/** Ink of the rural network (tracks, field ways, headlands) of a style. */
export const ruralInk = (pal: Palette): string => pal.rural.ink ?? pal.trackFill;
