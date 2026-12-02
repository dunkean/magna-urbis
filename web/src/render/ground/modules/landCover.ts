import type { GroundModule } from '../module';
import glsl from './landCover.glsl?raw';
import pass from './landCover.pass.glsl?raw';

/** Main of the "land-cover" pass: reads uLand0..3, uPaint0..1, uShade0..1; test main without water. */
export const landCoverPass = pass;

// land.rs stage 2b: stands, crown blending, zone finish (the final pass appends water).
export const landCover: GroundModule = { name: 'landCover', glsl, requires: ['noise', 'climate', 'relief', 'landUse', 'stand', 'regional', 'forestCommon', 'paint', 'land', 'shadeRead', 'forest', 'pack', 'landRead', 'paintRead', 'physicalLook'], inputs: ['forest', 'bank', 'occupation', 'beach'], uniforms: () => ({}) };
