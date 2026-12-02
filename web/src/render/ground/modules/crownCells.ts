import type { GroundModule } from '../module';
import glsl from './crownCells.glsl?raw';
import pass from './crownCells.pass.glsl?raw';

/** Main of the "land-crown-cells" pass: reads uStand0 (for the tile size), writes oCrownCell0; skipped with land-crowns. */
export const crownCellsPass = pass;

// forest.rs crown search, first half: which candidate crowns are alive, once per cell of the tile (the table land-crowns reads).
export const crownCells: GroundModule = { name: 'crownCells', glsl, requires: ['crowns'], inputs: [], uniforms: () => ({}) };
