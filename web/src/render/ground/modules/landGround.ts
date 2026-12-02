import type { GroundModule } from '../module';
import glsl from './landGround.glsl?raw';
import pass from './landGround.pass.glsl?raw';

/** Main of the "land-ground" pass: reads uSite0..3 and uEnv0..1, writes oLand0..3. */
export const landGroundPass = pass;

// land.rs stage 1c: micro relief, open ground, ground detail.
export const landGround: GroundModule = { name: 'landGround', glsl, requires: ['noise', 'climate', 'relief', 'land', 'pack', 'siteRead', 'envRead', 'landPack', 'physicalLook'], inputs: [], uniforms: () => ({}) };
