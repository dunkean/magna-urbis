import type { GroundModule } from '../module';
import glsl from './forest.glsl?raw';

// forest.rs stand mean, mosaic and galleries (land-stand); land-cover blends the crowns (forestBlend in landCover.glsl).
export const forest: GroundModule = { name: 'forest', glsl, requires: ['noise', 'climate', 'landUse', 'stand', 'forestCommon', 'regional', 'paint'], inputs: ['forest', 'bank', 'occupation', 'landDetail', 'landClass'], uniforms: () => ({}) };
