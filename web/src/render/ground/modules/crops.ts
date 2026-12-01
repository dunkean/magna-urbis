import type { GroundModule } from '../module';
import glsl from './crops.glsl?raw';

// Occupation site, crop colours and the Holding struct, shared by land-holding and land-paint.
export const crops: GroundModule = { name: 'crops', glsl, requires: ['noise'], inputs: ['landDetail'], uniforms: () => ({}) };
