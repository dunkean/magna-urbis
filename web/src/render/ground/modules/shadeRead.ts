import type { GroundModule } from '../module';
import glsl from './shadeRead.glsl?raw';

// Reads the CrownShade words in land-cover.
export const shadeRead: GroundModule = { name: 'shadeRead', glsl, requires: ['forestCommon', 'pack'], inputs: [], uniforms: () => ({}) };
