import type { GroundModule } from '../module';
import glsl from './standPack.glsl?raw';

// ForestStand words (land-stand -> land-cover).
export const standPack: GroundModule = { name: 'standPack', glsl, requires: ['forestTypes'], inputs: [], uniforms: () => ({}) };
