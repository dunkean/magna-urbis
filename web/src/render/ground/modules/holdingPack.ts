import type { GroundModule } from '../module';
import glsl from './holdingPack.glsl?raw';

// Holding words (land-holding -> land-paint).
export const holdingPack: GroundModule = { name: 'holdingPack', glsl, requires: ['crops', 'pack'], inputs: [], uniforms: () => ({}) };
