import { SATELLITE_WATER, V2_TRAITS, materialGround } from '../defaults';
import { palette } from './parchment';

export const ground = { ...materialGround('render-v2', 'Render v2 - Satellite', palette, { ...V2_TRAITS, satelliteVariant: 1, variantOf: undefined, variantGroupLabel: 'Render v2' }, SATELLITE_WATER), climateWaterTint: 0, naturalWaterDetail: true as const };
