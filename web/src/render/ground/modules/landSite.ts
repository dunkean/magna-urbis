import type { GroundModule } from '../module';
import glsl from './landSite.glsl?raw';
import pass from './landSite.pass.glsl?raw';

/** Main of the "land-site" pass: writes oSite0..3. */
export const landSitePass = pass;

// land.rs stage 1a: site and substrate.
export const landSite: GroundModule = { name: 'landSite', glsl, requires: ['noise', 'climate', 'world', 'relief', 'rivers', 'land', 'pack', 'sitePack'], inputs: ['height', 'shore', 'coast', 'lakeCoverage'], uniforms: () => ({}) };
