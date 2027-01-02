/**
 * Paper family modules: parchment, engraving, illuminated, atlas, topographic, cadastre, watabou, blueprint,
 * minimal and the elevation sheets. Every continuous parameter is a uniform, so switching between these styles re-binds
 * and never recompiles.
 */
import type { MaterialRecipe } from '../../../style/spec';
import type { MaterialRaster } from '../../source';
import type { GroundBakeContext, GroundModule, GroundTextureData, GroundUniformValue } from '../../module';
import common from './paperCommon.glsl?raw';
import finish from './paperFinish.glsl?raw';
import finishPass from './paperFinish.pass.glsl?raw';
import ground from './paperGround.glsl?raw';
import groundPass from './paperGround.pass.glsl?raw';
import marks from './paperMarks.glsl?raw';
import marksPass from './paperMarks.pass.glsl?raw';
import scallops from './paperScallops.glsl?raw';
import scallopsPass from './paperScallops.pass.glsl?raw';
import woods from './paperWoods.glsl?raw';
import treeWash from './paperTreeWash.glsl?raw';
import crown from './paperCrown.glsl?raw';
import { DRAWN_CROWN_GLSL, crownShape } from '../../../vegetation/drawnCrown';
import { PAPER_ENGRAVING, PAPER_MARKS, PAPER_ROCK, PAPER_SCALLOPS } from './paper.params';
import { PAPER_BRUSH_FAMILIES, PAPER_BRUSH_ROWS, paperBrushTextures } from './paperBrushes';
import { vegetationMarks } from '../vegetationMix';

export type PaperRecipeJson = Extract<MaterialRecipe, { kind: 'paper' }>;
type Context = GroundBakeContext<PaperRecipeJson>;

export const PAPER_PASS_MAINS = { ground: groundPass, marks: marksPass, scallops: scallopsPass, finish: finishPass } as const;

/** Plain wood marks (density LOD) and scalloped marks (true size, `1 - smooth(3.125, 4, fp)`) are invisible from
 * these footprints on; PAPER_MARK_FOOTPRINT and PAPER_SCALLOP_FOOTPRINT in GLSL. */
export const PAPER_MARK_FOOTPRINT = 128;
export const PAPER_SCALLOP_FOOTPRINT = 4;

const f = Math.fround;

/** 0 no symbols, 1 plain marks, 2 scalloped, 3 and 4 the same without their marks (the crown-free tile under the standing trees,
 * GroundBakeContext.modelledTrees: the floor between them is the flat map's). Without an occupation raster Rust's ForestField::occupation answers woods -1000, so
 * neither wash nor marks ever paint. */
export function paperSymbolMode(context: Context): 0 | 1 | 2 | 3 | 4 {
  const symbols = context.recipe.paper.symbols;
  if (!symbols || !context.source.occupation) return 0;
  const drawing = symbols.drawing === 'scalloped' ? 2 : 1;
  return context.modelledTrees ? (drawing === 2 ? 4 : 3) : drawing;
}

// source.rs height_range: min and max of the f32 height grid.
const ranges = new WeakMap<Float32Array, readonly [number, number]>();
function heightRange(data: Float32Array): readonly [number, number] {
  let range = ranges.get(data);
  if (!range) {
    let min = Infinity,
      max = -Infinity;
    for (const v of data) {
      if (v < min) min = v;
      if (v > max) max = v;
    }
    range = [min, max];
    ranges.set(data, range);
  }
  return range;
}

// The median land height reaches this point of the ramp (the lowland greens end around 0.2 on the atlas plate).
const MEDIAN_AT = 0.3;
const curves = new WeakMap<Float32Array, Map<string, number>>();

/** The k of the ramp compression log(1 + k t) / log(1 + k) that puts the median land height (above `lo`) at MEDIAN_AT: one
 * tall peak no longer flattens every lowland into the first stop. 0 when the median is already that high. */
function hypsoCurve(data: Float32Array, lo: number, hi: number): number {
  const key = `${lo}:${hi}`;
  let byRange = curves.get(data);
  const known = byRange?.get(key);
  if (known !== undefined) return known;
  const bins = new Uint32Array(1024),
    span = Math.max(hi - lo, 1);
  let land = 0;
  for (const v of data) {
    if (!(v > lo)) continue;
    bins[Math.min(1023, Math.floor(((v - lo) / span) * 1024))]++;
    land++;
  }
  let median = 1;
  for (let i = 0, seen = 0; i < 1024 && land; i++) {
    seen += bins[i];
    if (seen * 2 >= land) {
      median = (i + 0.5) / 1024;
      break;
    }
  }
  let k = 0;
  if (median < MEDIAN_AT) {
    let a = 1e-3,
      b = 1e5;
    for (let i = 0; i < 60; i++) {
      k = Math.sqrt(a * b);
      if (Math.log1p(k * median) / Math.log1p(k) < MEDIAN_AT) a = k;
      else b = k;
    }
  }
  if (!byRange) curves.set(data, (byRange = new Map()));
  byRange.set(key, k);
  return k;
}

