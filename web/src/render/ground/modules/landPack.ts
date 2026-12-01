import type { GroundModule } from '../module';
import glsl from './landPack.glsl?raw';

// LandGround words (land-ground -> land-paint, land-cover).
export const landPack: GroundModule = { name: 'landPack', glsl, requires: ['land', 'pack'], inputs: [], uniforms: () => ({}) };
