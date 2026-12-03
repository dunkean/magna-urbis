import crowns from '../../../assets/vegetation/paper-crowns.png?inline';
import type { GroundTextureData } from '../../module';
import { VEGETATION_CROWN_ROWS, vegetationCrownTexture } from '../vegetationAtlas';

export { VEGETATION_FAMILIES as PAPER_BRUSH_FAMILIES } from '../vegetationAtlas';
export const PAPER_BRUSH_ROWS = VEGETATION_CROWN_ROWS;
/** The artwork spans at most 58 texels of a 64 px cell. */
export const PAPER_BRUSH_SPAN = 0.92;

let atlas: GroundTextureData | undefined;

/** Levels from 8 to 64 px. R stores ink, G crown fill and A total coverage. */
export function paperBrushAtlas(): GroundTextureData {
  return (atlas ??= vegetationCrownTexture('uPaperBrushes', crowns, 8));
}
