import type { GroundModule } from '../module';
import glsl from './standRead.glsl?raw';

// Reads the ForestStand words in land-cover.
export const standRead: GroundModule = { name: 'standRead', glsl, requires: ['forestTypes'], inputs: [], uniforms: () => ({}) };
