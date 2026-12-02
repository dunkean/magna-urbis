import type { GroundModule } from '../../module';
import glsl from './brushCrown.glsl?raw';

/** variants/multiscale.rs brush() for the crowns of the brushed Multiscale look (render3d-brush); off (0) for every other recipe. */
export const physicalBrushCrown: GroundModule = {
  name: 'physicalBrushCrown',
  glsl,
  requires: ['noise'],
  inputs: [],
  uniforms: ({ recipe }) => ({ uBrushCrowns: recipe.appearance?.kind === 'multiscale' && recipe.appearance.brushes ? 1 : 0 }),
};
