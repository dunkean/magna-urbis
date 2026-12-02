/**
 * The Painted map family (painted_map.rs): painted ground and holdings, crowns and hedges from the tree atlas, then the shared
 * fresh-water passes with the painted wash as their pigment, and the sea wash. Modules see the Physical recipe that
 * PaintedMapRecipe::prepare builds (`context`), so the shared land and water modules bind as they do for Satellite.
 */
import type { GroundFamily, GroundOutput, GroundPass } from '../assemble';
import { GROUND_MODULES } from '../moduleRegistry';
import { PAINTED_PASS_MAINS, paintedContext, type PaintedMapRecipe } from '../modules/painted/painted';
import type { GroundBakeContext } from '../module';
import { WATER_PASSES } from '../modules/water';

const words = (prefix: string, count: number): GroundOutput[] => Array.from({ length: count }, (_, i) => ({ name: `${prefix}${i}`, format: 'rgba32ui' as const }));
const water = (name: string): GroundPass => {
  const pass = WATER_PASSES.find(p => p.name === name)!;
  return { ...pass, modules: [...pass.modules], reads: [...pass.reads], outputs: 'outputs' in pass ? [...pass.outputs] : undefined };
};

export const PAINTED_MAP_FAMILY: GroundFamily = {
  name: 'painted-map',
  registry: GROUND_MODULES,
  matches: recipe => recipe.kind === 'paintedMap',
  // The shared land and water modules read a Physical recipe: PaintedMapRecipe::prepare's, with the paint attached.
  context: context => paintedContext(context as GroundBakeContext<PaintedMapRecipe>),
  passes: [
    { name: 'painted-ground', kind: 'tile', modules: ['paintedGround'], main: PAINTED_PASS_MAINS.ground, outputs: words('pground', 2) },
    { name: 'painted-cover', kind: 'tile', modules: ['paintedTrees'], main: PAINTED_PASS_MAINS.cover, outputs: words('pcover', 1), reads: ['pground0', 'pground1'] },
    { name: 'painted-trees', kind: 'tile', modules: ['paintedTrees'], main: PAINTED_PASS_MAINS.trees, outputs: words('water', 2), reads: ['pground0', 'pground1', 'pcover0'] },
    water('water-river'),
    water('water-fresh'),
    water('water-ice'),
    { name: 'painted-compose', kind: 'tile', modules: ['paintedCompose'], main: PAINTED_PASS_MAINS.compose, reads: ['water0', 'water1', 'fresh0', 'fresh1', 'fresh2', 'ice0'] },
  ],
};
