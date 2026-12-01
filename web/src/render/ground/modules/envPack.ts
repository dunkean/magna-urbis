import type { GroundModule } from '../module';
import glsl from './envPack.glsl?raw';

// LandEnv words (land-env -> land-ground).
export const envPack: GroundModule = { name: 'envPack', glsl, requires: ['land', 'pack'], inputs: [], uniforms: () => ({}) };
