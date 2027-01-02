import type { PaintedTreePlacement } from './world/paintedTrees3d';
import { TREE_CELL_BLOCK, TREE_VOLUME_BLOCK } from '../../../rust/bridge/treeOwnership';
/** Satellite 3D near trees: low-poly instanced trees standing on the crowns the ground shader paints
 * (rust/bridge/terrainForest.ts, forestCrown). The placement below is a CPU port of forestCrown on the same
 * hash, lattices, field and occupation so the forest keeps its placement across views. Instances have a
 * stable, tree-specific range. Height and crown
 * form follow the tree's social class in its stand and its biome (terrainForestStature.ts, treeForm), with rare giants. Colours follow the crown palette and its grade per forest type, zone and season approximately (
 * autumn hues, leaf fall, snow load from a climate proxy): the painted crown keeps the exact Render colour. Display only. */
import { groundSnowAtAltitude } from './seasonPalette';
import type { FarmTreeIndex } from './farmTrees';
import { ForestRoom, forestCrownSetback } from './forestRoom';
import { VINE_FAMILY, clearingRoomOf, forestBeachAt, gridBilinear, occupationAt, occupationGate, onGrid, roomKeeps } from './vegetation/placement';
import { fieldVerge } from './vegetation/fieldVerge';
import { LAND_CLASSES, ROW_LEVEL_SHIFT, plantsOrchardTrees, rowSpacingLevel } from './style/landClasses';
import { calendarSeason, seasonWeights, type SeasonCalendar } from '../../../rust/bridge/terrainRenderV2Zones';
import type { ClimateZone } from '../../../rust/bridge/terrainClimate';
import { FOREST_BIOMES, FOREST_GIANT_PAINTED, FOREST_HEDGE_WIDEN, FOREST_LANDMARK, FOREST_LANDMARK_MAX, FOREST_LONE_WIDEN, forestBiomeRow, forestGiant, forestSocial, type ForestBiome, type ForestSocial } from '../../../rust/bridge/terrainForestStature';
import { ORCHARD_CLASS_TREES, ORCHARD_SPACING, orchardFits, orchardKeeps, orchardRasterRooted, orchardTree, type OrchardTree } from './orchardRows';
import { FOREST_CROWN_PIGMENTS, FOREST_FIELD, FOREST_TAU_TABLE, forestHash, type ForestField, type ForestOccupation } from '../../../rust/bridge/terrainForest';
import { pointInRing } from './util';
import { acaciaOf, conifersHere, isAcacia, isConifer, isEvergreen, OPEN_CLUMPS, OPEN_COVER, openStand, orchardSpecies, ownThorns, palmOf, speciesId, standSpecies, standTable, type Flora } from './vegetation/species';

/** Render distance of the near trees (m), adjustable: full trees within `near` (2/3 of it), none beyond `far`. */
export const TREE_DISTANCE_MIN = 200,
  TREE_DISTANCE_MAX = 5000,
  TREE_DISTANCE_DEFAULT = 600;
/** Reference of the budget: 16000 trees within 360 m. The cap grows with the area (distance squared) up to TREE_CEILING
 * (a frame costs TREE_VERTICES vertices per tree); past it, trees farther than `full` are thinned, not dropped. */
const TREE_REFERENCE_FAR = 360,
  TREE_REFERENCE_MAX = 16000,
  TREE_CEILING = 36000;
export interface TreeLimits {
  near: number;
  far: number;
  /** Upper bound on drawn trees. Blocks are visited nearest first, so the cap drops the farthest trees, never a hole near the eye. */
  max: number;
  /** Beyond this distance a crown is kept with probability (full / distance)², so the far ring stays populated under the cap. */
  full: number;
}
export const clampTreeDistance = (metres: number): number => (Number.isFinite(metres) ? clamp(Math.round(metres), TREE_DISTANCE_MIN, TREE_DISTANCE_MAX) : TREE_DISTANCE_DEFAULT);
export function treeLimits(distance: number): TreeLimits {
  const far = clampTreeDistance(distance),
    scale = (far / TREE_REFERENCE_FAR) ** 2,
    uncapped = TREE_REFERENCE_MAX * scale;
  let full = far;
  if (uncapped > TREE_CEILING) {
    // Expected count with the thinning, relative to the reference density: f(R) = R²(1 + 2 ln(far / R)), increasing up to far.
    const target = (TREE_CEILING / TREE_REFERENCE_MAX) * TREE_REFERENCE_FAR ** 2;
    let lo = 1,
      hi = far;
    for (let i = 0; i < 40; i++) {
      const mid = (lo + hi) / 2;
      if (mid * mid * (1 + 2 * Math.log(far / mid)) < target) lo = mid;
      else hi = mid;
    }
    full = lo;
  }
  return { near: (far * 2) / 3, far, max: Math.round(Math.min(uncapped, TREE_CEILING)), full };
}
/** Soft upper bound: ~x for small x, never above `cap` (natural variation survives, no pile of identical stands). */
const softCap = (x: number, cap: number): number => cap * Math.tanh(x / cap);
/** Side of the blocks a stream visits (m): a crown belongs to the block that holds its centre. */
export const TREE_BLOCK = TREE_CELL_BLOCK;
/** World blocks between two partial installs of a stream that is still being built (nearest blocks first). */
const PARTIAL_BLOCKS = 96;
/** Floats per instance: (x, y, ground z, r) (h, crown length, form: 0 broadleaf 1 conifer 2 parasol broadleaf 3 parasol conifer, phase =
 * tint x 2 pi) (season-independent r, g, b, flags + 256 x species: TREE_LEAFLESS | TREE_LARCH | TREE_FRUIT | TREE_DECIDUOUS | TREE_NEEDLE | TREE_PALM | TREE_SCRUB as an integer). */
export const TREE_STRIDE = 12;

export interface TreeInputs {
  /** Told the procedural id and the cell of every root, in emission order: a probe for the tests. */
  emittedId?(id: number, cell: number): void;
  field: ForestField;
  occupation?: ForestOccupation;
  seed: number;
  climate: { temperature: number; precipitation: number };
  renderV2: number;
  zone: number;
  /** Of the map (species.ts floraOf). Absent: the one set on this page. A worker has none of its own. */
  flora?: Flora;
  season: number;
  /** Calendar setting 'crownSnow' (0 bare crowns, 1 heavily laden); the zone default when absent. */
  crownSnow?: number;
  /** Repaint the standalone terrain mesh in the paper ground palette. */
  paperMap?: boolean;
  /** Climate zone and calendar of the map: the deciduous leaf state and the larch share, as the painted crowns read them
   * (v2SeasonLeaf, v2SeasonClimate). Absent: a climate proxy. */
  climateZone?: ClimateZone;
  calendar?: SeasonCalendar;
  /** Displayed water cover 0..1 at a point (tile water masks); undefined: dry. */
  water(x: number, y: number): number;
  height(x: number, y: number): number | undefined;
  /** Natural ground slope (m/m) under a crown centre, before exaggeration and town shaping (TerrainHeights.naturalSlopeAt):
   * the painted crowns' cliff test. Absent: no cliff test, and the modelled trees may stand on rock the 2D ground leaves bare. */
  slope?(x: number, y: number): number;
  /** Painted map: the woods as atlas sprites on the painted ground's own stamps (world/paintedTrees3d.ts), not modelled trees. */
  painted?: PaintedTreePlacement;
  /** The trees of the farmsteads, on the crowns painted on their lots. */
  farms?: FarmTreeIndex;
  /** The yard, court, park and square trees rooted in the block (paintedTrees3d.ts TreeYards.modelled). */
  yards?: readonly YardTree[];
}
/** A town tree, on the crown its flat stamp paints. */
export interface YardTree {
  x: number;
  y: number;
  radius: number;
  /** Draw of the tree 0..1: its tone. */ tint: number;
  kind: 'broadleaf' | 'conifer' | 'palm' | 'shrub';
  /** Number of its species (vegetation/species.ts). */
  species: number;
  deciduous: boolean;
  /** Height (m) its crown starts at, where the trunk under it is drawn by the building that carries the tree. */
  base?: number;
}
export function treeBiomeKey(inputs: Pick<TreeInputs, 'zone' | 'climateZone' | 'climate'>): string {
  return [inputs.zone, inputs.climateZone, inputs.climate.temperature, inputs.climate.precipitation].join('|');
}
export interface TreeView {
  x: number;
  y: number;
  forwardX: number;
  forwardY: number;
  /** Render distance (m); the default when absent. */ distance?: number;
  /** Whether the block of side TREE_BLOCK with this centre can show in the frame: those blocks are built first, nearest
   * first, then the others (a tilted eye does not fill the unseen ground under it before the visible trees). */
  inView?: (x: number, y: number) => boolean;
  /** Every tree whose centre lies in this square instead, its corners on the TREE_BLOCK grid: no distance, direction,
   * thinning or cap (the world view builds its trees per block of the map, render/world/treesBlocks.ts). */
  area?: { minX: number; minY: number; maxX: number; maxY: number };
  /** Asset exports can sample one cell block per square of this side, in blocks. */
  areaBlockStep?: number;
}

/** Height of a farm tree over its crown radius: a standard fruit tree (orchardRows.ts orchardTree). */
const FARM_TREE_HEIGHT = 2.6;

/** Form, height over the crown radius and crown share of the height of each kind of town tree. */
const YARD_FORMS: Readonly<Record<YardTree['kind'], readonly [form: number, height: number, crown: number]>> = { broadleaf: [0, 2.7, 0.68], conifer: [1, 4.2, 0.9], palm: [0, 3.4, 0.25], shrub: [0, 1.2, 0.94] };

/** They stay green down to the foot, however close their neighbours. */
const COLUMNAR: ReadonlySet<number> = new Set((['cypress', 'poplar', 'saguaro', 'candelabra', 'pricklyPear'] as const).map(speciesId));

