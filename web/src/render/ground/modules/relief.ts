import type { GroundModule } from '../module';
import glsl from './relief.glsl?raw';

export const relief: GroundModule = {
  name: 'relief',
  glsl,
  requires: [],
  inputs: ['height', 'coast', 'lakeCoverage'],
  // source.rs land(): the lake raster feeds land only while water is visible and lakes are drawn.
  uniforms: ctx => ({ uReliefInland: ctx.recipe.water.visible && ctx.recipe.water.lakes ? 1 : 0 }),
};
