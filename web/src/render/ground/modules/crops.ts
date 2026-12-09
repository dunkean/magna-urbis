import type { GroundModule } from '../module';
import glsl from './crops.glsl?raw';

// Holding boundaries and crop sampling shared by Satellite and Painted Map.
export const crops: GroundModule = { name: 'crops', glsl, requires: [], inputs: ['landDetail'], uniforms: () => ({}) };
