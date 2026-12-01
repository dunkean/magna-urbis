import type { GroundModule } from '../module';
// Shared land structs (LandSite, LandResult, LandGround) and the forest appearance uniform.
import glsl from './land.glsl?raw';

export const land: GroundModule = {
  name: 'land',
  glsl,
  requires: ['climate', 'relief'],
  inputs: [],
  // ForestAppearance defaults to floor and crowns when the recipe omits it (recipe.rs prepare).
  uniforms: ctx => ({ uLandForest: [Number(ctx.recipe.forest?.floor ?? true), Number(ctx.recipe.forest?.crowns ?? true)] }),
};
