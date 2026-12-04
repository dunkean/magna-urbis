/**
 * Named parameters of the paper modules (params.ts). The sheet, ramp, hatch and symbol inks are the recipe's paper paint;
 * these are the colours and noises symbols.rs, scalloped.rs and paper.rs hard-coded, defaults equal to them.
 */
import { defineParams, metres, rgb, salt, scalar } from '../../params';

/** Plain wood marks (symbols.rs WoodSymbols::mark, Mark::paint, forest.rs stand_mosaic). `pastel` and `shadow` are the
 * Parchment tree variants (the presets' groundParams), read alike by the 2D marks (paperMarks.glsl) and the 3D billboards
 * (paintedTreesShader.ts through paintedTrees3d.ts paperTreePalette), so a selection hands over from 2D to 3D without a
 * change of colour or shading: the crown fill lifted toward the sheet with a lighter ink, and the shaded half of each crown
 * toned and hatched in ink with its shadow cast south-east. Both 0 draw the plain marks. */
export const PAPER_MARKS = defineParams('paperMarks', 'paper', {
  autumnGold: rgb(0.83, 0.64, 0.24),
  autumnRust: rgb(0.8, 0.48, 0.18),
  autumnRed: rgb(0.66, 0.3, 0.17),
  spring: rgb(0.65, 0.74, 0.45),
  snow: rgb(0.955, 0.948, 0.925),
  mosaicFineWavelength: metres(56),
  mosaicBroadWavelength: metres(210),
  salt: salt(0x51ed270b),
  pastel: scalar(0, [0, 1]),
  shadow: scalar(0, [0, 1]),
});

/** Scalloped wood marks (scalloped.rs Mark::paint_scalloped). */
export const PAPER_SCALLOPS = defineParams('paperScallops', 'paper', { snow: rgb(0.955, 0.948, 0.925) });

/** paper.rs CavernInk::rock: the five rock noises of the cavern ink. */
export const PAPER_ROCK = defineParams('paperRock', 'paper', {
  coarseWavelength: metres(240),
  coarseSalt: salt(413),
  fractureWavelength: metres(48),
  fractureSalt: salt(419),
  seamWavelength: metres(13),
  seamSalt: salt(421),
  bedWavelength: metres(310),
  bedSalt: salt(431),
  flecksWavelength: metres(120),
  flecksSalt: salt(433),
});
