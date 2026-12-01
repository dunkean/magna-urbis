import type { GroundModule } from '../module';
import glsl from './crownRead.glsl?raw';

// forestHit from the land-crowns words, for land-cover.
export const crownRead: GroundModule = { name: 'crownRead', glsl, requires: ['forestCommon'], inputs: [], uniforms: () => ({}) };
