import type { GroundTextureData } from '../../module';
import { VEGETATION_CROWN_ROWS, vegetationCrownTexture } from '../vegetationAtlas';

export { VEGETATION_FAMILIES as PAPER_BRUSH_FAMILIES } from '../vegetationAtlas';
export const PAPER_BRUSH_ROWS = VEGETATION_CROWN_ROWS;
/** The artwork spans at most 58 texels of a 64 px cell. */
export const PAPER_BRUSH_SPAN = 0.92;

let atlas: Promise<readonly [GroundTextureData]> | undefined;

/** Levels from 8 to 64 px. R stores ink, G crown fill and A total coverage. One promise for every context (paper.ts). */
export function paperBrushTextures(): Promise<readonly [GroundTextureData]> {
  if (atlas) return atlas;
  atlas = vegetationCrownTexture('uPaperBrushes', 'paper').then(texture => [texture] as const);
  // A failed load must not stick: the next context retries.
  atlas.catch(() => {
    atlas = undefined;
  });
  return atlas;
}
