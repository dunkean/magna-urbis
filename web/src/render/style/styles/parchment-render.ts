import { V2_TRAITS, materialGround } from '../defaults';
import { palette } from './parchment';

export const ground = {
  ...materialGround('parchment-render', 'Painted satellite', palette, { ...V2_TRAITS, satelliteVariant: 1, paperMap: true, seaInMaterial: false, customWaterColors: true, physicalRiverWidth: false }),
  variantLabel: ['Painted satellite', 'Satellite peint'] as const,
  physical: { kind: 'paperWash' } as const,
  climateWaterTint: 0,
};
