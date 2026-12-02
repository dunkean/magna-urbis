/** The Illustration family (hidden preset, fantasy-color / fantasy-ink): one tile pass, the watercolour wash of brushes/wash.rs. */
import type { GroundFamily } from '../assemble';
import { GROUND_MODULES } from '../moduleRegistry';
import { illustrationPass } from '../modules/illustration/illustration';

export const ILLUSTRATION_FAMILY: GroundFamily = {
  name: 'illustration',
  registry: GROUND_MODULES,
  matches: recipe => recipe.kind === 'illustration',
  passes: [{ name: 'illustration-wash', kind: 'tile', modules: ['illustrationWash'], main: illustrationPass }],
};
