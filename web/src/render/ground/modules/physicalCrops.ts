import type { GroundModule } from '../module';
import glsl from './physicalCrops.glsl?raw';

export const physicalCrops: GroundModule = { name: 'physicalCrops', glsl, requires: ['noise'], inputs: [], uniforms: () => ({}) };
