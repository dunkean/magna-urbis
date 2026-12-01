import { MATERIAL_TRAITS, MULTISCALE_WATER, materialGround } from '../defaults';
import { palette } from './parchment';
import { riverInk } from './render3d';

export const ground = { ...materialGround('render', 'Render · Neural Earth', palette, { ...MATERIAL_TRAITS, neuralEarth: true }, MULTISCALE_WATER), physical: { kind: 'neural' } as const, riverInk, thinnedRiverThreads: true as const, townMaterial: 'render3d' as const };
