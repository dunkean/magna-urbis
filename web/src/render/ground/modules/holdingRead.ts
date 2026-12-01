import type { GroundModule } from '../module';
import glsl from './holdingRead.glsl?raw';

// Reads the Holding words in land-paint.
export const holdingRead: GroundModule = { name: 'holdingRead', glsl, requires: ['crops', 'pack'], inputs: [], uniforms: () => ({}) };
