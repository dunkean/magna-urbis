/**
 * Looks of the refined land-use classes (rust/crates/core/src/landuse/classes.json): one row per class, read by every style.
 * An area keeps its parent in `kind` and its class in `landClass` (gen/landuse/landClasses.ts). A style draws a class with
 * its own look only when its palette lists it (`Palette.landClasses`); any other class keeps its parent's look, the declared
 * default of that style's table.
 *
 * - `tint`: the map tint, the parent's land colour (seasonal, biome and user colours included) mixed toward a hue.
 * - `hatch`: Parchment-like hatch, world stripes (recorder fillStripes) along the area's row angle (`across` turns them a
 *   quarter), crossed for dots and beds; spacing in metres, line width as a share of the spacing.
 * - `fence`: the area outline drawn in the hedge ink (paddocks; cadastre and topographic outline every class).
 * - `ground`: the GPU material (Satellite, Painted map; landClass.glsl): albedo mixed over the parent's material by `amount`,
 *   then a mark in `ink`; `period` and `width` in metres and share, `strength` the mark's mix.
 */
import contract from '../../../../rust/crates/core/src/landuse/classes.json';
import type { LandKind } from '../../gen/types';

export type LandClass = 'hay-meadow' | 'common-grazing' | 'summer-pasture' | 'paddock' | 'vineyard' | 'olive' | 'palm-garden' | 'market-garden' | 'huerta' | 'paddy' | 'terrace' | 'swidden' | 'reed' | 'fungal-grove' | 'lichen-grazing' | 'cave-fishpond';
/** Marks of the GPU ground (landClass.glsl landClassMark ids are index + 1). */
export const LAND_MARKS = ['rows', 'dots', 'bands', 'bunds', 'beds', 'stripes', 'tufts', 'fence', 'patches', 'reeds'] as const;
export type LandMark = (typeof LAND_MARKS)[number];
type Rgb = readonly [number, number, number];
/** Palette inks a hatch may take (seasonPalette.ts inks). */
type HatchInk = 'furrow' | 'grass' | 'reed' | 'orchardDot' | 'treeInk' | 'waterEdge';

export interface LandClassLook {
  label: readonly [en: string, fr: string];
  tint: readonly [toward: string, amount: number];
  hatch?: { ink: HatchInk; spacing: number; width: number; alpha: number; cross?: boolean; across?: boolean };
  fence?: boolean;
  ground: { color: Rgb; amount: number; mark: LandMark; ink: Rgb; period: number; width: number; strength: number };
}

const CLASSES: Record<string, { parent?: string; group: string }> = contract.classes;
/** The refined classes in contract order; the GPU class raster holds index + 1 (0: none). */
export const LAND_CLASSES = Object.keys(CLASSES).filter(id => CLASSES[id].parent) as LandClass[];
export const landClassParent = (id: LandClass): LandKind => CLASSES[id].parent as LandKind;
export const isLandClass = (id: string | undefined): id is LandClass => !!id && !!CLASSES[id]?.parent;

