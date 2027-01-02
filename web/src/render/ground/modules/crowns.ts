import type { GroundModule } from '../module';
import { STAND_GLSL } from '../../vegetation/species';
import glsl from './crowns.glsl?raw';
import pass from './landCrowns.pass.glsl?raw';

/** Main of the "land-crowns" pass: reads uCrownCell0 and uStand0, writes oCrown0..1, skipped at footprints >= crownLimit(). */
export const crownsPass = pass;

// forest.rs crown placement (forestCrown), shared by land-crown-cells and land-crowns; uForestLevels is a uniform so the level loop stays rolled.
export const crowns: GroundModule = {
  name: 'crowns',
  glsl: STAND_GLSL + glsl,
  requires: ['noise', 'climate', 'relief', 'landUse', 'stand', 'forestCommon', 'rivers'],
  inputs: ['height', 'coast', 'lakeCoverage', 'forest', 'bank', 'occupation', 'beach', 'landDetail', 'landClass'],
  uniforms: () => ({ uForestLevels: 7 }),
};

/**
 * Footprint (m/px) from which no stand can resolve crowns, so the baker skips land-crowns and land-cover never reads its words.
 * crownVis = smooth(0.9, 2, radius / fp) and the widest crown radius is (0.24 * 50 + 1) * (1 + 0.45) * 0.95 = 17.9 m
 * (stand height 50 m at the byte maximum, driest climate), so crownVis is 0 for fp >= 17.9 / 0.9.
 */
export const CROWN_FOOTPRINT_LIMIT = 20;
