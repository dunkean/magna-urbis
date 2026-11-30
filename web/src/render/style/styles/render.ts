import { MATERIAL_TRAITS, MULTISCALE_WATER, materialGround } from '../defaults';
import { palette } from './parchment';

export const ground = materialGround('render', 'Render · Neural Earth', palette, { ...MATERIAL_TRAITS, neuralEarth: true }, MULTISCALE_WATER);
