import type { GroundModule } from '../module';
import glsl from './landEnv.glsl?raw';
import pass from './landEnv.pass.glsl?raw';

/** Main of the "land-env" pass: reads uSite0..3, writes oEnv0..1. */
export const landEnvPass = pass;

// land.rs stage 1b: environment, snow, landforms.
export const landEnv: GroundModule = {
  name: 'landEnv',
  glsl,
  requires: ['noise', 'climate', 'world', 'relief', 'snow', 'landUse', 'stand', 'land', 'pack', 'siteRead', 'envPack', 'physicalLook', 'physicalLookDiagnostic'],
  inputs: ['forest', 'bank', 'occupation', 'beach'],
  uniforms: () => ({}),
};
