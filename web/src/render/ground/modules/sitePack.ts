import type { GroundModule } from '../module';
import glsl from './sitePack.glsl?raw';

// LandSiteSub words (land-site -> land-ground).
export const sitePack: GroundModule = { name: 'sitePack', glsl, requires: ['land', 'pack'], inputs: [], uniforms: () => ({}) };
