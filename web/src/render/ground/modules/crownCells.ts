import type { GroundModule } from '../module';
import { STAND_CHOICE_GLSL } from '../../vegetation/species';
import glsl from './crownCells.glsl?raw';
import pass from './crownCells.pass.glsl?raw';

/** Main of the "land-crown-cells" pass: reads uStand0 (for the tile size), writes oCrownCell0; skipped with land-crowns. */
export const crownCellsPass = pass;

// forest.rs crown search, first half: which candidate crowns are alive, once per cell of the tile (the table land-crowns reads).
export const crownCells: GroundModule = { name: 'crownCells', glsl, requires: ['crowns'], inputs: [], uniforms: () => ({}) };

/** Names the tree of an alive cell: only this first half reads the tables of the stands. */
export const crownChoice: GroundModule = { name: 'crownChoice', glsl: STAND_CHOICE_GLSL, requires: ['noise', 'climate'], inputs: [], uniforms: () => ({}) };
