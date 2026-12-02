import type { GroundModule } from '../module';
import glsl from './landCover.glsl?raw';
import pass from './landCover.pass.glsl?raw';

/** Main of the "land-cover" pass: reads uLand0..3, uPaint0..1, uShade0..1, uStand0..2; test main without water. */
export const landCoverPass = pass;

// land.rs stage 2b: crown blending over land-stand's stand words, zone finish (the final pass appends water).
export const landCover: GroundModule = {
  name: 'landCover',
  glsl,
  requires: ['noise', 'climate', 'relief', 'forestTypes', 'regional', 'paint', 'land', 'shadeRead', 'standRead', 'pack', 'landRead', 'paintRead', 'physicalLook'],
  inputs: [],
  uniforms: ctx => ({ uModelledTrees: Number(!!ctx.modelledTrees) }),
};
