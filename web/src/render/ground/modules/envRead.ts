import type { GroundModule } from '../module';
import glsl from './envRead.glsl?raw';

// Reads the LandEnv words in land-ground.
export const envRead: GroundModule = { name: 'envRead', glsl, requires: ['land', 'pack'], inputs: [], uniforms: () => ({}) };
