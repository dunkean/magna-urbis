import { MATERIAL_TRAITS, MULTISCALE_WATER, materialGround } from '../defaults';
import { palette } from './parchment';

export const ground = materialGround('render3d', 'Render3D · Multiscale', palette, { ...MATERIAL_TRAITS, ground3d: true }, MULTISCALE_WATER);
