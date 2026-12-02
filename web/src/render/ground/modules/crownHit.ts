import type { GroundModule } from '../module';
import glsl from './crownHit.glsl?raw';

// forest.rs crown search, second half: builds the alive crowns of the land-crown-cells table and adds them to the pixel's Hit.
export const crownHit: GroundModule = { name: 'crownHit', glsl, requires: ['crowns', 'crownCells'], inputs: [], uniforms: () => ({}) };
