/**
 * The Cavern family (cavern.rs render): Physical recipes with `terrain: cavern` (Underdark maps). Per tile: walls, vault
 * height and wetness; the lit floor (mineral ground, damp, moss, pebbles); its fungus caps, packed with the floor as the
 * LandSite water reads; the rock; C's river, fresh-water and ice passes over the cave-prepared water; then the Cave look composition, paper ramp and rock mix.
 * physical.ts already excludes cavern terrain, and this file sorts first.
 */
import type { GroundFamily, GroundOutput, GroundPass } from '../assemble';
import { CAVERN_PASS_MAINS, cavernContext, isCavern } from '../modules/cavern/cavern';
import type { GroundBakeContext } from '../module';
import { WATER_PASSES, WATER_SITE_OUTPUTS } from '../modules/water';
import { GROUND_MODULES } from '../moduleRegistry';

const words = (prefix: string, count: number): GroundOutput[] => Array.from({ length: count }, (_, i) => ({ name: `${prefix}${i}`, format: 'rgba32ui' as const }));
// C's water passes as they are (same modules, reads and outputs), found by name.
const water = (name: string): GroundPass => {
  const pass = WATER_PASSES.find(p => p.name === name)!;
  return { ...pass, modules: [...pass.modules], reads: [...pass.reads], outputs: 'outputs' in pass ? [...pass.outputs] : undefined };
};

export const CAVERN_FAMILY: GroundFamily = {
  name: 'cavern',
  registry: GROUND_MODULES,
  // Every appearance: cavern.rs render only reads whether it is the paper wash.
  matches: recipe => isCavern(recipe),
  context: context => cavernContext(context as GroundBakeContext),
  passes: [
    { name: 'cavern-wall', kind: 'tile', modules: ['cavernWall'], main: CAVERN_PASS_MAINS.wall, outputs: words('cavern', 2) },
    { name: 'cavern-ground', kind: 'tile', modules: ['cavernFloor'], main: CAVERN_PASS_MAINS.ground, reads: ['cavern0', 'cavern1'], outputs: words('cavernGround', 1) },
    { name: 'cavern-floor', kind: 'tile', modules: ['cavernFloor'], main: CAVERN_PASS_MAINS.floor, reads: ['cavern0', 'cavern1', 'cavernGround0'], outputs: [...WATER_SITE_OUTPUTS] },
    { name: 'cavern-rock', kind: 'tile', modules: ['cavernRock'], main: CAVERN_PASS_MAINS.rock, reads: ['cavern0', 'cavern1'], outputs: words('cavernRock', 1) },
    water('water-river'),
    water('water-fresh'),
    water('water-ice'),
    { name: 'cavern-compose', kind: 'tile', modules: ['cavernCompose'], main: CAVERN_PASS_MAINS.compose, reads: ['cavern0', 'water0', 'water1', 'fresh0', 'fresh1', 'fresh2', 'ice0', 'cavernRock0'] },
  ],
};
