import type { TerrainLighting } from '../terrainLighting';

import { MATERIAL_ROOT_PIXELS, MATERIAL_TILE_GUTTER } from './contract';
import { materialLight, type MaterialLight } from './materialLight';

// Sampling parameters for the pilot worker. The generic controller uses the presentation contract directly.
export const SATELLITE_ROOT_PIXELS = MATERIAL_ROOT_PIXELS;
export const SATELLITE_GUTTER = MATERIAL_TILE_GUTTER;
export type SatelliteLight = MaterialLight;

export function satelliteLight(lighting: TerrainLighting, night: boolean, heightMin: number, heightSpan: number): SatelliteLight {
  return materialLight(lighting, { night, heightMin, heightSpan });
}
