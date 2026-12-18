/**
 * The vegetation composition of every climate zone: which brush families stand in its woods, scrub, marshes, orchards and
 * hedges, and how open its woods are. One table for the Painted map's ground (paintedTrees.glsl through uPaintedFlora), the
 * Parchment marks (paperMarks.glsl through uPaperMix, same table) and the 3D trees of both (render/world/paintedTrees3d.ts through
 * vegetationPick): a fir wood in the Alps is a fir wood in every style, a savanna an open stand of flat-topped trees.
 *
 * Families and brush ids are the shared vegetation atlas's (vegetationAtlas.ts VEGETATION_FAMILIES): the same id is the
 * overhead crown of the 2D ground and the side-view billboard of the 3D tree, in the painted and the parchment sheets.
 */
import { CLIMATE_ZONES, type ClimateZone } from '../../../../../rust/bridge/terrainClimate';
import { forestHash } from '../../../../../rust/bridge/terrainForest';
import type { GroundTextureData } from '../module';
import { VEGETATION_FAMILIES, type VegetationFamily } from './vegetationAtlas';

type Table = readonly (readonly [VegetationFamily, number])[];
/** The rows of a zone: broadleaf woods, scrub (heath), marsh, orchard, hedge, needle woods. Setting ids 0..4 as Flora::pick. */
interface ZoneMix {
  woods: Table;
  scrub: Table;
  marsh: Table;
  orchard: Table;
  hedge: Table;
  needle: Table;
  /** Deciduous families shed their leaves out of the leaf season (temperate and cold zones). */
  winterBare: boolean;
}

