import type { GroundModule } from '../module';
import { STAND_THORNS_GLSL } from '../../vegetation/species';
import glsl from './crownHit.glsl?raw';
import plans from './forestPlans.glsl?raw';

// forest.rs crown search, second half: builds the alive crowns of the land-crown-cells table and adds them to the pixel's Hit.
export const crownHit: GroundModule = { name: 'crownHit', glsl: [STAND_THORNS_GLSL, plans, glsl].join('\n'), requires: ['crowns', 'crownCells', 'treePlans'], inputs: [], uniforms: () => ({}) };