export const LAND_CLASS_LOOKS: Readonly<Record<LandClass, LandClassLook>> = {
  'hay-meadow': { label: ['Hay meadow', 'Pré de fauche'], tint: ['#d8d49a', 0.3], hatch: { ink: 'grass', spacing: 9, width: 0.45, alpha: 0.1 }, ground: { color: [0.43, 0.45, 0.27], amount: 0.45, mark: 'stripes', ink: [0.48, 0.48, 0.3], period: 8, width: 0.5, strength: 0.55 } },
  'common-grazing': {
    label: ['Common grazing', 'Pâtis commun'],
    tint: ['#c2b98e', 0.35],
    hatch: { ink: 'grass', spacing: 7, width: 0.14, alpha: 0.14, cross: true },
    ground: { color: [0.41, 0.39, 0.27], amount: 0.5, mark: 'tufts', ink: [0.29, 0.32, 0.2], period: 2.6, width: 0.26, strength: 0.6 },
  },
  'summer-pasture': {
    label: ['Summer pasture', 'Estive'],
    tint: ['#b9cda6', 0.4],
    hatch: { ink: 'grass', spacing: 10, width: 0.12, alpha: 0.12, cross: true },
    ground: { color: [0.37, 0.43, 0.28], amount: 0.5, mark: 'tufts', ink: [0.45, 0.44, 0.38], period: 3.6, width: 0.2, strength: 0.5 },
  },
  paddock: { label: ['Paddock', 'Enclos'], tint: ['#a9c487', 0.28], fence: true, ground: { color: [0.34, 0.42, 0.22], amount: 0.45, mark: 'fence', ink: [0.3, 0.27, 0.2], period: 0.9, width: 1, strength: 0.75 } },
  vineyard: { label: ['Vineyard', 'Vigne'], tint: ['#a8879a', 0.3], hatch: { ink: 'treeInk', spacing: 3.5, width: 0.3, alpha: 0.38 }, ground: { color: [0.47, 0.41, 0.31], amount: 0.85, mark: 'rows', ink: [0.2, 0.29, 0.13], period: 2.1, width: 0.39, strength: 0.85 } },
  olive: {
    label: ['Olive grove', 'Oliveraie'],
    tint: ['#b4b796', 0.4],
    hatch: { ink: 'orchardDot', spacing: 8, width: 0.28, alpha: 0.3, cross: true },
    // No mark: the trees of the rows are drawn themselves (modules/forest.glsl orchardCrown).
    ground: { color: [0.52, 0.47, 0.36], amount: 0.7, mark: 'dots', ink: [0.34, 0.37, 0.28], period: 9.5, width: 0.28, strength: 0 },
  },
  'palm-garden': {
    label: ['Palm garden', 'Palmeraie'],
    tint: ['#78a463', 0.4],
    hatch: { ink: 'treeInk', spacing: 9, width: 0.36, alpha: 0.36, cross: true },
    ground: { color: [0.4, 0.38, 0.27], amount: 0.6, mark: 'dots', ink: [0.17, 0.26, 0.13], period: 8.5, width: 0.38, strength: 0 },
  },
  'market-garden': {
    label: ['Market garden', 'Maraîchage'],
    tint: ['#a6bd74', 0.3],
    hatch: { ink: 'furrow', spacing: 5, width: 0.12, alpha: 0.32, cross: true },
    ground: { color: [0.36, 0.4, 0.24], amount: 0.6, mark: 'beds', ink: [0.4, 0.34, 0.24], period: 4, width: 0.16, strength: 0.6 },
  },
  huerta: { label: ['Huerta', 'Huerta'], tint: ['#8cb67e', 0.35], hatch: { ink: 'waterEdge', spacing: 7, width: 0.1, alpha: 0.38, cross: true }, ground: { color: [0.32, 0.42, 0.22], amount: 0.6, mark: 'beds', ink: [0.24, 0.33, 0.34], period: 6, width: 0.12, strength: 0.7 } },
  paddy: {
    label: ['Rice paddy', 'Rizière'],
    tint: ['#96bfb0', 0.45],
    hatch: { ink: 'waterEdge', spacing: 18, width: 0.06, alpha: 0.45, cross: true },
    ground: { color: [0.3, 0.4, 0.36], amount: 0.75, mark: 'bunds', ink: [0.36, 0.42, 0.24], period: 20, width: 0.06, strength: 0.9 },
  },
  terrace: {
    label: ['Terraced fields', 'Cultures en terrasses'],
    tint: ['#bdae80', 0.2],
    hatch: { ink: 'furrow', spacing: 6, width: 0.18, alpha: 0.5 },
    ground: { color: [0.42, 0.4, 0.28], amount: 0.35, mark: 'bands', ink: [0.3, 0.27, 0.2], period: 7, width: 0.2, strength: 0.7 },
  },
  swidden: { label: ['Swidden', 'Essart'], tint: ['#8f7f66', 0.4], hatch: { ink: 'furrow', spacing: 12, width: 0.2, alpha: 0.14, cross: true }, ground: { color: [0.3, 0.27, 0.22], amount: 0.6, mark: 'patches', ink: [0.34, 0.42, 0.22], period: 25, width: 0.5, strength: 0.8 } },
  reed: { label: ['Reed beds', 'Roselière'], tint: ['#c0b880', 0.35], hatch: { ink: 'reed', spacing: 2.5, width: 0.2, alpha: 0.3, across: true }, ground: { color: [0.48, 0.45, 0.3], amount: 0.6, mark: 'reeds', ink: [0.36, 0.38, 0.22], period: 1.2, width: 0.4, strength: 0.6 } },
  // Underdark classes (UNDERDARK_LAND_CLASSES): tints on the cave palette (render/biomes.ts), the parent's cap symbols on the
  // groves, a stipple on the lichen, still-water lines and dikes on the ponds; the cavern ground draws its own (cavernClass.glsl).
  'fungal-grove': { label: ['Fungal grove', 'Futaie de champignons'], tint: ['#6f5c86', 0.4], ground: { color: [0.17, 0.13, 0.17], amount: 0.7, mark: 'dots', ink: [0.42, 0.3, 0.4], period: 7, width: 0.42, strength: 0.85 } },
  'lichen-grazing': {
    label: ['Lichen grazing', 'Pâture de lichens'],
    tint: ['#b8b089', 0.45],
    hatch: { ink: 'grass', spacing: 8, width: 0.12, alpha: 0.16, cross: true },
    ground: { color: [0.36, 0.35, 0.25], amount: 0.65, mark: 'patches', ink: [0.22, 0.24, 0.19], period: 14, width: 0.5, strength: 0.45 },
  },
  'cave-fishpond': {
    label: ['Cave fishpond', 'Vivier souterrain'],
    tint: ['#3d5c68', 0.55],
    fence: true,
    hatch: { ink: 'waterEdge', spacing: 5, width: 0.08, alpha: 0.3 },
    ground: { color: [0.04, 0.08, 0.09], amount: 0.9, mark: 'bunds', ink: [0.26, 0.25, 0.21], period: 22, width: 0.08, strength: 0.85 },
  },
};

