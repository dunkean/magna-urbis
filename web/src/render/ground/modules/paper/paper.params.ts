/**
 * Named parameters of the paper modules (params.ts). The sheet, ramp, hatch and symbol inks are the recipe's paper paint;
 * these are the colours and noises of the marks and the sheet.
 */
import { defineParams, metres, rgb, salt, scalar } from '../../params';

/**
 * Pigments and placement of the plain woodland marks. `shadow`: the ink wash of a mark's cast shadow, the crown's own silhouette
 * moved `shadowReach` crown radii away from the northwest light (the Painted map's side).
 */
export const PAPER_MARKS = defineParams('paperMarks', 'paper', {
  autumnGold: rgb(0.83, 0.64, 0.24),
  autumnRust: rgb(0.8, 0.48, 0.18),
  autumnRed: rgb(0.66, 0.3, 0.17),
  spring: rgb(0.65, 0.74, 0.45),
  snow: rgb(0.955, 0.948, 0.925),
  shadow: scalar(0.26, [0, 1]),
  shadowReach: scalar(0.42, [0, 0.5]),
  mosaicFineWavelength: metres(56),
  mosaicBroadWavelength: metres(210),
  salt: salt(0x51ed270b),
});

/**
 * Copperplate drawing, off on the other sheets. `stipple`: woods too far for their marks are ink dots (0 a flat tone). `fineLines`:
 * the relief hatch keeps its spacing on screen at every zoom (0 one period for the whole map).
 */
export const PAPER_ENGRAVING = defineParams('paperEngraving', 'paper', { stipple: scalar(0, [0, 1]), fineLines: scalar(0, [0, 1]) });

/** Scalloped wood marks. */
export const PAPER_SCALLOPS = defineParams('paperScallops', 'paper', { snow: rgb(0.955, 0.948, 0.925) });

/** The five rock noises of the cavern ink. */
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
