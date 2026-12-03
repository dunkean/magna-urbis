import { SATELLITE_WATER, V2_TRAITS, materialGround } from '../defaults';
import { palette } from './parchment';

// Satellite's ground (render-v2: same passes, tiles and water) washed with the parchment paper when it is lit
// (materialLight.ts paperMaterial): a switch between the two recolours the tiles on screen and bakes nothing.
export const ground = {
  ...materialGround('parchment-render', 'Painted satellite', palette, { ...V2_TRAITS, satelliteVariant: 1, paperMap: true }, SATELLITE_WATER),
  variantLabel: ['Painted satellite', 'Satellite peint'] as const,
  physical: { kind: 'paperWash' } as const,
  climateWaterTint: 0,
  naturalWaterDetail: true as const,
};
