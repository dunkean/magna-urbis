import type { MaterialConfiguration, MaterialHeightEncoding, MaterialSource } from './source';
import type { MaterialRecipe } from '../style/spec';

/** Any module or context, whatever recipe variant its family bakes (registries and the baker hold these). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- variance: each module only ever sees its own family's recipes.
export type AnyGroundModule = GroundModule<any>;
export type AnyGroundBakeContext = GroundBakeContext<MaterialRecipe>;

/** The Physical material recipe (style/spec.ts MaterialRecipe), the shape most ground modules read. */
export type MaterialRecipeJson = Extract<MaterialRecipe, { kind: 'physical' }>;

/** Shared source grids a module may sample through the `m<Grid>` accessors of inputs.glsl. */
export type GroundInput = 'height' | 'cave' | 'shore' | 'coast' | 'lake' | 'lakeCoverage' | 'forest' | 'bank' | 'occupation' | 'landDetail' | 'beach' | 'landClass';

export interface GroundTextureData {
  name: string; // sampler uniform name, e.g. 'uRiverCapsules'
  width: number;
  height: number;
  format: 'r8' | 'rg8' | 'rgba8' | 'r32f' | 'rg32f' | 'rgba32f' | 'r32ui' | 'rgba32ui';
  data: ArrayBufferView | ImageBitmap; // an ImageBitmap (rgba8 only) is decoded by the module with premultiplyAlpha and colorSpaceConversion 'none'
  filter: 'nearest'; // manual bilinear in GLSL where Rust interpolates (float textures are not filterable everywhere)
}

/** `R`: the recipe variant a family bakes (its `matches` guarantees it); Physical by default. */
export interface GroundBakeContext<R extends MaterialRecipe = MaterialRecipeJson> {
  recipe: R; // the revision's material recipe (materialInputs.ts)
  source: MaterialSource; // the world grids (materialInputs.ts)
  configuration: MaterialConfiguration; // recipe, height encoding, river and estuary segments
  heightEncoding: MaterialHeightEncoding;
  modelledTrees?: boolean;
}

/** Uniform values: a number sets a float/int/bool, an array sets vecN or an array uniform; the baker reads the declared GLSL type. */
export type GroundUniformValue = number | readonly number[];

export interface GroundModule<R extends MaterialRecipe = MaterialRecipeJson> {
  name: string; // 'land', 'forest', 'water', ...
  glsl: string; // import src from './land.glsl?raw'
  requires: readonly string[]; // modules whose functions this one calls (assembler orders and dedups)
  inputs: readonly GroundInput[]; // shared grids it samples
  uniforms(ctx: GroundBakeContext<R>): Record<string, GroundUniformValue>; // world/recipe constants, season, palette, light, quality, ambience
  // Module-owned world textures (rivers, brush atlases), uploaded once per world revision. A promise (fetched images) keeps
  // the family not ready, its stand-ins showing, until it resolves.
  textures?(ctx: GroundBakeContext<R>): readonly GroundTextureData[] | Promise<readonly GroundTextureData[]>;
}
