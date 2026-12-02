import type { GroundModule } from '../../module';
import glsl from './landFinish.glsl?raw';
import coverPass from './landCoverWords.pass.glsl?raw';
import pass from './landFinish.pass.glsl?raw';

/** Main of "land-finish": reads cover0..1, uLand0..3, uPaint0..1; writes oWater0..1 (the water-site words). */
export const landFinishPass = pass;
/** Main of "land-cover" when land-finish follows: writes oCover0..1 in the water-site layout. */
export const landCoverWordsPass = coverPass;

// physical.rs finish_land of the Neural, brushed Multiscale and PaperWash looks.
export const landFinish: GroundModule = {
  name: 'landFinish',
  glsl,
  requires: ['noise', 'climate', 'relief', 'landUse', 'stand', 'regional', 'land', 'physicalLook', 'physicalLookFinish', 'pack', 'landRead', 'paintRead', 'paint', 'waterSite'],
  inputs: ['forest', 'occupation'],
  uniforms: () => ({}),
};
