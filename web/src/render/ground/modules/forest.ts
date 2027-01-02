import type { GroundModule } from '../module';
import { OPEN_STAND_GLSL, ORCHARD_GLSL } from '../../vegetation/species';
import forestSource from './forest.glsl?raw';
import fruitCrown from './fruitCrown.glsl?raw';
import rowsGlsl from './orchardRows.glsl?raw';

export const orchardRows: GroundModule = { name: 'orchardRows', glsl: rowsGlsl, requires: ['forestCommon'], inputs: ['landDetail'], uniforms: () => ({}) };

// forest.rs stand mean, mosaic and galleries (land-stand); land-cover blends the crowns (forestBlend in landCover.glsl).
export const forest: GroundModule = {
  name: 'forest',
  glsl: OPEN_STAND_GLSL + ORCHARD_GLSL + fruitCrown + forestSource,
  requires: ['noise', 'climate', 'landUse', 'stand', 'forestCommon', 'regional', 'paint', 'orchardRows', 'treePlans'],
  inputs: ['forest', 'bank', 'occupation', 'landDetail', 'landClass'],
  uniforms: () => ({}),
};
