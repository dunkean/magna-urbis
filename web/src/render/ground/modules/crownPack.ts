import type { GroundModule } from '../module';
import glsl from './crownPack.glsl?raw';

// crown Hit words (land-crowns -> land-cover).
export const crownPack: GroundModule = { name: 'crownPack', glsl, requires: ['forestCommon', 'pack'], inputs: [], uniforms: () => ({}) };