/** Cover of the woods, needle share and its weight of each V2 zone: ZoneArt forest rows of climate.ts. */
export const V2_ZONE_FOREST: readonly (readonly [number, number, number])[] = [
  [1, 0.12, 0.45],
  [0.62, 0.3, 0.45],
  [1, 0.55, 0.55],
  [1, 0.92, 0.75],
  [1, 0.9, 0.85],
  [0.05, 0.98, 0.95],
  [0.22, 0.2, 0.5],
  [0.12, 0, 1],
  [0.42, 0, 1],
  [1, 0, 1],
  [0.55, 0.08, 0.7],
];
/** Altitude treeline shift of each V2 zone (°C): ZoneArt wet row .w of climate.ts, the 2D crowns' uClimateArt[5].w. */
const V2_ZONE_TREELINE: readonly number[] = [0, 0, 0.5, 1, 3.5, 2, 0, 0, 0, 0, 0];
const CROWN_CDF = [0, 0, 0, 0.0005, 0.0063, 0.0336, 0.1125, 0.2742, 0.4998, 0.7261, 0.8874, 0.9665, 0.9936, 0.9994, 1, 1, 1];
const sstep = (a: number, b: number, v: number): number => {
  let t = (v - a) / (b - a);
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  return t * t * (3 - 2 * t);
};
const clamp = (v: number, a = 0, b = 1): number => (v < a ? a : v > b ? b : v);
const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
const u8 = (h: number, shift: number): number => (((h >>> shift) & 255) + 0.5) / 256;

/** Climate proxy of the stands: tropical and dry shares, and the (Mediterranean, tropical, savanna) kind shares. */
export function treeClimateKind(T: number, P: number): { trop: number; dry: number; humid: number; kind: [number, number, number] } {
  const humid = P / Math.max(20 * T + 280, 120),
    trop = sstep(13, 19, T - 6),
    dry = 1 - sstep(0.8, 2, humid);
  const savanna = trop * sstep(0.3, 0.6, dry);
  return { trop, dry, humid, kind: [(1 - trop) * sstep(10, 14, T) * sstep(0.35, 0.7, dry), trop - savanna, savanna] };
}

/** Instance flags (float 11, an integer): what the season may do to a tree. The season itself enters only through the draw
 * uniforms (treeSeasonUniforms), so a change of date or calendar colours recolours the trees without rebuilding a block. */
export const TREE_LEAFLESS = 1, // may stand bare (deciduous broadleaf, larch, fruit tree): its branch mesh when leaf < 0.5
  TREE_LARCH = 2,
  TREE_FRUIT = 4,
  TREE_DECIDUOUS = 8, // broadleaf autumn hues and leaf fall
  TREE_NEEDLE = 16, // the conifers' snow retention
  TREE_PALM = 32, // evergreen fronds, including cultivated palms and warm lowland groves
  TREE_SCRUB = 64, // low gallery broadleaf, with foliage down to the bank
  TREE_GROVE = 128, // an evergreen of an orchard, as TREE_FRUIT for the others
  TREE_SPECIES_UNIT = 256; // the number of the species (vegetation/species.ts) above the flags
export const speciesOf = (flags: number): number => Math.floor(flags / TREE_SPECIES_UNIT);
/** The season of the trees as draw uniforms (treesShader.ts WORLD_TREE_VS). */
export interface TreeSeason {
  /** Leaf state of the deciduous trees: below 0.5 they draw their branches. */
  leafless: boolean;
  /** (leaf of the crown colours, broadleaf autumn share, larch gold share, fruit summer share). */
  colour: Float32Array;
  /** (fruit leaf, fruit autumn share, conifer snow load, broadleaf snow load). */
  fruitSnow: Float32Array;
  /** Snow on level ground over an altitude band (m): SNOW_LUT samples from `snowBand.x` to `snowBand.y`. */
  snowBand: Float32Array;
  snowLut: Float32Array;
}
export const SNOW_LUT = 8;
/** Season scalars of the map, from its date, zone, calendar and climate: the same arithmetic the instances once baked. */
export function treeSeasonUniforms(inputs: Pick<TreeInputs, 'season' | 'renderV2' | 'climateZone' | 'calendar' | 'crownSnow' | 'climate'>): TreeSeason {
  const season = inputs.season,
    v2 = inputs.renderV2 > 0,
    { kind } = treeClimateKind(inputs.climate.temperature, inputs.climate.precipitation),
    sx = Math.max(-Math.sin(6.2831853 * season), 0),
    at = (((season % 1) + 1) % 1) * 4,
    winter = Math.max(0, 1 - Math.min(Math.abs(at), Math.abs(at - 4))),
    evergreen = v2 ? kind[0] + kind[1] : 1,
    year = v2 && inputs.climateZone ? calendarSeason(inputs.climateZone, inputs.calendar) : undefined,
    w = seasonWeights(season),
    leaf = year ? clamp(year.leaf.reduce((sum, v, i) => sum + v * w[i], 0)) : 1 - winter * (1 - evergreen) * 0.9,
    temperate = 1 - kind[0] - kind[1] - kind[2],
    crownSnow = clamp(inputs.crownSnow ?? inputs.calendar?.crownSnow ?? 0.7);
  const snowAt = v2 ? groundSnowAtAltitude({ season, climate: inputs.climate, climateZone: inputs.climateZone ?? 'temperate', calendar: inputs.calendar }) : () => 0;
  // The snow rises monotonically with altitude: find where it starts and where it is full, and sample the band between.
  let low = Infinity,
    high = Infinity;
  for (let z = 0; z <= 9000 && high === Infinity; z += 25) {
    const s = snowAt(z);
    if (low === Infinity && s > 0.001) low = Math.max(0, z - 25);
    if (s > 0.999) high = z;
  }
  if (high === Infinity) high = 9000;
  if (low === Infinity) low = high = 1e6;
  const snowLut = Float32Array.from({ length: SNOW_LUT }, (_, i) => snowAt(low + ((high - low) * i) / (SNOW_LUT - 1)));
  return {
    leafless: leaf < 0.5,
    colour: Float32Array.of(v2 ? leaf : 1, v2 ? sx * temperate : 0, v2 ? 0.85 * sx : 0, 0.5 - 0.5 * Math.cos(6.2831853 * (v2 ? season : 0.5))),
    fruitSnow: Float32Array.of(v2 ? leaf : 1, sx * temperate * 0.65, 0.45 * mix(0.24, 0.62, crownSnow), 0.45 * mix(0.2, 0.8, crownSnow)),
    snowBand: Float32Array.of(low, Math.max(high, low + 1)),
    snowLut,
  };
}
/** WORLD_TREE_VS seasonColour and snowLoad on the CPU (asset exports): an instance's colour, snow load and bare state. */
export function seasonedTree(season: TreeSeason, rgb: readonly number[], flags: number, tint: number, z: number): { rgb: number[]; snow: number; bare: boolean } {
  const [leaf, fall, gold, summer] = season.colour,
    [fruitLeaf, fruitFall, needleSnow, broadSnow] = season.fruitSnow,
    bare = [0.31, 0.27, 0.23].map(v => v * (0.85 + 0.3 * tint)),
    blend = (c: number[], to: readonly number[], t: number) => c.map((v, i) => mix(v, to[i], t));
  let c = [...rgb];
  if (flags & TREE_LARCH)
    c = blend(
      blend(
        c,
        [0.7, 0.52, 0.17].map(v => v * (0.9 + 0.2 * tint)),
        gold,
      ),
      bare,
      1 - leaf,
    );
  if (flags & TREE_DECIDUOUS) {
    if (fall > 0) {
      const pick = (tint * 5.31) % 1,
        late = (tint * 3.77) % 1,
        hue = pick < 0.38 ? [0.86, 0.46, 0.07] : pick < 0.56 ? [0.64, 0.18, 0.07] : pick < 0.86 ? [0.86, 0.66, 0.1] : [0.3, 0.4, 0.12],
        lift = pick < 0.38 ? 1.35 : pick < 0.56 ? 1.08 : pick < 0.86 ? 1.4 : 1,
        lum = (v: readonly number[]) => 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2],
        scale = (lum(c) * lift) / lum(hue);
      c = blend(
        c,
        hue.map(v => v * scale),
        fall * (pick < 0.86 ? 0.92 : 0.4) * (0.75 + 0.25 * late),
      );
    }
    c = blend(c, bare, 1 - leaf);
  }
  if (flags & TREE_FRUIT)
    c = blend(
      blend(
        c.map((v, i) => v * mix(1, [0.88, 1.0882353, 1.0666667][i], summer)),
        [0.47, 0.34, 0.12],
        fruitFall,
      ),
      bare,
      1 - fruitLeaf,
    );
  const [low, high] = season.snowBand,
    t = clamp((z - low) / (high - low)) * (SNOW_LUT - 1),
    i = Math.min(Math.floor(t), SNOW_LUT - 2),
    snow = mix(season.snowLut[i], season.snowLut[i + 1], t - i) * (flags & TREE_NEEDLE ? needleSnow : broadSnow);
  return { rgb: c, snow, bare: !!(flags & TREE_LEAFLESS) && season.leafless };
}
const tauOf = (d: number): number => {
  const u = clamp(d, 0, 0.985) * 32,
    k = Math.min(Math.floor(u), 31);
  return mix(FOREST_TAU_TABLE[k], FOREST_TAU_TABLE[k + 1], u - k);
};
const rhoOf = (tau: number): number => 0.5 + 0.4 * Math.max(0, (tau - 0.55) / 0.45);
const MAX_RHO = rhoOf(tauOf(0.985));
const CROWN_SPACING = [0, 1, 2, 3, 4, 5, 6].map(level => 2 * 2 ** (level * 0.5));
const lookupCrown = (x: number): number => {
  const u = clamp(x) * 16,
    k = Math.min(Math.floor(u), 15);
  return mix(CROWN_CDF[k], CROWN_CDF[k + 1], u - k);
};
/** forestRadius: the field's crown allometry scaled by the biome (FOREST_BIOMES broad/needle). */
const radiusOf = (height: number, needle: number, dry: number, biome: ForestBiome): number => mix((0.24 * height + 1) * (1 + 0.45 * dry) * biome.broad, (0.07 * height + 0.55) * biome.needle, needle);
const heightGate = (h: number): number => sstep(2, 6, h);
/** Lone field tree, as the shader's forestFieldTree: one seeded point per FOREST_FIELD.cell, kept with probability
 * FOREST_FIELD.tree (times the natural potential), rooted in the lattice cell holding it on the nearest level. */
function fieldTree(i: number, j: number, level: number, s: number, centreLevel: number, cover: number, height: number, crownSeed: number): boolean {
  if (level !== Math.min(Math.floor(centreLevel + 0.5), 5)) return false;
  const cx = Math.floor(((i + 0.5) * s) / FOREST_FIELD.cell),
    cy = Math.floor(((j + 0.5) * s) / FOREST_FIELD.cell),
    h = forestHash(cx, cy, 733, crownSeed);
  if (u8(h, 16) >= FOREST_FIELD.tree * Math.min(cover * 3, 1) * heightGate(height)) return false;
  const tx = (cx + 0.1 + 0.8 * u8(h, 0)) * FOREST_FIELD.cell,
    ty = (cy + 0.1 + 0.8 * u8(h, 8)) * FOREST_FIELD.cell;
  return Math.floor(tx / s) === i && Math.floor(ty / s) === j;
}

