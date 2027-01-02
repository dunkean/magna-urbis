/** The Satellite town by day, as the map lights it. */
import type { CityPalette } from '../render/city/model/contract';
import { DEFAULT_TERRAIN_LIGHTING, type TerrainLighting } from '../render/terrainLighting';

export const GALLERY_PALETTE: CityPalette = 'terrain';
/** The map's sun, over houses whose street runs east to west and that are seen from it: from the south-west, so that it lights the
 * fronts and leaves one side in the shade. */
export const GALLERY_LIGHTING: TerrainLighting = { ...DEFAULT_TERRAIN_LIGHTING, azimuth: 232 };
