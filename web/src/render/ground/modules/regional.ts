import type { GroundModule } from '../module';
import glsl from './regional.glsl?raw';

// forest.rs crown pigments shared by land-paint and land-cover (apply_regional_forest).
export const regional: GroundModule = { name: 'regional', glsl, requires: ['noise', 'climate'], inputs: [], uniforms: () => ({}) };
