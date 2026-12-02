import type { GroundModule } from '../module';
import glsl from './crownSites.glsl?raw';
import pass from './crownSites.pass.glsl?raw';

/** Main of the "land-crown-sites" pass: writes oCrownSite0..2, skipped with land-crowns. */
export const crownSitesPass = pass;

// forest.rs crown search, first half: which candidate crowns are alive (split from land-crowns for FXC).
export const crownSites: GroundModule = { name: 'crownSites', glsl, requires: ['crowns'], inputs: [], uniforms: () => ({}) };
