import { MATERIAL_TRAITS, MULTISCALE_WATER, materialGround } from '../defaults';
import { palette } from './parchment';

export const ground = { ...materialGround('render3d-brush', 'Render3DBrush', palette, { ...MATERIAL_TRAITS, ground3d: true, forestBrushes: true }, MULTISCALE_WATER), physical: { kind: 'multiscale', brushes: true } as const };
