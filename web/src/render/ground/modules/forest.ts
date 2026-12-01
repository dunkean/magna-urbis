import type { GroundModule } from '../module';
import glsl from './forest.glsl?raw';

// forest.rs stand mean, mosaic, galleries and crown blending.
export const forest: GroundModule = { name: 'forest', glsl, requires: ['noise', 'climate', 'landUse', 'stand', 'forestCommon', 'regional', 'paint', 'shadeRead'], inputs: ['forest', 'bank', 'occupation'], uniforms: () => ({}) };
