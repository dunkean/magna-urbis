import type { GroundModule } from '../module';
import glsl from './landClass.glsl?raw';
import { landClassUniforms } from '../../style/landClasses';

const uniforms = landClassUniforms();

// The refined land-use classes' materials (style/landClasses.ts), over the parent's paint on Satellite and the Painted map.
export const landClass: GroundModule = { name: 'landClass', glsl, requires: ['noise', 'crops'], inputs: ['landClass', 'landDetail'], uniforms: () => uniforms };
