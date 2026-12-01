import type { GroundModule } from '../module';
import glsl from './snow.glsl?raw';

export const snow: GroundModule = { name: 'snow', glsl, requires: ['noise', 'relief'], inputs: [], uniforms: () => ({}) };
