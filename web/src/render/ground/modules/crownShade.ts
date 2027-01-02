import type { GroundModule } from '../module';
import { PLAN_TINT_GLSL } from '../../vegetation/species';
import glsl from './crownShade.glsl?raw';
import pass from './landCrownShade.pass.glsl?raw';

/** Main of the "land-crown-shade" pass: reads uLand0..3 and uCrown0..1, writes oShade0..1; skipped with land-crowns. */
export const crownShadePass = pass;

// forest.rs resolved-crown shading.
export const crownShade: GroundModule = {
  name: 'crownShade',
  glsl: PLAN_TINT_GLSL + glsl,
  requires: ['noise', 'climate', 'relief', 'landUse', 'stand', 'regional', 'forestCommon', 'land', 'crownRead', 'pack', 'landRead', 'shadePack'],
  inputs: ['forest', 'bank', 'occupation'],
  uniforms: () => ({}),
};
