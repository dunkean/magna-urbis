import type { GroundModule } from '../module';
import glsl from './stand.glsl?raw';

export const stand: GroundModule = { name: 'stand', glsl, requires: ['noise', 'climate'], inputs: ['forest', 'bank'], uniforms: () => ({}) };
