import type { GroundModule } from '../module';
import glsl from './landRead.glsl?raw';

export const landRead: GroundModule = { name: 'landRead', glsl, requires: ['land', 'pack'], inputs: [], uniforms: () => ({}) };
