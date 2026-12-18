/**
 * Named parameters of the Painted map modules (params.ts). The palette itself is the style's `paintedMap` paint
 * (uPaint*); these are the noise wavelengths (world metres) and salts painted_map.rs hard-coded, defaults equal to them.
 */
import { defineParams, metres, metresList, salt, scalar } from '../../params';

/** Ground pigment noises (Painter::pigment), read by painted-ground and again by painted-trees for the same pixel. */
export const PAINTED_PIGMENT = defineParams('paintedPigment', 'paintedMap', { mottleWavelength: metres(205), mottleSalt: salt(41), bloomWavelength: metres(58), bloomSalt: salt(85), grainWavelength: metres(5), grainSalt: salt(106) });

/** Painter::water_wash: the sea and freshwater pigment noises, and the freshwater shelf width. */
export const PAINTED_WASH = defineParams('paintedWash', 'paintedMap', { broadWavelength: metres(380), broadSalt: salt(312), bloomWavelength: metres(110), bloomSalt: salt(381), pigmentWavelength: metres(43), pigmentSalt: salt(357), freshShelf: metres(11, [1, 200]) });

/** Painter::grass_strokes: the six stroke scales (each faded in and out by footprint), their salt, the finest wash. */
export const PAINTED_STROKES = defineParams('paintedStrokes', 'paintedMap', { wavelengths: metresList([2.8, 11, 43, 168, 650, 2500]), salt: salt(260), fineWavelength: metres([4.5, 1.6]), fineSalt: salt(106), plantSalt: salt(496) });

/** Painted rock (paintedGround.glsl paintRock): two isotropic dab wavelengths, then a thick and a thin bed that follow the contours. */
export const PAINTED_ROCK = defineParams('paintedRock', 'paintedMap', { bedThick: metres(16), bedThin: metres(4), salt: salt(733) });

/**
 * Painter::stamp and Painter::hedge: the stamp lattice salts, the hedge-break wash and the woods brush salt. The woods lattice
 * (paintedPlacement.ts, the one source of the 2D stamps and the 3D trees) is turned `woodsTurn` rad off the map axes and each
 * root jittered over `woodsJitter` of its cell, so no row lines up from afar; a cluster wash of `clusterWavelength` thickens
 * and thins the stand by up to `clusterGain`, so open woods break into groves and glades instead of an even sprinkle.
 */
export const PAINTED_STAMPS = defineParams('paintedStamps', 'paintedMap', {
  woodsSalt: salt(911),
  hedgeSalt: salt(614),
  hedgeBreakWavelength: metres(55),
  hedgeBreakSalt: salt(615),
  brushSalt: salt(912),
  woodsTurn: scalar(0.4637, [0, 1.5708]),
  woodsJitter: scalar(0.92, [0, 1]),
  clusterWavelength: metres(70),
  clusterSalt: salt(913),
  clusterGain: scalar(0.6, [0, 1]),
});
