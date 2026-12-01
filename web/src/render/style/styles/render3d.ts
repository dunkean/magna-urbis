import { MATERIAL_TRAITS, MULTISCALE_WATER, materialGround } from '../defaults';
import { palette } from './parchment';

export const riverInk = { dry: '#8c6f4c', bed: '#cdb48a', ice: '#cbd9e2', iceLine: '#90a9ba' };
export const ground = {
  ...materialGround('render3d', 'Render3D · Multiscale', palette, { ...MATERIAL_TRAITS, ground3d: true }, MULTISCALE_WATER),
  variantLabel: ['Render3D · Multiscale', 'Render3D · Multi-échelle'] as const,
  physical: { kind: 'multiscale', brushes: false } as const,
  riverInk,
  thinnedRiverThreads: true as const,
};
