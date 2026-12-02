import type { GroundModule } from '../module';
import glsl from './crownHit.glsl?raw';

// forest.rs crown search, second half: builds the alive crowns of land-crown-sites and adds them to the pixel's Hit.
export const crownHit: GroundModule = { name: 'crownHit', glsl, requires: ['crowns'], inputs: [], uniforms: () => ({}) };
