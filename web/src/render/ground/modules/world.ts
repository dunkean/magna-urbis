import type { GroundModule } from '../module';
import glsl from './world.glsl?raw';
import pass from './world.pass.glsl?raw';

/** World-pass main (B-passes.md): three RGBA16F textures over the height rectangle, baked once per world revision. */
export const worldPass = pass;
export const WORLD_TEXEL_METRES = 10;
export const WORLD_MAX_SIDE = 2048;

/** Side of the square world-field grid for a world of this width. */
export const worldFieldSide = (width: number) => Math.min(WORLD_MAX_SIDE, Math.max(256, Math.ceil(width / WORLD_TEXEL_METRES)));

export const world: GroundModule = { name: 'world', glsl, requires: [], inputs: ['height'], uniforms: () => ({}) };
