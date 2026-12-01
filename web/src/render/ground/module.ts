import type { MaterialConfiguration, MaterialHeightEncoding, MaterialSource } from '../../v2/display/materialTileProtocol';
import type { MaterialRecipe } from '../style/spec';

/** The physical wire recipe, exactly as the Rust kernel receives it (serde camelCase of MaterialRecipe). */
export type MaterialRecipeJson = Extract<MaterialRecipe, { kind: 'physical' }>;

/** Shared source grids a module may sample through the `m<Grid>` accessors of inputs.glsl. */
export type GroundInput = 'height' | 'cave' | 'shore' | 'coast' | 'lake' | 'lakeCoverage' | 'forest' | 'bank' | 'occupation' | 'landDetail' | 'beach';

export interface GroundTextureData {
  name: string; // sampler uniform name, e.g. 'uRiverCapsules'
  width: number;
  height: number;
  format: 'r8' | 'rg8' | 'rgba8' | 'r32f' | 'rg32f' | 'rgba32f' | 'r32ui' | 'rgba32ui';
  data: ArrayBufferView;
  filter: 'nearest'; // manual bilinear in GLSL where Rust interpolates (float textures are not filterable everywhere)
}

export interface GroundBakeContext {
  recipe: MaterialRecipeJson; // the exact JSON the Rust kernel receives today
  source: MaterialSource; // grids as sent to the worker today
  configuration: MaterialConfiguration; // includes rivers / capsules as today
  heightEncoding: MaterialHeightEncoding;
}

/** Uniform values: a number sets a float/int/bool, an array sets vecN or an array uniform; the baker reads the declared GLSL type. */
export type GroundUniformValue = number | readonly number[];

export interface GroundModule {
  name: string; // 'land', 'forest', 'water', ...
  glsl: string; // import src from './land.glsl?raw'
  requires: readonly string[]; // modules whose functions this one calls (assembler orders and dedups)
  inputs: readonly GroundInput[]; // shared grids it samples
  uniforms(ctx: GroundBakeContext): Record<string, GroundUniformValue>; // world/recipe constants, season, palette, light, quality, ambience
  textures?(ctx: GroundBakeContext): readonly GroundTextureData[]; // module-owned world textures (rivers), uploaded once per world revision
}
