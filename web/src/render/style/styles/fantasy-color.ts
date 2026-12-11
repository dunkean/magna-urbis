import { waterRamp } from '../../waterStyle';
import { BRUSH_TRAITS, materialGround } from '../defaults';
import { palette as parchment } from './parchment';
import { landClassStyle } from '../landClasses';

const palette = { ...parchment, landClasses: landClassStyle({}), paper: '#eee6ce', seaFill: '#b9ccd0', waterEdge: '#648f99' };
export const ground = { ...materialGround('fantasy-color', 'Fantasy · Aquarelle', palette, { ...BRUSH_TRAITS, fantasy: 'color' }, waterRamp(palette.waterEdge, palette.seaFill)), variantLabel: ['Fantasy · Watercolour', 'Fantasy · Aquarelle'] as const, climateWaterTint: 0.3 };