/** Same gradients, fades and lattices as forestGradient/forestPerlin/forestGlade. */
function gradient(cx: number, cy: number, seed: number, out: number[]): void {
  const h = forestHash(cx, cy, 991, (seed ^ 0x6a09e667) >>> 0);
  out[0] = (h & 255) / 128 + (0.5 / 128 - 1);
  out[1] = ((h >>> 8) & 255) / 128 + (0.5 / 128 - 1);
}
const g00 = [0, 0],
  g10 = [0, 0],
  g01 = [0, 0],
  g11 = [0, 0];
function perlin(x: number, y: number, ox: number, oy: number, seed: number): number {
  const cx = Math.floor(x),
    cy = Math.floor(y),
    fx = x - cx,
    fy = y - cy;
  gradient(cx + ox, cy + oy, seed, g00);
  gradient(cx + ox + 1, cy + oy, seed, g10);
  gradient(cx + ox, cy + oy + 1, seed, g01);
  gradient(cx + ox + 1, cy + oy + 1, seed, g11);
  const n00 = g00[0] * fx + g00[1] * fy,
    n10 = g10[0] * (fx - 1) + g10[1] * fy,
    n01 = g01[0] * fx + g01[1] * (fy - 1),
    n11 = g11[0] * (fx - 1) + g11[1] * (fy - 1);
  const ux = fx * fx * fx * (fx * (fx * 6 - 15) + 10),
    uy = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
  return n00 + ux * (n10 - n00) + uy * (n01 - n00) + ux * uy * (n00 - n10 - n01 + n11);
}
function patchValue(x: number, y: number, seed: number): number {
  const fine = perlin(x / 56, y / 56, 0, 0, seed);
  // mat2(.83,.39,-.21,1.27) is column-major in GLSL.
  const glade = perlin((0.83 * x - 0.21 * y) / 210 + 43.1, (0.39 * x + 1.27 * y) / 210 - 17.7, 7919, -4421, seed);
  return clamp((0.5 * fine + 0.866 * glade) * 0.6 + 0.5);
}

interface Stand {
  cover: number;
  height: number;
  needle: number;
  tone: number;
}
interface Climate {
  trop: number;
  dry: number;
  humid: number;
  kind: [number, number, number];
  kappaBase: number;
}

/** Live crown ratio (crown length over tree height) of a 3D tree by social class (ForestSocial.rank: young,
 * suppressed, intermediate, co-dominant, dominant, open-grown), broadleaf then tall conifer. A forest-grown broadleaf
 * carries its crown on the upper half to two thirds of the stem, a dominant's reaching lowest; young trees are crown
 * almost to the ground, open-grown trees nearly as deep as they are tall. The spire profile additionally limits the clear stem in metres (treeForm). */
const CROWN_RATIO: readonly (readonly [number, number])[] = [
  [0.85, 0.9],
  [0.6, 0.55],
  [0.6, 0.5],
  [0.64, 0.55],
  [0.68, 0.6],
  [0.88, 0.92],
];
/** Lightness of a class: young foliage reads lighter, shade crowns under the canopy darker. */
/** Tree forms (instance float 6, read by the tree shader): broadleaf ovoid, conifer spire, broadleaf parasol, conifer parasol. */
const FORM_BROAD = 0,
  FORM_SPIRE = 1,
  FORM_PARASOL = 2;
/** Tallest credible tree of each form (m), giants included: a spire (spruce, fir, pine), an umbrella pine, a savanna
 * parasol, a broadleaf outside and inside the tropical forest (emergents). */
const SPIRE_MAX = 40,
  UMBRELLA_MAX = 20,
  PARASOL_MAX = 24,
  BROAD_MAX = 42,
  EMERGENT_MAX = 64;
/** A conifer giant over its stand top: an old tree among its neighbours, never a spire standing out of the forest. */
const CONIFER_GIANT = 1.2;
const tallest = (shape: number, tropical: number): number => (shape >= FORM_PARASOL ? (shape === FORM_PARASOL ? PARASOL_MAX : UMBRELLA_MAX) : shape === FORM_SPIRE ? SPIRE_MAX : mix(BROAD_MAX, EMERGENT_MAX, tropical));
/** 3D form of one tree on top of its painted crown's class: `height` over the stand top height, `crown` the live crown
 * ratio and `shape` the instance form. */
interface TreeForm {
  height: number;
  crown: number;
  shape: number;
}
/** Giants keep a full crown on a stout stem: temperate veterans about 0.7 of their height, tropical emergents a clear bole
 * of about half their height, landmark trees in open land 0.85. Conifer spires retain low boughs.
 * Parasols (flat-topped crown in the upper third, on a bare bole): savanna acacias, the savanna share of broadleaves, and
 * Mediterranean umbrella pines. `pick` (0..1) draws the parasol broadleaves. */
function treeForm(form: TreeForm, social: ForestSocial, biome: ForestBiome, giant: boolean, needle: boolean, margin: number, krumm: number, kind: readonly number[], top: number, v: number, w: number, pick: number): void {
  let crown: number;
  if (giant) {
    form.height = (needle ? CONIFER_GIANT : biome.giantHeight) * (0.9 + 0.2 * v);
    crown = social.rank === 5 ? 0.85 : needle ? 0.82 : mix(0.7, 0.5, kind[1]);
  } else {
    form.height = social.share;
    crown = CROWN_RATIO[social.rank][needle ? 1 : 0] + biome.crown;
    // Short conifers retain more of their lower boughs.
    if (needle && social.rank < 5) crown = mix(0.8, crown, sstep(15, 30, top * social.share));
    // Crowns at a margin get side light and keep their lower branches.
    if (social.rank < 5) crown += margin * (needle ? 0.2 : 0.1);
  }
  const desert = biome === FOREST_BIOMES[7];
  const stonePine = needle && biome === FOREST_BIOMES[1];
  const parasol = stonePine || (krumm < 0.5 && pick < (needle ? 0.5 * kind[0] : kind[2]));
  if (parasol) crown = desert ? 0.45 + 0.12 * v : 0.38;
  form.shape = (needle ? FORM_SPIRE : FORM_BROAD) + (parasol ? FORM_PARASOL : 0);
  // Krummholz is branched to the ground.
  if (!stonePine) crown = mix(crown, 0.95, krumm);
  crown += (w - 0.5) * 0.12;
  // On a tall fir a fractional bole can be several storeys high. Anchor the first live boughs in metres.
  if (needle && !parasol) crown = Math.max(crown, 0.76, 1 - (3 + 3 * w) / Math.max(1.5, top * form.height));
  form.crown = clamp(crown, 0.25, 0.97);
}

/** Builds the instance stream of the crowns within the render distance of the eye, in front of it. */
export function buildNearTrees(inputs: TreeInputs, view: TreeView): Float32Array {
  const work = buildNearTreesSteps(inputs, view);
  let step = work.next();
  while (!step.done) step = work.next();
  return step.value;
}

/** Diagnostics of the vine stands since the last reset (v2/testHook.ts vineProbe): lattice points tried inside the
 * vineyards' bounds, refused by the occupation (class, room, ways) or the ground, stood; the first refused and stood points. */
export const VINE_PROBE: { calls: number; patches: number; tried: number; gated: number; ground: number; emitted: number; sample?: Record<string, number | undefined>; point?: Record<string, number> } = { calls: 0, patches: 0, tried: 0, gated: 0, ground: 0, emitted: 0 };
/** Most vine plants one call stands: about 2 ha of vineyard at 2.1 x 1.26 m (a streamed 96 m block holds at most 3,500). */
export const VINE_MAX = 8_000;
/** Range [u0, u1, v0, v1] of points (x, y, ...) or {x, y}[] in the frame of axis (ca, sa). */
function frameRange(points: readonly number[] | readonly { x: number; y: number }[], ca: number, sa: number): [number, number, number, number] {
  let u0 = Infinity,
    u1 = -Infinity,
    v0 = Infinity,
    v1 = -Infinity;
  const n = typeof points[0] === 'number' ? points.length / 2 : points.length;
  for (let k = 0; k < n; k++) {
    const p = points[k] as { x: number; y: number },
      x = typeof points[0] === 'number' ? (points[2 * k] as number) : p.x,
      y = typeof points[0] === 'number' ? (points[2 * k + 1] as number) : p.y;
    const u = x * ca + y * sa,
      v = -x * sa + y * ca;
    u0 = Math.min(u0, u);
    u1 = Math.max(u1, u);
    v0 = Math.min(v0, v);
    v1 = Math.max(v1, v);
  }
  return [u0, u1, v0, v1];
}
const orchardIndexes = new WeakMap<Orchards, OrchardIndex>();
type Orchards = NonNullable<NonNullable<ForestOccupation['detail']>['orchards']>;
type TreeArea = NonNullable<TreeView['area']>;
type OrchardBounds = { patch: Orchards[number]; u0: number; u1: number; v0: number; v1: number };
/** The point index of the orchards, kept with the occupation that carries it: the world view builds its trees in many
 * small blocks, each of which would index the whole map again. */
class OrchardIndex {
  readonly room: ForestRoom;
  private readonly cells = new Map<number, number[]>();
  private readonly bounds: OrchardBounds[];

  constructor(orchards: Orchards) {
    this.room = new ForestRoom([], orchards);
    this.bounds = orchards.map((patch, id) => {
      const [ca, sa] = patch.along;
      let x0 = Infinity,
        x1 = -Infinity,
        y0 = Infinity,
        y1 = -Infinity;
      let u0 = Infinity,
        u1 = -Infinity,
        v0 = Infinity,
        v1 = -Infinity;
      for (const { x, y } of patch.poly) {
        const u = x * ca + y * sa,
          v = -x * sa + y * ca;
        x0 = Math.min(x0, x);
        x1 = Math.max(x1, x);
        y0 = Math.min(y0, y);
        y1 = Math.max(y1, y);
        u0 = Math.min(u0, u);
        u1 = Math.max(u1, u);
        v0 = Math.min(v0, v);
        v1 = Math.max(v1, v);
      }
      for (let by = Math.floor(y0 / TREE_VOLUME_BLOCK); by <= Math.floor(y1 / TREE_VOLUME_BLOCK); by++)
        for (let bx = Math.floor(x0 / TREE_VOLUME_BLOCK); bx <= Math.floor(x1 / TREE_VOLUME_BLOCK); bx++) {
          const key = by * 65536 + bx;
          let cell = this.cells.get(key);
          if (!cell) this.cells.set(key, (cell = []));
          cell.push(id);
        }
      return { patch, u0, u1, v0, v1 };
    });
  }