/** What a style draws of the refined classes: the classes with their own look (others keep the parent's), whether the
 * hatches show, and whether every class area is outlined (paddocks always are). */
export interface LandClassStyle {
  classes: readonly LandClass[];
  hatch: boolean;
  outline: boolean;
}
/** Every class with its own vector layer (classLayer). */
const VECTOR_CLASSES = LAND_CLASSES.filter(id => classLayer(id));
export const landClassStyle = (options: { hatch?: boolean; outline?: boolean }): LandClassStyle => ({ classes: VECTOR_CLASSES, hatch: !!options.hatch, outline: !!options.outline });
/** A monochrome or diagnostic sheet: every class keeps its parent's look. */
export const PARENT_LAND_CLASSES: LandClassStyle = { classes: [], hatch: false, outline: false };

/** The occupation kind of an area (ui/forestOccupation.ts classes, the crowns' and stands' gates): its parent, except a
 * vineyard, whose vines are low rows on open soil, not trees: it takes the garden's class, so no orchard crown, 3D fruit
 * tree or woods crown roots on it, and its look comes from its class (vine rows). */
export const occupationKind = (area: { kind: LandKind; landClass?: string }): LandKind => (area.landClass === 'vineyard' ? 'garden' : area.kind);
/** Whether an area plants orchard trees (fruit, olive, palm): the orchard lattice's 2D marks, 3D trees and ground crowns. */
export const plantsOrchardTrees = (area: { kind: LandKind; landClass?: string }): boolean => occupationKind(area) === 'orchard';

/** Row spacing in the class raster's top three bits: level 0..7 scales the class ground period by 2^((level - 4) / 6)
 * (0.63 to 1.41, steps of 12 %); 4, the class period, where the area gives no spacing. landClass.glsl decodes the same law. */
