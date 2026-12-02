import type { GroundModule } from '../module';
import glsl from './world.glsl?raw';
import pass from './world.pass.glsl?raw';

/**
 * World-pass main (B-passes.md): twelve half floats a texel, packed into an RGBA32UI and an RG32UI texture over the
 * height rectangle (core WebGL2, no EXT_color_buffer_float), drawn again only when the world pass inputs change. 48 m
 * texels: the shortest wavelength they hold is the 670 m mosaic noise, 14 texels per period under bilinear
 * reconstruction; the others are 1.9 km and about 5 km. A 40 km world takes 834² x 24 B = 16.7 MB (capped at 2048²).
 */
export const worldPass = pass;
export const WORLD_TEXEL_METRES = 48;
export const WORLD_MAX_SIDE = 2048;

export const world: GroundModule = { name: 'world', glsl, requires: [], inputs: ['height'], uniforms: () => ({}) };
