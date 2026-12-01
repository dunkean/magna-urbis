import { SATELLITE_WATER, V2_TRAITS, materialGround } from '../defaults';
import { palette } from './parchment';

export const ground = {
  ...materialGround('render-v2-moisture', 'Render v2 - Moisture', palette, { ...V2_TRAITS, satelliteVariant: 3, variantOf: 'render-v2', variantGroupLabel: undefined }, SATELLITE_WATER),
  variantLabel: ['Render v2 - Moisture', 'Render v2 - Humidité'] as const,
  physical: { kind: 'diagnostic', channel: 'moisture' } as const,
  climateWaterTint: 0,
};
