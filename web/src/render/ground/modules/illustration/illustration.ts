/**
 * The Illustration wash (brushes/mod.rs render, brushes/wash.rs color). Its recipe holds only the paper colour, the seed and an
 * optional wash (atlas: colour or ink, climate). The foreground brush stamps (placement.rs, clearance.rs) are not part of the
 * tile: they are an instance plan retained beside the material revision (`brushStamps`), so this module bakes the wash alone.
 */
import type { MaterialRecipe } from '../../../style/spec';
import type { GroundModule } from '../../module';
import glsl from './illustration.glsl?raw';
import pass from './illustration.pass.glsl?raw';

export type IllustrationRecipe = Extract<MaterialRecipe, { kind: 'illustration' }>;

export const illustrationPass = pass;

export const illustrationWash: GroundModule<IllustrationRecipe> = {
  name: 'illustrationWash',
  glsl,
  requires: ['noise'],
  inputs: ['height', 'coast', 'lake', 'lakeCoverage', 'occupation', 'landDetail', 'forest'],
  uniforms: ({ recipe }) => {
    const seed = recipe.seed >>> 0;
    const wash = recipe.wash;
    return {
      uIllusPaper: recipe.paper,
      uIllusWash: wash ? [1, wash.atlas === 'ink' ? 1 : 0, wash.climate.temperature, wash.climate.rainfall] : [0, 0, 0, 0],
      uIllusSeed: [seed & 0xffff, seed >>> 16],
    };
  },
};