const ZONES: Readonly<Record<ClimateZone, ZoneMix>> = {
  temperate: {
    woods: [['broadleaf', 1]],
    needle: [['conifer', 1]],
    scrub: [
      ['shrub', 3],
      ['broadleaf', 1],
    ],
    marsh: [
      ['willow', 2],
      ['shrub', 1],
    ],
    orchard: [['orchard', 1]],
    hedge: [
      ['shrub', 2],
      ['broadleaf', 1],
    ],
    winterBare: true,
  },
  continental: {
    woods: [
      ['broadleaf', 3],
      ['birch', 1.5],
      ['conifer', 1],
    ],
    needle: [['conifer', 1]],
    scrub: [
      ['shrub', 3],
      ['broadleaf', 1],
    ],
    marsh: [
      ['broadleaf', 1],
      ['shrub', 1],
    ],
    orchard: [['orchard', 1]],
    hedge: [
      ['shrub', 2],
      ['broadleaf', 1],
    ],
    winterBare: true,
  },
  nordic: {
    woods: [
      ['conifer', 2],
      ['birch', 1.2],
    ],
    needle: [['conifer', 1]],
    scrub: [
      ['shrub', 2],
      ['conifer', 1],
    ],
    marsh: [
      ['shrub', 1],
      ['broadleaf', 1],
    ],
    orchard: [['orchard', 1]],
    hedge: [['shrub', 1]],
    winterBare: true,
  },
  alpine: {
    woods: [
      ['conifer', 3],
      ['broadleaf', 1],
    ],
    needle: [['conifer', 1]],
    scrub: [
      ['dwarf', 2],
      ['shrub', 1],
    ],
    marsh: [['shrub', 1]],
    orchard: [['orchard', 1]],
    hedge: [['shrub', 1]],
    winterBare: true,
  },
  arctic: {
    woods: [
      ['dwarf', 2],
      ['conifer', 1],
      ['dead', 0.3],
    ],
    needle: [['conifer', 1]],
    scrub: [
      ['dwarf', 2],
      ['tussock', 1.5],
    ],
    marsh: [
      ['shrub', 1],
      ['grass', 1],
    ],
    orchard: [['orchard', 1]],
    hedge: [['shrub', 1]],
    winterBare: true,
  },
  // Holm oak and stone pine woods with olives, cypress windbreaks and olive groves: no boreal spruce under a southern sun.
  mediterranean: {
    woods: [
      ['holmOak', 3],
      ['stonePine', 2],
      ['olive', 0.7],
      ['broadleaf', 0.5],
    ],
    needle: [
      ['stonePine', 3],
      ['cypress', 1],
    ],
    scrub: [
      ['shrub', 3],
      ['olive', 0.7],
      ['holmOak', 0.5],
    ],
    marsh: [
      ['broadleaf', 2],
      ['cypress', 0.4],
    ],
    orchard: [
      ['olive', 3],
      ['orchard', 1],
    ],
    hedge: [
      ['shrub', 2],
      ['cypress', 1.2],
    ],
    winterBare: false,
  },
  steppe: {
    woods: [
      ['broadleaf', 2],
      ['shrub', 1],
    ],
    needle: [['conifer', 1]],
    scrub: [
      ['tussock', 2],
      ['thorn', 1.5],
      ['shrub', 1],
    ],
    marsh: [
      ['broadleaf', 1],
      ['grass', 1],
    ],
    orchard: [['orchard', 1]],
    hedge: [['shrub', 1]],
    winterBare: true,
  },
  savanna: {
    woods: [
      ['savanna', 6],
      ['dead', 0.25],
    ],
    needle: [['savanna', 1]],
    scrub: [
      ['thorn', 2],
      ['savanna', 1],
      ['tussock', 1],
    ],
    marsh: [
      ['palm', 1],
      ['broadleaf', 1],
    ],
    orchard: [
      ['palm', 1],
      ['orchard', 1],
    ],
    hedge: [['shrub', 1]],
    winterBare: false,
  },
  desert: {
    woods: [
      ['savanna', 2],
      ['palm', 1],
      ['dead', 0.4],
    ],
    needle: [['savanna', 1]],
    scrub: [
      ['thorn', 2],
      ['succulent', 1.5],
      ['dead', 0.3],
    ],
    marsh: [['palm', 1]],
    orchard: [
      ['palm', 3],
      ['olive', 1],
    ],
    hedge: [['shrub', 1]],
    winterBare: false,
  },
  tropical: {
    woods: [
      ['jungle', 4],
      ['broadleaf', 1.5],
      ['palm', 1],
    ],
    needle: [['broadleaf', 1]],
    scrub: [
      ['shrub', 1],
      ['palm', 0.5],
    ],
    marsh: [
      ['mangrove', 2],
      ['palm', 1],
    ],
    orchard: [
      ['palm', 1],
      ['orchard', 1],
    ],
    hedge: [['shrub', 1]],
    winterBare: false,
  },
  wetland: {
    woods: [
      ['broadleaf', 2],
      ['willow', 1],
    ],
    needle: [['conifer', 1]],
    scrub: [
      ['shrub', 2],
      ['grass', 1],
    ],
    marsh: [
      ['willow', 2],
      ['grass', 1],
      ['shrub', 1],
    ],
    orchard: [['orchard', 1]],
    hedge: [['shrub', 1]],
    winterBare: true,
  },
};

/** Row order of a zone's block in uPaintedFlora: setting 0..4 (woods, scrub, marsh, orchard, hedge), then 5 needle woods. */
const ROWS = ['woods', 'scrub', 'marsh', 'orchard', 'hedge', 'needle'] as const;
export const VEGETATION_ROWS_PER_ZONE = ROWS.length;
/** First family row of uPaintedFlora (paintedCommon.glsl PAINT_FAMILY_ROW). */
export const VEGETATION_FAMILY_ROW = CLIMATE_ZONES.length * VEGETATION_ROWS_PER_ZONE;

/** Family ids, in VEGETATION_FAMILIES order. */
export const VEGETATION_FAMILY_NAMES = Object.keys(VEGETATION_FAMILIES) as VegetationFamily[];
export const vegetationFamilyId = (name: VegetationFamily): number => VEGETATION_FAMILY_NAMES.indexOf(name);

