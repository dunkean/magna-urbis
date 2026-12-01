import type { GroundModule } from '../module';
import glsl from './siteRead.glsl?raw';

export const siteRead: GroundModule = { name: 'siteRead', glsl, requires: ['land', 'pack'], inputs: [], uniforms: () => ({}) };
