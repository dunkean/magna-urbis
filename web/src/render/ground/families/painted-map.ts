/**
 * The Painted map family (painted_map.rs): painted ground and holdings, crowns and hedges from the tree atlas, then the shared
 * fresh-water passes with the painted wash as their pigment, and the sea wash. Modules see the Physical recipe that
 * PaintedMapRecipe::prepare builds (`context`), so the shared land and water modules bind as they do for Satellite.
 */
import { words, type GroundFamily, type GroundPass } from '../assemble';
import { GROUND_MODULES } from '../moduleRegistry';
import { PAINTED_PASS_MAINS, paintedContext, type PaintedMapRecipe } from '../modules/painted/painted';
import type { GroundBakeContext } from '../module';
import { waterPasses } from '../modules/water';

// Painted fresh water keeps its WaterLook::Painted (PaintedMapRecipe::prepare): frozen fresh water takes the ink ice and ice line
// (water/mod.rs `water.inks()`), so the painted family takes the look-reading water passes it needs. Its own compose replaces
// water-surf and water-compose (no sea in the material).
const WATER = waterPasses({ look: 'read' });
const water = (name: string): GroundPass => WATER.find(p => p.name === name)!;

/** From this footprint both crown modes share the same ground: woods, hedges and orchard marks have faded out. */
export const paintedCrownFootprint = (recipe: PaintedMapRecipe): number => Math.max(0.86 * Math.max(recipe.paintedMap.paint.crownSpacing, recipe.paintedMap.paint.rowSpacing), 3);

export const PAINTED_MAP_FAMILY: GroundFamily = {
  name: 'painted-map',
  registry: GROUND_MODULES,
  matches: recipe => recipe.kind === 'paintedMap',
  // The shared land and water modules read a Physical recipe: PaintedMapRecipe::prepare's, with the paint attached.
  context: context => paintedContext(context as GroundBakeContext<PaintedMapRecipe>),
  passes: [
    { name: 'painted-ground', kind: 'tile', modules: ['paintedGround'], main: PAINTED_PASS_MAINS.ground, outputs: words('pground', 2) },
    { name: 'painted-cover', kind: 'tile', modules: ['paintedTrees'], main: PAINTED_PASS_MAINS.cover, outputs: words('pcover', 1), reads: ['pground0', 'pground1'] },
    { name: 'painted-trees', kind: 'tile', modules: ['paintedTrees', 'paintedOrchard'], main: PAINTED_PASS_MAINS.trees, outputs: [...words('water', 2), ...words('pcrown', 1)], reads: ['pground0', 'pground1', 'pcover0'] },
    water('water-river'),
    water('water-fresh'),
    water('water-look'),
    water('water-ice'),
    // waterCompose.glsl (for waterSurface) calls the water-look hooks; painted-compose reads no look words, so it takes the none hooks.
    { name: 'painted-compose', kind: 'tile', modules: ['waterLookNone', 'paintedCompose'], main: PAINTED_PASS_MAINS.compose, reads: ['water0', 'water1', 'fresh0', 'fresh1', 'fresh2', 'ice0', 'pcrown0'] },
  ],
};