const DECIDUOUS: ReadonlySet<VegetationFamily> = new Set(['broadleaf', 'orchard', 'birch', 'willow']);
/** The leaf tint of each family, laid over the brush's shade (the palette's crown colours vary it per tree). */
const TINTS: Readonly<Record<VegetationFamily, string>> = {
  broadleaf: '#86c878',
  conifer: '#4c8a63',
  palm: '#93b866',
  savanna: '#a3a35c',
  dead: '#b5a68d',
  leafless: '#b5a68d',
  shrub: '#93b274',
  orchard: '#80a65d',
  grass: '#a2b56e',
  // Stone pine a fresh blue-green, olive a silvery grey-green, holm oak a dark dull green, cypress the darkest.
  stonePine: '#6c9c70',
  olive: '#a6b08c',
  holmOak: '#61804f',
  cypress: '#3f6a4c',
  // Biome specimens: pale birch, deep jungle, dark mangrove, grey-green willow, blue-green succulent, dusty thorn, straw tussock,
  // dark dwarf shrub.
  birch: '#9cc47a',
  jungle: '#4f8f52',
  mangrove: '#5f8a5a',
  willow: '#a3bf7c',
  succulent: '#7fa37a',
  thorn: '#9aa07a',
  tussock: '#b3ad72',
  dwarf: '#7d9466',
};
/** Crown size of each family as a share of the woods lattice radius: a shrub or a grass tuft picked by a scrub or marsh row is
 * drawn under tree size. Never above 1: each ground pixel searches three cells, a larger crown would be cut. */
const SIZES: Readonly<Record<VegetationFamily, number>> = {
  broadleaf: 1,
  conifer: 0.85,
  palm: 0.75,
  savanna: 1,
  dead: 0.8,
  leafless: 1,
  shrub: 0.45,
  orchard: 1,
  grass: 0.3,
  stonePine: 1,
  olive: 0.7,
  holmOak: 0.9,
  cypress: 0.8,
  birch: 0.85,
  jungle: 1,
  mangrove: 0.8,
  willow: 0.95,
  succulent: 0.4,
  thorn: 0.5,
  tussock: 0.25,
  dwarf: 0.35,
};
/** Crown radius to brush uv: a crown of radius 1 spans 0.85 of its cell (54.5 of 64 px), the share the broad crowns are drawn
 * to; a narrower family (cypress) draws its plan smaller in the same cell. The 3D sprite shares the cell, so its side is the
 * crown radius over this, and vegetationAtlas.ts billboardScale matches its width to the plan as measured. */
export const VEGETATION_BRUSH_SCALE = 0.42578125;

/** The map's zone: the terrain's, else the nearest from its mean temperature (°C) and rainfall (mm). */
export function vegetationZone(zone: ClimateZone | null | undefined, temperature: number, rainfall: number): ClimateZone {
  if (zone) return zone;
  const humid = rainfall / Math.max(20 * temperature + 280, 120);
  if (humid < 0.3) return 'desert';
  if (temperature >= 20) return humid < 1.1 ? 'savanna' : 'tropical';
  if (temperature < 3) return humid < 0.75 ? 'arctic' : 'nordic';
  if (humid < 0.75) return temperature >= 13 ? 'mediterranean' : 'steppe';
  return temperature < 8 ? 'continental' : 'temperate';
}

/** Overhead brush uniforms: table row, whether deciduous trees shed, and the bare brush family. */
export function vegetationMix(zone: ClimateZone): [number, number, number] {
  const mix = ZONES[zone];
  return [CLIMATE_ZONES.indexOf(zone) * VEGETATION_ROWS_PER_ZONE, +mix.winterBare, vegetationFamilyId('leafless')];
}

const hex = (text: string): number[] => {
  const value = parseInt(text.replace('#', ''), 16);
  return [16, 8, 0].map(shift => ((value >> shift) & 255) / 255);
};

let flora: GroundTextureData | undefined;
/**
 * uPaintedFlora (RGBA32F, 5 texels wide). Row zone * 6 + r (r: woods, scrub, marsh, orchard, hedge, needle woods): texels 0..3
 * (family id, weight), texel 4 (entry count, total weight). Family rows hold the overhead brush range, UV scale,
 * seasonal leaf flag, then RGB tint and crown size. Static: one table serves every map.
 */
