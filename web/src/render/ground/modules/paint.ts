import type { GroundModule } from '../module';
import glsl from './paint.glsl?raw';

// Paint as the forest stage reads it, and the LandPaint result.
export const paint: GroundModule = { name: 'paint', glsl, requires: ['noise'], inputs: [], uniforms: () => ({}) };
