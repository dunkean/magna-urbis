/**
 * Named parameters of the Painted map modules (params.ts). The palette itself is the style's `paintedMap` paint
 * (uPaint*); these are the noise wavelengths (world metres) and salts painted_map.rs hard-coded, defaults equal to them.
 */
import { defineParams, metres, metresList, salt } from '../../params';

/** Ground pigment noises (Painter::pigment), read by painted-ground and again by painted-trees for the same pixel. */
export const PAINTED_PIGMENT = defineParams('paintedPigment', 'paintedMap', { mottleWavelength: metres(205), mottleSalt: salt(41), bloomWavelength: metres(58), bloomSalt: salt(85), grainWavelength: metres(5), grainSalt: salt(106) });

/** Painter::water_wash: the sea and freshwater pigment noises, and the freshwater shelf width. */
export const PAINTED_WASH = defineParams('paintedWash', 'paintedMap', { broadWavelength: metres(380), broadSalt: salt(312), bloomWavelength: metres(110), bloomSalt: salt(381), pigmentWavelength: metres(43), pigmentSalt: salt(357), freshShelf: metres(11, [1, 200]) });

/** Painter::grass_strokes: the six stroke scales (each faded in and out by footprint), their salt, the finest wash. */
export const PAINTED_STROKES = defineParams('paintedStrokes', 'paintedMap', { wavelengths: metresList([2.8, 11, 43, 168, 650, 2500]), salt: salt(260), fineWavelength: metres([4.5, 1.6]), fineSalt: salt(106), plantSalt: salt(496) });

/** Painter::stamp and Painter::hedge: the stamp lattice salts, the hedge-break wash and the woods brush salt. */
export const PAINTED_STAMPS = defineParams('paintedStamps', 'paintedMap', { woodsSalt: salt(911), hedgeSalt: salt(614), hedgeBreakWavelength: metres(55), hedgeBreakSalt: salt(615), brushSalt: salt(912) });