export const ROW_LEVEL_SHIFT = 5;
export function rowSpacingLevel(id: LandClass, spacing: number | undefined): number {
  if (!(spacing! > 0)) return 4;
  return Math.max(0, Math.min(7, Math.round(4 + 6 * Math.log2(spacing! / LAND_CLASS_LOOKS[id].ground.period))));
}
export const rowSpacingOfLevel = (id: LandClass, level: number): number => LAND_CLASS_LOOKS[id].ground.period * 2 ** ((level - 4) / 6);

/** GPU uniforms of the class looks (landClass.glsl), index 0 for "no class": tint (rgb, amount), ink (rgb, strength),
 * shape (mark id, period, width, parent slot of the occupation class weights). */
const OCCUPATION_SLOT: Record<LandKind, number> = { field: 1, meadow: 2, pasture: 3, orchard: 4, garden: 5, commons: 6, marsh: 10, forest: 0 };
/** Mean coverage of a mark (landClass.glsl fades a mark to it as the footprint nears the period), below 1: it rides in the
 * fraction of the shape's parent slot. Dots and tufts cover about 3 w², grids and beds 1.8 w, swathes and burnt patches
 * half, rows (the vine plants), bands, reeds and the fence their width. */
export function markMean(mark: LandMark, width: number): number {
  const mean = mark === 'dots' || mark === 'tufts' ? 3 * width * width : mark === 'stripes' || mark === 'patches' ? 0.5 : mark === 'bunds' || mark === 'beds' ? 1.8 * width : width;
  return Math.min(mean, 0.99);
}
export function landClassUniforms(): { uLandClassTint: number[]; uLandClassInk: number[]; uLandClassShape: number[] } {
  const tint = [0, 0, 0, 0],
    ink = [0, 0, 0, 0],
    shape = [0, 1, 0, 0];
  for (const id of LAND_CLASSES) {
    const g = LAND_CLASS_LOOKS[id].ground;
    tint.push(...g.color, g.amount);
    ink.push(...g.ink, g.strength);
    shape.push(LAND_MARKS.indexOf(g.mark) + 1, g.period, g.width, OCCUPATION_SLOT[occupationKind({ kind: landClassParent(id), landClass: id })] + markMean(g.mark, g.width));
  }
  return { uLandClassTint: tint, uLandClassInk: ink, uLandClassShape: shape };
}

/** Hatch layers group a class's areas by row direction, rounded to 15 degrees (scene.ts lc-<class>-h<degrees>). */
export const LAND_CLASS_HATCH_STEP = 15;
export const landClassHatchDegrees = (angle: number): number => (((Math.round((angle * 180) / Math.PI / LAND_CLASS_HATCH_STEP) * LAND_CLASS_HATCH_STEP) % 180) + 180) % 180;
export const landClassHatchName = (id: string, degrees: number): string => `lc-${id}-h${degrees}`;

/** The classes of the Underdark (land use underground only): the legend lists them on underdark maps only, the cavern
 * ground draws them in its own look (ground/modules/cavern/cavernClass.glsl). */
export const UNDERDARK_LAND_CLASSES: readonly LandClass[] = ['fungal-grove', 'lichen-grazing', 'cave-fishpond'];
export const isUnderdarkLandClass = (id: string | undefined): boolean => UNDERDARK_LAND_CLASSES.includes(id as LandClass);
/** Whether a class has a vector layer of its own (scene.ts lc-<class>): a vector sheet leaves the surface woods to the
 * forest painters; the fungal groves take their own tint under the parent's cap symbols. */
export function classLayer(id: LandClass): boolean {
  return landClassParent(id) !== 'forest' || id === 'fungal-grove';
}
/** Cutting stage of a fungal grove (rust landuse/special.rs finish) in the class raster's top three bits, in place of a row
 * level (ROW_LEVEL_SHIFT; a grove has no rows): 0 mature, 1 regrowth, 2 cut; undefined for any other class.
 * cavernClass.glsl decodes it. */
const FUNGAL_STAGES = ['mature', 'regrowth', 'cut'];
export const fungalStageLevel = (area: { landClass?: string; stage?: string }): number | undefined => (area.landClass === 'fungal-grove' ? Math.max(0, FUNGAL_STAGES.indexOf(area.stage ?? '')) : undefined);
