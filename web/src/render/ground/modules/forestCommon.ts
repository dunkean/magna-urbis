import type { GroundModule } from '../module';
import glsl from './forestCommon.glsl?raw';

// forest.rs pieces shared by land-crowns, land-crown-shade and land-cover.
export const forestCommon: GroundModule = { name: 'forestCommon', glsl, requires: ['noise', 'climate', 'landUse', 'forestTypes', 'stand'], inputs: ['forest', 'bank', 'beach'], uniforms: () => ({}) };
