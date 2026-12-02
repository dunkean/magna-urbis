import type { GroundModule } from '../module';
import glsl from './forestTypes.glsl?raw';

// forest.rs Climate, Stand, CrownShade and ForestStand with their pure formulas: no grid input, so land-cover stays within 16 samplers.
export const forestTypes: GroundModule = { name: 'forestTypes', glsl, requires: ['noise', 'climate'], inputs: [], uniforms: () => ({}) };
