import type { GroundModule } from '../module';
import glsl from './paintPack.glsl?raw';

// LandPaint words (land-paint -> land-cover).
export const paintPack: GroundModule = { name: 'paintPack', glsl, requires: ['paint', 'land', 'pack'], inputs: [], uniforms: () => ({}) };
