import type { GroundModule } from '../module';
import glsl from './landStand.glsl?raw';
import pass from './landStand.pass.glsl?raw';

/** Main of the "land-stand" pass: reads uLand0..3 and uPaint0..1, writes oStand0..2 for land-cover. */
export const landStandPass = pass;

// land.rs stage 2b, stand stage: stand mean, mosaic and galleries (forest.glsl forestStand). Split from land-cover for FXC.
export const landStand: GroundModule = {
  name: 'landStand',
  glsl,
  requires: ['noise', 'climate', 'relief', 'landUse', 'stand', 'regional', 'forestCommon', 'paint', 'land', 'forest', 'pack', 'landRead', 'paintRead', 'physicalLook', 'standPack'],
  inputs: ['forest', 'bank', 'occupation', 'beach'],
  uniforms: () => ({}),
};
