import type { GroundModule } from '../module';
import glsl from './shadePack.glsl?raw';

// CrownShade words (land-crown-shade -> land-cover).
export const shadePack: GroundModule = { name: 'shadePack', glsl, requires: ['forestCommon', 'pack'], inputs: [], uniforms: () => ({}) };
