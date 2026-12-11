import type { GroundModule } from '../module';
import glsl from './occupation.glsl?raw';

// occupation.rs land-use paint (class palettes and the paint blend).
export const occupation: GroundModule = {
  name: 'occupation',
  glsl,
  requires: ['noise', 'climate', 'landUse', 'paint', 'crops', 'physicalCrops', 'landClass'],
  inputs: ['occupation', 'landDetail'],
  uniforms: ({ configuration }) => ({ uColdDesertPlots: configuration.coldDesertPlots ? 1 : 0 }),
};