const hatchOf = (recipe: PaperRecipeJson) => (recipe.paper.hatch && recipe.paper.hatch.amount > 0 ? recipe.paper.hatch : undefined);

export const paperCommon: GroundModule<PaperRecipeJson> = {
  name: 'paperCommon',
  glsl: common,
  requires: ['noise'],
  inputs: [],
  uniforms: context => ({ uPaperColor: context.recipe.paper.color, uPaperSeed: context.recipe.paper.seed >>> 0, uPaperSymbols: paperSymbolMode(context) }),
};

/** Mean share of a wood covered by plain marks (marks of about 125 m2 on the 6 m lattice, brush fill 0.7, mosaic 0.85): the
 * floor carries this share of the crown pigment wherever the sheet does not paint the marks (paperWoodMean). */
export const paperMarkCover = (density: number): number => 1 - Math.exp(-2.1 * density);

export const paperWoods: GroundModule<PaperRecipeJson> = {
  name: 'paperWoods',
  glsl: treeWash + woods,
  requires: ['paperCommon', 'landUse'],
  // height: the marks' cliff draw (paperMarkRooted).
  inputs: ['occupation', 'height'],
  uniforms: ({ recipe }): Record<string, GroundUniformValue> => {
    const s = recipe.paper.symbols;
    if (!s) return {};
    return { uPaperWash: [...s.wash, s.washOpacity], uPaperFill: s.fill, uPaperInk: s.ink, uPaperDensity: s.density, uPaperSeason: [s.leaf, s.autumn, s.snow, s.spring], uPaperTrees: [s.conifer, s.palm, s.larch], uPaperCover: paperMarkCover(s.density) };
  },
};

/** The crowns of both wood drawings, the ones the tilted view stands. */
export const paperCrown: GroundModule<PaperRecipeJson> = { name: 'paperCrown', glsl: DRAWN_CROWN_GLSL + crown, requires: ['paperWoods'], inputs: [], uniforms: () => ({}) };

export const paperGround: GroundModule<PaperRecipeJson> = {
  name: 'paperGround',
  glsl: PAPER_ENGRAVING.declarations + ground,
  requires: ['paperCommon', 'paperWoods'],
  inputs: ['height', 'coast'],
  uniforms: ({ recipe, source }) => {
    const paper = recipe.paper;
    const hatch = hatchOf(recipe);
    const width = f(source.height.width);
    const at = new Array<number>(8).fill(0),
      colors = new Array<number>(24).fill(0);
    paper.ramp.forEach(([position, color], i) => {
      at[i] = position;
      colors.splice(i * 3, 3, ...color);
    });
    const range = paper.ramp.length && paper.heightRange ? paper.heightRange : heightRange(source.height.data);
    return {
      uPaperRampCount: paper.ramp.length,
      uPaperRampAt: at,
      uPaperRampColor: colors,
      uPaperRange: range,
      uPaperCurve: paper.ramp.length && !paper.elevation ? hypsoCurve(source.height.data, Math.max(range[0], 0), range[1]) : 0,
      uPaperElevation: Number(paper.elevation),
      uPaperCoast: Number(!!source.coast && !paper.cavern),
      uPaperRelief: Number(paper.shade > 0 || !!hatch || !!paper.mount),
      uPaperShade: paper.shade,
      uPaperGrain: [paper.grain, Math.max(f(width / 1024), 0.4)],
      uPaperHatch: hatch ? [...hatch.ink, hatch.amount] : [0, 0, 0, 0],
      ...PAPER_ENGRAVING.uniforms(recipe.params),
      uPaperPeriod: Math.max(f(width / 250), 5),
      uPaperMount: paper.mount ? [...paper.mount.rock, paper.mount.share] : [0, 0, 0, 0],
      uPaperLedge: paper.mount ? [...paper.mount.ledge, paper.mount.ledgeAmount] : [0, 0, 0, 0],
      uPaperBed: paper.mount?.bed ?? 0,
      uPaperWinter: paper.winter ? paper.winter.terms : [0, 0, 0, 0],
      uPaperWinterInk: paper.winter ? [...paper.winter.ink, paper.winter.low] : [0, 0, 0, -1],
    };
  },
};

// forest.rs PATCH_CDF
export const PATCH_CDF = [0.0, 0.0, 0.0001, 0.001, 0.0085, 0.0401, 0.1202, 0.2729, 0.5009, 0.7274, 0.8801, 0.9598, 0.9914, 0.999, 0.9999, 1.0, 1.0];

// paperMarks.glsl uPaperBrushFamily: the zone's mark families (vegetationMix.ts), as brush ranges of the shared atlas.
const markFamilies = (recipe: PaperRecipeJson): number[] => vegetationMarks(recipe.paper.symbols?.zone ?? 'temperate').flatMap(name => [PAPER_BRUSH_FAMILIES[name].first, PAPER_BRUSH_FAMILIES[name].count]);

