import type { GroundModule } from '../module';
import glsl from './landPaint.glsl?raw';
import pass from './landPaint.pass.glsl?raw';

/** Main of the "land-paint" pass: reads uLand0..3 and uHolding0, writes oPaint0..1. */
export const landPaintPass = pass;

// land.rs stage 2a: occupation paint and regional forest.
export const landPaint: GroundModule = {
  name: 'landPaint',
  glsl,
  requires: ['noise', 'climate', 'relief', 'landUse', 'paint', 'crops', 'occupation', 'regional', 'land', 'pack', 'landRead', 'holdingRead', 'paintPack', 'physicalLook'],
  inputs: ['occupation', 'landDetail'],
  uniforms: () => ({}),
};
