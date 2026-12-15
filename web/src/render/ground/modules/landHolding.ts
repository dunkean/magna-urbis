import type { GroundModule } from '../module';
import glsl from './landHolding.glsl?raw';
import pass from './landHolding.pass.glsl?raw';

/** Main of the "land-holding" pass: reads uLand0..3, writes oHolding0; skipped without a landDetail raster. */
export const landHoldingPass = pass;

// occupation.rs holdings.
export const landHolding: GroundModule = { name: 'landHolding', glsl, requires: ['noise', 'climate', 'relief', 'crops', 'land', 'pack', 'landRead', 'holdingPack'], inputs: ['landDetail', 'landClass'], uniforms: () => ({}) };
