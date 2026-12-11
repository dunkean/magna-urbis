import { waterRamp } from '../../waterStyle';
import { BRUSH_TRAITS, materialGround } from '../defaults';
import { palette as parchment } from './parchment';
import { PARENT_LAND_CLASSES } from '../landClasses';

const palette = { ...parchment, landClasses: PARENT_LAND_CLASSES, paper: '#faf9f4', seaFill: '#e5e7e6', waterEdge: '#666968' };
export const ground = { ...materialGround('fantasy-ink', 'Fantasy · Encre N&B', palette, { ...BRUSH_TRAITS, fantasy: 'ink' }, waterRamp(palette.waterEdge, palette.seaFill)), variantLabel: ['Fantasy · Black & white ink', 'Fantasy · Encre N&B'] as const, climateWaterTint: 0 };
