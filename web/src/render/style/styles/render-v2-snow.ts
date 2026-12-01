import { SATELLITE_WATER, V2_TRAITS, materialGround } from '../defaults';
import { palette } from './parchment';

export const ground = {
  ...materialGround('render-v2-snow', 'Render v2 - Snow / ice', palette, { ...V2_TRAITS, satelliteVariant: 5, variantOf: 'render-v2', variantGroupLabel: undefined }, SATELLITE_WATER),
  variantLabel: ['Render v2 - Snow / ice', 'Render v2 - Neige / glace'] as const,
  physical: { kind: 'diagnostic', channel: 'snow' } as const,
  climateWaterTint: 0,
};
