import type { GroundModule } from '../module';
import glsl from './pack.glsl?raw';

// pk4 / upk4 word packing for the RGBA32UI intermediates.
export const pack: GroundModule = { name: 'pack', glsl, requires: [], inputs: [], uniforms: () => ({}) };
