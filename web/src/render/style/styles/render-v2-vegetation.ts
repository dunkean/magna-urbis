import { SATELLITE_WATER, V2_TRAITS, materialGround } from '../defaults';
import { palette } from './parchment';

export const ground = {
  ...materialGround('render-v2-vegetation', 'Render v2 - Vegetation', palette, { ...V2_TRAITS, satelliteVariant: 4, variantOf: 'render-v2', variantGroupLabel: undefined }, SATELLITE_WATER),
  variantLabel: ['Render v2 - Vegetation', 'Render v2 - Végétation'] as const,
  physical: { kind: 'diagnostic', channel: 'vegetation' } as const,
  climateWaterTint: 0,
};
