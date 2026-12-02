import type { GroundModule } from '../module';
import glsl from './stand.glsl?raw';

export const stand: GroundModule = { name: 'stand', glsl, requires: ['noise', 'climate', 'forestTypes'], inputs: ['forest', 'bank'], uniforms: () => ({}) };