export function vegetationFloraTexture(name = 'uPaintedFlora'): GroundTextureData {
  if (flora && flora.name === name) return flora;
  const rows = VEGETATION_FAMILY_ROW + VEGETATION_FAMILY_NAMES.length;
  const data = new Float32Array(rows * 5 * 4);
  CLIMATE_ZONES.forEach((zone, z) =>
    ROWS.forEach((key, r) => {
      const entries = ZONES[zone][key];
      if (entries.length > 4) throw new Error('Vegetation table rows hold four entries');
      const row = z * VEGETATION_ROWS_PER_ZONE + r;
      entries.forEach(([family, weight], k) => data.set([vegetationFamilyId(family), weight, 0, 0], (row * 5 + k) * 4));
      data.set([entries.length, entries.reduce((sum, [, w]) => sum + w, 0), 0, 0], (row * 5 + 4) * 4);
    }),
  );
  VEGETATION_FAMILY_NAMES.forEach((family, id) => {
    const { first, count } = VEGETATION_FAMILIES[family];
    data.set([first, count, VEGETATION_BRUSH_SCALE, DECIDUOUS.has(family) ? 1 : 0], (VEGETATION_FAMILY_ROW + id) * 5 * 4);
    data.set([...hex(TINTS[family]), SIZES[family]], ((VEGETATION_FAMILY_ROW + id) * 5 + 1) * 4);
  });
  return (flora = { name, width: 5, height: rows, format: 'rgba32f', data, filter: 'nearest' });
}

export interface VegetationBrush {
  /** Brush id in the shared vegetation atlas (2D crown and 3D billboard) and its family. */
  index: number;
  family: VegetationFamily;
  /** Turn (rad) and mirror of the brush, its family tint, whether it sheds its leaves out of season, and the leafless brush
   * the ground lays instead once its leaves are gone (paintPick's leaf fall: hash byte 3 at or over the foliage). */
  turn: number;
  mirror: boolean;
  tint: readonly [number, number, number];
  sheds: boolean;
  bare: number;
  /** Crown size as a share of the woods lattice radius (paintPick's Brush.size). */
  size: number;
}

const fraction = (bits: number, shift: number): number => ((bits >>> shift) & 255) / 256;

/**
 * paintedCommon.glsl paintPick: the specimen of a tree. setting 0 woods, 1 scrub, 2 marsh, 3 orchard, 4 hedge; needle the stand's
 * needle share (stand.glsl forestEnvironment), hash the tree's brush hash. The season's leaf fall is left to the caller (`sheds`,
 * `bare`), so the pick is season-free.
 */
export function vegetationPick(zone: ClimateZone, setting: number, needle: number, hash: number): VegetationBrush {
  const mix = ZONES[zone];
  const more = forestHash(hash | 0, 7, 0, 0x7ee5);
  const entries = mix[ROWS[setting === 0 && fraction(hash, 8) < needle ? 5 : setting]];
  let choice = fraction(hash, 16) * entries.reduce((sum, [, w]) => sum + w, 0),
    family = entries[entries.length - 1][0];
  for (const [name, weight] of entries) {
    if (choice < weight) {
      family = name;
      break;
    }
    choice -= weight;
  }
  const { first, count } = VEGETATION_FAMILIES[family],
    leafless = VEGETATION_FAMILIES.leafless;
  const tint = hex(TINTS[family]);
  return { index: first + (more % count), family, turn: (fraction(more, 8) - 0.5) * 0.6, mirror: (more & 65536) !== 0, tint: [tint[0], tint[1], tint[2]], sheds: DECIDUOUS.has(family) && mix.winterBare, bare: leafless.first + (more % leafless.count), size: SIZES[family] };
}

/**
 * The parchment mark families of a zone, in paperMarks.glsl uPaperBrushFamily order: the woods' main family, the needle
 * family, the leafless winter broadleaf, palm, shrub, and the woods' second family (about one woods mark in six) when it
 * holds at least half the main one's weight. A parchment savanna then draws flat-topped trees, an alpine wood firs.
 */
export function vegetationMarks(zone: ClimateZone): readonly VegetationFamily[] {
  const { woods, needle } = ZONES[zone];
  const ranked = [...woods].sort((a, b) => b[1] - a[1]);
  const main = ranked[0][0],
    second = ranked[1] && ranked[1][1] >= 0.5 * ranked[0][1] ? ranked[1][0] : main;
  return [main, needle[0][0], 'leafless', 'palm', 'shrub', second];
}
