import type { GroundModule } from '../module';
import glsl from './noise.glsl?raw';

export const noise: GroundModule = { name: 'noise', glsl, requires: [], inputs: [], uniforms: () => ({ uLoopZero: 0 }) };
