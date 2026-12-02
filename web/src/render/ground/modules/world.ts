import type { GroundModule } from '../module';
import glsl from './world.glsl?raw';
import pass from './world.pass.glsl?raw';

/**
 * World-pass main (B-passes.md): three RGBA16F textures over the height rectangle, drawn again only when the world pass
 * inputs change. 48 m texels: the shortest wavelength they hold is the 670 m mosaic noise (uWorld2), 14 texels per
 * period under bilinear reconstruction; the others are 1.9 km (uWorld1) and about 5 km (uWorld0). A 40 km world takes
 * 834² x 3 x 8 B = 16.7 MB (it was 96 MB at 10 m, capped at 2048²).
 */
export const worldPass = pass;
export const WORLD_TEXEL_METRES = 48;
export const WORLD_MAX_SIDE = 2048;

export const world: GroundModule = { name: 'world', glsl, requires: [], inputs: ['height'], uniforms: () => ({}) };
