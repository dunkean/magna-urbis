/** The Flat family: flat worlds under a plain paper style (recipe.rs Sampler::Flat), one constant material. */
import type { GroundFamily } from '../assemble';
import { flatPlanesPass } from '../modules/flat/flat';
import { GROUND_MODULES } from '../moduleRegistry';

export const FLAT_FAMILY: GroundFamily = { name: 'flat', registry: GROUND_MODULES, matches: recipe => recipe.kind === 'flat', passes: [{ name: 'flat', kind: 'tile', modules: ['flatPlanes'], main: flatPlanesPass }] };
