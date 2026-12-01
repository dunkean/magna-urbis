import type { GroundModule } from '../module';
import glsl from './paintRead.glsl?raw';

export const paintRead: GroundModule = { name: 'paintRead', glsl, requires: ['paint', 'land', 'pack'], inputs: [], uniforms: () => ({}) };