export const paperMarks: GroundModule<PaperRecipeJson> = {
  name: 'paperMarks',
  glsl: PAPER_MARKS.declarations + marks,
  requires: ['paperCrown'],
  inputs: [],
  uniforms: ({ recipe }) => ({ uPaperPatchCdf: PATCH_CDF, uPaperBrushFamily: markFamilies(recipe), uPaperBrushRows: PAPER_BRUSH_ROWS, ...PAPER_MARKS.uniforms(recipe.params) }),
  textures: paperBrushTextures,
};

// Lattice hash as a fraction of 2^32.
export function fieldHash(x: number, y: number, salt: number): number {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(salt, 2246822519)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

// brush_hash(seed, 0, 0, 101) folded into the scallop salt: ((h as u64 * 0x7fff_ffff) >> 32) as u32.
export function scallopSalt(seed: number): number {
  let h = Math.imul(seed >>> 0, 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ 101, 0xc2b2ae35) >>> 0;
  h = (h ^ (h >>> 16)) >>> 0;
  return Number((BigInt(h) * 0x7fffffffn) >> 32n) >>> 0;
}

/** Shared with the upright trees of the engraving (world/engravedTrees.ts). */
export const scallopNeedleRadius = (variant: number): number => Math.fround(4.7 * (0.92 + 0.16 * fieldHash(variant, 307, 1)));
export function scallopSpeciesSample(x: number, y: number, offset: number): number {
  const n = Math.sin(x * 127.1 + y * 311.7 + offset) * 43758.5453;
  return Math.fround(n - Math.floor(n));
}

interface SpeciesLattice {
  textures: readonly GroundTextureData[];
  origin: readonly number[];
}

// The species noise hashes fract(sin(...) * 43758.5453) need f64 sin, so the lattice values over the occupation
// raster (marks only exist where it has woods) are computed here, one texture per octave.
const lattices = new WeakMap<object, SpeciesLattice>();
const EMPTY_LATTICE: SpeciesLattice = { textures: ['uPaperSpecies1', 'uPaperSpecies3'].map(name => ({ name, width: 2, height: 2, format: 'r32f' as const, data: new Float32Array(4), filter: 'nearest' as const })), origin: [0, 0, 0, 0] };

function speciesLattice(raster: MaterialRaster<Uint8Array> | undefined): SpeciesLattice {
  if (!raster) return EMPTY_LATTICE;
  let lattice = lattices.get(raster);
  if (lattice) return lattice;
  const origin: number[] = [],
    textures: GroundTextureData[] = [];
  for (const [name, frequency] of [
    ['uPaperSpecies1', 1],
    ['uPaperSpecies3', 3.1],
  ] as const) {
    const lo = [raster.x, raster.y].map(v => Math.floor((v * frequency) / 420) - 1);
    const side = Math.max(...[raster.x, raster.y].map((v, axis) => Math.floor(((v + raster.width) * frequency) / 420) + 2 - lo[axis] + 1));
    const data = new Float32Array(side * side);
    const offset = (9 + frequency * 13) * 74.7;
    for (let j = 0; j < side; j++) for (let i = 0; i < side; i++) data[j * side + i] = scallopSpeciesSample(lo[0] + i, lo[1] + j, offset);
    origin.push(lo[0], lo[1]);
    textures.push({ name, width: side, height: side, format: 'r32f', data, filter: 'nearest' });
  }
  lattice = { textures, origin };
  lattices.set(raster, lattice);
  return lattice;
}

// The zone's broadleaf and needle crowns; a wood of palms keeps the round one.
const scallopShapes = (recipe: PaperRecipeJson): number[] =>
  vegetationMarks(recipe.paper.symbols?.zone ?? 'temperate')
    .slice(0, 2)
    .map(name => Math.max(0, crownShape(PAPER_BRUSH_FAMILIES[name].first)));

export const paperScallops: GroundModule<PaperRecipeJson> = {
  name: 'paperScallops',
  glsl: PAPER_SCALLOPS.declarations + scallops,
  requires: ['paperCrown'],
  inputs: [],
  uniforms: ({ recipe, source }) => ({ uPaperScallopSalt: scallopSalt(recipe.paper.seed), uPaperSpeciesOrigin: speciesLattice(source.occupation).origin, uPaperScallopShapes: scallopShapes(recipe), ...PAPER_SCALLOPS.uniforms(recipe.params) }),
  textures: ({ source }) => speciesLattice(source.occupation).textures,
};

export const paperFinish: GroundModule<PaperRecipeJson> = {
  name: 'paperFinish',
  glsl: PAPER_ROCK.declarations + finish,
  requires: ['paperCommon'],
  inputs: ['cave'],
  uniforms: ({ recipe, source }) => {
    const cavern = recipe.paper.cavern;
    return { uPaperCavern: cavern && source.cave ? [...cavern.color, 1] : [0, 0, 0, 0], uPaperMinerals: cavern ? ['natural', 'blue', 'none'].indexOf(cavern.minerals) : 0, ...PAPER_ROCK.uniforms(recipe.params) };
  },
};
