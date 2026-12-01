import { SATELLITE_WATER, V2_TRAITS, materialGround } from '../defaults';
import { palette } from './parchment';

export const ground = {
  ...materialGround('render-v2-substrate', 'Render v2 - Substrate', palette, { ...V2_TRAITS, satelliteVariant: 2, variantOf: 'render-v2', variantGroupLabel: undefined }, SATELLITE_WATER),
  variantLabel: ['Render v2 - Substrate', 'Render v2 - Substrat'] as const,
  physical: { kind: 'diagnostic', channel: 'substrate' } as const,
  climateWaterTint: 0,
};