  *inArea({ minX, minY, maxX, maxY }: TreeArea): Generator<OrchardBounds> {
    const side = TREE_VOLUME_BLOCK;
    const x0 = Math.floor(minX / side),
      x1 = Math.ceil(maxX / side) - 1;
    const y0 = Math.floor(minY / side),
      y1 = Math.ceil(maxY / side) - 1;
    if (x0 === x1 && y0 === y1) {
      for (const id of this.cells.get(y0 * 65536 + x0) ?? []) yield this.bounds[id];
      return;
    }
    // The standalone view may span several cells. Keep parcel order for deterministic output and budget cuts.
    const ids = new Set<number>();
    for (let by = y0; by <= y1; by++) for (let bx = x0; bx <= x1; bx++) for (const id of this.cells.get(by * 65536 + bx) ?? []) ids.add(id);
    for (const id of [...ids].sort((a, b) => a - b)) yield this.bounds[id];
  }
}

/** Whether a modelled crown of this width keeps off the room's parcels (eight probes at 1.22 times its width). */
function crownClears(room: ForestRoom, x: number, y: number, width: number): boolean {
  for (let k = 0; k < 8; k++) {
    const a = (k * Math.PI) / 4;
    if (!room.keeps(x + 1.22 * width * Math.cos(a), y + 1.22 * width * Math.sin(a), 0)) return false;
  }
  return true;
}

function orchardIndexOf(orchards: Orchards): OrchardIndex {
  let index = orchardIndexes.get(orchards);
  if (!index) orchardIndexes.set(orchards, (index = new OrchardIndex(orchards)));
  return index;
}
/** Same instance order and arithmetic, with one bounded world block per step. Blocks run nearest first; `partial`
 * receives the stream built so far every PARTIAL_BLOCKS blocks, so trees appear around the eye before the rest. That
 * partial stream is a view of the buffer being filled: valid during the call only (the uploads copy it). */
