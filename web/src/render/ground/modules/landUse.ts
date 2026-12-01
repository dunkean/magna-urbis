import type { GroundModule } from '../module';
import glsl from './landUse.glsl?raw';

export const landUse: GroundModule = { name: 'landUse', glsl, requires: [], inputs: ['occupation'], uniforms: () => ({}) };
