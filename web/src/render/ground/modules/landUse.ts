import type { GroundModule } from '../module';
import glsl from './landUse.glsl?raw';
import { PLACEMENT_GLSL } from '../../vegetation/placement';

export const landUse: GroundModule = { name: 'landUse', glsl: glsl + PLACEMENT_GLSL, requires: [], inputs: ['occupation'], uniforms: () => ({}) };