export function* buildNearTreesSteps(inputs: TreeInputs, view: TreeView, partial?: (values: Float32Array) => void): Generator<void, Float32Array> {
  const limits = treeLimits(view.distance ?? TREE_DISTANCE_DEFAULT),
    TREE_FAR = limits.far,
    TREE_MAX = limits.max,
    full2 = limits.full * limits.full;
  const { field, occupation: occ, seed } = inputs,
    T = inputs.climate.temperature,
    P = inputs.climate.precipitation;
  const { humid, trop, dry, kind } = treeClimateKind(T, P);
  const v2 = inputs.renderV2 > 0;
  const climate: Climate = { trop, dry, humid, kind, kappaBase: mix(0.25, 0.78, sstep(0.9, 1.8, humid)) * (1 - 0.6 * trop) * (1 - 0.5 * kind[0]) * (1 - 0.85 * kind[2]) };
  // A V2 map without a zone takes the temperate art, as the ground's climate module does (ZONES[max(0, zone)]).
  const zone = v2 ? V2_ZONE_FOREST[clamp(inputs.zone - 1, 0, 10)] : undefined,
    treelineShift = v2 ? V2_ZONE_TREELINE[clamp(inputs.zone - 1, 0, 10)] : 0;
  // forestCrown's treeline: stand cover fades from 8 + shift to 6 + shift degrees of the lapsed warmth, warm = base - 0.0065 h.
  const warmBase = T + 6 + 0.5 * Math.max(10 - T, 0);
  const px = new Float64Array(4),
    crownSeed = (seed ^ 0x2c1b3c6d) >>> 0;
  // Biome stature (terrainForestStature.ts): crown size and spacing, class shares, giants; the same row as forestBiome().
  const kindAt = standTable(clamp(inputs.zone - 1, 0, 10), inputs.flora),
    openShare = openStand(kindAt),
    biomeRow = forestBiomeRow(inputs.renderV2, inputs.zone),
    biome = FOREST_BIOMES[biomeRow],
    tropicalCanopy = biomeRow === 9 ? 1 : kind[1];
  const rootRadius = (height: number, needle: number): number => radiusOf(height, needle, dry, biome);
  const heightScale = 50 * (zone && inputs.zone === 6 ? 0.35 : 1);
  const speciesNoise = (x: number, y: number, salt: number): number => perlin(x, y, 0, 0, (seed + salt) >>> 0);
  const fieldAt = (x: number, y: number): Stand | undefined => {
    if (!gridBilinear(field, x, y, px)) return undefined;
    let cover = px[0] / 255,
      needle = px[2] / 255;
    if (zone) {
      cover = clamp(cover * zone[0]);
      needle = mix(needle, zone[1], zone[2]);
    }
    return { cover, height: (px[1] / 255) * heightScale, needle, tone: px[3] / 255 };
  };
  const clearingRoom = occ?.clearings?.length ? clearingRoomOf(occ.clearings) : undefined;
  const occCell = occ ? occ.width / occ.n : 1;
  // render/vegetation/placement.ts occupationAt: open, woods, class and root exclusion distance (undefined off the raster).
  const occAt = (x: number, y: number) => (occ && onGrid(occ, x, y) ? occupationAt(occ, x, y) : undefined);
  // Field and commons shares of the classed texels of the 2x2 footprint, as the shader's forestOpenShares: wood and
  // unclassified texels do not count, so the rules follow the smooth open distance along a wood edge, not the class
  // texels. Commons are unworked: their crowns follow the natural stand.
  const shares = (x: number, y: number): [number, number] => {
    if (!occ) return [0, 0];
    const gx = ((x - occ.x) / occ.width) * occ.n - 0.5,
      gy = ((y - occ.y) / occ.width) * occ.n - 0.5,
      i0 = Math.floor(gx),
      j0 = Math.floor(gy),
      fx = gx - i0,
      fy = gy - j0;
    let fieldShare = 0,
      wildShare = 0,
      classed = 0;
    for (let dy = 0; dy < 2; dy++)
      for (let dx = 0; dx < 2; dx++) {
        const cls = occ.rgba[(clamp(j0 + dy, 0, occ.n - 1) * occ.n + clamp(i0 + dx, 0, occ.n - 1)) * 4 + 2],
          w = (dx ? fx : 1 - fx) * (dy ? fy : 1 - fy);
        if (cls > 0) {
          classed += w;
          if (cls === 1) fieldShare += w;
          else if (cls === 6) wildShare += w;
        }
      }
    return classed > 0 ? [fieldShare / classed, wildShare / classed] : [0, 0];
  };
  const bankRange = 48 + (3 * field.width) / field.n,
    bankDensity = field.bankDensity ?? 1;
  const bankDens = (w: number): number => {
    const c = 0.55 + 0.35 * sstep(8, 36, w);
    // forestCommon.glsl gallery: the painted crowns of a bank follow its width alone. With the woods set denser than the
    // climate, the density rooted trees on the banks' meadows that the ground does not paint.
    if (v2) return c;
    return 1 - Math.pow(1 - c, Math.max(bankDensity, 0));
  };
  // forestCommon.glsl bankMargin: the bilinear offset, its distance held at the interpolated corner distances less half a
  // texel, so corners pointing at different banks (two channels, a meander, the envelope's 255 fill) make no false gallery.
  const bankCell = field.width / field.n,
    bankSlack = (0.5 * bankCell * 127) / bankRange;
  const bankAt = (x: number, y: number): [number, number] => {
    const bank = field.bank,
      n = field.n;
    const u = (x - field.x) / field.width,
      v = (y - field.y) / field.width;
    if (!bank || u < 0 || v < 0 || u > 1 || v > 1) return [-1e3, 0];
    const gx = u * n - 0.5,
      gy = v * n - 0.5,
      ix = Math.floor(gx),
      iy = Math.floor(gy),
      fx = gx - ix,
      fy = gy - iy;
    let ox = 0,
      oy = 0,
      reach = 0,
      corners = 0;
    for (let k = 0; k < 4; k++) {
      const at = (clamp(iy + (k >> 1), 0, n - 1) * n + clamp(ix + (k & 1), 0, n - 1)) * 4,
        w = (k & 1 ? fx : 1 - fx) * (k >> 1 ? fy : 1 - fy),
        dx = bank[at] - 128,
        dy = bank[at + 1] - 128;
      ox += w * dx;
      oy += w * dy;
      reach += w * bank[at + 2];
      corners += w * Math.hypot(dx, dy);
    }
    const width = reach / 2;
    if (width <= 0) return [-1e3, 0];
    return [width - Math.max(Math.hypot(ox, oy), corners - bankSlack) * (bankRange / 127), width];
  };
  const gallery = ([margin, width]: [number, number]): number => (margin > 0 ? bankDens(width) * (1 - 0.6 * sstep(0.35, 1, 1 - margin / Math.max(width, 1))) : 0);
  const beachAt = (x: number, y: number): number => (inputs.renderV2 <= 0 ? 0 : forestBeachAt(field.beach, x, y));
  const kappaOf = (height: number, needle: number): number => climate.kappaBase * mix(0.55, 1, sstep(3, 10, height)) * mix(1, 0.85, needle);
  // forestCommon.glsl standDensity: the cover is first held at 0.985.
  const density = (cover: number, kappa: number): number => {
    const c = Math.min(cover, 0.985);
    return c + kappa * (1 - 0.5 * sstep(0.55, 0.9, c)) * (0.985 - c);
  };

  // The season is not baked: instances carry their season-independent colour and flags (TREE_LEAFLESS …), and the draw
  // applies the date's autumn hues, leaf fall and snow (treeSeasonUniforms). Only the larch share decides a species here.
  const larchShare = v2 && inputs.climateZone && biomeRow !== 1 ? (calendarSeason(inputs.climateZone, inputs.calendar).larch ?? 0) : 0;
  const pigments = FOREST_CROWN_PIGMENTS;
  // Resolved satellite crowns use forestPalette directly. forestGrade and the zone canopy tint
  // belong to the unresolved stand, and applying them here turned conifers blue at the hand-off.
  const conifer = pigments.conifer.map((c, i) => mix(c, pigments.dryConifer[i], dry));
  const broadleaf = pigments.broad.map((c, i) => mix(mix(c, pigments.tropical[i], trop), pigments.dry[i], dry * (1 - 0.5 * trop)));
  // Instance stream in a typed array grown by doubling: partial installs hand out a view of it (the uploads copy it),
  // the finished stream a copy cut to length.
  let out = new Float32Array(1024 * TREE_STRIDE),
    count = 0;
  const area = view.area,
    cap = area ? Infinity : TREE_MAX * TREE_STRIDE;
  const inArea = (x: number, y: number): boolean => x >= area!.minX && x < area!.maxX && y >= area!.minY && y < area!.maxY;
  const emit = (x: number, y: number, z: number, r: number, h: number, depth: number, needle: number, phase: number, cr: number, cg: number, cb: number, w: number): void => {
    if (count + TREE_STRIDE > out.length) {
      const grown = new Float32Array(out.length * 2);
      grown.set(out);
      out = grown;
    }
    out[count] = x;
    out[count + 1] = y;
    out[count + 2] = z;
    out[count + 3] = r;
    out[count + 4] = h;
    out[count + 5] = depth;
    out[count + 6] = needle;
    out[count + 7] = phase;
    if (inputs.paperMap) {
      // The paper ink ramp replaces the crown colours: no seasonal recolouring, only the bare branches and the snow.
      w = (w & (TREE_LEAFLESS | TREE_NEEDLE | TREE_PALM)) + speciesOf(w) * TREE_SPECIES_UNIT;
      const luma = 0.3 * cr + 0.59 * cg + 0.11 * cb;
      const ink = sstep(0.06, 0.3, luma);
      cr = mix(0.16, 0.31, ink);
      cg = mix(0.18, 0.33, ink);
      cb = mix(0.05, 0.12, ink);
    }
    out[count + 8] = cr;
    out[count + 9] = cg;
    out[count + 10] = cb;
    out[count + 11] = w;
    count += TREE_STRIDE;
  };
  // Planted trees precede the natural candidates in the same budgeted stream and GPU buffer.
  // Decode the same nearest detail texel and use the shader's hash/grid, including its crown setback.
  const detail = occ?.detail;
  // Exact parcel boundaries supplement the categorical raster along sub-texel edges.
  const orchards = detail?.orchards?.length ? orchardIndexOf(detail.orchards) : undefined,
    orchardRoom = orchards?.room;
  const tree = {} as OrchardTree;
  const orchardArea = area ?? { minX: view.x - TREE_FAR, minY: view.y - TREE_FAR, maxX: view.x + TREE_FAR, maxY: view.y + TREE_FAR };
  for (const { patch, u0, u1, v0, v1 } of orchards?.inArea(orchardArea) ?? []) {
    if (!plantsOrchardTrees({ kind: 'orchard', landClass: patch.landClass })) continue;
    // Olives and palms (orchardRows.ts ORCHARD_CLASS_TREES, forest.glsl orchardCrown): own size, share, height and colour.
    const shape = ORCHARD_CLASS_TREES[patch.landClass ?? ''],
      palm = patch.landClass === 'palm-garden',
      evergreen = !!shape;
    const [ca, sa] = patch.along;
    // The lattice range around the eye, or around the area (its corners in the orchard's frame).
    const corners = area ? [area.minX, area.minY, area.maxX, area.minY, area.minX, area.maxY, area.maxX, area.maxY] : [view.x, view.y],
      cu: number[] = [],
      cv: number[] = [];
    for (let k = 0; k < corners.length; k += 2) {
      cu.push(corners[k] * ca + corners[k + 1] * sa);
      cv.push(-corners[k] * sa + corners[k + 1] * ca);
    }
    const reach = area ? 1 : TREE_FAR + 1;
    const i0 = Math.floor(Math.max(u0, Math.min(...cu) - reach) / ORCHARD_SPACING),
      i1 = Math.ceil(Math.min(u1, Math.max(...cu) + reach) / ORCHARD_SPACING);
    const j0 = Math.floor(Math.max(v0, Math.min(...cv) - reach) / ORCHARD_SPACING),
      j1 = Math.ceil(Math.min(v1, Math.max(...cv) + reach) / ORCHARD_SPACING);
    for (let j = j0; j <= j1; j++) {
      yield;
      for (let i = i0; i <= i1; i++) {
        const { x, y, h, h2 } = orchardTree(i, j, ca, sa, seed, tree);
        if (!orchardKeeps(patch.landClass, h)) continue;
        const radius = tree.radius * (shape?.radius ?? 1),
          height = tree.height * (shape?.height ?? 1);
        const dx = x - view.x,
          dy = y - view.y;
        const d2 = dx * dx + dy * dy;
        if (area) {
          if (!inArea(x, y)) continue;
        } else {
          if (d2 > TREE_FAR * TREE_FAR || dx * view.forwardX + dy * view.forwardY < -48) continue;
          if (d2 > full2 && u8(forestHash(i, j, 879, seed), 0) >= full2 / d2) continue;
        }
        if (!pointInRing(patch.poly, x, y) || patch.holes?.some(hole => pointInRing(hole, x, y))) continue;
        const place = occAt(x, y);
        if (place?.cls !== 4 || place.room <= 0 || !orchardRasterRooted(detail!, x, y, ca, sa, radius) || !orchardFits(patch, x, y, radius)) continue;
        if (clearingRoom && !clearingRoom.keeps(x, y, radius)) continue;
        // Fruit trees are cultivated even on open ground with zero wild canopy or below sea level.
        if (inputs.water(x, y) >= 0.05) continue;
        const z = inputs.height(x, y);
        if (z === undefined || !Number.isFinite(z)) continue;
        const tint = u8(Math.imul(h2, 0x9e3779b9) >>> 0, 0),
          tone = 0.86 + 0.28 * tint;
        // The spring colour; the draw turns it towards summer, autumn and bare branches (WORLD_TREE_VS fruit). Olives stay
        // grey-green and palms dark green all year (evergreen: no fruit or leafless flag).
        const c = patch.landClass === 'olive' ? [0.34 * tone, 0.38 * tone, 0.19 * tone] : palm ? [0.14 * tone, 0.22 * tone, 0.1 * tone] : [0.25 * tone, 0.34 * tone, 0.15 * tone];
        // Standard fruit trees: a 2.4-2.9 m stem under the crown (crown 60 % of the height); olives a low crown (70 %),
        // palms a flat head of fronds (25 %) on a tall stem.
        inputs.emittedId?.(h2, (i & 255) | ((j & 255) << 8) | (7 << 16));
        emit(
          x,
          y,
          z,
          radius,
          height,
          (palm ? 0.25 : evergreen ? 0.7 : 0.6) * height,
          0,
          tint * 6.2831853,
          c[0],
          c[1],
          c[2],
          palm ? TREE_PALM + TREE_GROVE + palmOf((tint * 6.2831853 * 3.77) % 1) * TREE_SPECIES_UNIT : (evergreen ? TREE_GROVE : TREE_FRUIT | (v2 ? TREE_LEAFLESS : 0)) + orchardSpecies(patch.landClass, inputs.climateZone) * TREE_SPECIES_UNIT,
        );
        if (count >= cap) return out.slice(0, count);
      }
    }
  }
  // The farm trees: every one the lot shows, whatever the land raster or the water under it says. A root dropped here would
  // leave its place empty, since the painted crowns leave the ground where the block stands (treesLayer.ts sheetTreeCoverage).
  for (const { x, y, radius, tint, shape } of area ? (inputs.farms?.in(area.minX, area.minY, area.maxX, area.maxY) ?? []) : []) {
    const z = inputs.height(x, y);
    if (z === undefined || !Number.isFinite(z)) continue;
    const tone = 0.86 + 0.28 * tint,
      height = FARM_TREE_HEIGHT * radius;
    inputs.emittedId?.(Math.floor(shape * 0xffff), 8 << 16);
    emit(x, y, z, radius, height, 0.6 * height, 0, tint * 6.2831853, 0.25 * tone, 0.34 * tone, 0.15 * tone, (TREE_FRUIT | (v2 ? TREE_LEAFLESS : 0)) + orchardSpecies(undefined, inputs.climateZone) * TREE_SPECIES_UNIT);
  }
  // The town trees: every one the stamps paint (city/live/treeStamps.ts), which leave the ground where the block stands.
  for (const { x, y, radius, tint, kind, species, deciduous, base } of inputs.yards ?? []) {
    const ground = inputs.height(x, y);
    if (ground === undefined || !Number.isFinite(ground)) continue;
    const [form, height, crown] = YARD_FORMS[kind],
      // The tree is raised until its crown starts at the base: its own stem stays inside the trunk of the home.
      z = base === undefined ? ground : ground + base - (1 - crown) * height * radius,
      tone = 0.86 + 0.28 * tint,
      c = kind === 'conifer' ? conifer : broadleaf;
    inputs.emittedId?.(Math.floor(tint * 0xffff), 9 << 16);
    emit(x, y, z, radius, height * radius, crown * height * radius, form, tint * 6.2831853, c[0] * tone, c[1] * tone, c[2] * tone, (kind === 'palm' ? TREE_PALM : kind === 'conifer' ? TREE_NEEDLE : deciduous ? TREE_LEAFLESS | TREE_DECIDUOUS : 0) + species * TREE_SPECIES_UNIT);
  }
  // Vines: miniature plants (0.8-1.2 m crowns, about 1.5 m tall) on the vineyard's rows, rows `rowSpacing` apart on the
  // lines of the ground's vine mark (landClass.glsl mark 1), a plant every 0.6 row spacing along a row, slightly jittered.
  // A vineyard holds about 3,800 plants a hectare: near the eye they stand only within VINE_FAR (a 1 m crown spans about a
  // pixel there; beyond, the ground's rows take over), thinned with distance like the trees; a streamed block (`area`, 96 m,
  // about 3,500 plants when all vineyard) keeps them all, the block draw thins them with the trees. At most VINE_MAX a call.
  const VINE_FAR = Math.min(TREE_FAR, 320),
    vineFull2 = Math.min(full2, 120 * 120),
    vineCap = Math.min(cap, count + VINE_MAX * TREE_STRIDE);
  const vineArea = area ?? { minX: view.x - VINE_FAR, minY: view.y - VINE_FAR, maxX: view.x + VINE_FAR, maxY: view.y + VINE_FAR };
  VINE_PROBE.calls++;
  for (const { patch } of orchards?.inArea(vineArea) ?? []) {
    if (plantsOrchardTrees({ kind: 'orchard', landClass: patch.landClass }) || count >= vineCap) continue;
    VINE_PROBE.patches++;
    const [ca, sa] = patch.along,
      across = patch.rowSpacing ?? 2.1,
      along = 0.6 * across,
      // The class raster byte the ground's vine mark salts its plant hash with (landClass.glsl, ui/landDetail.ts).
      code = (LAND_CLASSES.indexOf('vineyard') + 1) | (rowSpacingLevel('vineyard', across) << ROW_LEVEL_SHIFT);
    // Lattice ranges of the area (or the eye's reach) in the row frame: u along the rows, v across them.
    const corners = [vineArea.minX, vineArea.minY, vineArea.maxX, vineArea.minY, vineArea.minX, vineArea.maxY, vineArea.maxX, vineArea.maxY],
      [pu0, pu1, pv0, pv1] = frameRange(patch.poly, ca, sa),
      [au0, au1, av0, av1] = frameRange(corners, ca, sa);
    const i0 = Math.floor(Math.max(pu0, au0) / along),
      i1 = Math.ceil(Math.min(pu1, au1) / along),
      j0 = Math.floor(Math.max(pv0, av0) / across),
      j1 = Math.ceil(Math.min(pv1, av1) / across);
    for (let j = j0; j <= j1 && count < vineCap; j++) {
      yield;
      for (let i = i0; i <= i1; i++) {
        // The ground's plant (landClass.glsl mark 1): cell (row j, plant i), centre jittered by 0.03 of the hash bytes.
        const h = forestHash(j, i, code, 7919),
          u = (i + 0.5 + (0.03 * ((h >>> 8) & 255)) / 255) * along,
          v = (j + (0.03 * (h & 255)) / 255) * across;
        const x = ca * u - sa * v,
          y = sa * u + ca * v,
          dx = x - view.x,
          dy = y - view.y,
          d2 = dx * dx + dy * dy;
        if (area) {
          if (!inArea(x, y)) continue;
        } else if (d2 > VINE_FAR * VINE_FAR || dx * view.forwardX + dy * view.forwardY < -24 || (d2 > vineFull2 && u8(h, 24) >= vineFull2 / d2)) continue;
        const radius = 0.4 + 0.2 * u8(h, 16),
          o = occAt(x, y);
        VINE_PROBE.tried++;
        if (!pointInRing(patch.poly, x, y) || patch.holes?.some(hole => pointInRing(hole, x, y))) continue;
        if (!o || !occupationGate(VINE_FAMILY, o, radius)) {
          VINE_PROBE.gated++;
          VINE_PROBE.sample ??= { x, y, cls: o?.cls, room: o?.room, cell: o?.cell };
          continue;
        }
        if (clearingRoom && !clearingRoom.keeps(x, y, radius)) continue;
        const z = inputs.height(x, y);
        if (inputs.water(x, y) >= 0.05 || z === undefined || z <= 0) {
          VINE_PROBE.ground++;
          continue;
        }
        const tone = 0.85 + 0.3 * u8(h, 20),
          height = 1.3 + 0.4 * u8(h, 12);
        VINE_PROBE.emitted++;
        VINE_PROBE.point ??= { x, y, z, cls: o.cls, room: o.room };
        inputs.emittedId?.(h, (i & 255) | ((j & 255) << 8) | (8 << 16));
        // A bush, not a small tree: the crown takes 90 % of the height (a 15 cm stock under it).
        emit(x, y, z, radius, height, 0.9 * height, 0, u8(h, 4) * 6.2831853, 0.17 * tone, 0.25 * tone, 0.1 * tone, (TREE_DECIDUOUS | (v2 ? TREE_LEAFLESS : 0)) + speciesId('ash') * TREE_SPECIES_UNIT);
        if (count >= vineCap) break;
      }
    }
  }
  if (count >= cap) return out.slice(0, count);
  const far2 = TREE_FAR * TREE_FAR,
    block = TREE_BLOCK;
  const bx0 = Math.floor((view.x - TREE_FAR) / block),
    bx1 = Math.floor((view.x + TREE_FAR) / block);
  const by0 = Math.floor((view.y - TREE_FAR) / block),
    by1 = Math.floor((view.y + TREE_FAR) / block);
  // Blocks in the view first, then the others, each nearest first: partial streams and the instance cap keep the
  // visible trees around the eye.
  const blocks: [number, number, number][] = [],
    unseen = 4 * (TREE_FAR + block) ** 2;
  if (area) {
    const step = Math.max(1, view.areaBlockStep ?? 1);
    const minX = Math.round(area.minX / block),
      maxX = Math.round(area.maxX / block);
    const minY = Math.round(area.minY / block),
      maxY = Math.round(area.maxY / block);
    for (let by = minY; by < maxY; by += step)
      for (let bx = minX; bx < maxX; bx += step) {
        const dx = step === 1 ? 0 : forestHash(bx, by, 118, seed) % Math.min(step, maxX - bx);
        const dy = step === 1 ? 0 : forestHash(bx, by, 119, seed) % Math.min(step, maxY - by);
        blocks.push([0, bx + dx, by + dy]);
      }
  } else
    for (let by = by0; by <= by1; by++)
      for (let bx = bx0; bx <= bx1; bx++) {
        const dx = (bx + 0.5) * block - view.x,
          dy = (by + 0.5) * block - view.y,
          d2 = dx * dx + dy * dy;
        if (d2 > (TREE_FAR + block) ** 2 || dx * view.forwardX + dy * view.forwardY < -2 * block) continue;
        blocks.push([view.inView && !view.inView((bx + 0.5) * block, (by + 0.5) * block) ? d2 + unseen : d2, bx, by]);
      }
  if (!area) blocks.sort((a, b) => a[0] - b[0]);
  // Divide the finite standalone mesh budget across the visible cone. Short, dense gallery shrubs
  // and firs may fill one block, but cannot spend the triangles of the remaining river or mountainside.
  const distributed = !area && !!view.inView;
  const weight = (d2: number) => 1 / (1 + (d2 % unseen) / (0.12 * far2));
  let visibleWeight = 0,
    hiddenWeight = 0;
  if (distributed)
    for (const [d2] of blocks) {
      if (d2 < unseen) visibleWeight += weight(d2);
      else hiddenWeight += weight(d2);
    }
  const blockIds: number[] = [];
  const social: ForestSocial = { share: 1, width: 1, rank: 4 },
    form: TreeForm = { height: 1, crown: 0.5, shape: 0 };
  const texel = (metres: number, origin: number): number => Math.floor(((metres - origin) / field.width) * field.n - 0.5);
  let shown = count;
  for (let b = 0; b < blocks.length; b++) {
    yield;
    if (partial && b > 0 && b % PARTIAL_BLOCKS === 0 && count > shown) {
      shown = count;
      partial(out.subarray(0, count));
    }
    const [priority, bx, by] = blocks[b];
    const blockStart = count;
    blockIds.length = 0;
    // Bilinear crown inputs cannot exceed the extrema of these texels. Skip lattice levels no root here could
    // belong to, especially the densely sampled small-crown levels in mature stands.
    const x0 = clamp(texel(bx * block, field.x), 0, field.n - 1),
      x1 = clamp(texel((bx + 1) * block, field.x) + 1, 0, field.n - 1),
      y0 = clamp(texel(by * block, field.y), 0, field.n - 1),
      y1 = clamp(texel((by + 1) * block, field.y) + 1, 0, field.n - 1);
    let minHeight = 255,
      maxHeight = 0,
      minNeedle = 255,
      maxNeedle = 0,
      bank = false;
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        const i = (y * field.n + x) * 4;
        const h = field.rgba[i + 1],
          n = field.rgba[i + 2];
        minHeight = Math.min(minHeight, h);
        maxHeight = Math.max(maxHeight, h);
        minNeedle = Math.min(minNeedle, n);
        maxNeedle = Math.max(maxNeedle, n);
        bank ||= !!field.bank?.[i + 2];
      }
    let n0 = minNeedle / 255,
      n1 = maxNeedle / 255;
    if (zone) {
      n0 = mix(n0, zone[1], zone[2]);
      n1 = mix(n1, zone[1], zone[2]);
    }
    if (bank) n0 *= 0.3;
    const h0 = (minHeight / 255) * heightScale,
      h1 = (maxHeight / 255) * heightScale;
    const minRadius = Math.min(rootRadius(h0, n0), rootRadius(h0, n1));
    const maxRadius = Math.max(rootRadius(h1, n0), rootRadius(h1, n1));
    for (let level = 0; level <= 6; level++) {
      const standLevel = !((level > 0 && maxRadius < 0.5 * CROWN_SPACING[level - 1]) || (level < 5 && minRadius > MAX_RHO * CROWN_SPACING[level + 1]));
      // Short hedges use the existing 4 m lattice even when the potential forest would be very tall.
      // If the forest skipped this level, probe a single class byte before doing any stand interpolation.
      if (!standLevel && !(v2 && detail && level === 2)) continue;
      const s = CROWN_SPACING[level];
      // A crown centre lies at (cell + .1514 .. .8486) * s: only the cells whose centre range meets the block are visited.
      const i0 = Math.ceil((bx * block) / s - 0.849),
        i1 = Math.floor(((bx + 1) * block) / s - 0.151),
        j0 = Math.ceil((by * block) / s - 0.849),
        j1 = Math.floor(((by + 1) * block) / s - 0.151);
      for (let j = j0; j <= j1; j++)
        for (let i = i0; i <= i1; i++) {
          const h = forestHash(i, j, level * 2, crownSeed);
          const cx = (i + 0.15 + 0.7 * u8(h, 0)) * s,
            cy = (j + 0.15 + 0.7 * u8(h, 8)) * s;
          // Each crown belongs to the block holding its centre.
          if (Math.floor(cx / block) !== bx || Math.floor(cy / block) !== by) continue;
          if (!standLevel && occ) {
            if (!onGrid(occ, cx, cy)) continue;
            const col = Math.min(occ.n - 1, Math.floor((cx - occ.x) / occCell));
            const row = Math.min(occ.n - 1, Math.floor((cy - occ.y) / occCell));
            if (occ.rgba[(row * occ.n + col) * 4 + 2] !== 1) continue;
          }
          const ex = cx - view.x,
            ey = cy - view.y;
          const e2 = ex * ex + ey * ey;
          if (!area) {
            if (e2 > far2) continue;
            if (e2 > full2 && u8(forestHash(i, j, level * 2 + 61, crownSeed), 0) >= full2 / e2) continue;
          }
          if (orchardRoom && !orchardRoom.keeps(cx, cy, 0)) continue;
          const h2 = forestHash(i, j, level * 2 + 1, crownSeed);
          const centre = fieldAt(cx, cy);
          if (!centre) continue;
          let { cover, needle } = centre;
          const height = centre.height;
          let open = -1e3,
            forced = -1e3,
            allow = 0,
            hedge = 0,
            openGallery = 0.5,
            occupied = false,
            tilledPlot = false,
            field = false,
            town = false;
          const o = occAt(cx, cy);
          if (o) {
            open = o.open;
            forced = o.woods;
            const cls = v2 && (o.cls === 9 || o.cls === 11 || o.cls === 12) ? 0 : o.cls;
            tilledPlot = cls === 5; // kitchen and market-garden plots root no crown
            town = cls === 7;
            if (v2) field = cls === 1;
            else {
              const [fieldShare, wildShare] = shares(cx, cy);
              field = fieldShare > 0.5;
              if (wildShare > 0.5) open = -1e3;
            }
            allow = (cls === 6 ? 0.12 : cls === 3 ? 0.05 : cls === 2 ? 0.02 : cls === 7 ? 0.03 : 0) * heightGate(height);
            if (!v2 && cls >= 1 && cls <= 3 && open < (field ? FOREST_FIELD.hedge : 5)) hedge = 0.6 * sstep(3, 8, height) * (1 - dry);
            if (field || cls === 7 || cls === 8 || cls === 9 || cls === 11) openGallery = 0;
            occupied = cls === 4 || cls === 8 || cls === 9 || cls === 11 || cls === 12 || (v2 && (tilledPlot || o.room <= 0));
          }
          if (v2 && occupied) continue;
          const cropBalk = v2 && field && !!detail;
          if (cropBalk && (level !== 2 || !fieldVerge(detail, cx, cy, open))) continue;
          if (forced > 0) cover = Math.max(cover, (v2 ? 0.38 : 0.25) * heightGate(height));
          if (openShare > 0 && height > 0) cover = Math.max(cover, OPEN_COVER);
          // forestCrown's altitude treeline (uClimateArt[5].w): above it the 2D crowns leave the stand, galleries excepted.
          // The ground height read here is the root's, kept for the test below.
          let ground: number | undefined,
            grounded = false;
          if (treelineShift > 0 && cover > 0) {
            ground = inputs.height(cx, cy);
            grounded = true;
            cover *= sstep(6 + treelineShift, 8 + treelineShift, warmBase - 0.0065 * Math.max(ground ?? 0, 0));
          }
          let kappa = kappaOf(height, needle);
          const gal = bank ? gallery(bankAt(cx, cy)) : 0;
          const galleryGap = v2 && gal > cover && cover < 0.38 && forced <= 0;
          let riparian = false;
          if (gal > cover) {
            riparian = true;
            cover = gal;
            kappa = 0;
            needle *= 0.3;
          }
          // forestCrown: no crown without cover, nor on a stand of zero height unless a gallery roots it.
          if (v2 && (cover <= 0 || (height <= 0 && !riparian))) continue;
          const dens = density(cover, kappa),
            share = cover / Math.max(dens, 1e-3),
            radius = cropBalk ? 2.45 : rootRadius(height, needle);
          // The width rule of every family (placement.ts; crowns.glsl placementPhysicalGate on the raster, the exact ways here):
          // a crown of this radius reaches at most WAY_CROWN_SLACK past a way's trunk line.
          // The way width rule on the occupation raster alone, as the ground's crowns (crowns.glsl placementPhysicalGate): the
          // exact ways refused roots beside tracks narrower than a texel that the ground kept, and the tilted view showed those
          // ground crowns flat on the track with no tree over them.
          if (v2 && o && !roomKeeps(o, radius)) continue;
          if (!v2 && o && occ && open < 0 && open > -radius) {
            const e = occCell,
              openAt = (x: number, y: number): number => occAt(x, y)?.open ?? -1e3;
            const gx = openAt(cx + e, cy) - openAt(cx - e, cy),
              gy = openAt(cx, cy + e) - openAt(cx, cy - e),
              gl = Math.max(Math.hypot(gx, gy), 1e-4);
            const side = occAt(cx + (gx / gl) * (0.5 * e - open), cy + (gy / gl) * (0.5 * e - open))?.cls ?? 0;
            if ((side === 4 || side === 8 || side === 9 || side === 11) && open > -forestCrownSetback(radius, u8(h2, 16))) occupied = true;
          }
          // A tree the town planted holds its spot: the flat map shows its crown over this one.
          if (occupied || (town && inputs.yards?.some(yard => Math.hypot(yard.x - cx, yard.y - cy) < 0.9 * Math.max(yard.radius, radius)))) continue;
          const centreLevel = clamp(2 * Math.log2(radius / rhoOf(tauOf(dens)) / 2), 0, 5.999);
          const weight = cropBalk ? 1 : Math.max(0, 1 - Math.abs(centreLevel - level));
          if (weight <= 0) continue;
          const tau = tauOf(1 - Math.pow(1 - dens, weight)),
            q = Math.min(1, tau / 0.55),
            rho = rhoOf(tau);
          const krumm = (1 - sstep(3, 7, height)) * sstep(0.35, 0.7, needle);
          const beyond = open + (u8(Math.imul(h, 0x165667b1) >>> 0, 8) - 0.5) * radius;
          let alive: boolean, edge: number;
          const lone = cropBalk || (beyond > 0 && (!v2 || o?.cls !== 6));
          const meadow = o?.cls === 2 || o?.cls === 3;
          const bankFringe = v2 && lone && gal > 0 && (field || meadow || o?.cls === 0 || o?.cls === 10);
          const hedgerow = v2 && lone && (field || (meadow && open < FOREST_FIELD.verge));
          if (lone) {
            // Continuous patches leave long breaks on some balks. On the banks they cluster the surviving trees
            // more tightly and let grass reach the water between groves (crowns.glsl).
            if (hedgerow || bankFringe) {
              if (!cropBalk && !fieldVerge(detail, cx, cy, open, field)) continue;
              // Adjacent strips are often only 12–20 m apart. The longer riparian
              // wavelength would make all their hedges start and stop together.
              const strip = cropBalk && !bankFringe;
              const span = strip ? 24 : 68;
              const noise = perlin(cx / span, cy / span, 0, 0, (seed + 1229) >>> 0);
              const patch = bankFringe || strip ? sstep(0.015, 0.16, noise) : sstep(-0.08, 0.07, noise);
              if (hedgerow) hedge = patch * sstep(3, 8, height) * (1 - dry * dry);
              if (bankFringe) openGallery = 1.5 * patch * (1 - 0.36 * dry);
            }
            const stray = field ? 0 : 0.18 * (1 - sstep(0, 4 * radius, open)) * Math.min(cover * 3, 1);
            const wild = openShare > 0 && !field && !town ? openShare * sstep(OPEN_CLUMPS.from, OPEN_CLUMPS.to, perlin(cx / OPEN_CLUMPS.metres, cy / OPEN_CLUMPS.metres, 0, 0, (seed + OPEN_CLUMPS.salt) >>> 0)) : 0;
            alive = !tilledPlot && u8(Math.imul(h2, 0x27d4eb2d) >>> 0, 24) < Math.max(allow + hedge + stray + wild, openGallery * gal);
            edge = 1;
            if (!v2 && field && !alive) alive = fieldTree(i, j, level, s, centreLevel, cover, height, crownSeed);
          } else {
            // The stand threshold (two Perlin lattices) only for the crowns the q draw keeps; edge only matters for live crowns.
            alive = u8(h, 16) < q;
            edge = 0;
            if (alive) {
              const threshold = mix(lookupCrown(0.8 * patchValue(cx, cy, seed) + 0.2 * u8(h2, 0)), u8(h2, 0), krumm);
              alive = threshold < (galleryGap ? Math.min(share, 0.42) : share);
              edge = 1 - sstep(0, 0.1, share - threshold);
            }
          }
          // forestCrown's dry root: `water` is the sea and lake share of landWaterAt on the ground's own rasters and the
          // running river capsules (displayForest.ts v2VegetationWater), so a lake shore roots the same crowns in 2D and 3D.
          if (!alive || inputs.water(cx, cy) >= (v2 ? 0.05 : 0.5)) continue;
          // forestCrown's beach and cliff draw: one value against both (sand, and rock past ~42 degrees).
          const slope = v2 && inputs.slope ? inputs.slope(cx, cy) : 0;
          if (v2) {
            const rock = u8(forestHash(i, j, level * 2 + 37, crownSeed), 0);
            if (rock < beachAt(cx, cy) || rock < sstep(0.9, 1.5, slope)) continue;
          }
          // crowns.glsl names the crown of the flat map by the same rule.
          const hf = forestHash(i, j, level * 2 + 83, crownSeed),
            conifers = conifersHere(kindAt, needle, cx, cy, u8(h2, 8), speciesNoise),
            placed = hedgerow ? 'hedge' : riparian || bankFringe ? 'bank' : lone || open > -8 ? 'edge' : 'stand';
          let species = standSpecies(kindAt, placed, conifers, cx, cy, slope, u8(hf, 8), speciesNoise);
          const isNeedle = isConifer(species),
            larch = species === 0 && u8(Math.imul(h2, 0x27d4eb2d) >>> 0, 16) < larchShare;
          // Social class and giants, as forestCrown paints them (forestSocial, forestGiant): margins are stand gaps,
          // wood edges within 2.5 radii and bank galleries; giants grow in old-growth cores, landmark trees in meadows.
          const margin = Math.max(edge, open > -1e3 ? 1 - sstep(0, 2.5 * radius, -open) : 0, riparian ? 0.6 : 0),
            closure = sstep(0.55, 0.9, dens) * sstep(8, 18, height) * (1 - margin),
            hedgeRow = town || hedgerow || bankFringe || open < (field ? (v2 ? FOREST_FIELD.v2Hedge : FOREST_FIELD.hedge) : v2 ? FOREST_FIELD.verge : 5);
          forestSocial(social, biomeRow, u8(h2, 16), u8(Math.imul(h2, 0x85ebca6b) >>> 0, 24), u8(h, 24), margin, closure, krumm, kind[1], lone);
          const giantGate = (1 - krumm) * sstep(4, 10, height);
          const giant = lone ? !field && !hedgeRow && u8(h2, 24) < Math.min(FOREST_LANDMARK * biome.giant, FOREST_LANDMARK_MAX) * giantGate : forestGiant(cx, cy, u8(h2, 24), biome.giant * giantGate, crownSeed, forestHash);
          const widening = cropBalk ? 1.2 : bankFringe || galleryGap ? 1.32 : lone ? (hedgeRow ? FOREST_HEDGE_WIDEN : FOREST_LONE_WIDEN) : 1 + 0.2 * margin;
          const r = Math.min(rho * s * (0.8 + 0.4 * u8(h, 24)) * (giant ? biome.giantWiden : social.width) * widening * (1 + 0.3 * krumm), 1.14 * s);
          // The tilted view hands every flat crown of a covered area to the modelled trees (treesLayer coverage): a root
          // the 2D ground paints and 3D drops leaves a hole. A crown reaching into a fortification clearing narrows instead.
          // A few taller standards rise above lower coppice. The same draw limits the painted radius and height.
          const small = hedgerow || bankFringe;
          const vigour = u8(h2, 16);
          const spread = small ? Math.min(r, (bankFringe && !field ? 2.2 : 1.55) + 2.05 * vigour) : r;
          let fit = spread;
          if (clearingRoom && !clearingRoom.keeps(cx, cy, spread)) {
            fit = 0.5 * spread;
            if (!clearingRoom.keeps(cx, cy, fit)) continue;
          }
          // The bank envelope can carry living shrubs even where background stand height is zero.
          // The ground draws their crowns from the lattice radius, so keep those exact roots in 3D.
          // Low stand crowns (krummholz, scrub, young growth) are painted too: V2 keeps them as small trees.
          const paintedHeight = height * (giant ? FOREST_GIANT_PAINTED : social.share);
          const lowCrown = paintedHeight < 1.5;
          // Use the common stand estimate before biome caps and clearance tests,
          // exactly as crowns.glsl does for the corresponding overhead stamp.
          const fringeLimit = small ? (bankFringe && !field ? 4.5 : 2.4) + 7.5 * vigour * vigour : Infinity;
          const scrub = biomeRow === 8 && (gal > 0 || hedgerow) && !isNeedle && (small ? Math.min(paintedHeight, fringeLimit, 3.8 * spread) : paintedHeight) < (bankFringe ? 6 : 4);
          const bankShrub = gal > 0 && lowCrown;
          if (gal <= 0 && ((!v2 && lowCrown) || r < 0.4)) continue;
          const z = grounded ? ground : inputs.height(cx, cy);
          if (z === undefined || z <= 0) continue;
          treeForm(form, social, biome, giant, isNeedle, margin, krumm, kind, softCap(height * biome.stature, biome.cap), u8(Math.imul(h2, 0x85ebca6b) >>> 0, 24), u8(hf, 16), !ownThorns(kindAt) || isNeedle ? u8(hf, 0) : isAcacia(species) ? -1 : 2);
          // The paint's species pigments and local field tone; the draw adds the season (larch gold, autumn hues, leaf fall).
          const tint = u8(Math.imul(h2, 0x9e3779b9) >>> 0, 0),
            tone = (0.86 + 0.28 * tint) * (1 + 0.34 * (centre.tone - 0.5));
          const pigment = isNeedle ? conifer : broadleaf;
          let c: [number, number, number] = riparian ? [pigment[0] * 1.06, pigment[1] * 1.08, pigment[2] * 0.96] : [pigment[0], pigment[1], pigment[2]];
          c = [c[0] * tone, c[1] * tone, c[2] * tone];
          const flags = isNeedle ? TREE_NEEDLE | (larch ? TREE_LEAFLESS | TREE_LARCH : 0) : isEvergreen(species) ? 0 : TREE_LEAFLESS | (v2 ? TREE_DECIDUOUS : 0);
          // Same centre and radius as the painted crown it stands on. Height at the biome's real size next to the buildings
          // (3 m storeys): the stand top height saturates smoothly below the biome cap, then each tree takes its class
          // share of it, so the stand structure survives the cap; a giant's height comes from its class, not the field.
          let width = fit;
          let tree = Math.min(softCap(height * biome.stature, biome.cap) * form.height, tallest(form.shape, tropicalCanopy) * (0.9 + 0.1 * tint));
          // Broaden slender crowns within their existing planting cell before reducing height.
          // Clearings still win: a constrained crown keeps its painted radius and a shorter stem.
          if (small) {
            tree = Math.min(tree, fringeLimit, 3.8 * width);
            form.crown = Math.max(form.crown, 0.91 - 0.34 * vigour);
          } else if (form.shape === FORM_SPIRE) {
            const broader = Math.min(Math.max(width, tree / 10.4), 1.14 * s);
            if (broader === width || !clearingRoom || clearingRoom.keeps(cx, cy, broader)) width = broader;
            tree = Math.min(tree, 10.4 * width);
            // A giant's widened crown stays a conifer's: a cone taller than wide, whatever its painted crown.
            if (krumm < 0.5) width = Math.min(width, 0.2 * tree + 1);
          }
          if (bankShrub || scrub) {
            form.shape = FORM_BROAD;
            form.crown = 0.94;
          }
          tree = bankShrub ? clamp(1.35 * width, 0.6, 2.4) : Math.max(1.5, tree);
          // Keep the whole modelled forest crown off planted parcels, including sub-texel boundary slivers. A crown that
          // would reach into one narrows to half its width rather than leave a hole where its flat crown stood.
          if (orchardRoom && open > -1.5 * radius && !crownClears(orchardRoom, cx, cy, width)) {
            width *= 0.5;
            if (!crownClears(orchardRoom, cx, cy, width)) continue;
            if (form.shape === FORM_SPIRE) tree = Math.max(1.5, Math.min(tree, 10.4 * width));
          }
          // Identify a minority of existing broadleaves after placement, so neither the root lattice nor the
          // other species' draws change. Rainforest groves favour low ground; in dry zones follow bank galleries.
          let palm = false;
          if (!scrub && !small && !isNeedle && !giant && !town && !field && tree >= 4 && tree <= 32 && width <= tree * 0.7 && (biomeRow === 9 || (gal > 0 && (biomeRow === 7 || biomeRow === 8 || biomeRow === 10)))) {
            const warmth = sstep(16, 23, T - 0.0065 * z),
              grove = sstep(-0.06, 0.28, perlin(cx / 80, cy / 80, 0, 0, (seed + 2617) >>> 0)),
              share = warmth * (0.03 + 0.38 * grove) * (biomeRow === 9 ? 1 : sstep(0, 0.35, gal));
            palm = u8(hf, 24) < share;
          }
          if (palm) {
            // Taller stipes and a radial fan for wild palms only. Respect the same
            // parcel and clearing limits as the original root, even at forest edges.
            tree = Math.min(32, tree * 1.14);
            const reach = Math.min(5.8, 0.385 * tree);
            if (reach > width && (!o || roomKeeps(o, reach)) && (!clearingRoom || clearingRoom.keeps(cx, cy, reach)) && (!orchardRoom || crownClears(orchardRoom, cx, cy, reach))) width = reach;
          }
          const pick = (tint * 6.2831853 * 3.77) % 1;
          if (palm) species = palmOf(pick);
          else if (form.shape === FORM_PARASOL && !ownThorns(kindAt)) species = acaciaOf(pick);
          const crown = (COLUMNAR.has(species) ? 0.97 : form.shape === FORM_SPIRE ? Math.max(form.crown, 1 - Math.min(3.5, 1.6 * width) / tree) : form.crown) * tree;
          const cellId = (i & 255) | ((j & 255) << 8) | (level << 16);
          if (distributed && inputs.emittedId) blockIds.push(h2, cellId);
          else inputs.emittedId?.(h2, cellId);
          emit(cx, cy, z, width, tree, palm ? 0.4 * tree : crown, palm ? FORM_BROAD : form.shape, tint * 6.2831853, c[0], c[1], c[2], (palm ? TREE_PALM : scrub ? flags | TREE_SCRUB : flags) + species * TREE_SPECIES_UNIT);
          if (!distributed && count >= cap) return out.slice(0, count);
        }
    }
    if (distributed) {
      const w = weight(priority),
        visible = priority < unseen;
      const remainingWeight = visible ? visibleWeight : hiddenWeight;
      const candidates = (count - blockStart) / TREE_STRIDE;
      const available = (cap - blockStart) / TREE_STRIDE;
      const quota = Math.min(available, Math.ceil((available * w) / Math.max(w, remainingWeight)));
      const keep = Math.min(candidates, quota);
      const phase = u8(forestHash(bx, by, 617, crownSeed), 0);
      for (let j = 0; j < keep; j++) {
        const source = keep === candidates ? j : Math.floor(((j + phase) * candidates) / keep);
        if (source !== j) {
          const from = blockStart + source * TREE_STRIDE;
          out.copyWithin(blockStart + j * TREE_STRIDE, from, from + TREE_STRIDE);
        }
        inputs.emittedId?.(blockIds[2 * source], blockIds[2 * source + 1]);
      }
      count = blockStart + keep * TREE_STRIDE;
      if (visible) visibleWeight -= w;
      else hiddenWeight -= w;
      if (count >= cap) break;
    }
  }
  return out.slice(0, count);
}

/** Crown profiles of the lathe, shared by the tree shaders of the 3D view (below) and of the world view
 * (render/world/treesShader.ts). */
export const TREE_PROFILE_GLSL = `// Crown profiles, from the crown base (u 0) to the top (u 1), radius over the crown radius; a 0 radius closes on the
// stem. Broadleaf: an ovoid widest below the middle of the crown with a rounded underside, as forest broadleaf crowns
// (crown shape models, e.g. Pretzsch 2009). Conifer: three stacked whorl tiers of a
// spire. Parasol: the flat-topped crown of savanna acacias and Mediterranean umbrella pines, widest near the top.
const float BROAD_U[6]=float[6](0.,.1,.3,.55,.8,1.);
const float BROAD_R[6]=float[6](0.,.72,.98,.9,.68,0.);
const float NEEDLE_U[6]=float[6](0.,.3,.33,.62,.65,1.);
const float NEEDLE_R[6]=float[6](1.,.6,.78,.4,.52,0.);
const float PARASOL_U[6]=float[6](0.,.3,.62,.86,.96,1.);
const float PARASOL_R[6]=float[6](0.,.55,.88,1.,.92,0.);
`;
